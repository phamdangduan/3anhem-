import * as fs from 'fs';
import * as path from 'path';

export type NodeEnvMode = 'development' | 'test' | 'production';
export type InternalAuthMode = 'audit' | 'enforce';

export interface ValidatedEnvConfig {
  NODE_ENV: NodeEnvMode;
  PORT: number;
  MONGODB_URI: string;
  REDIS_HOST: string;
  REDIS_PORT: number;
  REDIS_PASSWORD: string;
  FIREBASE_CREDENTIALS_PATH: string;
  FIREBASE_PROJECT_ID: string;
  ALLOW_INSECURE_DEV_JWT: boolean;
  ALLOW_SANDBOX_WALLET_SEED: boolean;
  INTERNAL_AUTH_MODE: InternalAuthMode;
  INTERNAL_API_SECRET: string;
  INTERNAL_API_SECRET_PREVIOUS: string;
  BROADCAST_APP_ID: string;
  BROADCAST_APP_KEY: string;
  BROADCAST_APP_SECRET: string;
  BROADCAST_HOST: string;
  BROADCAST_PORT: number;
  BROADCAST_SCHEME: string;
  OUTBOX_RELAY_ENABLED: boolean;
  OUTBOX_POLL_INTERVAL_MS: number;
  OUTBOX_MAX_ATTEMPTS: number;
  UPLOAD_ROOT: string;
  LEGACY_IMAGES_ROOT: string;
  LEGACY_STORAGE_ROOT: string;
  APP_URL: string;
  FRONTEND_URL: string;
  SEPAY_ACCOUNT_NUMBER: string;
  SEPAY_BANK_CODE: string;
  SEPAY_ACCOUNT_NAME: string;
  SEPAY_WEBHOOK_TOKEN: string;
  GEMINI_ENABLED: boolean;
  GEMINI_API_KEY: string;
  GEMINI_MODEL: string;
  MAIL_ENABLED: boolean;
  MAIL_HOST: string;
  MAIL_PORT: number;
  MAIL_USERNAME: string;
  MAIL_PASSWORD: string;
  MAIL_FROM_ADDRESS: string;
  MAIL_FROM_NAME: string;
  MAIL_SECURE: boolean;
}

function parseBooleanFlag(value: unknown, defaultValue: boolean): boolean {
  if (value === undefined || value === null || value === '') {
    return defaultValue;
  }
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  throw new Error(`Invalid boolean env value: "${String(value)}"`);
}

function parseIntInRange(value: unknown, fallback: number, name: string, min: number, max: number): number {
  const num = value === undefined || value === '' ? fallback : Number(value);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new Error(`Invalid integer env ${name}: "${String(value)}" (expected ${min}..${max})`);
  }
  return num;
}

function normalizeNullableEnvString(value: unknown): string {
  if (value === undefined || value === null) return '';
  const trimmed = String(value).trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return '';
  return trimmed;
}

function parseOptionalHttpUrl(value: unknown, name: string): string {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid URL env ${name}: "${trimmed}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid URL protocol for env ${name}: "${trimmed}" (expected http or https)`);
  }
  return trimmed.replace(/\/+$/, '');
}

export function resolveAndValidateFirebaseCredentialsFile(
  rawPath: string,
  baseDir: string = process.cwd(),
): { resolvedPath: string; serviceAccount: Record<string, any> } {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new Error('FIREBASE_CREDENTIALS_PATH is required in strict mode.');
  }

  const resolvedPath = path.isAbsolute(trimmed) ? trimmed : path.resolve(baseDir, trimmed);
  if (!fs.existsSync(resolvedPath) || !fs.statSync(resolvedPath).isFile()) {
    throw new Error(`Firebase credentials file does not exist at path: ${resolvedPath}`);
  }

  let parsed: unknown;
  try {
    const content = fs.readFileSync(resolvedPath, 'utf8');
    parsed = JSON.parse(content);
  } catch (err) {
    throw new Error(
      `Failed to parse Firebase credentials JSON at ${resolvedPath}: ${(err as Error).message}`,
    );
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error(`Firebase credentials JSON at ${resolvedPath} must be an object.`);
  }

  const record = parsed as Record<string, unknown>;
  const requiredFields = ['project_id', 'client_email', 'private_key'];
  for (const field of requiredFields) {
    if (typeof record[field] !== 'string' || record[field].trim().length === 0) {
      throw new Error(`Firebase credentials JSON at ${resolvedPath} missing valid "${field}".`);
    }
  }

  if (!String(record.private_key).includes('BEGIN PRIVATE KEY')) {
    throw new Error(`Firebase credentials JSON at ${resolvedPath} has invalid PEM private_key.`);
  }

  return { resolvedPath, serviceAccount: record as Record<string, any> };
}

export function validateEnv(
  rawEnv: Record<string, unknown>,
  baseDir: string = process.cwd(),
): ValidatedEnvConfig {
  const rawNodeEnv = String(rawEnv.NODE_ENV ?? 'development').trim();
  if (!['development', 'test', 'production'].includes(rawNodeEnv)) {
    throw new Error(`Invalid NODE_ENV="${rawNodeEnv}". Allowed: development, test, production.`);
  }
  const NODE_ENV = rawNodeEnv as NodeEnvMode;

  const PORT = parseIntInRange(rawEnv.PORT, 8001, 'PORT', 1, 65535);
  const MONGODB_URI = String(rawEnv.MONGODB_URI ?? '').trim();
  if (!MONGODB_URI) {
    throw new Error('MONGODB_URI is required.');
  }

  const REDIS_HOST = String(rawEnv.REDIS_HOST ?? '127.0.0.1').trim();
  if (!REDIS_HOST) {
    throw new Error('REDIS_HOST is required.');
  }
  const REDIS_PORT = parseIntInRange(rawEnv.REDIS_PORT, 6379, 'REDIS_PORT', 1, 65535);
  const REDIS_PASSWORD = String(rawEnv.REDIS_PASSWORD ?? '').trim();

  const ALLOW_INSECURE_DEV_JWT = parseBooleanFlag(rawEnv.ALLOW_INSECURE_DEV_JWT, false);
  const ALLOW_SANDBOX_WALLET_SEED = parseBooleanFlag(rawEnv.ALLOW_SANDBOX_WALLET_SEED, false);

  const rawInternalMode = String(rawEnv.INTERNAL_AUTH_MODE ?? 'audit').trim();
  if (!['audit', 'enforce'].includes(rawInternalMode)) {
    throw new Error(`Invalid INTERNAL_AUTH_MODE="${rawInternalMode}". Allowed: audit, enforce.`);
  }
  const INTERNAL_AUTH_MODE = rawInternalMode as InternalAuthMode;
  const INTERNAL_API_SECRET = String(rawEnv.INTERNAL_API_SECRET ?? '').trim();
  const INTERNAL_API_SECRET_PREVIOUS = String(rawEnv.INTERNAL_API_SECRET_PREVIOUS ?? '').trim();

  if (INTERNAL_AUTH_MODE === 'enforce' && !INTERNAL_API_SECRET) {
    throw new Error('INTERNAL_API_SECRET is required when INTERNAL_AUTH_MODE=enforce.');
  }

  const FIREBASE_CREDENTIALS_PATH = String(rawEnv.FIREBASE_CREDENTIALS_PATH ?? '').trim();
  const FIREBASE_PROJECT_ID = String(rawEnv.FIREBASE_PROJECT_ID ?? '').trim();

  // Gemini AI configuration:
  // Laravel config/services.php defaults GEMINI_MODEL to 'gemini-flash-latest',
  // while GeminiService.php uses 'gemini-2.0-flash' if config entry is absent.
  const GEMINI_ENABLED = parseBooleanFlag(rawEnv.GEMINI_ENABLED, false);
  const GEMINI_API_KEY = String(rawEnv.GEMINI_API_KEY ?? '').trim();
  const rawGeminiModel = String(rawEnv.GEMINI_MODEL ?? '').trim();
  if (rawGeminiModel && /\s/.test(rawGeminiModel)) {
    throw new Error(`Invalid GEMINI_MODEL: "${rawGeminiModel}" must not contain whitespace.`);
  }
  const GEMINI_MODEL = rawGeminiModel || 'gemini-flash-latest';
  if (GEMINI_ENABLED && !GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is required when GEMINI_ENABLED=true.');
  }

  // SMTP Mail configuration (defaults aligned with Laravel backend/.env.example & config/mail.php)
  const MAIL_ENABLED = parseBooleanFlag(rawEnv.MAIL_ENABLED, false);
  const rawMailHost = String(rawEnv.MAIL_HOST ?? '').trim();
  const MAIL_HOST = rawMailHost || '127.0.0.1';
  if (MAIL_ENABLED && !rawMailHost) {
    throw new Error('MAIL_HOST is required when MAIL_ENABLED=true.');
  }
  const MAIL_PORT = parseIntInRange(rawEnv.MAIL_PORT, 2525, 'MAIL_PORT', 1, 65535);
  const MAIL_USERNAME = normalizeNullableEnvString(rawEnv.MAIL_USERNAME);
  const MAIL_PASSWORD = normalizeNullableEnvString(rawEnv.MAIL_PASSWORD);
  const MAIL_SECURE = parseBooleanFlag(rawEnv.MAIL_SECURE, false);
  const rawMailFromAddress = String(rawEnv.MAIL_FROM_ADDRESS ?? '').trim();
  if (MAIL_ENABLED && !rawMailFromAddress) {
    throw new Error('MAIL_FROM_ADDRESS is required when MAIL_ENABLED=true.');
  }
  const MAIL_FROM_ADDRESS = rawMailFromAddress || 'noreply@socialtravelbooking.com';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(MAIL_FROM_ADDRESS)) {
    throw new Error(`Invalid email env MAIL_FROM_ADDRESS: "${MAIL_FROM_ADDRESS}"`);
  }
  const MAIL_FROM_NAME = String(rawEnv.MAIL_FROM_NAME ?? '').trim() || 'Social Travel Booking';
  const FRONTEND_URL = parseOptionalHttpUrl(rawEnv.FRONTEND_URL, 'FRONTEND_URL');

  if (NODE_ENV === 'production') {
    if (ALLOW_INSECURE_DEV_JWT) {
      throw new Error(
        'FATAL SECURITY ERROR: ALLOW_INSECURE_DEV_JWT=true is strictly forbidden when NODE_ENV=production.',
      );
    }
    if (ALLOW_SANDBOX_WALLET_SEED) {
      throw new Error(
        'FATAL SECURITY ERROR: ALLOW_SANDBOX_WALLET_SEED=true is strictly forbidden when NODE_ENV=production.',
      );
    }
    resolveAndValidateFirebaseCredentialsFile(FIREBASE_CREDENTIALS_PATH, baseDir);
  } else if (!ALLOW_INSECURE_DEV_JWT) {
    // Non-production without dev fallback explicitly opted-in also requires valid Firebase credentials
    resolveAndValidateFirebaseCredentialsFile(FIREBASE_CREDENTIALS_PATH, baseDir);
  }

  return {
    NODE_ENV,
    PORT,
    MONGODB_URI,
    REDIS_HOST,
    REDIS_PORT,
    REDIS_PASSWORD,
    FIREBASE_CREDENTIALS_PATH,
    FIREBASE_PROJECT_ID,
    ALLOW_INSECURE_DEV_JWT,
    ALLOW_SANDBOX_WALLET_SEED,
    INTERNAL_AUTH_MODE,
    INTERNAL_API_SECRET,
    INTERNAL_API_SECRET_PREVIOUS,
    BROADCAST_APP_ID: String(rawEnv.BROADCAST_APP_ID ?? 'stb_app').trim(),
    BROADCAST_APP_KEY: String(rawEnv.BROADCAST_APP_KEY ?? 'stb_key_dev').trim(),
    BROADCAST_APP_SECRET: String(rawEnv.BROADCAST_APP_SECRET ?? 'stb_secret_dev').trim(),
    BROADCAST_HOST: String(rawEnv.BROADCAST_HOST ?? '127.0.0.1').trim(),
    BROADCAST_PORT: parseIntInRange(rawEnv.BROADCAST_PORT, 8080, 'BROADCAST_PORT', 1, 65535),
    BROADCAST_SCHEME: String(rawEnv.BROADCAST_SCHEME ?? 'http').trim(),
    OUTBOX_RELAY_ENABLED: parseBooleanFlag(rawEnv.OUTBOX_RELAY_ENABLED, true),
    OUTBOX_POLL_INTERVAL_MS: parseIntInRange(
      rawEnv.OUTBOX_POLL_INTERVAL_MS,
      1000,
      'OUTBOX_POLL_INTERVAL_MS',
      50,
      60000,
    ),
    OUTBOX_MAX_ATTEMPTS: parseIntInRange(rawEnv.OUTBOX_MAX_ATTEMPTS, 5, 'OUTBOX_MAX_ATTEMPTS', 1, 20),
    UPLOAD_ROOT: path.resolve(baseDir, String(rawEnv.UPLOAD_ROOT ?? './storage/uploads').trim()),
    LEGACY_IMAGES_ROOT: path.resolve(
      baseDir,
      String(rawEnv.LEGACY_IMAGES_ROOT ?? './public/images').trim(),
    ),
    LEGACY_STORAGE_ROOT: path.resolve(
      baseDir,
      String(rawEnv.LEGACY_STORAGE_ROOT ?? './storage/uploads').trim(),
    ),
    APP_URL: String(rawEnv.APP_URL ?? '')
      .trim()
      .replace(/\/+$/, ''),
    FRONTEND_URL,
    SEPAY_ACCOUNT_NUMBER: String(rawEnv.SEPAY_ACCOUNT_NUMBER ?? '').trim() || '0777862705',
    SEPAY_BANK_CODE: String(rawEnv.SEPAY_BANK_CODE ?? '').trim() || 'MB',
    SEPAY_ACCOUNT_NAME: String(rawEnv.SEPAY_ACCOUNT_NAME ?? '').trim() || 'PHAM DANG DUAN',
    SEPAY_WEBHOOK_TOKEN: String(rawEnv.SEPAY_WEBHOOK_TOKEN ?? '').trim(),
    GEMINI_ENABLED,
    GEMINI_API_KEY,
    GEMINI_MODEL,
    MAIL_ENABLED,
    MAIL_HOST,
    MAIL_PORT,
    MAIL_USERNAME,
    MAIL_PASSWORD,
    MAIL_FROM_ADDRESS,
    MAIL_FROM_NAME,
    MAIL_SECURE,
  };
}
