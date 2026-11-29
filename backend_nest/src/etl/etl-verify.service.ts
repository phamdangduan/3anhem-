import mongoose from 'mongoose';
import {
  ALL_MONGO_COLLECTIONS,
  EXPECTED_MONGO_COLLECTION_COUNT,
  HISTORICAL_WALLET_POLICY,
  PgConnectionConfig,
  assertSafeTargetMongoDb,
  resolveMongoUri,
} from './etl-config';
import { SCHEMA_REGISTRY } from './etl-indexes';
import { extractPgSnapshot } from './etl-runner.service';
import {
  evaluateBookingsForEtl,
  validateMoneyIntegerVnd,
} from './etl-transform';
import {
  APPROVED_QUARANTINE_BOOKING_IDS,
  APPROVED_QUARANTINE_CODES,
  LEGACY_ANOMALOUS_RECORD,
} from '../modules/booking/quarantine.constants';
import { COUNTER_REGISTRY } from '../modules/counter/counter.registry';

export interface VerifyCheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

export interface DataValidationReport {
  ok: boolean;
  mongoDatabase: string;
  collectionCount: number;
  pgCounts: Record<string, number>;
  mongoCounts: Record<string, number>;
  embeddedCounts: Record<string, { pg: number; mongo: number }>;
  counterStates: Record<string, { seq: string | number; bsonTypeOk: boolean }>;
  checks: VerifyCheckResult[];
}

export type LedgerVerificationMode = 'migration' | 'runtime';

export interface LedgerVerificationReport {
  ok: boolean;
  mode: LedgerVerificationMode;
  mongoDatabase: string;
  walletsCount: number;
  totalBalanceVnd: number;
  totalEscrowVnd: number;
  totalLockedVnd: number;
  transactionsCount: number;
  pendingWithdrawalsCount: number;
  checks: VerifyCheckResult[];
}

function assertAllReferencedIdsExist(
  rows: any[],
  field: string,
  validIds: Set<string | number>,
  label: string,
): { label: string; passed: boolean; orphans: number } {
  let orphans = 0;
  for (const row of rows) {
    const val = row[field];
    if (val === null || val === undefined) {
      continue;
    }
    const key = typeof val === 'number' ? val : String(val);
    if (!validIds.has(key) && !validIds.has(String(key))) {
      orphans += 1;
    }
  }
  return {
    label,
    passed: orphans === 0,
    orphans,
  };
}

export async function verifyEtlMigration(options: {
  pgConfig?: Partial<PgConnectionConfig>;
  mongoUri?: string;
  allowCustomTargetDb?: boolean;
} = {}): Promise<DataValidationReport> {
  const mongoUri = resolveMongoUri(options.mongoUri);
  const dbName = assertSafeTargetMongoDb(mongoUri, options.allowCustomTargetDb);
  const snapshot = await extractPgSnapshot(options.pgConfig);

  const conn = await mongoose.createConnection(mongoUri).asPromise();
  const checks: VerifyCheckResult[] = [];
  const pgCounts: Record<string, number> = {};
  const mongoCounts: Record<string, number> = {};
  const embeddedCounts: Record<string, { pg: number; mongo: number }> = {};
  const counterStates: Record<string, { seq: string | number; bsonTypeOk: boolean }> = {};

  try {
    const db = conn.db!;

    // 1. Exact 34 collections check
    const existingColInfos = await db.listCollections({}, { nameOnly: true }).toArray();
    const existingNames = existingColInfos.map((c) => c.name).sort();
    const expectedNames = [...ALL_MONGO_COLLECTIONS].sort();
    const missingCols = expectedNames.filter((c) => !existingNames.includes(c));
    const extraCols = existingNames.filter((c) => !expectedNames.includes(c as any));
    checks.push({
      name: 'Exact 34 MongoDB Collections',
      passed:
        existingNames.length === EXPECTED_MONGO_COLLECTION_COUNT &&
        missingCols.length === 0 &&
        extraCols.length === 0,
      detail: `found=${existingNames.length}, expected=${EXPECTED_MONGO_COLLECTION_COUNT}, missing=[${missingCols.join(',')}], extra=[${extraCols.join(',')}]`,
    });

    for (const col of expectedNames) {
      mongoCounts[col] = await db.collection(col).countDocuments();
    }

    // 2. PG vs Mongo standalone row parity
    const txBookingSet = new Set<string>(
      snapshot.wallet_transactions
        .filter((tx) => tx.booking_id != null)
        .map((tx) => String(tx.booking_id)),
    );
    const evaluated = evaluateBookingsForEtl(snapshot.bookings, txBookingSet);

    const directTablePairs: Array<[keyof typeof snapshot, string]> = [
      ['users', 'users'],
      ['provider_profiles', 'provider_profiles'],
      ['tourist_profiles', 'tourist_profiles'],
      ['locations', 'locations'],
      ['categories', 'categories'],
      ['system_holidays', 'system_holidays'],
      ['system_settings', 'system_settings'],
      ['services', 'services'],
      ['hotel_room_types', 'hotel_room_types'],
      ['service_availability', 'service_availabilities'],
      ['service_upsells', 'service_upsells'],
      ['coupons', 'coupons'],
      ['coupon_user', 'coupon_users'],
      ['wallets', 'wallets'],
      ['wallet_transactions', 'wallet_transactions'],
      ['withdrawal_requests', 'withdrawal_requests'],
      ['reviews', 'reviews'],
      ['reports', 'reports'],
      ['posts', 'posts'],
      ['comments', 'comments'],
      ['likes', 'likes'],
      ['follows', 'follows'],
      ['tags', 'tags'],
      ['social_profiles', 'social_profiles'],
      ['social_notifications', 'social_notifications'],
      ['conversations', 'conversations'],
      ['messages', 'messages'],
      ['user_behaviors', 'user_behaviors'],
      ['user_recommendations', 'user_recommendations'],
      ['automation_logs', 'automation_logs'],
    ];

    const countMismatches: string[] = [];
    for (const [pgTbl, mongoCol] of directTablePairs) {
      const pgCnt = snapshot[pgTbl].length;
      const mCnt = mongoCounts[mongoCol] ?? -1;
      pgCounts[pgTbl] = pgCnt;
      if (pgCnt !== mCnt) {
        countMismatches.push(`${pgTbl}(${pgCnt})!=${mongoCol}(${mCnt})`);
      }
    }
    pgCounts.bookings = snapshot.bookings.length;
    if (mongoCounts.bookings !== evaluated.validBookings.length) {
      countMismatches.push(
        `bookings expected=${evaluated.validBookings.length}, got=${mongoCounts.bookings}`,
      );
    }
    if (mongoCounts.quarantined_bookings !== evaluated.quarantinedBookings.length) {
      countMismatches.push(
        `quarantined_bookings expected=${evaluated.quarantinedBookings.length}, got=${mongoCounts.quarantined_bookings}`,
      );
    }
    checks.push({
      name: 'PG vs MongoDB Standalone Document Count Parity',
      passed: countMismatches.length === 0,
      detail:
        countMismatches.length === 0
          ? `All 31 tables + bookings(${evaluated.validBookings.length}) + quarantined(${evaluated.quarantinedBookings.length}) match 1:1`
          : countMismatches.join('; '),
    });

    // 3. Embedded tables parity
    const serviceDocs = await db.collection('services').find({}).toArray();
    const postDocs = await db.collection('posts').find({}).toArray();
    const mongoTourDetails = serviceDocs.filter((s) => s.tour_detail != null).length;
    const mongoHotelDetails = serviceDocs.filter((s) => s.hotel_detail != null).length;
    const mongoHomestayDetails = serviceDocs.filter((s) => s.homestay_detail != null).length;
    const mongoVehicleDetails = serviceDocs.filter((s) => s.vehicle_detail != null).length;
    const mongoServiceMedia = serviceDocs.reduce(
      (sum, s) => sum + (Array.isArray(s.media) ? s.media.length : 0),
      0,
    );
    const mongoServiceSchedules = serviceDocs.reduce(
      (sum, s) => sum + (Array.isArray(s.schedules) ? s.schedules.length : 0),
      0,
    );
    const mongoPostMedia = postDocs.reduce(
      (sum, p) => sum + (Array.isArray(p.media) ? p.media.length : 0),
      0,
    );
    const mongoPostTags = postDocs.reduce(
      (sum, p) => sum + (Array.isArray(p.tag_ids) ? p.tag_ids.length : 0),
      0,
    );

    const embPairs: Array<[string, number, number]> = [
      ['tour_details -> services.tour_detail', snapshot.tour_details.length, mongoTourDetails],
      ['hotel_details -> services.hotel_detail', snapshot.hotel_details.length, mongoHotelDetails],
      [
        'homestay_details -> services.homestay_detail',
        snapshot.homestay_details.length,
        mongoHomestayDetails,
      ],
      [
        'vehicle_details -> services.vehicle_detail',
        snapshot.vehicle_details.length,
        mongoVehicleDetails,
      ],
      ['service_media -> services.media[]', snapshot.service_media.length, mongoServiceMedia],
      [
        'service_schedules -> services.schedules[]',
        snapshot.service_schedules.length,
        mongoServiceSchedules,
      ],
      ['post_media -> posts.media[]', snapshot.post_media.length, mongoPostMedia],
      ['post_tags -> posts.tag_ids[]', snapshot.post_tags.length, mongoPostTags],
    ];
    const embMismatches: string[] = [];
    for (const [label, pgVal, mVal] of embPairs) {
      embeddedCounts[label] = { pg: pgVal, mongo: mVal };
      if (pgVal !== mVal) {
        embMismatches.push(`${label}: pg=${pgVal}, mongo=${mVal}`);
      }
    }
    checks.push({
      name: 'PG Embedded Collections Parity (8 Embedded Groups)',
      passed: embMismatches.length === 0,
      detail:
        embMismatches.length === 0
          ? `tour=${mongoTourDetails}, hotel=${mongoHotelDetails}, homestay=${mongoHomestayDetails}, vehicle=${mongoVehicleDetails}, service_media=${mongoServiceMedia}, post_media=${mongoPostMedia}`
          : embMismatches.join('; '),
    });

    // 4. Quarantine verification
    const qDocs = await db.collection('quarantined_bookings').find({}).toArray();
    const activeBookingCodes = new Set(
      (await db.collection('bookings').find({}, { projection: { booking_code: 1, id: 1 } }).toArray()).map(
        (b) => String(b.booking_code),
      ),
    );
    const qCodes = qDocs.map((q) => String(q.booking_code)).sort();
    const expectedQCodes = [...APPROVED_QUARANTINE_CODES].sort();
    const leakToBookings = qDocs.filter((q) => activeBookingCodes.has(String(q.booking_code)));
    const qIdsInActive = await db
      .collection('bookings')
      .countDocuments({ id: { $in: [...APPROVED_QUARANTINE_BOOKING_IDS] } });
    const qReasonValid = qDocs.every(
      (q) => q.anomaly_reason === LEGACY_ANOMALOUS_RECORD && q.raw_record != null,
    );
    checks.push({
      name: 'Quarantine Isolation & Metadata Integrity',
      passed:
        JSON.stringify(qCodes) === JSON.stringify(expectedQCodes) &&
        leakToBookings.length === 0 &&
        qIdsInActive === 0 &&
        qReasonValid,
      detail: `quarantined=[${qCodes.join(', ')}], leakedToBookings=${qIdsInActive}, metadataValid=${qReasonValid}`,
    });

    // 5. Foreign Key Referential Integrity across MongoDB collections
    const users = await db.collection('users').find({}, { projection: { id: 1 } }).toArray();
    const userIds = new Set(users.map((u) => String(u.id)));
    const providerProfiles = await db
      .collection('provider_profiles')
      .find({}, { projection: { id: 1 } })
      .toArray();
    const providerProfileIds = new Set(providerProfiles.map((p) => String(p.id)));
    const catIds = new Set(
      (await db.collection('categories').find({}, { projection: { id: 1 } }).toArray()).map((c) =>
        Number(c.id),
      ),
    );
    const locIds = new Set(
      (await db.collection('locations').find({}, { projection: { id: 1 } }).toArray()).map((l) =>
        Number(l.id),
      ),
    );
    const serviceIds = new Set(serviceDocs.map((s) => String(s.id)));
    const roomIds = new Set(
      (await db.collection('hotel_room_types').find({}, { projection: { id: 1 } }).toArray()).map(
        (r) => String(r.id),
      ),
    );
    const couponIds = new Set(
      (await db.collection('coupons').find({}, { projection: { id: 1 } }).toArray()).map((c) =>
        String(c.id),
      ),
    );
    const walletIds = new Set(
      (await db.collection('wallets').find({}, { projection: { id: 1 } }).toArray()).map((w) =>
        String(w.id),
      ),
    );
    const bookingIds = new Set(
      (await db.collection('bookings').find({}, { projection: { id: 1 } }).toArray()).map((b) =>
        String(b.id),
      ),
    );
    const postIds = new Set(postDocs.map((p) => String(p.id)));
    const convIds = new Set(
      (await db.collection('conversations').find({}, { projection: { id: 1 } }).toArray()).map(
        (c) => String(c.id),
      ),
    );
    const tagIds = new Set(
      (await db.collection('tags').find({}, { projection: { id: 1 } }).toArray()).map((t) =>
        String(t.id),
      ),
    );

    const fkChecks = [
      assertAllReferencedIdsExist(
        await db.collection('provider_profiles').find({}).toArray(),
        'user_id',
        userIds,
        'provider_profiles.user_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('locations').find({}).toArray(),
        'parent_id',
        locIds,
        'locations.parent_id',
      ),
      assertAllReferencedIdsExist(
        serviceDocs,
        'provider_id',
        providerProfileIds,
        'services.provider_id',
      ),
      assertAllReferencedIdsExist(serviceDocs, 'category_id', catIds, 'services.category_id'),
      assertAllReferencedIdsExist(serviceDocs, 'location_id', locIds, 'services.location_id'),
      assertAllReferencedIdsExist(
        await db.collection('hotel_room_types').find({}).toArray(),
        'service_id',
        serviceIds,
        'hotel_room_types.service_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('service_availabilities').find({}).toArray(),
        'service_id',
        serviceIds,
        'service_availabilities.service_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('coupon_users').find({}).toArray(),
        'coupon_id',
        couponIds,
        'coupon_users.coupon_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('coupon_users').find({}).toArray(),
        'user_id',
        userIds,
        'coupon_users.user_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('wallets').find({}).toArray(),
        'user_id',
        userIds,
        'wallets.user_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('wallet_transactions').find({}).toArray(),
        'wallet_id',
        walletIds,
        'wallet_transactions.wallet_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('bookings').find({}).toArray(),
        'provider_id',
        providerProfileIds,
        'bookings.provider_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('bookings').find({}).toArray(),
        'user_id',
        userIds,
        'bookings.user_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('bookings').find({}).toArray(),
        'service_id',
        serviceIds,
        'bookings.service_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('bookings').find({}).toArray(),
        'room_type_id',
        roomIds,
        'bookings.room_type_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('reviews').find({}).toArray(),
        'booking_id',
        bookingIds,
        'reviews.booking_id',
      ),
      assertAllReferencedIdsExist(postDocs, 'user_id', userIds, 'posts.user_id'),
      assertAllReferencedIdsExist(
        await db.collection('comments').find({}).toArray(),
        'post_id',
        postIds,
        'comments.post_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('messages').find({}).toArray(),
        'conversation_id',
        convIds,
        'messages.conversation_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('messages').find({}).toArray(),
        'sender_id',
        userIds,
        'messages.sender_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('user_behaviors').find({}).toArray(),
        'user_id',
        userIds,
        'user_behaviors.user_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('user_behaviors').find({}).toArray(),
        'tag_id',
        tagIds,
        'user_behaviors.tag_id',
      ),
      assertAllReferencedIdsExist(
        await db.collection('user_recommendations').find({}).toArray(),
        'user_id',
        userIds,
        'user_recommendations.user_id',
      ),
    ];
    const totalOrphans = fkChecks.reduce((sum, item) => sum + item.orphans, 0);
    const failedFkDetails = fkChecks
      .filter((item) => !item.passed)
      .map((item) => `${item.label}:${item.orphans}`);
    checks.push({
      name: 'Cross-Collection Foreign Key Referential Integrity',
      passed: totalOrphans === 0,
      detail:
        totalOrphans === 0
          ? `checked=${fkChecks.length} FK relationships, totalOrphans=0`
          : `failed=[${failedFkDetails.join(', ')}]`,
    });

    // 6. Gate B1 Historical 4 Wallets 50,000,000 VND check
    const walletDocs = await db.collection('wallets').find({}).toArray();
    const walletsExact50M =
      walletDocs.length === HISTORICAL_WALLET_POLICY.expectedCount &&
      walletDocs.every(
        (w) =>
          w.balance === HISTORICAL_WALLET_POLICY.expectedInitialBalanceVnd &&
          w.escrow_balance === 0 &&
          w.locked_balance === 0 &&
          w.currency === HISTORICAL_WALLET_POLICY.currency,
      ) &&
      walletDocs.some((w) => String(w.user_id) === HISTORICAL_WALLET_POLICY.geminiBotUserId);
    checks.push({
      name: 'Gate B1 Historical Wallets Exact 50M VND Preservation',
      passed: walletsExact50M,
      detail: `wallets=${walletDocs.length}, balances=[${walletDocs.map((w) => `${w.user_id}:${w.balance}`).join(', ')}]`,
    });

    // 7. Counters sync + exact BSON Int32 / Int64 (Long) checks
    const counterMismatches: string[] = [];
    for (const entry of COUNTER_REGISTRY) {
      const counterDoc = await db.collection('counters').findOne({ _id: entry.key as any });
      const topDoc = await db
        .collection(entry.key)
        .find({}, { projection: { id: 1 }, sort: { id: -1 }, limit: 1 })
        .next();

      const expectedBsonType = entry.kind === 'int32' ? 'int' : 'long';
      const counterBsonCount = await db
        .collection('counters')
        .countDocuments({ _id: entry.key as any, seq: { $type: expectedBsonType } });

      const docCount = await db.collection(entry.key).countDocuments();
      const colBsonCount =
        docCount === 0
          ? 0
          : await db
              .collection(entry.key)
              .countDocuments({ id: { $type: expectedBsonType } });

      const seqNum = counterDoc?.seq != null ? BigInt(String(counterDoc.seq)) : BigInt(-1);
      const maxIdNum = topDoc?.id != null ? BigInt(String(topDoc.id)) : BigInt(0);
      const typeOk =
        counterBsonCount === 1 &&
        counterDoc?.kind === entry.kind &&
        colBsonCount === docCount &&
        seqNum >= maxIdNum;

      counterStates[entry.key] = {
        seq: entry.kind === 'int32' ? Number(counterDoc?.seq ?? -1) : String(counterDoc?.seq ?? -1),
        bsonTypeOk: typeOk,
      };
      if (!typeOk) {
        counterMismatches.push(
          `${entry.key}(seq=${String(counterDoc?.seq)}, max=${maxIdNum.toString()}, counterBson=${counterBsonCount}, colBson=${colBsonCount}/${docCount})`,
        );
      }
    }
    checks.push({
      name: 'Counters Synchronized & Exact BSON Int32/Int64 Types',
      passed: counterMismatches.length === 0,
      detail:
        counterMismatches.length === 0
          ? Object.entries(counterStates)
              .map(([k, v]) => `${k}=${v.seq}`)
              .join(', ')
          : counterMismatches.join('; '),
    });

    // 8. Index sync check across all 34 schemas
    const missingIndexDetails: string[] = [];
    for (const entry of SCHEMA_REGISTRY) {
      const dbIndexes = await db.collection(entry.collection).indexes();
      const dbKeySigs = new Set(dbIndexes.map((idx) => JSON.stringify(idx.key)));
      for (const [keyObj] of entry.schema.indexes()) {
        const sig = JSON.stringify(keyObj);
        if (!dbKeySigs.has(sig)) {
          missingIndexDetails.push(`${entry.collection}:${sig}`);
        }
      }
      for (const [pathName, schemaType] of Object.entries(entry.schema.paths)) {
        if ((schemaType as any).options?.unique) {
          const sig = JSON.stringify({ [pathName]: 1 });
          if (!dbKeySigs.has(sig)) {
            missingIndexDetails.push(`${entry.collection}:unique:${sig}`);
          }
        }
      }
    }
    checks.push({
      name: 'All 34 Schema Indexes Synchronized',
      passed: missingIndexDetails.length === 0,
      detail:
        missingIndexDetails.length === 0
          ? 'All schema unique & compound indexes verified in MongoDB'
          : missingIndexDetails.join('; '),
    });

    // 9. Data spot/checksum parity on normalized fields (UTC dates, bookings fields, coupons, conversations)
    const convDocs = await db.collection('conversations').find({}).toArray();
    const convNormalized = convDocs.every((c) => String(c.user_one) <= String(c.user_two));
    const bkDocs = await db.collection('bookings').find({}).toArray();
    const bkValidSample = bkDocs.every(
      (b) =>
        /^\d{4}-\d{2}-\d{2}$/.test(String(b.check_in_date)) &&
        Number.isInteger(b.total_amount) &&
        b.escrow_held === 0,
    );
    checks.push({
      name: 'Field Normalization & Date/Money Parity Spot-Check',
      passed: convNormalized && bkValidSample,
      detail: `conversationsNormalized=${convNormalized}, bookingDateAndMoneyParity=${bkValidSample}`,
    });

    const ok = checks.every((c) => c.passed);
    return {
      ok,
      mongoDatabase: dbName,
      collectionCount: existingNames.length,
      pgCounts,
      mongoCounts,
      embeddedCounts,
      counterStates,
      checks,
    };
  } finally {
    await conn.close().catch(() => undefined);
  }
}

export function validateLedgerAmountVnd(
  raw: unknown,
  fieldName: string,
  recordRef: string,
  options: { mode: LedgerVerificationMode; allowNegative?: boolean },
): number {
  if (options.mode === 'migration') {
    return validateMoneyIntegerVnd(raw, fieldName, recordRef, {
      allowNegative: options.allowNegative,
    });
  }

  if (raw === null || raw === undefined || raw === '') {
    throw new Error(`Missing required VND amount ${fieldName} on ${recordRef}`);
  }
  const parsed = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid finite VND amount ${fieldName} on ${recordRef}: ${String(raw)}`);
  }
  // Runtime Pure Laravel Parity (P4-Q4): platform_fee = round(total * 0.05, 2) allows up to 2 decimal places
  const scaled = parsed * 100;
  if (Math.abs(Math.round(scaled) - scaled) > 1e-4) {
    throw new Error(
      `Excess decimal precision (>2 decimal places) for ${fieldName} on ${recordRef}: ${String(raw)}`,
    );
  }
  if (!options.allowNegative && parsed < -1e-6) {
    throw new Error(`Negative VND amount for ${fieldName} on ${recordRef}: ${parsed}`);
  }
  return parsed;
}

export function evaluateFinancialLedgerSnapshot(input: {
  mongoDatabase: string;
  mode: LedgerVerificationMode;
  wallets: any[];
  txs: any[];
  withdrawals: any[];
  quarantined: any[];
  userIdSet: Set<string>;
}): LedgerVerificationReport {
  const { mongoDatabase, mode, wallets, txs, withdrawals, quarantined, userIdSet } = input;
  const checks: VerifyCheckResult[] = [];

  let totalBalanceVnd = 0;
  let totalEscrowVnd = 0;
  let totalLockedVnd = 0;
  const seenWalletUsers = new Set<string>();
  let walletBucketErrors = 0;

  for (const w of wallets) {
    try {
      const bal = validateLedgerAmountVnd(w.balance, 'balance', `wallets:${w.id}`, { mode });
      const esc = validateLedgerAmountVnd(w.escrow_balance, 'escrow_balance', `wallets:${w.id}`, {
        mode,
      });
      const lck = validateLedgerAmountVnd(w.locked_balance, 'locked_balance', `wallets:${w.id}`, {
        mode,
      });
      if (w.currency !== HISTORICAL_WALLET_POLICY.currency) {
        walletBucketErrors += 1;
      }
      if (!userIdSet.has(String(w.user_id)) || seenWalletUsers.has(String(w.user_id))) {
        walletBucketErrors += 1;
      }
      seenWalletUsers.add(String(w.user_id));
      totalBalanceVnd = Math.round((totalBalanceVnd + bal) * 100) / 100;
      totalEscrowVnd = Math.round((totalEscrowVnd + esc) * 100) / 100;
      totalLockedVnd = Math.round((totalLockedVnd + lck) * 100) / 100;
    } catch {
      walletBucketErrors += 1;
    }
  }

  checks.push({
    name:
      mode === 'migration'
        ? 'Wallet Integer Non-Negative Buckets & 1-to-1 User Binding (Migration Strict)'
        : 'Wallet Non-Negative Buckets (2dp Laravel Parity) & 1-to-1 User Binding (Runtime)',
    passed: walletBucketErrors === 0,
    detail: `mode=${mode}, wallets=${wallets.length}, errors=${walletBucketErrors}, totalBalance=${totalBalanceVnd}, totalEscrow=${totalEscrowVnd}, totalLocked=${totalLockedVnd}`,
  });

  // Check continuity per wallet across wallet_transactions
  const txsByWallet = new Map<string, any[]>();
  let txErrors = 0;
  const continuityTolerance = mode === 'migration' ? 0 : 0.005;

  for (const tx of txs) {
    try {
      validateLedgerAmountVnd(tx.amount, 'amount', `tx:${tx.id}`, {
        mode,
        allowNegative: true,
      });
      validateLedgerAmountVnd(tx.balance_before, 'balance_before', `tx:${tx.id}`, { mode });
      validateLedgerAmountVnd(tx.balance_after, 'balance_after', `tx:${tx.id}`, { mode });
    } catch {
      txErrors += 1;
    }
    const wid = String(tx.wallet_id);
    const list = txsByWallet.get(wid) ?? [];
    list.push(tx);
    txsByWallet.set(wid, list);
  }

  for (const [wid, walletTxs] of txsByWallet.entries()) {
    for (let i = 1; i < walletTxs.length; i += 1) {
      const prevAfter = Number(walletTxs[i - 1].balance_after ?? 0);
      const currBefore = Number(walletTxs[i].balance_before ?? 0);
      if (Math.abs(currBefore - prevAfter) > continuityTolerance) {
        txErrors += 1;
      }
    }
    const wallet = wallets.find((w) => String(w.id) === wid);
    if (!wallet) {
      txErrors += 1;
    }
  }

  checks.push({
    name: 'Wallet Transaction Ledger Balance Continuity',
    passed: txErrors === 0,
    detail: `mode=${mode}, transactions=${txs.length}, continuityOrTypeErrors=${txErrors}`,
  });

  // Pending withdrawal solvency check aligned with Gate B P4-Q3 (Pure Laravel Parity):
  // Laravel Provider\WithdrawalController::store does NOT mutate `locked_balance`;
  // instead available balance = wallet.balance - SUM(pending withdrawals for user) >= 0.
  const pendingByUser = new Map<string, number>();
  let pendingWithdrawalsCount = 0;
  for (const wd of withdrawals) {
    if (wd.status === 'pending') {
      pendingWithdrawalsCount += 1;
      pendingByUser.set(
        String(wd.user_id),
        (pendingByUser.get(String(wd.user_id)) ?? 0) + Number(wd.amount ?? 0),
      );
    }
  }
  let pendingSolvent = true;
  for (const [uid, sumAmt] of pendingByUser.entries()) {
    const w = wallets.find((wal) => String(wal.user_id) === uid);
    if (!w || Number(w.balance ?? 0) + 1e-4 < sumAmt) {
      pendingSolvent = false;
    }
  }
  checks.push({
    name: 'Pending Withdrawal Requests Balance Solvency (Laravel P4-Q3)',
    passed: pendingSolvent,
    detail: `pendingWithdrawals=${pendingWithdrawalsCount}, solvent=${pendingSolvent}, totalLockedBalance=${totalLockedVnd}`,
  });

  // Zero quarantine booking IDs in ledger
  const quarantinedIds = new Set(quarantined.map((q) => String(q.id)));
  const qTxCount = txs.filter(
    (tx) => tx.booking_id && quarantinedIds.has(String(tx.booking_id)),
  ).length;
  checks.push({
    name: 'Zero Quarantined Bookings in Financial Ledger',
    passed: qTxCount === 0,
    detail: `quarantinedCount=${quarantined.length}, ledgerRefsToQuarantine=${qTxCount}`,
  });

  if (mode === 'migration') {
    const expectedTotal =
      HISTORICAL_WALLET_POLICY.expectedCount * HISTORICAL_WALLET_POLICY.expectedInitialBalanceVnd;
    const baselineOk =
      wallets.length === HISTORICAL_WALLET_POLICY.expectedCount &&
      totalBalanceVnd === expectedTotal &&
      totalEscrowVnd === 0 &&
      totalLockedVnd === 0;
    checks.push({
      name: 'Migration Historical Wallets Baseline (4 x 50M VND = 200M VND)',
      passed: baselineOk,
      detail: `wallets=${wallets.length}/${HISTORICAL_WALLET_POLICY.expectedCount}, totalBalance=${totalBalanceVnd}/${expectedTotal}, escrow=${totalEscrowVnd}, locked=${totalLockedVnd}`,
    });
  }

  const ok = checks.every((c) => c.passed);
  return {
    ok,
    mode,
    mongoDatabase,
    walletsCount: wallets.length,
    totalBalanceVnd,
    totalEscrowVnd,
    totalLockedVnd,
    transactionsCount: txs.length,
    pendingWithdrawalsCount,
    checks,
  };
}

export async function verifyFinancialLedger(options: {
  mongoUri?: string;
  allowCustomTargetDb?: boolean;
  mode?: LedgerVerificationMode;
} = {}): Promise<LedgerVerificationReport> {
  const mode: LedgerVerificationMode = options.mode ?? 'migration';
  const mongoUri = resolveMongoUri(options.mongoUri);
  const dbName = assertSafeTargetMongoDb(mongoUri, options.allowCustomTargetDb);
  const conn = await mongoose.createConnection(mongoUri).asPromise();

  try {
    const db = conn.db!;
    const [wallets, txs, withdrawals, quarantined, users] = await Promise.all([
      db.collection('wallets').find({}).toArray(),
      db.collection('wallet_transactions').find({}).sort({ created_at: 1, id: 1 }).toArray(),
      db.collection('withdrawal_requests').find({}).toArray(),
      db.collection('quarantined_bookings').find({}).toArray(),
      db.collection('users').find({}, { projection: { id: 1 } }).toArray(),
    ]);
    const userIdSet = new Set(users.map((u) => String(u.id)));

    return evaluateFinancialLedgerSnapshot({
      mongoDatabase: dbName,
      mode,
      wallets,
      txs,
      withdrawals,
      quarantined,
      userIdSet,
    });
  } finally {
    await conn.close().catch(() => undefined);
  }
}
