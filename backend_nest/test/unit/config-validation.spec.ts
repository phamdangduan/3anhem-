import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { validateEnv } from '../../src/config/env.validation';

describe('ConfigModule validateEnv (TC-P0-01)', () => {
  let tmpDir: string;
  let validCredPath: string;
  let badJsonPath: string;
  let incompleteCredPath: string;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stb-env-test-'));
    validCredPath = path.join(tmpDir, 'valid-sa.json');
    fs.writeFileSync(
      validCredPath,
      JSON.stringify({
        project_id: 'socialtravelbooking',
        client_email: 'firebase@example.iam.gserviceaccount.com',
        private_key: '-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----\n',
      }),
    );

    badJsonPath = path.join(tmpDir, 'bad.json');
    fs.writeFileSync(badJsonPath, '{not valid json');

    incompleteCredPath = path.join(tmpDir, 'incomplete.json');
    fs.writeFileSync(
      incompleteCredPath,
      JSON.stringify({
        project_id: 'socialtravelbooking',
      }),
    );
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const baseEnv = {
    MONGODB_URI: 'mongodb://127.0.0.1:27017/stb_test?directConnection=true',
    REDIS_HOST: '127.0.0.1',
    REDIS_PORT: '6379',
    INTERNAL_AUTH_MODE: 'audit',
    INTERNAL_API_SECRET: 'dev-secret',
  };

  it('fails fast in production when FIREBASE_CREDENTIALS_PATH is missing', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        FIREBASE_CREDENTIALS_PATH: '',
      }),
    ).toThrow(/FIREBASE_CREDENTIALS_PATH is required/);
  });

  it('fails fast in production when credentials file does not exist', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        FIREBASE_CREDENTIALS_PATH: path.join(tmpDir, 'missing.json'),
      }),
    ).toThrow(/does not exist/);
  });

  it('fails fast in production when credentials file has corrupt JSON or missing fields', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        FIREBASE_CREDENTIALS_PATH: badJsonPath,
      }),
    ).toThrow(/Failed to parse/);

    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        FIREBASE_CREDENTIALS_PATH: incompleteCredPath,
      }),
    ).toThrow(/missing valid/);
  });

  it('fails fast in production when ALLOW_INSECURE_DEV_JWT=true even with valid Firebase JSON', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        FIREBASE_CREDENTIALS_PATH: validCredPath,
        ALLOW_INSECURE_DEV_JWT: 'true',
      }),
    ).toThrow(/ALLOW_INSECURE_DEV_JWT=true is strictly forbidden/);
  });

  it('fails fast in production when ALLOW_SANDBOX_WALLET_SEED=true', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        FIREBASE_CREDENTIALS_PATH: validCredPath,
        ALLOW_SANDBOX_WALLET_SEED: 'true',
      }),
    ).toThrow(/ALLOW_SANDBOX_WALLET_SEED=true is strictly forbidden/);
  });

  it('fails fast when INTERNAL_AUTH_MODE=enforce without INTERNAL_API_SECRET', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'development',
        ALLOW_INSECURE_DEV_JWT: 'true',
        INTERNAL_AUTH_MODE: 'enforce',
        INTERNAL_API_SECRET: '',
      }),
    ).toThrow(/INTERNAL_API_SECRET is required/);
  });

  it('boots cleanly in production ONLY when Firebase credentials are valid and insecure flags are false', () => {
    const cfg = validateEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      FIREBASE_CREDENTIALS_PATH: validCredPath,
      ALLOW_INSECURE_DEV_JWT: 'false',
      ALLOW_SANDBOX_WALLET_SEED: 'false',
    });

    expect(cfg.NODE_ENV).toBe('production');
    expect(cfg.ALLOW_INSECURE_DEV_JWT).toBe(false);
    expect(cfg.ALLOW_SANDBOX_WALLET_SEED).toBe(false);
  });

  it('requires valid Firebase file in non-production unless ALLOW_INSECURE_DEV_JWT=true is explicitly set', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'development',
        ALLOW_INSECURE_DEV_JWT: 'false',
        FIREBASE_CREDENTIALS_PATH: '',
      }),
    ).toThrow(/FIREBASE_CREDENTIALS_PATH is required/);

    const devCfg = validateEnv({
      ...baseEnv,
      NODE_ENV: 'development',
      ALLOW_INSECURE_DEV_JWT: 'true',
      FIREBASE_CREDENTIALS_PATH: '',
    });
    expect(devCfg.ALLOW_INSECURE_DEV_JWT).toBe(true);
  });
});
