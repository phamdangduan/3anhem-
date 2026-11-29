import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as admin from 'firebase-admin';
import { FirebaseAdminService } from '../../src/modules/auth/firebase-admin.service';

function makeFakeJwt(payload: Record<string, any>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.sig`;
}

describe('FirebaseAdminService strict mode & dev gating', () => {
  it('fails fast onModuleInit in production when credentials are missing', () => {
    const config = new ConfigService({
      NODE_ENV: 'production',
      ALLOW_INSECURE_DEV_JWT: false,
      FIREBASE_CREDENTIALS_PATH: '',
    });
    const service = new FirebaseAdminService(config);
    expect(() => service.onModuleInit()).toThrow(/FIREBASE_CREDENTIALS_PATH is required/);
  });

  it('fails fast onModuleInit in production when ALLOW_INSECURE_DEV_JWT=true', () => {
    const config = new ConfigService({
      NODE_ENV: 'production',
      ALLOW_INSECURE_DEV_JWT: true,
      FIREBASE_CREDENTIALS_PATH: '/tmp/anything.json',
    });
    const service = new FirebaseAdminService(config);
    expect(() => service.onModuleInit()).toThrow(/prohibited when NODE_ENV=production/);
  });

  it('refuses uninitialized decode in production even if verifyIdToken is invoked directly', async () => {
    const config = new ConfigService({
      NODE_ENV: 'production',
      ALLOW_INSECURE_DEV_JWT: false,
    });
    const service = new FirebaseAdminService(config);
    const token = makeFakeJwt({ sub: 'uid-1', email: 'user@example.com' });

    await expect(service.verifyIdToken(token)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('allows explicit dev JWT decode ONLY when NODE_ENV!==production AND ALLOW_INSECURE_DEV_JWT=true', async () => {
    const config = new ConfigService({
      NODE_ENV: 'development',
      ALLOW_INSECURE_DEV_JWT: true,
      FIREBASE_CREDENTIALS_PATH: '',
    });
    const service = new FirebaseAdminService(config);
    service.onModuleInit();

    const token = makeFakeJwt({ sub: 'dev-uid-123', email: 'dev@stb.local', name: 'Dev User' });
    const decoded = await service.verifyIdToken(token);
    expect(decoded.uid).toBe('dev-uid-123');
    expect(decoded.email).toBe('dev@stb.local');
  });

  it('rejects malformed JWT or missing sub claim in dev fallback mode', async () => {
    const config = new ConfigService({
      NODE_ENV: 'test',
      ALLOW_INSECURE_DEV_JWT: true,
      FIREBASE_CREDENTIALS_PATH: '',
    });
    const service = new FirebaseAdminService(config);
    service.onModuleInit();

    await expect(service.verifyIdToken('not-a-jwt')).rejects.toBeInstanceOf(UnauthorizedException);
    const missingSub = makeFakeJwt({ email: 'no-sub@stb.local' });
    await expect(service.verifyIdToken(missingSub)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('strictly invokes Firebase Admin SDK verifyIdToken in production and translates revoked/invalid token errors', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stb-fb-sdk-'));
    const credPath = path.join(tmpDir, 'sa.json');
    fs.writeFileSync(
      credPath,
      JSON.stringify({
        project_id: 'socialtravelbooking',
        client_email: 'fb@example.iam.gserviceaccount.com',
        private_key: '-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----\n',
      }),
    );

    const verifyMock = jest.fn();
    const certSpy = jest.spyOn(admin.credential, 'cert').mockReturnValue({} as any);
    const initSpy = jest.spyOn(admin, 'initializeApp').mockReturnValue({
      auth: () => ({ verifyIdToken: verifyMock }),
    } as any);

    try {
      const config = new ConfigService({
        NODE_ENV: 'production',
        ALLOW_INSECURE_DEV_JWT: false,
        FIREBASE_CREDENTIALS_PATH: credPath,
      });
      const service = new FirebaseAdminService(config);
      service.onModuleInit();

      verifyMock.mockResolvedValueOnce({
        sub: 'real-fb-uid',
        uid: 'real-fb-uid',
        email: 'verified@stb.local',
        email_verified: true,
      });
      const valid = await service.verifyIdToken('signed-rsa-token');
      expect(verifyMock).toHaveBeenCalledWith('signed-rsa-token', true);
      expect(valid.uid).toBe('real-fb-uid');
      expect(valid.email).toBe('verified@stb.local');

      verifyMock.mockRejectedValueOnce({ code: 'auth/id-token-revoked', message: 'Revoked' });
      await expect(service.verifyIdToken('revoked-token')).rejects.toMatchObject({
        response: { success: false, message: 'Token đã bị thu hồi. Vui lòng đăng nhập lại.' },
      });

      verifyMock.mockRejectedValueOnce({ code: 'auth/argument-error', message: 'Bad signature' });
      await expect(service.verifyIdToken('bad-token')).rejects.toMatchObject({
        response: { success: false, message: 'Token không hợp lệ: Bad signature' },
      });
    } finally {
      initSpy.mockRestore();
      certSpy.mockRestore();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
