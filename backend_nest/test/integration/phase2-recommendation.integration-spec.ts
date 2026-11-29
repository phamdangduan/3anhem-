import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { Long } from 'mongodb';
import { Connection } from 'mongoose';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { AppModule } from '../../src/app.module';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { validateEnv } from '../../src/config/env.validation';
import { CounterService } from '../../src/modules/counter/counter.service';

function makeDevJwt(sub: string, email: string, name = 'Tester'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ sub, email, email_verified: true, name }),
  ).toString('base64url');
  return `${header}.${body}.sig`;
}

describe('Phase 2 RecommendationModule Integration Tests (TC-P2-03)', () => {
  const testDbUri =
    'mongodb://127.0.0.1:27017/stb_phase2_test_recommendation?directConnection=true';
  let app: INestApplication;
  let connection: Connection;
  let counterService: CounterService;

  let touristAId: string;
  let touristBId: string;
  let touristAToken: string;
  let touristBToken: string;
  let tourServiceId: string;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.ALLOW_SANDBOX_WALLET_SEED = 'false';
    process.env.INTERNAL_AUTH_MODE = 'audit';
    process.env.INTERNAL_API_SECRET = 'phase2-rec-internal-secret';
    process.env.MONGODB_URI = testDbUri;
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '6379';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    process.env.APP_URL = 'http://localhost:8001';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(new ConfigService(validateEnv(process.env)))
      .compile();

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
    counterService = moduleFixture.get(CounterService);
  });

  beforeEach(async () => {
    await Promise.all([
      connection.collection('users').deleteMany({}),
      connection.collection('locations').deleteMany({}),
      connection.collection('services').deleteMany({}),
      connection.collection('user_behaviors').deleteMany({}),
      connection.collection('user_recommendations').deleteMany({}),
    ]);

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const uidA = `fb-rec-a-${suffix}`;
    const uidB = `fb-rec-b-${suffix}`;

    touristAId = uuidv4();
    touristBId = uuidv4();

    await connection.collection('users').insertMany([
      {
        id: touristAId,
        firebase_uid: uidA,
        email: 'rec-a@stb.local',
        display_name: 'Tourist A',
        role: 'tourist',
        status: 'active',
        social_active: true,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: touristBId,
        firebase_uid: uidB,
        email: 'rec-b@stb.local',
        display_name: 'Tourist B',
        role: 'tourist',
        status: 'active',
        social_active: true,
        created_at: new Date(),
        updated_at: new Date(),
      },
    ]);

    await connection.collection('locations').insertOne({
      id: 1,
      name: 'Đà Lạt',
      slug: 'da-lat',
      is_popular: true,
      country_code: 'VN',
    });

    const provId = uuidv4();
    tourServiceId = uuidv4();
    await connection.collection('services').insertMany([
      {
        id: tourServiceId,
        provider_id: provId,
        location_id: 1,
        category_id: 1,
        name: 'Tour Thác Datanla',
        slug: 'tour-thac-datanla',
        type: 'tour',
        status: 'active',
        base_price: 850000,
        price_unit: 'per_person',
        rating_avg: 4.9,
        total_bookings: 40,
        media: [{ id: uuidv4(), url: '/storage/services/t1.jpg', is_cover: true, sort_order: 0, type: 'image' }],
        deleted_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: uuidv4(),
        provider_id: provId,
        location_id: 1,
        category_id: 2,
        name: 'Hotel Ana Mandara',
        slug: 'hotel-ana-mandara',
        type: 'hotel',
        status: 'active',
        base_price: 2500000,
        price_unit: 'per_night',
        rating_avg: 4.95,
        total_bookings: 60,
        media: [{ id: uuidv4(), url: '/storage/services/h1.jpg', is_cover: true, sort_order: 0, type: 'image' }],
        deleted_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: uuidv4(),
        provider_id: provId,
        location_id: 1,
        category_id: 2,
        name: 'Pine Homestay',
        slug: 'pine-homestay',
        type: 'homestay',
        status: 'active',
        base_price: 1100000,
        price_unit: 'per_night',
        rating_avg: 4.7,
        total_bookings: 25,
        media: [{ id: uuidv4(), url: '/storage/services/hs1.jpg', is_cover: true, sort_order: 0, type: 'image' }],
        deleted_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: uuidv4(),
        provider_id: provId,
        location_id: 1,
        category_id: 2,
        name: 'Hotel Dalat Palace',
        slug: 'hotel-dalat-palace',
        type: 'hotel',
        status: 'active',
        base_price: 3200000,
        price_unit: 'per_night',
        rating_avg: 4.85,
        total_bookings: 50,
        media: [{ id: uuidv4(), url: '/storage/services/h2.jpg', is_cover: true, sort_order: 0, type: 'image' }],
        deleted_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      },
    ]);

    touristAToken = makeDevJwt(uidA, 'rec-a@stb.local', 'Tourist A');
    touristBToken = makeDevJwt(uidB, 'rec-b@stb.local', 'Tourist B');
  });

  afterAll(async () => {
    if (connection?.db) {
      await connection.db.dropDatabase();
    }
    await app?.close();
  });

  it('stores user_behaviors.id as genuine BSON Int64 (Long), enforces ownership, and computes hybrid cross-sell once score >= 30', async () => {
    // IDOR check: Tourist B cannot track behavior on Tourist A user_id
    await request(app.getHttpServer())
      .post('/api/track-behavior')
      .set('Authorization', `Bearer ${touristBToken}`)
      .send({ user_id: touristAId, action_type: 'view_service', location_id: 1, service_type: 'tour' })
      .expect(403);

    // First view: view_post (5) + dwell_time 25/5 (+5) = 10 (< 30, should NOT generate recommendations yet)
    await request(app.getHttpServer())
      .post('/api/track-behavior')
      .set('Authorization', `Bearer ${touristAToken}`)
      .send({
        user_id: touristAId,
        action_type: 'view_post',
        location_id: 1,
        service_type: 'tour',
        dwell_time: 25,
      })
      .expect(200);

    // Assert genuine BSON Int64 ($type: 'long') in MongoDB
    const rawBehavior = await connection.collection('user_behaviors').findOne(
      { user_id: touristAId, id: { $type: 'long' } },
      { promoteLongs: false } as any,
    );
    expect(rawBehavior).toBeTruthy();
    expect(rawBehavior?.id instanceof Long).toBe(true);
    expect(rawBehavior?.location_id).toBe(1);
    expect(rawBehavior?.service_type).toBe('tour');
    expect(rawBehavior?.score).toBe(10);

    const emptyRec = await request(app.getHttpServer())
      .get('/api/recommendations')
      .set('Authorization', `Bearer ${touristAToken}`)
      .expect(200);
    expect(emptyRec.body.data).toBeNull();

    // Mixed actions (like_post +8 & view_service +15) accumulate onto the SAME (user_id, location_id, service_type) doc -> score = 33 >= 30
    await request(app.getHttpServer())
      .post('/api/track-behavior')
      .set('Authorization', `Bearer ${touristAToken}`)
      .send({
        user_id: touristAId,
        action_type: 'like_post',
        location_id: 1,
        service_type: 'tour',
      })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/track-behavior')
      .set('Authorization', `Bearer ${touristAToken}`)
      .send({
        user_id: touristAId,
        action_type: 'view_service',
        service_id: tourServiceId,
      })
      .expect(200);

    const accumulatedCount = await connection.collection('user_behaviors').countDocuments({ user_id: touristAId });
    expect(accumulatedCount).toBe(1);

    const recRes = await request(app.getHttpServer())
      .get('/api/recommendations')
      .set('Authorization', `Bearer ${touristAToken}`)
      .expect(200);

    expect(recRes.body.success).toBe(true);
    expect(recRes.body.data.location_name).toBe('Đà Lạt');
    const suggested = recRes.body.data.suggested_services;
    expect(suggested).toHaveLength(4);
    expect(suggested.filter((s: any) => s.type === 'hotel' || s.type === 'homestay')).toHaveLength(3);
    expect(suggested.filter((s: any) => s.type === 'tour')).toHaveLength(1);
    expect(suggested[0].cover_image).toBe('http://localhost:8001/storage/services/h1.jpg');
  });

  it('allocates distinct BSON Long IDs under 20x concurrency, stores tag_id as Int64, and preserves >MAX_SAFE_INTEGER precision', async () => {
    // 1. Concurrent upserts across distinct (user_id, location_id, service_type) -> 20 distinct monotonic Long IDs & Long tag_ids
    const requests = Array.from({ length: 20 }, (_, idx) =>
      request(app.getHttpServer())
        .post('/api/internal/db/upsert-behavior')
        .set('X-Internal-Token', 'phase2-rec-internal-secret')
        .send({
          user_id: touristAId,
          action_type: 'view_post',
          location_id: idx + 1,
          service_type: 'khách sạn',
          tag_id: idx === 0 ? '9007199254740999' : String(1000 + idx),
          tags: 'undefined',
          score: 10,
        }),
    );
    const responses = await Promise.all(requests);
    expect(responses.every((r) => r.status === 200 && r.body.success === true)).toBe(true);
    expect(responses[0].body.data.tag_id).toBe('9007199254740999');

    const docs = await connection
      .collection('user_behaviors')
      .find(
        { user_id: touristAId, id: { $type: 'long' }, tag_id: { $type: 'long' } },
        { promoteLongs: false } as any,
      )
      .toArray();
    expect(docs).toHaveLength(20);
    expect(new Set(docs.map((d) => d.id.toString())).size).toBe(20);
    expect(docs.every((d) => d.tag_id instanceof Long)).toBe(true);
    expect(docs.every((d) => d.service_type === 'hotel' && Array.isArray(d.tags) && d.tags.length === 0)).toBe(
      true,
    );

    // 1b. Concurrent score increments on the SAME (user_id, location_id, service_type) under Redis lock
    const sameTupleConcurrent = Array.from({ length: 5 }, () =>
      request(app.getHttpServer())
        .post('/api/track-behavior')
        .set('Authorization', `Bearer ${touristAToken}`)
        .send({
          user_id: touristAId,
          action_type: 'view_service',
          location_id: 99,
          service_type: 'hotel',
        }),
    );
    await Promise.all(sameTupleConcurrent);
    const mergedDoc = await connection.collection('user_behaviors').findOne(
      { user_id: touristAId, location_id: 99, service_type: 'hotel' },
      { promoteLongs: false } as any,
    );
    expect(mergedDoc?.score).toBe(75);

    // 2. Missing User ID or invalid/overflow tag_id returns 400 (never 500 or silent 0)
    await request(app.getHttpServer())
      .post('/api/internal/db/upsert-behavior')
      .set('X-Internal-Token', 'phase2-rec-internal-secret')
      .send({ action_type: 'view_post' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/internal/db/upsert-behavior')
      .set('X-Internal-Token', 'phase2-rec-internal-secret')
      .send({ user_id: touristAId, tag_id: 'abc' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/internal/db/upsert-behavior')
      .set('X-Internal-Token', 'phase2-rec-internal-secret')
      .send({ user_id: touristAId, tag_id: '9223372036854775808' })
      .expect(400);

    // 3. SafeInt Guard: insert Long > Number.MAX_SAFE_INTEGER directly on BOTH id & tag_id and read via internal/db/get-best-interest
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const hugeLong = Long.fromString('9007199254740995');
    const hugeTagLong = Long.fromString('9007199254740997');
    await connection.collection('user_behaviors').insertOne({
      id: hugeLong,
      user_id: touristBId,
      action_type: 'view_service',
      tag_id: hugeTagLong,
      location_id: 1,
      service_type: 'tour',
      score: 99,
      tags: [],
      is_pending: true,
      created_at: new Date(),
      updated_at: new Date(),
    });

    const pendingRes = await request(app.getHttpServer())
      .get('/api/internal/db/get-pending')
      .set('X-Internal-Token', 'phase2-rec-internal-secret')
      .expect(200);
    expect(pendingRes.body).toEqual(expect.arrayContaining([{ user_id: touristBId }]));

    const bestRes = await request(app.getHttpServer())
      .get('/api/internal/db/get-best-interest')
      .query({ user_id: touristBId })
      .set('X-Internal-Token', 'phase2-rec-internal-secret')
      .expect(200);
    expect(bestRes.body.id).toBe('9007199254740995');
    expect(typeof bestRes.body.id).toBe('string');
    expect(bestRes.body.tag_id).toBe('9007199254740997');
    expect(typeof bestRes.body.tag_id).toBe('string');
    expect(bestRes.body.last_type).toBeTruthy();

    // 4. save-recommendations works with legacy `recommendations` key & resets is_pending
    await request(app.getHttpServer())
      .post('/api/internal/db/save-recommendations')
      .set('X-Internal-Token', 'phase2-rec-internal-secret')
      .send({
        user_id: touristBId,
        location_id: 1,
        recommendations: [{ id: tourServiceId, name: 'Tour Thác Datanla', type: 'tour' }],
      })
      .expect(200);

    const savedBehaviorB = await connection.collection('user_behaviors').findOne({ user_id: touristBId });
    expect(savedBehaviorB?.is_pending).toBe(false);

    // 5. n8n & internal process-bulk aliases work cleanly
    await request(app.getHttpServer())
      .get('/api/n8n/behavior/process-bulk')
      .set('X-Internal-Token', 'phase2-rec-internal-secret')
      .expect(200);

    // 6. Cleanup removes only behaviors older than 2 days
    const oldDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    await connection.collection('user_behaviors').insertOne({
      id: await counterService.nextBigIntId('user_behaviors'),
      user_id: touristBId,
      action_type: 'stale_action',
      location_id: 1,
      service_type: 'tour',
      score: 5,
      tags: [],
      is_pending: false,
      created_at: oldDate,
      updated_at: oldDate,
    });

    const cleanupRes = await request(app.getHttpServer())
      .post('/api/internal/db/cleanup')
      .set('X-Internal-Token', 'phase2-rec-internal-secret')
      .expect(200);
    expect(cleanupRes.body.deleted_count).toBe(1);

    warnSpy.mockRestore();
  });
});
