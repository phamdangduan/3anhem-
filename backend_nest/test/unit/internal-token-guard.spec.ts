import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InternalOrFirebaseGuard } from '../../src/modules/auth/guards/internal-or-firebase.guard';
import { InternalTokenGuard } from '../../src/modules/auth/guards/internal-token.guard';

function mockHttpContext(headers: Record<string, string | undefined>, url = '/api/internal/db/get-pending'): {
  ctx: ExecutionContext;
  req: any;
} {
  const req: any = {
    method: 'GET',
    originalUrl: url,
    ip: '127.0.0.1',
    headers,
  };
  const ctx = {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
  return { ctx, req };
}

describe('InternalTokenGuard & Dual-Mode Rollout (TC-P0-05)', () => {
  it('in audit mode, allows requests with missing/invalid token without breaking callers and attaches audit telemetry', () => {
    const config = new ConfigService({
      INTERNAL_AUTH_MODE: 'audit',
      INTERNAL_API_SECRET: 'primary-secret',
      INTERNAL_API_SECRET_PREVIOUS: '',
    });
    const guard = new InternalTokenGuard(config);

    const missing = mockHttpContext({});
    expect(guard.canActivate(missing.ctx)).toBe(true);
    expect(missing.req.internalAuthAudit.tokenStatus).toBe('missing');

    const invalid = mockHttpContext({ 'x-internal-token': 'wrong-token' });
    expect(guard.canActivate(invalid.ctx)).toBe(true);
    expect(invalid.req.internalAuthAudit.tokenStatus).toBe('invalid');
  });

  it('in enforce mode, blocks missing/invalid tokens with 401 and accepts primary OR previous rotation secret', () => {
    const config = new ConfigService({
      INTERNAL_AUTH_MODE: 'enforce',
      INTERNAL_API_SECRET: 'new-secret-2026',
      INTERNAL_API_SECRET_PREVIOUS: 'old-secret-2025',
    });
    const guard = new InternalTokenGuard(config);

    expect(() => guard.canActivate(mockHttpContext({}).ctx)).toThrow(UnauthorizedException);
    expect(() =>
      guard.canActivate(mockHttpContext({ 'x-internal-token': 'invalid' }).ctx),
    ).toThrow(UnauthorizedException);

    expect(guard.canActivate(mockHttpContext({ 'x-internal-token': 'new-secret-2026' }).ctx)).toBe(
      true,
    );
    expect(guard.canActivate(mockHttpContext({ 'x-internal-token': 'old-secret-2025' }).ctx)).toBe(
      true,
    );
  });

  it('InternalOrFirebaseGuard routes Bearer requests to FirebaseAuthGuard and internal requests to InternalTokenGuard', async () => {
    const fbGuard = { canActivate: jest.fn().mockResolvedValue(true) } as any;
    const internalGuard = new InternalTokenGuard(
      new ConfigService({
        INTERNAL_AUTH_MODE: 'enforce',
        INTERNAL_API_SECRET: 'sec-1',
      }),
    );
    const dualGuard = new InternalOrFirebaseGuard(fbGuard, internalGuard);

    await expect(
      dualGuard.canActivate(mockHttpContext({ authorization: 'Bearer abc.def.ghi' }).ctx),
    ).resolves.toBe(true);
    expect(fbGuard.canActivate).toHaveBeenCalledTimes(1);

    await expect(
      dualGuard.canActivate(mockHttpContext({ 'x-internal-token': 'sec-1' }).ctx),
    ).resolves.toBe(true);
    await expect(dualGuard.canActivate(mockHttpContext({}).ctx)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
