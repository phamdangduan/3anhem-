import { Controller, Get, INestApplication, UseGuards, ValidationPipe } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { Connection } from 'mongoose';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { AppModule } from '../../src/app.module';
import { Roles } from '../../src/common/decorators/roles.decorator';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { AuthModule } from '../../src/modules/auth/auth.module';
import { FirebaseAuthGuard } from '../../src/modules/auth/guards/firebase-auth.guard';
import { InternalTokenGuard } from '../../src/modules/auth/guards/internal-token.guard';
import { RolesGuard } from '../../src/modules/auth/guards/roles.guard';
import { RedisService } from '../../src/redis/redis.service';

@Controller('test-probe')
class ProbeController {
  @Get('admin-only')
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('admin')
  adminOnly(): { success: boolean } {
    return { success: true };
  }

  @Get('internal-audit')
  @UseGuards(InternalTokenGuard)
  internalAudit(): { success: boolean } {
    return { success: true };
  }
}

function makeDevJwt(
  sub: string,
  email: string,
  name = 'Test User',
  emailVerified = true,
): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub,
      email,
      email_verified: emailVerified,
      name,
      picture: 'https://example.com/a.png',
    }),
  ).toString('base64url');
  return `${header}.${payload}.devsig`;
}

describe('Phase 0 Auth, Endpoints, Security & No-50M Integration', () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/stb_phase0_test_auth?directConnection=true';
  let app: INestApplication;
  let connection: Connection;
  let redisService: RedisService;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.ALLOW_SANDBOX_WALLET_SEED = 'false';
    process.env.INTERNAL_AUTH_MODE = 'audit';
    process.env.INTERNAL_API_SECRET = 'phase0-test-internal-secret';
    process.env.MONGODB_URI = testDbUri;
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '6379';
    process.env.OUTBOX_RELAY_ENABLED = 'false';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, AuthModule],
      controllers: [ProbeController],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();

    connection = moduleFixture.get<Connection>(getConnectionToken());
    redisService = moduleFixture.get(RedisService);
  });

  beforeEach(async () => {
    await connection.collection('users').deleteMany({});
  });

  afterAll(async () => {
    if (connection) {
      await Promise.allSettled(Object.values(connection.models).map((m) => m.init()));
      await connection.dropDatabase();
    }
    await app?.close();
  });

  it('GET /api/ping returns 200 contract payload', async () => {
    const res = await request(app.getHttpServer()).get('/api/ping').expect(200);
    expect(res.body).toEqual({
      success: true,
      message: 'Social Travel Booking API đang chạy!',
    });
  });

  it('GET /api/user/get/profile rejects missing token with 401 and returns 404 before sync', async () => {
    const noToken = await request(app.getHttpServer()).get('/api/user/get/profile').expect(401);
    expect(noToken.body).toEqual({
      success: false,
      message: 'Token không được cung cấp.',
    });

    const jwt = makeDevJwt('uid-unsynced', 'unsynced@stb.local');
    const notFound = await request(app.getHttpServer())
      .get('/api/user/get/profile')
      .set('Authorization', `Bearer ${jwt}`)
      .expect(404);
    expect(notFound.body).toEqual({
      success: false,
      message: 'User not found',
    });
  });

  it('TC-P0-04 & FE AuthContext parity: handles empty displayName/avatarUrl, blocks role:admin self-assign, preserves zero-wallet policy', async () => {
    const uid = `uid-${Date.now()}`;
    const email = `tourist-${Date.now()}@stb.local`;
    const jwt = makeDevJwt(uid, email, 'Token Fallback Name');

    // Privilege escalation via public sync MUST be rejected (400)
    await request(app.getHttpServer())
      .post('/api/auth/post/sync')
      .set('Authorization', `Bearer ${jwt}`)
      .send({ displayName: 'Hacker', role: 'admin' })
      .expect(400);

    // Exact React AuthContext.jsx payload with empty strings and spoofed body.email
    const first = await request(app.getHttpServer())
      .post('/api/auth/post/sync')
      .set('Authorization', `Bearer ${jwt}`)
      .send({ displayName: '', avatarUrl: '', email: 'spoof@evil.com' })
      .expect(200);

    expect(first.body.success).toBe(true);
    expect(first.body.message).toBe('Đăng ký thành viên thành công');
    expect(first.body.data).toMatchObject({
      email,
      display_name: 'Token Fallback Name',
      role: 'tourist',
      social_active: false,
      is_new_user: true,
    });

    // Strict ZERO wallets / ZERO 50M VND creation
    const walletDocsCount = await connection.collection('wallets').countDocuments({});
    expect(walletDocsCount).toBe(0);

    // Re-sync with explicit empty strings MUST NOT clobber existing display_name
    const second = await request(app.getHttpServer())
      .post('/api/auth/post/sync')
      .set('Authorization', `Bearer ${jwt}`)
      .send({ displayName: '', role: 'provider' })
      .expect(200);

    expect(second.body.message).toBe('Đăng nhập thành công');
    expect(second.body.data.is_new_user).toBe(false);
    expect(second.body.data.display_name).toBe('Token Fallback Name');
    expect(second.body.data.role).toBe('tourist');

    await redisService.del(`user_role_${uid}`);
  });

  it('handles React StrictMode concurrent double sync without E11000 error and blocks email-takeover by a different firebase_uid', async () => {
    const uid = `uid-race-${Date.now()}`;
    const email = `race-${Date.now()}@stb.local`;
    const jwt = makeDevJwt(uid, email, 'Concurrent User');

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/auth/post/sync')
        .set('Authorization', `Bearer ${jwt}`)
        .send({}),
      request(app.getHttpServer())
        .post('/api/auth/post/sync')
        .set('Authorization', `Bearer ${jwt}`)
        .send({}),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r1.body.data.id).toBe(r2.body.data.id);

    // Different Firebase UID trying to claim same email -> blocked across sync (409) & profile/broadcasting guards
    const attackerJwt = makeDevJwt(`attacker-${Date.now()}`, email, 'Attacker');
    await request(app.getHttpServer())
      .post('/api/auth/post/sync')
      .set('Authorization', `Bearer ${attackerJwt}`)
      .send({})
      .expect(409);
    await request(app.getHttpServer())
      .get('/api/user/get/profile')
      .set('Authorization', `Bearer ${attackerJwt}`)
      .expect(404);
    await request(app.getHttpServer())
      .post('/api/broadcasting/auth')
      .set('Authorization', `Bearer ${attackerJwt}`)
      .send({ channel_name: `private-User.${r1.body.data.id}`, socket_id: '1234.5678' })
      .expect(404);

    // Migrated seeded PG users with firebase_uid=null bind cleanly on first verified login
    const legacyEmail = `legacy-provider-${Date.now()}@stb.local`;
    await connection.collection('users').insertOne({
      id: uuidv4(),
      firebase_uid: null,
      email: legacyEmail,
      display_name: 'Legacy Seeded Provider',
      avatar_url: null,
      role: 'provider',
      status: 'pending',
      social_active: false,
      created_at: new Date(),
      updated_at: new Date(),
    });
    const newProviderUid = `fb-legacy-${Date.now()}`;
    const bindRes = await request(app.getHttpServer())
      .post('/api/auth/post/sync')
      .set('Authorization', `Bearer ${makeDevJwt(newProviderUid, legacyEmail, 'Legacy Seeded Provider')}`)
      .send({})
      .expect(200);
    expect(bindRes.body.data.role).toBe('provider');
    expect(bindRes.body.data.is_new_user).toBe(false);

    await redisService.del(`user_role_${uid}`);
    await redisService.del(`user_role_${newProviderUid}`);
  });

  it('enforces RolesGuard, InternalTokenGuard audit telemetry, and fail-closed /api/broadcasting/auth', async () => {
    const uid = `uid-rt-${Date.now()}`;
    const email = `rt-${Date.now()}@stb.local`;
    const jwt = makeDevJwt(uid, email);

    await redisService.del(`user_role_${uid}`);
    const synced = await request(app.getHttpServer())
      .post('/api/auth/post/sync')
      .set('Authorization', `Bearer ${jwt}`)
      .send({})
      .expect(200);
    const userId = synced.body.data.id;

    // RolesGuard -> 403 & caches in Redis
    await request(app.getHttpServer())
      .get('/api/test-probe/admin-only')
      .set('Authorization', `Bearer ${jwt}`)
      .expect(403);
    expect((await redisService.getJson<Record<string, any>>(`user_role_${uid}`))?.role).toBe(
      'tourist',
    );

    // InternalTokenGuard in audit mode passes caller cleanly
    await request(app.getHttpServer()).get('/api/test-probe/internal-audit').expect(200);

    // Invalid Pusher socket_id -> 400 (never 500)
    await request(app.getHttpServer())
      .post('/api/broadcasting/auth')
      .set('Authorization', `Bearer ${jwt}`)
      .send({ channel_name: `private-User.${userId}`, socket_id: 'invalid-socket' })
      .expect(400);

    // Private channel other than private-User.<self> (e.g. private-chat.*) -> fail-closed 403
    await request(app.getHttpServer())
      .post('/api/broadcasting/auth')
      .set('Authorization', `Bearer ${jwt}`)
      .send({ channel_name: 'private-chat.any-conv', socket_id: '1234.5678' })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/broadcasting/auth')
      .set('Authorization', `Bearer ${jwt}`)
      .send({ channel_name: 'private-User.other', socket_id: '1234.5678' })
      .expect(403);

    // Matching private-User.<self> -> 200 signed auth
    const authOk = await request(app.getHttpServer())
      .post('/api/broadcasting/auth')
      .set('Authorization', `Bearer ${jwt}`)
      .send({ channel_name: `private-User.${userId}`, socket_id: '1234.5678' })
      .expect(200);
    expect(typeof authOk.body.auth).toBe('string');

    await redisService.del(`user_role_${uid}`);
  });
});
