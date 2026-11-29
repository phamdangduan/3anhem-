import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { Connection } from 'mongoose';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { AppModule } from '../../src/app.module';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { validateEnv } from '../../src/config/env.validation';
import { CounterService } from '../../src/modules/counter/counter.service';
import { MAIL_TRANSPORT, MailTransport } from '../../src/modules/outbox/outbox-mail.service';
import { RedisService } from '../../src/redis/redis.service';

function makeDevJwt(sub: string, email: string, name = 'SmokeTester'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ sub, email, email_verified: true, name }),
  ).toString('base64url');
  return `${header}.${body}.sig`;
}

describe('Pre-ETL Verification: 12 Legacy/Alias HTTP Smoke Integration Tests', () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/stb_pre_etl_smoke_test?directConnection=true';
  const internalSecret = 'pre-etl-smoke-internal-secret';
  const createdUids: string[] = [];

  const mockMailTransport: jest.Mocked<MailTransport> = {
    sendMail: jest.fn(),
  };

  let app: INestApplication;
  let connection: Connection;
  let counterService: CounterService;
  let redisService: RedisService;

  let adminId: string;
  let provider1UserId: string;
  let provider2UserId: string;
  let tourist1Id: string;
  let tourist2Id: string;

  let provider1ProfileId: string;
  let provider2ProfileId: string;

  let adminToken: string;
  let provider1Token: string;
  let provider2Token: string;
  let tourist1Token: string;
  let tourist2Token: string;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.ALLOW_SANDBOX_WALLET_SEED = 'false';
    process.env.INTERNAL_AUTH_MODE = 'audit';
    process.env.INTERNAL_API_SECRET = internalSecret;
    process.env.MONGODB_URI = testDbUri;
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '6379';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    process.env.MAIL_ENABLED = 'false';
    process.env.GEMINI_ENABLED = 'false';
    process.env.APP_URL = 'http://localhost:8001';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(new ConfigService(validateEnv(process.env)))
      .overrideProvider(MAIL_TRANSPORT)
      .useValue(mockMailTransport)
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
    redisService = moduleFixture.get(RedisService);
  });

  beforeEach(async () => {
    mockMailTransport.sendMail.mockReset();

    await Promise.all([
      connection.collection('users').deleteMany({}),
      connection.collection('provider_profiles').deleteMany({}),
      connection.collection('locations').deleteMany({}),
      connection.collection('categories').deleteMany({}),
      connection.collection('services').deleteMany({}),
      connection.collection('hotel_room_types').deleteMany({}),
      connection.collection('coupons').deleteMany({}),
      connection.collection('coupon_users').deleteMany({}),
      connection.collection('user_behaviors').deleteMany({}),
      connection.collection('user_recommendations').deleteMany({}),
    ]);

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const adminUid = `fb-smoke-admin-${suffix}`;
    const prov1Uid = `fb-smoke-prov1-${suffix}`;
    const prov2Uid = `fb-smoke-prov2-${suffix}`;
    const tour1Uid = `fb-smoke-tour1-${suffix}`;
    const tour2Uid = `fb-smoke-tour2-${suffix}`;
    createdUids.push(adminUid, prov1Uid, prov2Uid, tour1Uid, tour2Uid);

    adminId = uuidv4();
    provider1UserId = uuidv4();
    provider2UserId = uuidv4();
    tourist1Id = uuidv4();
    tourist2Id = uuidv4();
    provider1ProfileId = uuidv4();
    provider2ProfileId = uuidv4();

    const now = new Date();
    await connection.collection('users').insertMany([
      {
        id: adminId,
        firebase_uid: adminUid,
        email: `admin-${suffix}@stb.local`,
        display_name: 'Admin Smoke',
        role: 'admin',
        status: 'active',
        social_active: false,
        created_at: now,
        updated_at: now,
      },
      {
        id: provider1UserId,
        firebase_uid: prov1Uid,
        email: `provider1-${suffix}@stb.local`,
        display_name: 'Provider One',
        role: 'provider',
        status: 'active',
        social_active: false,
        created_at: now,
        updated_at: now,
      },
      {
        id: provider2UserId,
        firebase_uid: prov2Uid,
        email: `provider2-${suffix}@stb.local`,
        display_name: 'Provider Two',
        role: 'provider',
        status: 'active',
        social_active: false,
        created_at: now,
        updated_at: now,
      },
      {
        id: tourist1Id,
        firebase_uid: tour1Uid,
        email: `tourist1-${suffix}@stb.local`,
        display_name: 'Tourist One',
        role: 'tourist',
        status: 'active',
        social_active: false,
        created_at: now,
        updated_at: now,
      },
      {
        id: tourist2Id,
        firebase_uid: tour2Uid,
        email: `tourist2-${suffix}@stb.local`,
        display_name: 'Tourist Two',
        role: 'tourist',
        status: 'active',
        social_active: false,
        created_at: now,
        updated_at: now,
      },
    ]);

    await connection.collection('provider_profiles').insertMany([
      {
        id: provider1ProfileId,
        user_id: provider1UserId,
        business_name: 'Sunrise Hotels Group',
        status: 'approved',
        created_at: now,
        updated_at: now,
      },
      {
        id: provider2ProfileId,
        user_id: provider2UserId,
        business_name: 'Riviera Villas Ltd',
        status: 'approved',
        created_at: now,
        updated_at: now,
      },
    ]);

    adminToken = makeDevJwt(adminUid, `admin-${suffix}@stb.local`, 'Admin Smoke');
    provider1Token = makeDevJwt(prov1Uid, `provider1-${suffix}@stb.local`, 'Provider One');
    provider2Token = makeDevJwt(prov2Uid, `provider2-${suffix}@stb.local`, 'Provider Two');
    tourist1Token = makeDevJwt(tour1Uid, `tourist1-${suffix}@stb.local`, 'Tourist One');
    tourist2Token = makeDevJwt(tour2Uid, `tourist2-${suffix}@stb.local`, 'Tourist Two');
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    if (createdUids.length > 0 && redisService) {
      await Promise.all(
        createdUids.splice(0, createdUids.length).map((uid) => redisService.del(`user_role_${uid}`)),
      );
    }
  });

  afterAll(async () => {
    if (connection) {
      await connection.dropDatabase();
    }
    await app?.close();
  });

  it('Endpoint #6: GET /api/general/get/locations/:id returns hydrated parent/children and 404 on invalid/missing ID', async () => {
    const parentId = await counterService.nextInt32Id('locations');
    const childId = await counterService.nextInt32Id('locations');

    await connection.collection('locations').insertMany([
      {
        id: parentId,
        name: 'Quảng Nam',
        slug: `quang-nam-${parentId}`,
        parent_id: null,
        image_url: '/storage/locations/quang-nam.jpg',
        is_popular: true,
        description: 'Tỉnh miền Trung',
        country_code: 'VN',
      },
      {
        id: childId,
        name: 'Hội An',
        slug: `hoi-an-${childId}`,
        parent_id: parentId,
        image_url: 'https://cdn.example.com/hoi-an.jpg',
        is_popular: true,
        description: 'Phố cổ Hội An',
        country_code: 'VN',
      },
    ]);

    const parentRes = await request(app.getHttpServer())
      .get(`/api/general/get/locations/${parentId}`)
      .expect(200);

    expect(parentRes.body.success).toBe(true);
    expect(parentRes.body.data).toMatchObject({
      id: parentId,
      name: 'Quảng Nam',
      slug: `quang-nam-${parentId}`,
      is_popular: true,
      country_code: 'VN',
      parent_id: null,
      parent: null,
      image_url: 'http://localhost:8001/storage/locations/quang-nam.jpg',
    });
    expect(parentRes.body.data.children).toHaveLength(1);
    expect(parentRes.body.data.children[0]).toMatchObject({
      id: childId,
      name: 'Hội An',
      parent_id: parentId,
    });

    const childRes = await request(app.getHttpServer())
      .get(`/api/general/get/locations/${childId}`)
      .expect(200);

    expect(childRes.body.success).toBe(true);
    expect(childRes.body.data.parent).toMatchObject({
      id: parentId,
      name: 'Quảng Nam',
    });
    expect(childRes.body.data.image_url).toBe('https://cdn.example.com/hoi-an.jpg');
    expect(childRes.body.data.children).toEqual([]);

    const missingRes = await request(app.getHttpServer())
      .get('/api/general/get/locations/999999')
      .expect(404);
    expect(missingRes.body).toEqual({
      success: false,
      message: 'Không tìm thấy địa điểm',
    });

    await request(app.getHttpServer())
      .get('/api/general/get/locations/not-an-int')
      .expect(404);
  });

  it('Endpoints #19 & #22: GET /api/internal/behavior/process-bulk and POST /api/internal/db/process-bulk run bulk recommendations with InternalTokenGuard', async () => {
    const loc1Id = await counterService.nextInt32Id('locations');
    const loc2Id = await counterService.nextInt32Id('locations');
    await connection.collection('locations').insertMany([
      {
        id: loc1Id,
        name: 'Đà Lạt',
        slug: `da-lat-${loc1Id}`,
        parent_id: null,
        is_popular: true,
        country_code: 'VN',
      },
      {
        id: loc2Id,
        name: 'Phú Quốc',
        slug: `phu-quoc-${loc2Id}`,
        parent_id: null,
        is_popular: true,
        country_code: 'VN',
      },
    ]);

    const catHotel = await counterService.nextInt32Id('categories');
    await connection.collection('categories').insertOne({
      id: catHotel,
      name: 'Lưu trú & Tour',
      slug: `cat-${catHotel}`,
    });

    const now = new Date();
    const dalatHotelId = uuidv4();
    const dalatTourId = uuidv4();
    const phuQuocTourId = uuidv4();
    const phuQuocHotelId = uuidv4();

    await connection.collection('services').insertMany([
      {
        id: dalatHotelId,
        provider_id: provider1ProfileId,
        location_id: loc1Id,
        category_id: catHotel,
        name: 'Dalat Palace Hotel',
        slug: `dalat-palace-${dalatHotelId.slice(0, 6)}`,
        type: 'hotel',
        status: 'active',
        base_price: 2000000,
        price_unit: 'per_night',
        rating_avg: 4.8,
        total_bookings: 25,
        media: [
          {
            id: uuidv4(),
            url: '/storage/services/dalat-hotel.jpg',
            is_cover: true,
            sort_order: 0,
            type: 'image',
          },
        ],
        deleted_at: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: dalatTourId,
        provider_id: provider1ProfileId,
        location_id: loc1Id,
        category_id: catHotel,
        name: 'Tour Langbiang',
        slug: `tour-langbiang-${dalatTourId.slice(0, 6)}`,
        type: 'tour',
        status: 'active',
        base_price: 550000,
        price_unit: 'per_person',
        rating_avg: 4.6,
        total_bookings: 18,
        media: [
          {
            id: uuidv4(),
            url: '/storage/services/dalat-tour.jpg',
            is_cover: true,
            sort_order: 0,
            type: 'image',
          },
        ],
        deleted_at: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: phuQuocTourId,
        provider_id: provider2ProfileId,
        location_id: loc2Id,
        category_id: catHotel,
        name: 'Tour 4 Đảo Phú Quốc',
        slug: `tour-pq-${phuQuocTourId.slice(0, 6)}`,
        type: 'tour',
        status: 'active',
        base_price: 900000,
        price_unit: 'per_person',
        rating_avg: 4.9,
        total_bookings: 50,
        media: [
          {
            id: uuidv4(),
            url: '/storage/services/pq-tour.jpg',
            is_cover: true,
            sort_order: 0,
            type: 'image',
          },
        ],
        deleted_at: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: phuQuocHotelId,
        provider_id: provider2ProfileId,
        location_id: loc2Id,
        category_id: catHotel,
        name: 'Phu Quoc Resort',
        slug: `resort-pq-${phuQuocHotelId.slice(0, 6)}`,
        type: 'hotel',
        status: 'active',
        base_price: 3500000,
        price_unit: 'per_night',
        rating_avg: 4.7,
        total_bookings: 12,
        media: [
          {
            id: uuidv4(),
            url: '/storage/services/pq-hotel.jpg',
            is_cover: true,
            sort_order: 0,
            type: 'image',
          },
        ],
        deleted_at: null,
        created_at: now,
        updated_at: now,
      },
    ]);

    // 1. Empty pending queue + missing token logs INTERNAL_AUTH_AUDIT in audit mode
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const emptyGetRes = await request(app.getHttpServer())
      .get('/api/internal/behavior/process-bulk')
      .expect(200);
    expect(emptyGetRes.body).toEqual({
      success: true,
      message: 'No pending behaviors',
      processed_users: 0,
    });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[INTERNAL_AUTH_AUDIT]'));

    // 2. Pending behavior >= 30 processed via GET /api/internal/behavior/process-bulk
    await connection.collection('user_behaviors').insertOne({
      id: await counterService.nextBigIntId('user_behaviors'),
      user_id: tourist1Id,
      location_id: loc1Id,
      action_type: 'view_service',
      service_type: 'tour',
      score: 45,
      tags: [],
      is_pending: true,
      created_at: now,
      updated_at: now,
    });

    // Low score (< 30) behavior for tourist2 should reset is_pending without creating recommendations
    await connection.collection('user_behaviors').insertOne({
      id: await counterService.nextBigIntId('user_behaviors'),
      user_id: tourist2Id,
      location_id: loc1Id,
      action_type: 'view_service',
      service_type: 'tour',
      score: 12,
      tags: [],
      is_pending: true,
      created_at: now,
      updated_at: now,
    });

    const getBulkRes = await request(app.getHttpServer())
      .get('/api/internal/behavior/process-bulk')
      .set('X-Internal-Token', internalSecret)
      .expect(200);
    expect(getBulkRes.body).toEqual({
      success: true,
      processed_users: 1,
    });

    const rec1 = await connection
      .collection('user_recommendations')
      .findOne({ user_id: tourist1Id });
    expect(rec1?.location_id).toBe(loc1Id);
    expect(rec1?.suggested_services?.map((s: any) => s.id)).toEqual(
      expect.arrayContaining([dalatHotelId, dalatTourId]),
    );
    expect(
      await connection.collection('user_recommendations').findOne({ user_id: tourist2Id }),
    ).toBeNull();
    expect(
      await connection.collection('user_behaviors').countDocuments({ is_pending: true }),
    ).toBe(0);

    // 3. Pending behavior processed via POST /api/internal/db/process-bulk (HTTP 200, not 201)
    await connection.collection('user_behaviors').insertOne({
      id: await counterService.nextBigIntId('user_behaviors'),
      user_id: tourist2Id,
      location_id: loc2Id,
      action_type: 'view_service',
      service_type: 'hotel',
      score: 60,
      tags: [],
      is_pending: true,
      created_at: now,
      updated_at: now,
    });

    const postBulkRes = await request(app.getHttpServer())
      .post('/api/internal/db/process-bulk')
      .set('X-Internal-Token', internalSecret)
      .expect(200);
    expect(postBulkRes.body).toEqual({
      success: true,
      processed_users: 1,
    });

    const rec2 = await connection
      .collection('user_recommendations')
      .findOne({ user_id: tourist2Id });
    expect(rec2?.location_id).toBe(loc2Id);
    expect(rec2?.suggested_services?.map((s: any) => s.id)).toEqual(
      expect.arrayContaining([phuQuocTourId, phuQuocHotelId]),
    );
    expect(
      await connection.collection('user_behaviors').countDocuments({ is_pending: true }),
    ).toBe(0);
  });

  it('Endpoints #14, #77, #78, #111-#114: Coupons Admin CRUD + Public list + My Coupons + Apply preview parity & RBAC', async () => {
    const futureValidUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const pastDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

    // 1. Auth & RBAC enforcement on Admin Coupons CRUD + Tourist Coupon endpoints
    await request(app.getHttpServer()).get('/api/coupons').expect(401);
    await request(app.getHttpServer())
      .post('/api/coupons/apply')
      .send({ code: 'ANY', order_amount: 100000 })
      .expect(401);
    await request(app.getHttpServer()).get('/api/admin/coupons').expect(401);
    await request(app.getHttpServer())
      .get('/api/admin/coupons')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/admin/coupons')
      .set('Authorization', `Bearer ${provider1Token}`)
      .send({ code: 'DENIED', type: 'fixed', discount_value: 50000 })
      .expect(403);

    // 2. Endpoint #112: POST /api/admin/coupons — create public percentage coupon (with cap) & Laravel 422 validation checks
    const invalidCreateCouponRes = await request(app.getHttpServer())
      .post('/api/admin/coupons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: '', type: 'fixed', discount_value: -10 })
      .expect(422);
    expect(invalidCreateCouponRes.body.success).toBe(false);
    expect(invalidCreateCouponRes.body.errors).toBeDefined();

    await request(app.getHttpServer())
      .post('/api/admin/coupons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'BAD_RANGE',
        type: 'fixed',
        discount_value: 10000,
        valid_from: futureValidUntil,
        valid_until: pastDate,
      })
      .expect(422);

    const createPublicRes = await request(app.getHttpServer())
      .post('/api/admin/coupons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'summer20',
        type: 'percent',
        discount_value: 20,
        max_discount: 150000,
        min_order_amount: 500000,
        usage_limit: 10,
        valid_until: futureValidUntil,
        is_public: true,
      })
      .expect(201);

    expect(createPublicRes.body.success).toBe(true);
    expect(createPublicRes.body.message).toBe('Tạo mã giảm giá thành công');
    expect(createPublicRes.body.data).toMatchObject({
      code: 'SUMMER20',
      type: 'percent',
      discount_value: 20,
      max_discount: 150000,
      min_order_amount: 500000,
      is_public: true,
      users: [],
    });
    const publicCouponId = createPublicRes.body.data.id;

    // Duplicate code check -> Laravel 422 unique:coupons,code parity
    const dupCreateRes = await request(app.getHttpServer())
      .post('/api/admin/coupons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'SUMMER20',
        type: 'fixed',
        discount_value: 10000,
      })
      .expect(422);
    expect(dupCreateRes.body.errors?.code).toBeDefined();

    // Create private coupon assigned only to tourist1 + insert extra public & expired coupons to test limit(6) & filters
    const createPrivateRes = await request(app.getHttpServer())
      .post('/api/admin/coupons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'VIP500K',
        type: 'fixed',
        discount_value: 500000,
        min_order_amount: 400000,
        is_public: false,
        assigned_users: [tourist1Id],
      })
      .expect(201);

    expect(createPrivateRes.body.data.is_public).toBe(false);
    expect(createPrivateRes.body.data.users).toHaveLength(1);
    expect(createPrivateRes.body.data.users[0]).toMatchObject({
      id: tourist1Id,
      display_name: 'Tourist One',
    });
    const privateCouponId = createPrivateRes.body.data.id;

    // Seed 6 additional active public coupons + 1 expired public coupon to verify limit(6) & order desc
    const baseMs = Date.now() - 120_000;
    const extraCoupons = [];
    for (let i = 1; i <= 6; i++) {
      extraCoupons.push({
        id: uuidv4(),
        code: `PUB_EXTRA_${i}`,
        type: 'fixed',
        discount_value: 25000,
        min_order_amount: 0,
        max_discount: null,
        usage_limit: null,
        used_count: 0,
        per_user_limit: null,
        valid_from: null,
        valid_until: new Date(Date.now() + 86400000),
        is_public: true,
        created_by: adminId,
        created_at: new Date(baseMs + i * 1000),
      });
    }
    const expiredCouponId = uuidv4();
    extraCoupons.push({
      id: expiredCouponId,
      code: 'EXPIRED_OLD',
      type: 'fixed',
      discount_value: 100000,
      min_order_amount: 0,
      max_discount: null,
      usage_limit: null,
      used_count: 0,
      per_user_limit: null,
      valid_from: null,
      valid_until: new Date(pastDate),
      is_public: true,
      created_by: adminId,
      created_at: new Date(),
    });
    await connection.collection('coupons').insertMany(extraCoupons);

    // 3. Endpoint #111: GET /api/admin/coupons (list + ?search=)
    const adminListAllRes = await request(app.getHttpServer())
      .get('/api/admin/coupons')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminListAllRes.body.success).toBe(true);
    expect(adminListAllRes.body.data).toHaveLength(9);

    const adminSearchRes = await request(app.getHttpServer())
      .get('/api/admin/coupons?search=VIP500')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminSearchRes.body.data).toHaveLength(1);
    expect(adminSearchRes.body.data[0].code).toBe('VIP500K');
    expect(adminSearchRes.body.data[0].users[0].id).toBe(tourist1Id);

    // 4. Endpoint #14: GET /api/general/get/coupons (Public active only, excludes private & expired, max 6, newest first)
    const generalCouponsRes = await request(app.getHttpServer())
      .get('/api/general/get/coupons')
      .expect(200);
    expect(generalCouponsRes.body.success).toBe(true);
    expect(generalCouponsRes.body.data).toHaveLength(6);
    const generalCodes = generalCouponsRes.body.data.map((c: any) => c.code);
    expect(generalCodes).toContain('SUMMER20');
    expect(generalCodes).not.toContain('VIP500K');
    expect(generalCodes).not.toContain('EXPIRED_OLD');

    // 5. Endpoint #77: GET /api/coupons (Tourist / Provider / Admin allowed; returns public + own personal coupons with availability flags)
    const myCouponsT1 = await request(app.getHttpServer())
      .get('/api/coupons')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .expect(200);
    expect(myCouponsT1.body.success).toBe(true);
    const vipT1 = myCouponsT1.body.data.find((c: any) => c.code === 'VIP500K');
    const expT1 = myCouponsT1.body.data.find((c: any) => c.code === 'EXPIRED_OLD');
    expect(vipT1).toMatchObject({ is_public: false, is_available: true, unavailability_reason: null });
    expect(expT1).toMatchObject({ is_available: false, unavailability_reason: 'Mã đã hết hạn' });

    const myCouponsT2 = await request(app.getHttpServer())
      .get('/api/coupons')
      .set('Authorization', `Bearer ${tourist2Token}`)
      .expect(200);
    expect(myCouponsT2.body.data.find((c: any) => c.code === 'VIP500K')).toBeUndefined();

    // Provider role also allowed per route middleware role:tourist,provider,admin
    await request(app.getHttpServer())
      .get('/api/coupons')
      .set('Authorization', `Bearer ${provider1Token}`)
      .expect(200);

    // 6. Endpoint #78: POST /api/coupons/apply — calculations & error guards without mutating used_count
    // 20% of 1,000,000 = 200,000 capped at max_discount = 150,000 -> total 850,000
    const applyPercentRes = await request(app.getHttpServer())
      .post('/api/coupons/apply')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ code: 'summer20', order_amount: 1000000 })
      .expect(200);
    expect(applyPercentRes.body).toEqual({
      success: true,
      data: {
        code: 'SUMMER20',
        discount_type: 'percent',
        discount_value: 20,
        discount_amount: 150000,
        total_amount: 850000,
      },
    });
    expect(
      (await connection.collection('coupons').findOne({ id: publicCouponId }))?.used_count,
    ).toBe(0);

    // Fixed coupon >= order_amount clamps total_amount at 0
    const applyFixedRes = await request(app.getHttpServer())
      .post('/api/coupons/apply')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ code: 'VIP500K', order_amount: 450000 })
      .expect(200);
    expect(applyFixedRes.body.data).toEqual({
      code: 'VIP500K',
      discount_type: 'fixed',
      discount_value: 500000,
      discount_amount: 450000,
      total_amount: 0,
    });

    // Unassigned tourist2 cannot apply private coupon (403)
    await request(app.getHttpServer())
      .post('/api/coupons/apply')
      .set('Authorization', `Bearer ${tourist2Token}`)
      .send({ code: 'VIP500K', order_amount: 1000000 })
      .expect(403);

    // Below min_order_amount -> 400
    await request(app.getHttpServer())
      .post('/api/coupons/apply')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ code: 'SUMMER20', order_amount: 100000 })
      .expect(400);

    // Expired coupon -> 400
    await request(app.getHttpServer())
      .post('/api/coupons/apply')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ code: 'EXPIRED_OLD', order_amount: 500000 })
      .expect(400);

    // Non-existent coupon -> 404
    await request(app.getHttpServer())
      .post('/api/coupons/apply')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ code: 'DOES_NOT_EXIST', order_amount: 500000 })
      .expect(404);

    // Invalid body -> Laravel 422 validation
    const applyInvalidRes = await request(app.getHttpServer())
      .post('/api/coupons/apply')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ code: 'SUMMER20', order_amount: -50 })
      .expect(422);
    expect(applyInvalidRes.body.errors?.order_amount).toBeDefined();

    // 7. Endpoint #113: PUT /api/admin/coupons/:id — duplicate code 422, update fields & detach pivot when turned public with assigned_users=[]
    await request(app.getHttpServer())
      .put(`/api/admin/coupons/${privateCouponId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'SUMMER20' })
      .expect(422);

    const updateRes = await request(app.getHttpServer())
      .put(`/api/admin/coupons/${privateCouponId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        discount_value: 300000,
        is_public: true,
        assigned_users: [],
      })
      .expect(200);
    expect(updateRes.body.success).toBe(true);
    expect(updateRes.body.message).toBe('Cập nhật mã giảm giá thành công');
    expect(updateRes.body.data).toMatchObject({
      id: privateCouponId,
      code: 'VIP500K',
      discount_value: 300000,
      is_public: true,
      users: [],
    });
    expect(
      await connection.collection('coupon_users').countDocuments({ coupon_id: privateCouponId }),
    ).toBe(0);

    // Non-existent ID -> 404
    await request(app.getHttpServer())
      .put(`/api/admin/coupons/${uuidv4()}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ discount_value: 100000 })
      .expect(404);

    // 8. Endpoint #114: DELETE /api/admin/coupons/:id — deletes coupon & cascades coupon_users
    await connection.collection('coupon_users').insertOne({
      id: uuidv4(),
      coupon_id: publicCouponId,
      user_id: tourist2Id,
      is_used: false,
      usage_count: 0,
      used_at: null,
    });

    const deleteRes = await request(app.getHttpServer())
      .delete(`/api/admin/coupons/${publicCouponId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(deleteRes.body).toEqual({
      success: true,
      message: 'Xóa mã giảm giá thành công',
    });
    expect(await connection.collection('coupons').findOne({ id: publicCouponId })).toBeNull();
    expect(
      await connection.collection('coupon_users').countDocuments({ coupon_id: publicCouponId }),
    ).toBe(0);

    // Deleting missing ID -> 404
    await request(app.getHttpServer())
      .delete(`/api/admin/coupons/${publicCouponId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
  });

  it('Endpoints #146 & #147: PUT & DELETE /api/provider/services/:id/room-types/:roomTypeId enforce RBAC, ownership, scoping & cleanup', async () => {
    const locId = await counterService.nextInt32Id('locations');
    const catId = await counterService.nextInt32Id('categories');
    await connection.collection('locations').insertOne({
      id: locId,
      name: 'Nha Trang',
      slug: `nha-trang-${locId}`,
      parent_id: null,
      country_code: 'VN',
    });
    await connection.collection('categories').insertOne({
      id: catId,
      name: 'Khách sạn',
      slug: `hotel-cat-${catId}`,
    });

    const now = new Date();
    const prov1ServiceId = uuidv4();
    const otherProv1ServiceId = uuidv4();
    await connection.collection('services').insertMany([
      {
        id: prov1ServiceId,
        provider_id: provider1ProfileId,
        location_id: locId,
        category_id: catId,
        name: 'Sunrise Grand Hotel',
        slug: `sunrise-grand-${prov1ServiceId.slice(0, 6)}`,
        type: 'hotel',
        status: 'active',
        base_price: 1800000,
        price_unit: 'per_night',
        media: [],
        deleted_at: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: otherProv1ServiceId,
        provider_id: provider1ProfileId,
        location_id: locId,
        category_id: catId,
        name: 'Sunrise Annex Hotel',
        slug: `sunrise-annex-${otherProv1ServiceId.slice(0, 6)}`,
        type: 'hotel',
        status: 'active',
        base_price: 1200000,
        price_unit: 'per_night',
        media: [],
        deleted_at: null,
        created_at: now,
        updated_at: now,
      },
    ]);

    const roomType1Id = uuidv4();
    const otherRoomTypeId = uuidv4();
    await connection.collection('hotel_room_types').insertMany([
      {
        id: roomType1Id,
        service_id: prov1ServiceId,
        name: 'Deluxe Ocean View',
        rank: 'deluxe',
        description: 'Phòng hướng biển',
        base_price: 2200000,
        inventory: 5,
        total_bedrooms: 1,
        total_bathrooms: 1,
        capacity_adults: 2,
        amenities: ['WiFi', 'Balcony'],
        images: ['/storage/rooms/rt1.jpg'],
        status: 'active',
        created_at: now,
        updated_at: now,
      },
      {
        id: otherRoomTypeId,
        service_id: otherProv1ServiceId,
        name: 'Standard Annex Room',
        rank: 'standard',
        description: 'Phòng tiêu chuẩn',
        base_price: 1200000,
        inventory: 3,
        total_bedrooms: 1,
        total_bathrooms: 1,
        capacity_adults: 2,
        amenities: ['WiFi'],
        images: [],
        status: 'active',
        created_at: now,
        updated_at: now,
      },
    ]);

    // 1. Auth & RBAC guards
    await request(app.getHttpServer())
      .put(`/api/provider/services/${prov1ServiceId}/room-types/${roomType1Id}`)
      .send({ name: 'Unauth Edit' })
      .expect(401);
    await request(app.getHttpServer())
      .delete(`/api/provider/services/${prov1ServiceId}/room-types/${roomType1Id}`)
      .expect(401);

    await request(app.getHttpServer())
      .put(`/api/provider/services/${prov1ServiceId}/room-types/${roomType1Id}`)
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ name: 'Tourist Forbidden' })
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/api/provider/services/${prov1ServiceId}/room-types/${roomType1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);

    // 2. Cross-provider ownership isolation
    await request(app.getHttpServer())
      .put(`/api/provider/services/${prov1ServiceId}/room-types/${roomType1Id}`)
      .set('Authorization', `Bearer ${provider2Token}`)
      .send({ name: 'Provider2 Steal' })
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/api/provider/services/${prov1ServiceId}/room-types/${roomType1Id}`)
      .set('Authorization', `Bearer ${provider2Token}`)
      .expect(403);

    // 3. Service scoping (roomType belonging to another service -> 404) & invalid payload validation -> Laravel 422
    await request(app.getHttpServer())
      .put(`/api/provider/services/${prov1ServiceId}/room-types/${otherRoomTypeId}`)
      .set('Authorization', `Bearer ${provider1Token}`)
      .send({ name: 'Wrong Service Room' })
      .expect(404);

    const invalidRoomRes = await request(app.getHttpServer())
      .put(`/api/provider/services/${prov1ServiceId}/room-types/${roomType1Id}`)
      .set('Authorization', `Bearer ${provider1Token}`)
      .send({ base_price: -100, inventory: 0, status: 'bogus' })
      .expect(422);
    expect(invalidRoomRes.body.success).toBe(false);
    expect(invalidRoomRes.body.errors).toBeDefined();

    // 4. Endpoint #146: PUT /api/provider/services/:id/room-types/:roomTypeId — partial update preserves untouched fields
    const updateRtRes = await request(app.getHttpServer())
      .put(`/api/provider/services/${prov1ServiceId}/room-types/${roomType1Id}`)
      .set('Authorization', `Bearer ${provider1Token}`)
      .send({
        name: 'VIP Ocean Suite',
        rank: 'vip',
        base_price: 3500000,
        inventory: 8,
        status: 'inactive',
      })
      .expect(200);

    expect(updateRtRes.body.success).toBe(true);
    expect(updateRtRes.body.message).toBe('Cập nhật loại phòng thành công.');
    expect(updateRtRes.body.data).toMatchObject({
      id: roomType1Id,
      service_id: prov1ServiceId,
      name: 'VIP Ocean Suite',
      rank: 'vip',
      description: 'Phòng hướng biển',
      base_price: 3500000,
      inventory: 8,
      capacity_adults: 2,
      amenities: ['WiFi', 'Balcony'],
      status: 'inactive',
    });

    const rtInDb = await connection.collection('hotel_room_types').findOne({ id: roomType1Id });
    expect(rtInDb?.name).toBe('VIP Ocean Suite');
    expect(rtInDb?.base_price).toBe(3500000);
    expect(rtInDb?.status).toBe('inactive');

    // 5. Endpoint #147: DELETE /api/provider/services/:id/room-types/:roomTypeId — delete scoped + 404 on wrong service/re-delete
    await request(app.getHttpServer())
      .delete(`/api/provider/services/${prov1ServiceId}/room-types/${otherRoomTypeId}`)
      .set('Authorization', `Bearer ${provider1Token}`)
      .expect(404);

    const deleteRtRes = await request(app.getHttpServer())
      .delete(`/api/provider/services/${prov1ServiceId}/room-types/${roomType1Id}`)
      .set('Authorization', `Bearer ${provider1Token}`)
      .expect(200);
    expect(deleteRtRes.body).toEqual({
      success: true,
      message: 'Đã xóa loại phòng thành công.',
    });

    expect(await connection.collection('hotel_room_types').findOne({ id: roomType1Id })).toBeNull();
    // Other service's room type remains untouched
    expect(
      await connection.collection('hotel_room_types').findOne({ id: otherRoomTypeId }),
    ).not.toBeNull();

    // Re-deleting removed room type returns 404
    await request(app.getHttpServer())
      .delete(`/api/provider/services/${prov1ServiceId}/room-types/${roomType1Id}`)
      .set('Authorization', `Bearer ${provider1Token}`)
      .expect(404);
  });
});
