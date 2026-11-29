import * as fs from 'fs';
import * as path from 'path';

export interface PgConnectionConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

export interface RedisConnectionConfig {
  host: string;
  port: number;
  password?: string;
}

export const EXPECTED_MONGO_COLLECTION_COUNT = 34;

export const EXCLUDED_PG_INFRA_TABLES = [
  'cache',
  'cache_locks',
  'failed_jobs',
  'job_batches',
  'jobs',
  'migrations',
  'password_reset_tokens',
  'personal_access_tokens',
  'sessions',
] as const;

export const PG_EMBEDDED_TABLES = [
  'tour_details',
  'hotel_details',
  'homestay_details',
  'vehicle_details',
  'service_media',
  'service_schedules',
  'post_media',
  'post_tags',
] as const;

export const PG_STANDALONE_TO_MONGO_COLLECTION = {
  users: 'users',
  provider_profiles: 'provider_profiles',
  tourist_profiles: 'tourist_profiles',
  locations: 'locations',
  categories: 'categories',
  system_holidays: 'system_holidays',
  system_settings: 'system_settings',
  services: 'services',
  hotel_room_types: 'hotel_room_types',
  service_availability: 'service_availabilities',
  service_upsells: 'service_upsells',
  coupons: 'coupons',
  coupon_user: 'coupon_users',
  wallets: 'wallets',
  wallet_transactions: 'wallet_transactions',
  withdrawal_requests: 'withdrawal_requests',
  bookings: 'bookings',
  reviews: 'reviews',
  reports: 'reports',
  posts: 'posts',
  comments: 'comments',
  likes: 'likes',
  follows: 'follows',
  tags: 'tags',
  social_profiles: 'social_profiles',
  social_notifications: 'social_notifications',
  conversations: 'conversations',
  messages: 'messages',
  user_behaviors: 'user_behaviors',
  user_recommendations: 'user_recommendations',
  automation_logs: 'automation_logs',
} as const;

export const ALL_PG_BUSINESS_TABLES = [
  ...Object.keys(PG_STANDALONE_TO_MONGO_COLLECTION),
  ...PG_EMBEDDED_TABLES,
] as const;

export const ALL_MONGO_COLLECTIONS = [
  ...Object.values(PG_STANDALONE_TO_MONGO_COLLECTION),
  'quarantined_bookings',
  'counters',
  'outbox_events',
] as const;

export const HISTORICAL_WALLET_POLICY = {
  expectedCount: 4,
  expectedInitialBalanceVnd: 50_000_000,
  currency: 'VND',
  geminiBotUserId: '00000000-0000-0000-0000-000000000000',
} as const;

export const ETL_BATCH_NAMES = [
  'batch_00_setup',
  'batch_01_users_profiles',
  'batch_02_catalog_config',
  'batch_03_services_inventory',
  'batch_04_coupons',
  'batch_05_wallets',
  'batch_06_bookings_quarantine',
  'batch_07_wallet_ledger',
  'batch_08_reviews_reports',
  'batch_09_social',
  'batch_10_chat_reco_automation',
  'batch_11_sync_counters',
] as const;

export type EtlBatchName = (typeof ETL_BATCH_NAMES)[number];

let envBootstrapped = false;

/**
 * Loads `backend_nest/.env` defaults once into `process.env` without overriding
 * caller-provided environment variables.
 */
export function loadNestEnvDefaults(): void {
  if (envBootstrapped) {
    return;
  }
  envBootstrapped = true;

  const envPath = path.resolve(__dirname, '../../.env');
  if (!fs.existsSync(envPath)) {
    return;
  }

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    const rawVal = line.slice(eqIndex + 1).trim();
    const cleaned =
      (rawVal.startsWith('"') && rawVal.endsWith('"')) ||
      (rawVal.startsWith("'") && rawVal.endsWith("'"))
        ? rawVal.slice(1, -1)
        : rawVal;

    if (process.env[key] === undefined) {
      process.env[key] = cleaned;
    }
  }
}

export function resolvePgConfig(overrides?: Partial<PgConnectionConfig>): PgConnectionConfig {
  loadNestEnvDefaults();
  return {
    host: overrides?.host ?? process.env.PG_HOST ?? '127.0.0.1',
    port: overrides?.port ?? Number(process.env.PG_PORT ?? 5432),
    database: overrides?.database ?? process.env.PG_DATABASE ?? 'social_travel_booking',
    user: overrides?.user ?? process.env.PG_USER ?? 'postgres',
    password: overrides?.password ?? process.env.PG_PASSWORD ?? 'your_db_password',
  };
}

export function resolveRedisConfig(): RedisConnectionConfig {
  loadNestEnvDefaults();
  return {
    host: process.env.REDIS_HOST ?? '127.0.0.1',
    port: Number(process.env.REDIS_PORT ?? 6379),
    password: process.env.REDIS_PASSWORD || undefined,
  };
}

export function resolveMongoUri(explicitUri?: string): string {
  loadNestEnvDefaults();
  return (
    explicitUri ||
    process.env.ETL_MONGODB_URI ||
    process.env.MONGODB_URI ||
    'mongodb://127.0.0.1:27017/social_travel_booking_nest?directConnection=true'
  );
}

export function extractMongoDbName(mongoUri: string): string {
  const withoutQuery = mongoUri.split('?')[0];
  const lastSlash = withoutQuery.lastIndexOf('/');
  const dbName = lastSlash >= 0 ? withoutQuery.slice(lastSlash + 1).trim() : '';
  return dbName || 'social_travel_booking_nest';
}

export function assertSafeTargetMongoDb(mongoUri: string, allowCustomTarget = false): string {
  const dbName = extractMongoDbName(mongoUri);
  if (['admin', 'local', 'config'].includes(dbName)) {
    throw new Error(`Unsafe MongoDB target database '${dbName}' is strictly prohibited.`);
  }
  const isOfficial = dbName === 'social_travel_booking_nest';
  const isIsolatedTestDb = dbName.startsWith('stb_phase6_etl_') || dbName.startsWith('stb_test_');
  if (!isOfficial && !isIsolatedTestDb && !allowCustomTarget) {
    throw new Error(
      `Refusing to target non-designated database '${dbName}'. Pass allowCustomTarget only when explicitly intended.`,
    );
  }
  return dbName;
}

export function resolveCheckpointPath(dbName: string, customPath?: string): string {
  if (customPath) {
    return path.resolve(customPath);
  }
  const safeDb = dbName.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.resolve(__dirname, `../../storage/etl-checkpoint-${safeDb}.json`);
}

export function resolveBackupPaths(): { pgDumpPath: string; mongoPreEtlArchivePath: string } {
  const projectRoot = path.resolve(__dirname, '../../../');
  return {
    pgDumpPath: path.join(projectRoot, 'backups', 'social_travel_booking_pre_migration.dump'),
    mongoPreEtlArchivePath: path.join(projectRoot, 'backups', 'stb_mongo_pre_phase6.archive.gz'),
  };
}
