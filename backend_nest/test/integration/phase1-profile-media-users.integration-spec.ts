import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import * as fs from 'fs';
import { Connection } from 'mongoose';
import * as os from 'os';
import * as path from 'path';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { AppModule } from '../../src/app.module';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { RedisService } from '../../src/redis/redis.service';

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

function makeDevJwt(sub: string, email: string, name = 'Tester'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ sub, email, email_verified: true, name }),
  ).toString('base64url');
  return `${header}.${body}.sig`;
}

describe('Phase 1 ProfileModule, AdminUsersController & MediaModule Integration (TC-P1-01..03)', () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/stb_phase1_test_profile_media?directConnection=true';
  let tmpUploadRoot: string;
  let app: INestApplication;
  let connection: Connection;
  let redisService: RedisService;
  let adminUserId: string;
  let adminUid: string;
  let adminToken: string;

  beforeAll(async () => {
    tmpUploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stb-phase1-uploads-'));

    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.ALLOW_SANDBOX_WALLET_SEED = 'false';
    process.env.INTERNAL_AUTH_MODE = 'audit';
    process.env.INTERNAL_API_SECRET = 'phase1-test-internal';
    process.env.MONGODB_URI = testDbUri;
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '6379';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    process.env.UPLOAD_ROOT = tmpUploadRoot;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidUnknownValues: false,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();

    connection = moduleFixture.get<Connection>(getConnectionToken());
    redisService = moduleFixture.get(RedisService);
  });

  beforeEach(async () => {
    await Promise.all([
      connection.collection('users').deleteMany({}),
      connection.collection('tourist_profiles').deleteMany({}),
      connection.collection('provider_profiles').deleteMany({}),
    ]);

    adminUserId = uuidv4();
    adminUid = `fb-p1-admin-${Date.now()}`;
    await connection.collection('users').insertOne({
      id: adminUserId,
      firebase_uid: adminUid,
      email: 'p1-admin@stb.local',
      display_name: 'Phase1 Admin',
      role: 'admin',
      status: 'active',
      social_active: false,
      created_at: new Date(),
      updated_at: new Date(),
    });
    await redisService.del(`user_role_${adminUid}`);
    adminToken = makeDevJwt(adminUid, 'p1-admin@stb.local', 'Phase1 Admin');
  });

  afterAll(async () => {
    if (connection) {
      await connection.dropDatabase();
    }
    await app?.close();
    fs.rmSync(tmpUploadRoot, { recursive: true, force: true });
  });

  it('TC-P1-01: updates user role, invalidates Redis user_role cache immediately, creates pending ProviderProfile, prevents admin self-demotion, and preserves Laravel banned-status parity', async () => {
    const uid = `fb-role-${Date.now()}`;
    const userId = uuidv4();
    await connection.collection('users').insertOne({
      id: userId,
      firebase_uid: uid,
      email: 'promo-user@stb.local',
      display_name: 'Promo User',
      role: 'tourist',
      status: 'active',
      social_active: false,
      created_at: new Date(),
      updated_at: new Date(),
    });
    const userToken = makeDevJwt(uid, 'promo-user@stb.local', 'Promo User');

    // Warm Redis role cache by hitting a RolesGuard route (currently tourist -> 403 on provider route)
    await request(app.getHttpServer())
      .get('/api/provider/settings')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);
    expect((await redisService.getJson<Record<string, any>>(`user_role_${uid}`))?.role).toBe(
      'tourist',
    );

    // Admin promotes tourist -> provider
    const roleRes = await request(app.getHttpServer())
      .patch(`/api/admin/users/${userId}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'provider' })
      .expect(200);
    expect(roleRes.body.data.role).toBe('provider');

    // Redis role cache MUST be cleared immediately
    expect(await redisService.getJson(`user_role_${uid}`)).toBeNull();

    // User immediately has provider access & ProviderProfile auto-created as pending
    const settingsRes = await request(app.getHttpServer())
      .get('/api/provider/settings')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    expect(settingsRes.body.data.status).toBe('pending');
    expect(settingsRes.body.data.business_name).toBe("Promo User's Business");

    // Admin self-demotion forbidden (403)
    await request(app.getHttpServer())
      .patch(`/api/admin/users/${adminUserId}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'tourist' })
      .expect(403);

    // Admin sets status = 'banned' -> clears Redis cache; guard keeps Laravel parity (role-only, no auto-403)
    const banRes = await request(app.getHttpServer())
      .patch(`/api/admin/users/${userId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'banned' })
      .expect(200);
    expect(banRes.body.data.status).toBe('banned');
    expect(await redisService.getJson(`user_role_${uid}`)).toBeNull();

    await request(app.getHttpServer())
      .get('/api/provider/settings')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);

    await redisService.del(`user_role_${uid}`);
    await redisService.del(`user_role_${adminUid}`);
  });

  it('TC-P1-02: TouristProfile hydration, Provider setup/settings, and Admin Providers status filter (not_initialized/pending/approved/rejected)', async () => {
    const tUid = `fb-t-${Date.now()}`;
    const tId = uuidv4();
    const pInitUid = `fb-pi-${Date.now()}`;
    const pInitId = uuidv4();
    const pUninitId = uuidv4();
    const pRejId = uuidv4();

    await connection.collection('users').insertMany([
      {
        id: tId,
        firebase_uid: tUid,
        email: 'tourist-prof@stb.local',
        display_name: 'Du Khách A',
        role: 'tourist',
        status: 'active',
        social_active: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: pInitId,
        firebase_uid: pInitUid,
        email: 'provider-init@stb.local',
        display_name: 'Provider Init',
        role: 'provider',
        status: 'active',
        social_active: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: pUninitId,
        firebase_uid: `fb-pu-${Date.now()}`,
        email: 'provider-uninit@stb.local',
        display_name: 'Provider Uninit',
        role: 'provider',
        status: 'active',
        social_active: false,
        created_at: new Date(Date.now() - 10000),
        updated_at: new Date(),
      },
      {
        id: pRejId,
        firebase_uid: `fb-pr-${Date.now()}`,
        email: 'provider-rej@stb.local',
        display_name: 'Provider Rej',
        role: 'provider',
        status: 'active',
        social_active: false,
        created_at: new Date(Date.now() - 20000),
        updated_at: new Date(),
      },
    ]);

    const tToken = makeDevJwt(tUid, 'tourist-prof@stb.local', 'Du Khách A');
    const pToken = makeDevJwt(pInitUid, 'provider-init@stb.local', 'Provider Init');

    // Before tourist profile exists -> default payload
    const tpDefault = await request(app.getHttpServer())
      .get('/api/user/tourist-profile')
      .set('Authorization', `Bearer ${tToken}`)
      .expect(200);
    expect(tpDefault.body.data.name).toBe('Du Khách A');

    // Update tourist profile -> /api/user/get/profile hydrates tourist_profile cleanly
    await request(app.getHttpServer())
      .put('/api/user/tourist-profile')
      .set('Authorization', `Bearer ${tToken}`)
      .send({
        name: 'Nguyễn Văn A',
        phone_number: '0901234567',
        gender: 'male',
        date_of_birth: '1998-06-15',
        nationality: 'Việt Nam',
      })
      .expect(200);

    const hydratedUser = await request(app.getHttpServer())
      .get('/api/user/get/profile')
      .set('Authorization', `Bearer ${tToken}`)
      .expect(200);
    expect(hydratedUser.body.data.tourist_profile.phone_number).toBe('0901234567');
    expect(hydratedUser.body.data.social_profile).toBeNull();

    // Provider settings returns 404 before setup-profile
    await request(app.getHttpServer())
      .get('/api/provider/settings')
      .set('Authorization', `Bearer ${pToken}`)
      .expect(404);

    // Setup provider profile & update store settings
    const setupRes = await request(app.getHttpServer())
      .post('/api/provider/setup-profile')
      .set('Authorization', `Bearer ${pToken}`)
      .send({
        business_name: 'Hội An Discovery',
        business_type: 'Tour du lịch',
        phone: '0988777666',
        address: '123 Trần Phú, Hội An',
        description: 'Tour phố cổ',
      })
      .expect(200);
    expect(setupRes.body.data.status).toBe('pending');
    const setupProfileId = setupRes.body.data.id;

    await request(app.getHttpServer())
      .put('/api/provider/settings')
      .set('Authorization', `Bearer ${pToken}`)
      .send({
        business_name: 'Hội An Discovery Plus',
        business_type: 'Đa dịch vụ',
        address: '456 Bạch Đằng',
      })
      .expect(200);

    // Seed a rejected profile
    const rejProfileId = uuidv4();
    await connection.collection('provider_profiles').insertOne({
      id: rejProfileId,
      user_id: pRejId,
      business_name: 'Rejected Co',
      status: 'rejected',
      rejection_reason: 'Thiếu giấy phép',
      created_at: new Date(),
      updated_at: new Date(),
    });

    // Status filter tests: not_initialized, pending, rejected
    const uninitList = await request(app.getHttpServer())
      .get('/api/admin/providers?status=not_initialized')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(uninitList.body.data).toHaveLength(1);
    expect(uninitList.body.data[0].id).toBeNull();
    expect(uninitList.body.data[0].status).toBe('not_initialized');

    const pendingList = await request(app.getHttpServer())
      .get('/api/admin/providers?status=pending')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(pendingList.body.data).toHaveLength(1);
    expect(pendingList.body.data[0].id).toBe(setupProfileId);

    // Reject without reason blocked with 400
    await request(app.getHttpServer())
      .patch(`/api/admin/providers/${setupProfileId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'rejected' })
      .expect(400);

    // Approve provider -> approved_by recorded
    const approveRes = await request(app.getHttpServer())
      .patch(`/api/admin/providers/${setupProfileId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'approved' })
      .expect(200);
    expect(approveRes.body.data.status).toBe('approved');
    expect(approveRes.body.data.approved_by).toBe(adminUserId);

    // Provider detail endpoint
    const detail = await request(app.getHttpServer())
      .get(`/api/admin/providers/${setupProfileId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(detail.body.data.approver.id).toBe(adminUserId);

    // Approving a tourist's pending ProviderProfile upgrades user.role -> 'provider' AND invalidates Redis cache
    const touristUpgradeProfileId = uuidv4();
    await connection.collection('provider_profiles').insertOne({
      id: touristUpgradeProfileId,
      user_id: tId,
      business_name: 'Tourist Upgrade Travel',
      status: 'pending',
      created_at: new Date(),
      updated_at: new Date(),
    });
    // Warm tourist Redis role cache
    await request(app.getHttpServer())
      .get('/api/provider/settings')
      .set('Authorization', `Bearer ${tToken}`)
      .expect(403);
    expect((await redisService.getJson<Record<string, any>>(`user_role_${tUid}`))?.role).toBe(
      'tourist',
    );
    await request(app.getHttpServer())
      .patch(`/api/admin/providers/${touristUpgradeProfileId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'approved' })
      .expect(200);
    expect(await redisService.getJson(`user_role_${tUid}`)).toBeNull();
    await request(app.getHttpServer())
      .get('/api/provider/settings')
      .set('Authorization', `Bearer ${tToken}`)
      .expect(200);

    await redisService.del(`user_role_${tUid}`);
    await redisService.del(`user_role_${pInitUid}`);
    await redisService.del(`user_role_${adminUid}`);
  });

  it('TC-P1-03: Media upload enforces auth & image magic bytes and serves safely via /api/images/*', async () => {
    const uid = `fb-med-${Date.now()}`;
    await connection.collection('users').insertOne({
      id: uuidv4(),
      firebase_uid: uid,
      email: 'uploader@stb.local',
      display_name: 'Uploader',
      role: 'tourist',
      status: 'active',
      social_active: false,
      created_at: new Date(),
      updated_at: new Date(),
    });
    const token = makeDevJwt(uid, 'uploader@stb.local', 'Uploader');

    // Requires FirebaseAuthGuard
    await request(app.getHttpServer()).post('/api/upload').expect(401);

    // Reject forged non-image file
    await request(app.getHttpServer())
      .post('/api/upload')
      .set('Authorization', `Bearer ${token}`)
      .field('folder', 'locations')
      .attach('files', Buffer.from('not-an-image'), {
        filename: 'fake.png',
        contentType: 'image/png',
      })
      .expect(400);

    // Reject folder path traversal
    await request(app.getHttpServer())
      .post('/api/upload')
      .set('Authorization', `Bearer ${token}`)
      .field('folder', '../bad')
      .attach('files', PNG_BYTES, {
        filename: 'valid.png',
        contentType: 'image/png',
      })
      .expect(400);

    // Valid PNG upload + fetch back via /api/images/*
    const upRes = await request(app.getHttpServer())
      .post('/api/upload')
      .set('Authorization', `Bearer ${token}`)
      .field('folder', 'locations')
      .attach('files', PNG_BYTES, {
        filename: 'valid.png',
        contentType: 'image/png',
      })
      .expect(200);

    expect(upRes.body.success).toBe(true);
    expect(upRes.body.urls).toHaveLength(1);
    expect(upRes.body.urls[0]).toMatch(/^\/images\/locations\/[a-f0-9]{20}\.png$/);

    const imgRes = await request(app.getHttpServer())
      .get(`/api${upRes.body.urls[0]}`)
      .expect(200);
    expect(imgRes.headers['content-type']).toContain('image/png');
    expect(imgRes.headers['x-content-type-options']).toBe('nosniff');

    // Block >5MB payload cleanly over HTTP (400 Bad Request)
    const oversizedPng = Buffer.concat([
      PNG_BYTES,
      Buffer.alloc(5 * 1024 * 1024 + 100 - PNG_BYTES.length),
    ]);
    await request(app.getHttpServer())
      .post('/api/upload')
      .set('Authorization', `Bearer ${token}`)
      .field('folder', 'locations')
      .attach('files', oversizedPng, {
        filename: 'too-big.png',
        contentType: 'image/png',
      })
      .expect(400);

    // Block path traversal & non-image dotfiles on /api/images/*
    await request(app.getHttpServer())
      .get('/api/images/..%2F..%2Fpackage.json')
      .expect(400);
    await request(app.getHttpServer())
      .get('/api/images/.gitignore')
      .expect(404);
  });
});
