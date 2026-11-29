import * as fs from 'fs';
import Redis from 'ioredis';
import mongoose from 'mongoose';
import { Client } from 'pg';
import * as pgModule from 'pg';
import {
  ALL_PG_BUSINESS_TABLES,
  EXCLUDED_PG_INFRA_TABLES,
  HISTORICAL_WALLET_POLICY,
  PgConnectionConfig,
  assertSafeTargetMongoDb,
  resolveBackupPaths,
  resolveMongoUri,
  resolvePgConfig,
  resolveRedisConfig,
} from './etl-config';
import {
  EtlAbortError,
  configurePgTypeParsers,
  evaluateBookingsForEtl,
  validateMoneyIntegerVnd,
} from './etl-transform';
import { APPROVED_QUARANTINE_CODES } from '../modules/booking/quarantine.constants';

export interface PreflightCheckItem {
  id: number;
  name: string;
  passed: boolean;
  detail: string;
}

export interface PreflightReport {
  ok: boolean;
  pgDatabase: string;
  mongoDatabase: string;
  pgTotalTables: number;
  pgBusinessTables: number;
  pgInfraTables: number;
  pgRowCounts: Record<string, number>;
  checks: PreflightCheckItem[];
}

export interface PreflightOptions {
  pgConfig?: Partial<PgConnectionConfig>;
  mongoUri?: string;
  requireMongoBackup?: boolean;
  allowCustomTargetDb?: boolean;
}

export async function runPreflightChecks(options: PreflightOptions = {}): Promise<PreflightReport> {
  configurePgTypeParsers(pgModule);
  const pgCfg = resolvePgConfig(options.pgConfig);
  const mongoUri = resolveMongoUri(options.mongoUri);
  const targetDbName = assertSafeTargetMongoDb(mongoUri, options.allowCustomTargetDb);
  const redisCfg = resolveRedisConfig();
  const backups = resolveBackupPaths();

  const checks: PreflightCheckItem[] = [];
  const pgRowCounts: Record<string, number> = {};
  let pgTotalTables = 0;
  let pgBusinessTables = 0;
  let pgInfraTables = 0;

  const pgClient = new Client({
    host: pgCfg.host,
    port: pgCfg.port,
    database: pgCfg.database,
    user: pgCfg.user,
    password: pgCfg.password,
  });

  try {
    await pgClient.connect();
    await pgClient.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');

    // Check 1: PG Connectivity & Read-Only Repeatable Read Snapshot
    const txRes = await pgClient.query<{ ro: string; iso: string }>(
      "SELECT current_setting('transaction_read_only') AS ro, current_setting('transaction_isolation') AS iso",
    );
    const roOk =
      txRes.rows[0]?.ro === 'on' && txRes.rows[0]?.iso === 'repeatable read';
    checks.push({
      id: 1,
      name: 'PG Snapshot Isolation Read-Only',
      passed: roOk,
      detail: `transaction_read_only=${txRes.rows[0]?.ro}, isolation=${txRes.rows[0]?.iso}`,
    });

    // Check 2: 48 PG tables taxonomy check (39 business + 9 excluded infra)
    const tblRes = await pgClient.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
    );
    const allTables = tblRes.rows.map((r) => r.table_name);
    pgTotalTables = allTables.length;
    const infraFound = allTables.filter((t) =>
      (EXCLUDED_PG_INFRA_TABLES as readonly string[]).includes(t),
    );
    const businessFound = allTables.filter(
      (t) => !(EXCLUDED_PG_INFRA_TABLES as readonly string[]).includes(t),
    );
    pgInfraTables = infraFound.length;
    pgBusinessTables = businessFound.length;
    const expectedBizSet = new Set<string>(ALL_PG_BUSINESS_TABLES);
    const unexpectedBiz = businessFound.filter((t) => !expectedBizSet.has(t));
    const missingBiz = ALL_PG_BUSINESS_TABLES.filter((t) => !businessFound.includes(t));
    checks.push({
      id: 2,
      name: 'PG Table Taxonomy (39 Business + 9 Infra)',
      passed: unexpectedBiz.length === 0 && missingBiz.length === 0,
      detail: `total=${pgTotalTables}, business=${pgBusinessTables}, infra=${pgInfraTables}, unexpected=[${unexpectedBiz.join(',')}], missing=[${missingBiz.join(',')}]`,
    });

    // Check 3: Exact read-only PG business row counts
    for (const table of ALL_PG_BUSINESS_TABLES) {
      const cntRes = await pgClient.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM "${table}"`);
      pgRowCounts[table] = Number(cntRes.rows[0]?.cnt ?? 0);
    }
    const totalRows = Object.values(pgRowCounts).reduce((a, b) => a + b, 0);
    checks.push({
      id: 3,
      name: 'PG Business Row Counts Extracted',
      passed: totalRows > 0,
      detail: `totalBusinessRows=${totalRows}, bookings=${pgRowCounts.bookings}, wallets=${pgRowCounts.wallets}, service_availability=${pgRowCounts.service_availability}`,
    });

    // Check 4: PG uniqueness on single-tenant user-bound tables & natural unique keys
    const dupChecks = await pgClient.query<{ k: string; cnt: string }>(`
      SELECT 'provider_profiles.user_id' AS k, COUNT(*)::text AS cnt FROM (SELECT user_id FROM provider_profiles GROUP BY user_id HAVING COUNT(*) > 1) a
      UNION ALL SELECT 'social_profiles.user_id', COUNT(*)::text FROM (SELECT user_id FROM social_profiles GROUP BY user_id HAVING COUNT(*) > 1) b
      UNION ALL SELECT 'wallets.user_id', COUNT(*)::text FROM (SELECT user_id FROM wallets GROUP BY user_id HAVING COUNT(*) > 1) c
      UNION ALL SELECT 'users.email', COUNT(*)::text FROM (SELECT email FROM users GROUP BY email HAVING COUNT(*) > 1) d
      UNION ALL SELECT 'users.firebase_uid', COUNT(*)::text FROM (SELECT firebase_uid FROM users WHERE firebase_uid IS NOT NULL AND firebase_uid <> '' GROUP BY firebase_uid HAVING COUNT(*) > 1) e
      UNION ALL SELECT 'bookings.booking_code', COUNT(*)::text FROM (SELECT booking_code FROM bookings GROUP BY booking_code HAVING COUNT(*) > 1) f
      UNION ALL SELECT 'coupons.code', COUNT(*)::text FROM (SELECT code FROM coupons GROUP BY code HAVING COUNT(*) > 1) g
      UNION ALL SELECT 'services.slug', COUNT(*)::text FROM (SELECT slug FROM services GROUP BY slug HAVING COUNT(*) > 1) h
    `);
    const dupViolations = dupChecks.rows
      .filter((r) => Number(r.cnt) > 0)
      .map((r) => `${r.k}:${r.cnt}`);
    checks.push({
      id: 4,
      name: 'PG Uniqueness Pre-Check (1-to-1 & Natural Keys)',
      passed: dupViolations.length === 0,
      detail: dupViolations.length === 0 ? '0 duplicates across all checked unique keys' : dupViolations.join('; '),
    });

    // Check 5: Gate B1 - 4 Historical Wallets exact 50,000,000 VND check
    const walletRows = await pgClient.query(
      `SELECT w.id, w.user_id, w.balance, w.escrow_balance, w.locked_balance, w.currency, u.email
       FROM wallets w LEFT JOIN users u ON u.id = w.user_id ORDER BY u.email`,
    );
    let gateB1Ok = walletRows.rows.length === HISTORICAL_WALLET_POLICY.expectedCount;
    for (const w of walletRows.rows) {
      const bal = validateMoneyIntegerVnd(w.balance, 'balance', `wallets:${w.id}`);
      const esc = validateMoneyIntegerVnd(w.escrow_balance, 'escrow_balance', `wallets:${w.id}`);
      const lck = validateMoneyIntegerVnd(w.locked_balance, 'locked_balance', `wallets:${w.id}`);
      if (
        bal !== HISTORICAL_WALLET_POLICY.expectedInitialBalanceVnd ||
        esc !== 0 ||
        lck !== 0 ||
        String(w.currency) !== HISTORICAL_WALLET_POLICY.currency ||
        !w.email
      ) {
        gateB1Ok = false;
      }
    }
    const hasGeminiWallet = walletRows.rows.some(
      (w) => String(w.user_id) === HISTORICAL_WALLET_POLICY.geminiBotUserId,
    );
    gateB1Ok = gateB1Ok && hasGeminiWallet;
    checks.push({
      id: 5,
      name: 'Gate B1 Historical Wallets (4 x 50M VND + gemini-bot)',
      passed: gateB1Ok,
      detail: `walletCount=${walletRows.rows.length}, geminiBotWallet=${hasGeminiWallet}, emails=[${walletRows.rows.map((r) => `${r.email}:${Number(r.balance)}`).join(', ')}]`,
    });

    // Check 6: Gate C1/C2 Bookings Validation & Quarantine Audit
    const bookingRes = await pgClient.query('SELECT * FROM bookings ORDER BY created_at ASC');
    const walletTxBookingsRes = await pgClient.query<{ booking_id: string }>(
      'SELECT DISTINCT booking_id FROM wallet_transactions WHERE booking_id IS NOT NULL',
    );
    const txBookingSet = new Set(walletTxBookingsRes.rows.map((r) => String(r.booking_id)));
    let evaluatedOk = true;
    let validCount = 0;
    let quarantineCount = 0;
    let quarantinedCodes: string[] = [];
    let quarantineErr = '';
    try {
      const evaluated = evaluateBookingsForEtl(bookingRes.rows, txBookingSet);
      validCount = evaluated.validBookings.length;
      quarantineCount = evaluated.quarantinedBookings.length;
      quarantinedCodes = evaluated.quarantinedBookings.map((q) => String(q.booking_code));
      const missingApproved = APPROVED_QUARANTINE_CODES.filter((c) => !quarantinedCodes.includes(c));
      if (missingApproved.length > 0) {
        evaluatedOk = false;
        quarantineErr = `Missing expected quarantine codes: ${missingApproved.join(',')}`;
      }
    } catch (err) {
      evaluatedOk = false;
      quarantineErr = err instanceof Error ? err.message : String(err);
    }
    checks.push({
      id: 6,
      name: 'Gate C1/C2 Bookings Validation & Quarantine Routing',
      passed: evaluatedOk,
      detail: evaluatedOk
        ? `validBookings=${validCount}, quarantined=${quarantineCount} [${quarantinedCodes.join(', ')}]`
        : quarantineErr,
    });

    // Check 7: PG Money Integer VND Integrity across services/rooms/availabilities/coupons/transactions/withdrawals
    let moneyOk = true;
    let moneyDetail = 'All checked monetary columns contain valid non-fractional VND integers';
    try {
      const svcRows = await pgClient.query('SELECT id, base_price FROM services');
      for (const r of svcRows.rows) {
        validateMoneyIntegerVnd(r.base_price, 'base_price', `services:${r.id}`);
      }
      const roomRows = await pgClient.query('SELECT id, base_price FROM hotel_room_types');
      for (const r of roomRows.rows) {
        validateMoneyIntegerVnd(r.base_price, 'base_price', `hotel_room_types:${r.id}`);
      }
      const availRows = await pgClient.query(
        'SELECT id, price_override FROM service_availability WHERE price_override IS NOT NULL',
      );
      for (const r of availRows.rows) {
        validateMoneyIntegerVnd(r.price_override, 'price_override', `service_availability:${r.id}`);
      }
      const couponRows = await pgClient.query(
        'SELECT id, type, discount_value, min_order_amount, max_discount FROM coupons',
      );
      for (const c of couponRows.rows) {
        if (String(c.type) === 'fixed') {
          validateMoneyIntegerVnd(c.discount_value, 'discount_value', `coupons:${c.id}`);
        }
        validateMoneyIntegerVnd(c.min_order_amount ?? 0, 'min_order_amount', `coupons:${c.id}`);
        validateMoneyIntegerVnd(c.max_discount, 'max_discount', `coupons:${c.id}`, { allowNull: true });
      }
      const wtxRows = await pgClient.query(
        'SELECT id, amount, balance_before, balance_after FROM wallet_transactions',
      );
      for (const r of wtxRows.rows) {
        validateMoneyIntegerVnd(r.amount, 'amount', `wallet_transactions:${r.id}`, { allowNegative: true });
        validateMoneyIntegerVnd(r.balance_before, 'balance_before', `wallet_transactions:${r.id}`);
        validateMoneyIntegerVnd(r.balance_after, 'balance_after', `wallet_transactions:${r.id}`);
      }
      const wdRows = await pgClient.query('SELECT id, amount FROM withdrawal_requests');
      for (const r of wdRows.rows) {
        validateMoneyIntegerVnd(r.amount, 'amount', `withdrawal_requests:${r.id}`);
      }
    } catch (err) {
      moneyOk = false;
      moneyDetail = err instanceof Error ? err.message : String(err);
    }
    checks.push({
      id: 7,
      name: 'PG Monetary Integer VND Pre-Scan',
      passed: moneyOk,
      detail: moneyDetail,
    });

    // Check 8: Embedded counts & non-orphan FK pre-scan on PG
    const fkCheckRes = await pgClient.query<{ k: string; cnt: string }>(`
      SELECT 'services.provider_id->provider_profiles' AS k, COUNT(*)::text AS cnt FROM services s LEFT JOIN provider_profiles pp ON pp.id = s.provider_id WHERE pp.id IS NULL
      UNION ALL SELECT 'services.category_id', COUNT(*)::text FROM services s LEFT JOIN categories c ON c.id = s.category_id WHERE s.category_id IS NOT NULL AND c.id IS NULL
      UNION ALL SELECT 'services.location_id', COUNT(*)::text FROM services s LEFT JOIN locations l ON l.id = s.location_id WHERE s.location_id IS NOT NULL AND l.id IS NULL
      UNION ALL SELECT 'bookings.provider_id->provider_profiles', COUNT(*)::text FROM bookings b LEFT JOIN provider_profiles pp ON pp.id = b.provider_id WHERE pp.id IS NULL
      UNION ALL SELECT 'bookings.user_id', COUNT(*)::text FROM bookings b LEFT JOIN users u ON u.id = b.user_id WHERE u.id IS NULL
      UNION ALL SELECT 'bookings.service_id', COUNT(*)::text FROM bookings b LEFT JOIN services s ON s.id = b.service_id WHERE s.id IS NULL
      UNION ALL SELECT 'wallets.user_id', COUNT(*)::text FROM wallets w LEFT JOIN users u ON u.id = w.user_id WHERE u.id IS NULL
      UNION ALL SELECT 'coupon_user.coupon_id', COUNT(*)::text FROM coupon_user cu LEFT JOIN coupons c ON c.id = cu.coupon_id WHERE c.id IS NULL
      UNION ALL SELECT 'posts.user_id', COUNT(*)::text FROM posts p LEFT JOIN users u ON u.id = p.user_id WHERE u.id IS NULL
      UNION ALL SELECT 'messages.conversation_id', COUNT(*)::text FROM messages m LEFT JOIN conversations c ON c.id = m.conversation_id WHERE c.id IS NULL
    `);
    const fkOrphans = fkCheckRes.rows
      .filter((r) => Number(r.cnt) > 0)
      .map((r) => `${r.k}:${r.cnt}`);
    checks.push({
      id: 8,
      name: 'PG Core Foreign Key Referential Integrity',
      passed: fkOrphans.length === 0,
      detail: fkOrphans.length === 0 ? '0 orphan rows detected' : fkOrphans.join('; '),
    });

    await pgClient.query('COMMIT');
  } catch (err) {
    try {
      await pgClient.query('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    if (err instanceof EtlAbortError) {
      throw err;
    }
    checks.push({
      id: 1,
      name: 'PG Connectivity & Preflight Queries',
      passed: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  } finally {
    await pgClient.end().catch(() => undefined);
  }

  // Check 9 & 10: MongoDB Replica Set PRIMARY & Target Database Safety
  let mongoConn: mongoose.Connection | null = null;
  try {
    mongoConn = await mongoose.createConnection(mongoUri).asPromise();
    const adminDb = mongoConn.db!.admin();
    const hello = await adminDb.command({ hello: 1 });
    const isRsPrimary = Boolean(hello.setName && (hello.isWritablePrimary || hello.ismaster));
    checks.push({
      id: 9,
      name: 'MongoDB Replica Set PRIMARY Ready',
      passed: isRsPrimary,
      detail: `setName=${hello.setName ?? 'none'}, isWritablePrimary=${hello.isWritablePrimary ?? hello.ismaster}`,
    });

    const existingCols = await mongoConn.db!.listCollections({}, { nameOnly: true }).toArray();
    checks.push({
      id: 10,
      name: 'Target MongoDB Database Isolation Check',
      passed: Boolean(targetDbName),
      detail: `targetDb=${targetDbName}, existingCollections=${existingCols.length}`,
    });
  } catch (err) {
    checks.push({
      id: 9,
      name: 'MongoDB Replica Set Connection',
      passed: false,
      detail: err instanceof Error ? err.message : String(err),
    });
    checks.push({
      id: 10,
      name: 'Target MongoDB Database Isolation Check',
      passed: false,
      detail: 'Skipped due to Mongo connection failure',
    });
  } finally {
    if (mongoConn) {
      await mongoConn.close().catch(() => undefined);
    }
  }

  // Check 11: Redis PING
  const redis = new Redis({
    host: redisCfg.host,
    port: redisCfg.port,
    password: redisCfg.password,
    lazyConnect: true,
    maxRetriesPerRequest: 1,
  });
  try {
    await redis.connect();
    const pong = await redis.ping();
    checks.push({
      id: 11,
      name: 'Redis Health PING',
      passed: pong === 'PONG',
      detail: `PING -> ${pong}`,
    });
  } catch (err) {
    checks.push({
      id: 11,
      name: 'Redis Health PING',
      passed: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  } finally {
    await redis.quit().catch(() => redis.disconnect());
  }

  // Check 12: PostgreSQL Dump Backup File Verified
  const pgDumpExists = fs.existsSync(backups.pgDumpPath);
  const pgDumpSize = pgDumpExists ? fs.statSync(backups.pgDumpPath).size : 0;
  checks.push({
    id: 12,
    name: 'PostgreSQL Pre-Migration Dump File Exists',
    passed: pgDumpExists && pgDumpSize > 0,
    detail: `path=${backups.pgDumpPath}, sizeBytes=${pgDumpSize}`,
  });

  // Check 13: MongoDB Pre-ETL Backup Archive (informational unless requireMongoBackup=true)
  const mongoArchiveExists = fs.existsSync(backups.mongoPreEtlArchivePath);
  const mongoArchiveSize = mongoArchiveExists ? fs.statSync(backups.mongoPreEtlArchivePath).size : 0;
  checks.push({
    id: 13,
    name: 'MongoDB Pre-Phase6 Backup Archive',
    passed: options.requireMongoBackup ? mongoArchiveExists && mongoArchiveSize > 0 : true,
    detail: mongoArchiveExists
      ? `path=${backups.mongoPreEtlArchivePath}, sizeBytes=${mongoArchiveSize}`
      : `Not created yet (optional before snapshot step; expected at ${backups.mongoPreEtlArchivePath})`,
  });

  // Check 14: Environment Parity Guard (no external SMTP/Gemini/SePay during ETL)
  const mailEnabled = process.env.MAIL_ENABLED === 'true';
  const geminiEnabled = process.env.GEMINI_ENABLED === 'true';
  checks.push({
    id: 14,
    name: 'Side-Effect Safety (No Real Mail / Gemini during ETL)',
    passed: !mailEnabled && !geminiEnabled,
    detail: `MAIL_ENABLED=${process.env.MAIL_ENABLED ?? 'false'}, GEMINI_ENABLED=${process.env.GEMINI_ENABLED ?? 'false'}`,
  });

  checks.sort((a, b) => a.id - b.id);
  const ok = checks.every((c) => c.passed);

  return {
    ok,
    pgDatabase: pgCfg.database,
    mongoDatabase: targetDbName,
    pgTotalTables,
    pgBusinessTables,
    pgInfraTables,
    pgRowCounts,
    checks,
  };
}
