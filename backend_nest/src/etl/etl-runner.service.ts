import * as fs from 'fs';
import * as path from 'path';
import { Int32, Long } from 'mongodb';
import mongoose, { ClientSession, Connection } from 'mongoose';
import { Client } from 'pg';
import * as pgModule from 'pg';
import {
  ALL_PG_BUSINESS_TABLES,
  ETL_BATCH_NAMES,
  EtlBatchName,
  PgConnectionConfig,
  assertSafeTargetMongoDb,
  resolveCheckpointPath,
  resolveMongoUri,
  resolvePgConfig,
} from './etl-config';
import { ensureAllCollectionsAndIndexes } from './etl-indexes';
import {
  EtlAbortError,
  PgSnapshotData,
  buildPostDocuments,
  buildServiceDocuments,
  configurePgTypeParsers,
  evaluateBookingsForEtl,
  mapAutomationLogRow,
  mapCategoryRow,
  mapCommentRow,
  mapConversationRow,
  mapCouponRow,
  mapCouponUserRow,
  mapFollowRow,
  mapHotelRoomTypeRow,
  mapLikeRow,
  mapLocationRow,
  mapMessageRow,
  mapProviderProfileRow,
  mapReportRow,
  mapReviewRow,
  mapServiceAvailabilityRow,
  mapServiceUpsellRow,
  mapSocialNotificationRow,
  mapSocialProfileRow,
  mapSystemHolidayRow,
  mapSystemSettingRow,
  mapTagRow,
  mapTouristProfileRow,
  mapUserBehaviorRow,
  mapUserRecommendationRow,
  mapUserRow,
  mapWalletRow,
  mapWalletTransactionRow,
  mapWithdrawalRequestRow,
} from './etl-transform';
import { COUNTER_REGISTRY } from '../modules/counter/counter.registry';

export interface EtlCheckpointState {
  dbName: string;
  pgDatabase: string;
  snapshotCapturedAt: string;
  completedBatches: EtlBatchName[];
  pgCounts: Record<string, number>;
  writtenCounts: Record<string, number>;
  quarantinedCodes: string[];
  lastError?: string | null;
  updatedAt: string;
}

export interface RunEtlOptions {
  pgConfig?: Partial<PgConnectionConfig>;
  mongoUri?: string;
  resume?: boolean;
  failAtBatch?: EtlBatchName;
  checkpointPath?: string;
  allowCustomTargetDb?: boolean;
  transformSnapshotHook?: (snapshot: PgSnapshotData) => void;
}

export interface RunEtlResult {
  dbName: string;
  checkpointPath: string;
  resumed: boolean;
  executedBatches: EtlBatchName[];
  skippedBatches: EtlBatchName[];
  pgCounts: Record<string, number>;
  writtenCounts: Record<string, number>;
  quarantinedCodes: string[];
  counterValues: Record<string, { kind: 'int32' | 'bigint'; seq: number | string }>;
  collectionsCount: number;
}

/**
 * Extracts all 39 PG business tables under a single REPEATABLE READ READ ONLY
 * transaction snapshot without modifying PostgreSQL state.
 */
export async function extractPgSnapshot(
  pgOverrides?: Partial<PgConnectionConfig>,
): Promise<PgSnapshotData> {
  configurePgTypeParsers(pgModule);
  const pgCfg = resolvePgConfig(pgOverrides);
  const client = new Client({
    host: pgCfg.host,
    port: pgCfg.port,
    database: pgCfg.database,
    user: pgCfg.user,
    password: pgCfg.password,
  });

  await client.connect();
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');

    const snapshot: Partial<PgSnapshotData> = {};
    for (const table of ALL_PG_BUSINESS_TABLES) {
      const orderClause =
        table === 'system_settings'
          ? 'ORDER BY "key" ASC'
          : table === 'user_recommendations'
            ? 'ORDER BY "user_id" ASC'
            : table === 'post_tags'
              ? 'ORDER BY "post_id" ASC, "tag_id" ASC'
              : ['tour_details', 'hotel_details', 'homestay_details', 'vehicle_details'].includes(
                    table,
                  )
                ? 'ORDER BY "service_id" ASC'
                : 'ORDER BY "id" ASC';

      const res = await client.query(`SELECT * FROM "${table}" ${orderClause}`);
      (snapshot as Record<string, any[]>)[table] = res.rows;
    }

    await client.query('COMMIT');
    return snapshot as PgSnapshotData;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback failures
    }
    throw err;
  } finally {
    await client.end().catch(() => undefined);
  }
}

export function detectPgStructuralViolations(snapshot: PgSnapshotData): void {
  const assertUnique = (rows: any[], keyFn: (r: any) => string | null, label: string) => {
    const seen = new Set<string>();
    for (const row of rows) {
      const k = keyFn(row);
      if (k === null) {
        continue;
      }
      if (seen.has(k)) {
        throw new EtlAbortError(`Duplicate unique key detected for ${label}: '${k}'`, {
          label,
          key: k,
        });
      }
      seen.add(k);
    }
  };

  assertUnique(snapshot.users, (r) => String(r.id), 'users.id');
  assertUnique(snapshot.users, (r) => String(r.email), 'users.email');
  assertUnique(
    snapshot.users,
    (r) =>
      typeof r.firebase_uid === 'string' && r.firebase_uid.trim() !== ''
        ? r.firebase_uid.trim()
        : null,
    'users.firebase_uid',
  );
  assertUnique(snapshot.provider_profiles, (r) => String(r.user_id), 'provider_profiles.user_id');
  assertUnique(snapshot.tourist_profiles, (r) => String(r.user_id), 'tourist_profiles.user_id');
  assertUnique(snapshot.social_profiles, (r) => String(r.user_id), 'social_profiles.user_id');
  assertUnique(snapshot.social_profiles, (r) => String(r.username), 'social_profiles.username');
  assertUnique(snapshot.wallets, (r) => String(r.user_id), 'wallets.user_id');
  assertUnique(snapshot.bookings, (r) => String(r.booking_code), 'bookings.booking_code');
  assertUnique(snapshot.coupons, (r) => String(r.code), 'coupons.code');
  assertUnique(snapshot.services, (r) => String(r.slug), 'services.slug');
}

function readCheckpoint(filePath: string): EtlCheckpointState | null {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw) as EtlCheckpointState;
}

function writeCheckpointAtomic(filePath: string, state: EtlCheckpointState): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

async function runInTransaction(
  conn: Connection,
  fn: (session: ClientSession) => Promise<void>,
): Promise<void> {
  const session = await conn.startSession();
  try {
    await session.withTransaction(async () => {
      await fn(session);
    });
  } finally {
    await session.endSession();
  }
}

async function upsertBatch(
  conn: Connection,
  collectionName: string,
  docs: Record<string, any>[],
  keyField: string,
  session: ClientSession,
): Promise<number> {
  if (docs.length === 0) {
    return 0;
  }
  const col = conn.db!.collection(collectionName);
  const ops = docs.map((doc) => ({
    updateOne: {
      filter: { [keyField]: doc[keyField] },
      update: { $set: doc },
      upsert: true,
    },
  }));
  await col.bulkWrite(ops, { ordered: true, session });
  return docs.length;
}

export async function syncCountersInMongo(
  conn: Connection,
  session?: ClientSession,
): Promise<Record<string, { kind: 'int32' | 'bigint'; seq: number | string }>> {
  const db = conn.db!;
  const countersCol = db.collection('counters');
  const now = new Date();
  const result: Record<string, { kind: 'int32' | 'bigint'; seq: number | string }> = {};

  for (const entry of COUNTER_REGISTRY) {
    const col = db.collection(entry.key);
    const topDoc = await col
      .find({}, { projection: { id: 1 }, sort: { id: -1 }, limit: 1, session })
      .next();

    if (entry.kind === 'int32') {
      const maxVal = topDoc?.id != null ? Number(topDoc.id) : 0;
      const bsonSeq = new Int32(maxVal);
      await countersCol.updateOne(
        { _id: entry.key as any },
        {
          $max: { seq: bsonSeq },
          $set: { kind: 'int32', updatedAt: now },
        },
        { upsert: true, session },
      );
      const saved = await countersCol.findOne({ _id: entry.key as any }, { session });
      result[entry.key] = {
        kind: 'int32',
        seq: Number(saved?.seq ?? maxVal),
      };
    } else {
      const maxBig =
        topDoc?.id != null ? Long.fromString(String(topDoc.id)) : Long.fromNumber(0);
      await countersCol.updateOne(
        { _id: entry.key as any },
        {
          $max: { seq: maxBig },
          $set: { kind: 'bigint', updatedAt: now },
        },
        { upsert: true, session },
      );
      const saved = await countersCol.findOne({ _id: entry.key as any }, { session });
      result[entry.key] = {
        kind: 'bigint',
        seq: String(saved?.seq ?? maxBig.toString()),
      };
    }
  }

  return result;
}

export async function runFullEtl(options: RunEtlOptions = {}): Promise<RunEtlResult> {
  const mongoUri = resolveMongoUri(options.mongoUri);
  const dbName = assertSafeTargetMongoDb(mongoUri, options.allowCustomTargetDb);
  const pgCfg = resolvePgConfig(options.pgConfig);
  const checkpointPath = resolveCheckpointPath(dbName, options.checkpointPath);

  // Step 1: Extract isolated read-only PG snapshot
  const snapshot = await extractPgSnapshot(options.pgConfig);
  if (options.transformSnapshotHook) {
    options.transformSnapshotHook(snapshot);
  }
  detectPgStructuralViolations(snapshot);

  const pgCounts: Record<string, number> = {};
  const snapshotRecord = snapshot as unknown as Record<string, any[]>;
  for (const tbl of ALL_PG_BUSINESS_TABLES) {
    pgCounts[tbl] = snapshotRecord[tbl].length;
  }

  // Transform & fail-fast validate all PG records BEFORE modifying MongoDB
  const txBookingIds = new Set<string>(
    snapshot.wallet_transactions
      .filter((tx) => tx.booking_id != null)
      .map((tx) => String(tx.booking_id)),
  );
  const fallbackAvailTimestamp = new Date('2026-10-31T00:00:00.000Z');

  const usersDocs = snapshot.users.map(mapUserRow);
  const providerDocs = snapshot.provider_profiles.map(mapProviderProfileRow);
  const touristDocs = snapshot.tourist_profiles.map(mapTouristProfileRow);
  const locationDocs = snapshot.locations.map(mapLocationRow);
  const categoryDocs = snapshot.categories.map(mapCategoryRow);
  const holidayDocs = snapshot.system_holidays.map(mapSystemHolidayRow);
  const settingDocs = snapshot.system_settings.map(mapSystemSettingRow);
  const serviceDocs = buildServiceDocuments(snapshot);
  const roomTypeDocs = snapshot.hotel_room_types.map(mapHotelRoomTypeRow);
  const availabilityDocs = snapshot.service_availability.map((r) =>
    mapServiceAvailabilityRow(r, fallbackAvailTimestamp),
  );
  const upsellDocs = snapshot.service_upsells.map(mapServiceUpsellRow);
  const couponDocs = snapshot.coupons.map(mapCouponRow);
  const couponUserDocs = snapshot.coupon_user.map(mapCouponUserRow);
  const walletDocs = snapshot.wallets.map(mapWalletRow);
  const { validBookings, quarantinedBookings } = evaluateBookingsForEtl(
    snapshot.bookings,
    txBookingIds,
  );
  const walletTxDocs = snapshot.wallet_transactions.map(mapWalletTransactionRow);
  const withdrawalDocs = snapshot.withdrawal_requests.map(mapWithdrawalRequestRow);
  const reviewDocs = snapshot.reviews.map(mapReviewRow);
  const reportDocs = snapshot.reports.map(mapReportRow);
  const socialProfileDocs = snapshot.social_profiles.map(mapSocialProfileRow);
  const tagDocs = snapshot.tags.map(mapTagRow);
  const postDocs = buildPostDocuments(snapshot);
  const commentDocs = snapshot.comments.map(mapCommentRow);
  const likeDocs = snapshot.likes.map(mapLikeRow);
  const followDocs = snapshot.follows.map(mapFollowRow);
  const notificationDocs = snapshot.social_notifications.map(mapSocialNotificationRow);
  const conversationDocs = snapshot.conversations.map(mapConversationRow);
  const messageDocs = snapshot.messages.map(mapMessageRow);
  const behaviorDocs = snapshot.user_behaviors.map(mapUserBehaviorRow);
  const recommendationDocs = snapshot.user_recommendations.map(mapUserRecommendationRow);
  const automationDocs = snapshot.automation_logs.map(mapAutomationLogRow);

  const existingCheckpoint = options.resume ? readCheckpoint(checkpointPath) : null;
  const completedSet = new Set<EtlBatchName>(existingCheckpoint?.completedBatches ?? []);

  const state: EtlCheckpointState = existingCheckpoint ?? {
    dbName,
    pgDatabase: pgCfg.database,
    snapshotCapturedAt: new Date().toISOString(),
    completedBatches: [],
    pgCounts,
    writtenCounts: {},
    quarantinedCodes: quarantinedBookings.map((q) => String(q.booking_code)),
    lastError: null,
    updatedAt: new Date().toISOString(),
  };

  const executedBatches: EtlBatchName[] = [];
  const skippedBatches: EtlBatchName[] = [];
  let counterValues: Record<string, { kind: 'int32' | 'bigint'; seq: number | string }> = {};

  const conn = await mongoose.createConnection(mongoUri).asPromise();
  try {
    const batchExecutors: Record<EtlBatchName, () => Promise<void>> = {
      batch_00_setup: async () => {
        await ensureAllCollectionsAndIndexes(conn);
      },
      batch_01_users_profiles: async () => {
        await runInTransaction(conn, async (session) => {
          state.writtenCounts.users = await upsertBatch(conn, 'users', usersDocs, 'id', session);
          state.writtenCounts.provider_profiles = await upsertBatch(
            conn,
            'provider_profiles',
            providerDocs,
            'id',
            session,
          );
          state.writtenCounts.tourist_profiles = await upsertBatch(
            conn,
            'tourist_profiles',
            touristDocs,
            'id',
            session,
          );
        });
      },
      batch_02_catalog_config: async () => {
        await runInTransaction(conn, async (session) => {
          state.writtenCounts.locations = await upsertBatch(
            conn,
            'locations',
            locationDocs,
            'id',
            session,
          );
          state.writtenCounts.categories = await upsertBatch(
            conn,
            'categories',
            categoryDocs,
            'id',
            session,
          );
          state.writtenCounts.system_holidays = await upsertBatch(
            conn,
            'system_holidays',
            holidayDocs,
            'id',
            session,
          );
          state.writtenCounts.system_settings = await upsertBatch(
            conn,
            'system_settings',
            settingDocs,
            'key',
            session,
          );
        });
      },
      batch_03_services_inventory: async () => {
        await runInTransaction(conn, async (session) => {
          state.writtenCounts.services = await upsertBatch(
            conn,
            'services',
            serviceDocs,
            'id',
            session,
          );
          state.writtenCounts.hotel_room_types = await upsertBatch(
            conn,
            'hotel_room_types',
            roomTypeDocs,
            'id',
            session,
          );
          state.writtenCounts.service_availabilities = await upsertBatch(
            conn,
            'service_availabilities',
            availabilityDocs,
            'id',
            session,
          );
          state.writtenCounts.service_upsells = await upsertBatch(
            conn,
            'service_upsells',
            upsellDocs,
            'id',
            session,
          );
        });
      },
      batch_04_coupons: async () => {
        await runInTransaction(conn, async (session) => {
          state.writtenCounts.coupons = await upsertBatch(conn, 'coupons', couponDocs, 'id', session);
          state.writtenCounts.coupon_users = await upsertBatch(
            conn,
            'coupon_users',
            couponUserDocs,
            'id',
            session,
          );
        });
      },
      batch_05_wallets: async () => {
        await runInTransaction(conn, async (session) => {
          state.writtenCounts.wallets = await upsertBatch(conn, 'wallets', walletDocs, 'id', session);
        });
      },
      batch_06_bookings_quarantine: async () => {
        await runInTransaction(conn, async (session) => {
          state.writtenCounts.bookings = await upsertBatch(
            conn,
            'bookings',
            validBookings,
            'id',
            session,
          );
          state.writtenCounts.quarantined_bookings = await upsertBatch(
            conn,
            'quarantined_bookings',
            quarantinedBookings,
            'id',
            session,
          );
          // Ensure quarantined IDs never linger in active `bookings` collection across re-runs
          if (quarantinedBookings.length > 0) {
            await conn.db!.collection('bookings').deleteMany(
              { id: { $in: quarantinedBookings.map((q) => q.id) } },
              { session },
            );
          }
        });
      },
      batch_07_wallet_ledger: async () => {
        await runInTransaction(conn, async (session) => {
          state.writtenCounts.wallet_transactions = await upsertBatch(
            conn,
            'wallet_transactions',
            walletTxDocs,
            'id',
            session,
          );
          state.writtenCounts.withdrawal_requests = await upsertBatch(
            conn,
            'withdrawal_requests',
            withdrawalDocs,
            'id',
            session,
          );
        });
      },
      batch_08_reviews_reports: async () => {
        await runInTransaction(conn, async (session) => {
          state.writtenCounts.reviews = await upsertBatch(conn, 'reviews', reviewDocs, 'id', session);
          state.writtenCounts.reports = await upsertBatch(conn, 'reports', reportDocs, 'id', session);
        });
      },
      batch_09_social: async () => {
        await runInTransaction(conn, async (session) => {
          state.writtenCounts.social_profiles = await upsertBatch(
            conn,
            'social_profiles',
            socialProfileDocs,
            'id',
            session,
          );
          state.writtenCounts.tags = await upsertBatch(conn, 'tags', tagDocs, 'id', session);
          state.writtenCounts.posts = await upsertBatch(conn, 'posts', postDocs, 'id', session);
          state.writtenCounts.comments = await upsertBatch(
            conn,
            'comments',
            commentDocs,
            'id',
            session,
          );
          state.writtenCounts.likes = await upsertBatch(conn, 'likes', likeDocs, 'id', session);
          state.writtenCounts.follows = await upsertBatch(conn, 'follows', followDocs, 'id', session);
          state.writtenCounts.social_notifications = await upsertBatch(
            conn,
            'social_notifications',
            notificationDocs,
            'id',
            session,
          );
        });
      },
      batch_10_chat_reco_automation: async () => {
        await runInTransaction(conn, async (session) => {
          state.writtenCounts.conversations = await upsertBatch(
            conn,
            'conversations',
            conversationDocs,
            'id',
            session,
          );
          state.writtenCounts.messages = await upsertBatch(
            conn,
            'messages',
            messageDocs,
            'id',
            session,
          );
          state.writtenCounts.user_behaviors = await upsertBatch(
            conn,
            'user_behaviors',
            behaviorDocs,
            'id',
            session,
          );
          state.writtenCounts.user_recommendations = await upsertBatch(
            conn,
            'user_recommendations',
            recommendationDocs,
            'user_id',
            session,
          );
          state.writtenCounts.automation_logs = await upsertBatch(
            conn,
            'automation_logs',
            automationDocs,
            'id',
            session,
          );
        });
      },
      batch_11_sync_counters: async () => {
        await runInTransaction(conn, async (session) => {
          counterValues = await syncCountersInMongo(conn, session);
        });
      },
    };

    for (const batchName of ETL_BATCH_NAMES) {
      if (options.resume && completedSet.has(batchName)) {
        skippedBatches.push(batchName);
        continue;
      }

      if (options.failAtBatch === batchName) {
        state.lastError = `Simulated interruption at ${batchName}`;
        state.updatedAt = new Date().toISOString();
        writeCheckpointAtomic(checkpointPath, state);
        throw new Error(`Simulated ETL interruption before committing ${batchName}`);
      }

      await batchExecutors[batchName]();
      completedSet.add(batchName);
      state.completedBatches = Array.from(completedSet);
      state.lastError = null;
      state.updatedAt = new Date().toISOString();
      writeCheckpointAtomic(checkpointPath, state);
      executedBatches.push(batchName);
    }

    if (Object.keys(counterValues).length === 0) {
      counterValues = await syncCountersInMongo(conn);
    }

    const colInfos = await conn.db!.listCollections({}, { nameOnly: true }).toArray();
    return {
      dbName,
      checkpointPath,
      resumed: Boolean(options.resume),
      executedBatches,
      skippedBatches,
      pgCounts,
      writtenCounts: state.writtenCounts,
      quarantinedCodes: state.quarantinedCodes,
      counterValues,
      collectionsCount: colInfos.length,
    };
  } finally {
    await conn.close().catch(() => undefined);
  }
}

export async function runSyncCountersOnly(mongoUri?: string): Promise<Record<string, any>> {
  const uri = resolveMongoUri(mongoUri);
  assertSafeTargetMongoDb(uri, false);
  const conn = await mongoose.createConnection(uri).asPromise();
  try {
    let summary: Record<string, any> = {};
    await runInTransaction(conn, async (session) => {
      summary = await syncCountersInMongo(conn, session);
    });
    return summary;
  } finally {
    await conn.close().catch(() => undefined);
  }
}
