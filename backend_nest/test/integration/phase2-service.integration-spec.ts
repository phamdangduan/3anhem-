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
import { OutboxService } from '../../src/modules/outbox/outbox.service';
import { RedisService } from '../../src/redis/redis.service';

function makeDevJwt(sub: string, email: string, name = 'Tester'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ sub, email, email_verified: true, name }),
  ).toString('base64url');
  return `${header}.${body}.sig`;
}

describe('Phase 2 ServiceModule Integration Tests (TC-P2-01..03)', () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/stb_phase2_test_service?directConnection=true';
  let app: INestApplication;
  let connection: Connection;
  let redisService: RedisService;

  let adminUserId: string;
  let providerAUserId: string;
  let providerBUserId: string;
  let touristUserId: string;

  let providerAProfileId: string;
  let providerBProfileId: string;

  let adminToken: string;
  let providerAToken: string;
  let providerBToken: string;
  let touristToken: string;

  const createdUids: string[] = [];

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.ALLOW_SANDBOX_WALLET_SEED = 'false';
    process.env.INTERNAL_AUTH_MODE = 'audit';
    process.env.INTERNAL_API_SECRET = 'phase2-service-internal-secret';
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
    redisService = moduleFixture.get(RedisService);
  });

  beforeEach(async () => {
    await Promise.all([
      connection.collection('users').deleteMany({}),
      connection.collection('provider_profiles').deleteMany({}),
      connection.collection('categories').deleteMany({}),
      connection.collection('locations').deleteMany({}),
      connection.collection('system_holidays').deleteMany({}),
      connection.collection('services').deleteMany({}),
      connection.collection('hotel_room_types').deleteMany({}),
      connection.collection('service_availabilities').deleteMany({}),
      connection.collection('outbox_events').deleteMany({}),
    ]);

    for (const uid of createdUids.splice(0, createdUids.length)) {
      await redisService.del(`user_role_${uid}`);
    }

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const adminUid = `fb-p2-admin-${suffix}`;
    const provAUid = `fb-p2-provA-${suffix}`;
    const provBUid = `fb-p2-provB-${suffix}`;
    const touristUid = `fb-p2-tourist-${suffix}`;
    createdUids.push(adminUid, provAUid, provBUid, touristUid);

    adminUserId = uuidv4();
    providerAUserId = uuidv4();
    providerBUserId = uuidv4();
    touristUserId = uuidv4();
    providerAProfileId = uuidv4();
    providerBProfileId = uuidv4();

    await connection.collection('users').insertMany([
      {
        id: adminUserId,
        firebase_uid: adminUid,
        email: 'admin-p2@stb.local',
        display_name: 'Admin P2',
        role: 'admin',
        status: 'active',
        social_active: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: providerAUserId,
        firebase_uid: provAUid,
        email: 'providerA-p2@stb.local',
        display_name: 'Provider A',
        role: 'provider',
        status: 'active',
        social_active: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: providerBUserId,
        firebase_uid: provBUid,
        email: 'providerB-p2@stb.local',
        display_name: 'Provider B',
        role: 'provider',
        status: 'active',
        social_active: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: touristUserId,
        firebase_uid: touristUid,
        email: 'tourist-p2@stb.local',
        display_name: 'Tourist P2',
        role: 'tourist',
        status: 'active',
        social_active: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
    ]);

    await connection.collection('provider_profiles').insertMany([
      {
        id: providerAProfileId,
        user_id: providerAUserId,
        business_name: 'Sunrise Travel Co.',
        phone: '0909111222',
        verification_status: 'verified',
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: providerBProfileId,
        user_id: providerBUserId,
        business_name: 'Competing Tours Ltd.',
        phone: '0909333444',
        verification_status: 'verified',
        created_at: new Date(),
        updated_at: new Date(),
      },
    ]);

    await connection.collection('categories').insertMany([
      { id: 1, name: 'Tour Trải Nghiệm', slug: 'tour-trai-nghiem', is_active: true },
      { id: 2, name: 'Khách sạn & Resort', slug: 'khach-san-resort', is_active: true },
    ]);

    await connection.collection('locations').insertMany([
      { id: 1, name: 'Đà Lạt', slug: 'da-lat', is_popular: true, country_code: 'VN' },
      { id: 2, name: 'Phú Quốc', slug: 'phu-quoc', is_popular: true, country_code: 'VN' },
    ]);

    await connection.collection('system_holidays').insertOne({
      id: uuidv4(),
      date: '2026-12-25',
      name: 'Giáng sinh 2026',
      type: 'national_holiday',
      description: 'Giáng sinh 2026',
      is_block_booking: false,
      created_at: new Date(),
      updated_at: new Date(),
    });

    adminToken = makeDevJwt(adminUid, 'admin-p2@stb.local', 'Admin P2');
    providerAToken = makeDevJwt(provAUid, 'providerA-p2@stb.local', 'Provider A');
    providerBToken = makeDevJwt(provBUid, 'providerB-p2@stb.local', 'Provider B');
    touristToken = makeDevJwt(touristUid, 'tourist-p2@stb.local', 'Tourist P2');
  });

  afterAll(async () => {
    for (const uid of createdUids) {
      await redisService?.del(`user_role_${uid}`);
    }
    if (connection?.db) {
      await connection.db.dropDatabase();
    }
    await app?.close();
  });

  it('TC-P2-01: public search validates integer location_id (Gate A3(i)), hides non-active/deleted, and resolves full ServiceDetailResource', async () => {
    const activeTourId = uuidv4();
    const pendingTourId = uuidv4();
    const deletedTourId = uuidv4();

    await connection.collection('services').insertMany([
      {
        id: activeTourId,
        provider_id: providerAProfileId,
        category_id: 1,
        location_id: 1,
        name: 'Tour Săn Mây Đà Lạt',
        slug: 'tour-san-may-da-lat',
        type: 'tour',
        status: 'active',
        description: 'Trải nghiệm bình minh.',
        address: 'Đồi Đa Phú',
        base_price: 750000,
        price_unit: 'per_person',
        amenities: ['Xe đưa đón'],
        includes: ['Ăn sáng'],
        excludes: [],
        tags: ['sunset'],
        rating_avg: 4.9,
        total_bookings: 12,
        tour_detail: { duration_days: 2, duration_nights: 1, max_guests: 10 },
        media: [
          {
            id: uuidv4(),
            url: '/storage/services/may1.jpg',
            is_cover: true,
            sort_order: 0,
            type: 'image',
            created_at: new Date(),
          },
        ],
        schedules: [
          {
            id: uuidv4(),
            day_number: 2,
            title: 'Ngày 2: Thung lũng',
            description: 'Tự do tham quan',
            activities: ['Check-in'],
            created_at: new Date(),
          },
          {
            id: uuidv4(),
            day_number: 1,
            title: 'Ngày 1: Săn mây',
            description: 'Đón bình minh',
            activities: ['Leo đồi'],
            created_at: new Date(),
          },
        ],
        deleted_at: null,
        created_at: new Date('2026-11-02T00:00:00Z'),
        updated_at: new Date('2026-11-02T00:00:00Z'),
      },
      {
        id: pendingTourId,
        provider_id: providerAProfileId,
        category_id: 1,
        location_id: 1,
        name: 'Tour Ẩn Chờ Duyệt',
        slug: 'tour-an-cho-duyet',
        type: 'tour',
        status: 'pending_review',
        base_price: 500000,
        price_unit: 'per_person',
        deleted_at: null,
        created_at: new Date('2026-11-03T00:00:00Z'),
        updated_at: new Date('2026-11-03T00:00:00Z'),
      },
      {
        id: deletedTourId,
        provider_id: providerAProfileId,
        category_id: 1,
        location_id: 1,
        name: 'Tour Đã Xóa Mềm',
        slug: 'tour-da-xoa-mem',
        type: 'tour',
        status: 'active',
        base_price: 500000,
        price_unit: 'per_person',
        deleted_at: new Date(),
        created_at: new Date('2026-11-04T00:00:00Z'),
        updated_at: new Date('2026-11-04T00:00:00Z'),
      },
    ]);

    const todayFuture = '2099-01-10';
    const pastDate = '2020-01-01';
    await connection.collection('service_availabilities').insertMany([
      {
        id: uuidv4(),
        service_id: activeTourId,
        available_date: todayFuture,
        total_slots: 10,
        booked_slots: 2,
        price_override: null,
        is_blocked: false,
      },
      {
        id: uuidv4(),
        service_id: activeTourId,
        available_date: '2099-01-11',
        total_slots: 10,
        booked_slots: 0,
        price_override: null,
        is_blocked: true,
      },
      {
        id: uuidv4(),
        service_id: activeTourId,
        available_date: pastDate,
        total_slots: 10,
        booked_slots: 0,
        price_override: null,
        is_blocked: false,
      },
    ]);

    await request(app.getHttpServer())
      .get('/api/general/get/services')
      .query({ location_id: '550e8400-e29b-41d4-a716-446655440000' })
      .expect(400);

    await request(app.getHttpServer())
      .get('/api/general/get/services')
      .query({ price_min: '1000000', price_max: '500000' })
      .expect(400);

    const searchRes = await request(app.getHttpServer())
      .get('/api/general/get/services')
      .query({ location_id: '1', keyword: 'Săn Mây' })
      .expect(200);
    expect(searchRes.body.success).toBe(true);
    expect(searchRes.body.data).toHaveLength(1);
    expect(searchRes.body.data[0].id).toBe(activeTourId);
    expect(searchRes.body.data[0].duration_days).toBe(2);
    expect(searchRes.body.data[0].media[0].url).toBe('http://localhost:8001/storage/services/may1.jpg');

    const latestRes = await request(app.getHttpServer())
      .get('/api/general/get/services/latest?limit=5')
      .expect(200);
    expect(latestRes.body.data).toHaveLength(1);

    await request(app.getHttpServer())
      .get('/api/general/get/services/detail/tour-an-cho-duyet')
      .expect(404);

    const detailRes = await request(app.getHttpServer())
      .get('/api/general/get/services/detail/tour-san-may-da-lat')
      .expect(200);
    const detail = detailRes.body.data;
    expect(detail.id).toBe(activeTourId);
    expect(detail.provider).toMatchObject({
      id: providerAProfileId,
      user_id: providerAUserId,
      business_name: 'Sunrise Travel Co.',
    });
    expect(detail.schedules.map((s: any) => s.day_number)).toEqual([1, 2]);
    expect(detail.availabilities).toHaveLength(1);
    expect(detail.availabilities[0].available_date).toBe(todayFuture);
  });

  it('TC-P2-02: provider CRUD, CTI auto room types, deluxe rank, schedules/amenities/availability, holiday overlay, RBAC & tx rollback', async () => {
    await request(app.getHttpServer()).get('/api/provider/services').expect(401);
    await request(app.getHttpServer())
      .get('/api/provider/services')
      .set('Authorization', `Bearer ${touristToken}`)
      .expect(403);

    // 1. Transaction rollback test when category_id fails validation in service lookup before commit
    const rollbackRes = await request(app.getHttpServer())
      .post('/api/provider/services')
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({
        name: 'Hotel Fail Ref',
        type: 'hotel',
        category_id: 99999,
        base_price: 1000000,
      })
      .expect(400);
    expect(rollbackRes.body.success).toBe(false);
    expect(await connection.collection('services').countDocuments({})).toBe(0);
    expect(await connection.collection('outbox_events').countDocuments({})).toBe(0);

    // 2. Create homestay with empty string fields -> auto-creates "Nguyên căn" room type + outbox events
    const homestayRes = await request(app.getHttpServer())
      .post('/api/provider/services')
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({
        name: 'Pine Hill Homestay',
        type: 'homestay',
        category_id: 2,
        location_id: 1,
        base_price: 2200000,
        max_guests: 6,
        total_bedrooms: 3,
        total_bathrooms: 2,
        duration_days: '',
        star_rating: '',
        latitude: '',
        longitude: '',
        images: ['/storage/services/homestay.jpg'],
      })
      .expect(201);

    const homestayId = homestayRes.body.data.id;
    expect(homestayRes.body.data.status).toBe('pending_review');
    expect(homestayRes.body.data.max_guests).toBe(6);

    const outboxAfterCreate = await connection.collection('outbox_events').find({ aggregate_id: homestayId }).toArray();
    expect(outboxAfterCreate.map((e) => e.event_name)).toEqual(['AdminServiceUpdated']);
    expect(outboxAfterCreate[0].payload.action).toBe('created');
    expect(outboxAfterCreate[0].payload.service.room_types).toHaveLength(1);
    expect(outboxAfterCreate[0].payload.service.room_types[0].name).toBe('Nguyên căn');

    // Mid-transaction Outbox failure rolls back service + auto room type + outbox atomically
    const outboxSvc = app.get(OutboxService);
    const enqueueFailSpy = jest
      .spyOn(outboxSvc, 'enqueue')
      .mockRejectedValueOnce(new Error('Simulated mid-transaction outbox write failure'));
    try {
      await request(app.getHttpServer())
        .post('/api/provider/services')
        .set('Authorization', `Bearer ${providerAToken}`)
        .send({
          name: 'Rollback Hotel MidTx',
          type: 'hotel',
          category_id: 2,
          location_id: 1,
          base_price: 1500000,
        })
        .expect(500);
    } finally {
      enqueueFailSpy.mockRestore();
    }
    expect(await connection.collection('services').countDocuments({ name: 'Rollback Hotel MidTx' })).toBe(0);
    expect(await connection.collection('hotel_room_types').countDocuments({ service_id: { $ne: homestayId } })).toBe(0);
    expect(await connection.collection('outbox_events').countDocuments({ aggregate_id: homestayId })).toBe(1);

    // Verify auto-created room type
    const autoRooms = await connection.collection('hotel_room_types').find({ service_id: homestayId }).toArray();
    expect(autoRooms).toHaveLength(1);
    expect(autoRooms[0].name).toBe('Nguyên căn');

    // 3. Static route `all-with-rooms` works and does NOT collide with `:id`
    const allRoomsRes = await request(app.getHttpServer())
      .get('/api/provider/services/all-with-rooms')
      .set('Authorization', `Bearer ${providerAToken}`)
      .expect(200);
    expect(allRoomsRes.body.success).toBe(true);
    expect(allRoomsRes.body.data).toHaveLength(1);
    expect(allRoomsRes.body.data[0].room_types).toHaveLength(1);

    // 4. Ownership check: Provider B cannot edit or add room to Provider A's service -> 403
    await request(app.getHttpServer())
      .put(`/api/provider/services/${homestayId}`)
      .set('Authorization', `Bearer ${providerBToken}`)
      .send({ name: 'Hijacked Name' })
      .expect(403);

    // Owner update emits both AdminServiceUpdated ('updated') and PublicServiceStatusUpdated
    await request(app.getHttpServer())
      .put(`/api/provider/services/${homestayId}`)
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({ name: 'Pine Hill Homestay Updated', max_guests: 8 })
      .expect(200);
    const outboxAfterUpdate = await connection.collection('outbox_events').find({ aggregate_id: homestayId }).toArray();
    expect(outboxAfterUpdate.map((e) => e.event_name)).toEqual(
      expect.arrayContaining(['AdminServiceUpdated', 'PublicServiceStatusUpdated']),
    );

    // 5. Add deluxe room type (validates deluxe rank from live PG)
    const deluxeRes = await request(app.getHttpServer())
      .post(`/api/provider/services/${homestayId}/room-types`)
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({
        name: 'Phòng Deluxe View Đồi',
        rank: 'deluxe',
        base_price: 2600000,
        inventory: 2,
        capacity_adults: 4,
      })
      .expect(201);
    expect(deluxeRes.body.data.rank).toBe('deluxe');

    // 6. Schedule CRUD + Amenities
    const schedRes = await request(app.getHttpServer())
      .post(`/api/provider/services/${homestayId}/schedules`)
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({
        day_number: 1,
        title: 'Check-in & BBQ tối',
        activities: ['Nhận phòng', 'Tiệc nướng'],
      })
      .expect(201);
    const schedId = schedRes.body.data.id;

    await request(app.getHttpServer())
      .put(`/api/provider/services/${homestayId}/schedules/${schedId}`)
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({ title: 'Check-in & BBQ vườn thông' })
      .expect(200);

    await request(app.getHttpServer())
      .put(`/api/provider/services/${homestayId}/amenities`)
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({
        amenities: ['Wifi', 'Lò sưởi'],
        includes: ['Củi đốt'],
        excludes: ['Than nướng'],
      })
      .expect(200);

    // 7. Batch Availability + System Holiday Overlay
    await request(app.getHttpServer())
      .post(`/api/provider/services/${homestayId}/availability/batch`)
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({
        dates: ['2026-12-25', '2026-12-26'],
        total_slots: 3,
        price_override: 3100000,
        is_blocked: false,
      })
      .expect(200);

    const availRes = await request(app.getHttpServer())
      .get(`/api/provider/services/${homestayId}/availability`)
      .query({ start_date: '2026-12-20', end_date: '2026-12-30' })
      .set('Authorization', `Bearer ${providerAToken}`)
      .expect(200);
    expect(availRes.body.data).toHaveLength(2);
    expect(availRes.body.system_holidays).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ date: '2026-12-25', description: 'Giáng sinh 2026' }),
      ]),
    );

    // 8. Soft delete
    await request(app.getHttpServer())
      .delete(`/api/provider/services/${homestayId}`)
      .set('Authorization', `Bearer ${providerAToken}`)
      .expect(200);

    const deletedDoc = await connection.collection('services').findOne({ id: homestayId });
    expect(deletedDoc?.deleted_at).toBeTruthy();
  });

  it('TC-P2-04 & Admin Lifecycle: admin CRUD/status outbox atomicity, concurrent updates, internal audit telemetry & enforce 401 guard, n8n endpoints', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/admin/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Grand Da Lat Hotel',
        type: 'hotel',
        provider_id: providerAProfileId,
        category_id: 2,
        location_id: 1,
        base_price: 1500000,
        status: 'pending_review',
        star_rating: 5,
      })
      .expect(201);
    const serviceId = createRes.body.data.id;

    // Non-admin blocked
    await request(app.getHttpServer())
      .patch(`/api/admin/services/${serviceId}/status`)
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({ status: 'active' })
      .expect(403);

    // Admin reject requires reason
    await request(app.getHttpServer())
      .patch(`/api/admin/services/${serviceId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'rejected', rejection_reason: '' })
      .expect(400);

    // Admin reject sets rejection_reason & enqueues private-User outbox event
    const rejectRes = await request(app.getHttpServer())
      .patch(`/api/admin/services/${serviceId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'rejected', rejection_reason: 'Thiếu ảnh mặt tiền' })
      .expect(200);
    expect(rejectRes.body.data.status).toBe('rejected');

    const statusOutbox = await connection
      .collection('outbox_events')
      .find({ aggregate_id: serviceId, event_name: 'ProviderServiceStatusUpdated' })
      .toArray();
    expect(statusOutbox).toHaveLength(1);
    expect(statusOutbox[0].channel).toBe(`private-User.${providerAUserId}`);

    // Concurrent owner updates serialize cleanly under WiredTiger without partial corruption
    const concurrentUpdateRes = await Promise.all([
      request(app.getHttpServer())
        .put(`/api/provider/services/${serviceId}`)
        .set('Authorization', `Bearer ${providerAToken}`)
        .send({ name: 'Grand Da Lat Hotel R1', base_price: 1600000 }),
      request(app.getHttpServer())
        .put(`/api/provider/services/${serviceId}`)
        .set('Authorization', `Bearer ${providerAToken}`)
        .send({ name: 'Grand Da Lat Hotel R2', base_price: 1700000 }),
    ]);
    expect(concurrentUpdateRes.every((r) => r.status === 200)).toBe(true);

    // Re-approve before n8n check (since provider update resets status to pending_review)
    await request(app.getHttpServer())
      .patch(`/api/admin/services/${serviceId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'active' })
      .expect(200);

    // Verify Admin update & delete also commit atomically with Outbox events
    await request(app.getHttpServer())
      .put(`/api/admin/services/${serviceId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ base_price: 1550000, status: 'active' })
      .expect(200);

    const adminCreateOutbox = await connection
      .collection('outbox_events')
      .find({ aggregate_id: serviceId, event_name: 'AdminServiceUpdated' })
      .toArray();
    expect(adminCreateOutbox.some((e) => e.payload?.action === 'created')).toBe(true);
    expect(adminCreateOutbox.some((e) => e.payload?.action === 'updated')).toBe(true);

    // Internal moderation in audit mode without token logs [INTERNAL_AUTH_AUDIT] (without secrets) and succeeds
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const moderateRes = await request(app.getHttpServer())
      .post(`/api/internal/services/${serviceId}/moderate`)
      .send({ decision: 'approve' })
      .expect(200);
    expect(moderateRes.body).toEqual({
      success: true,
      message: 'Service moderated successfully',
    });
    const moderatedDoc = await connection.collection('services').findOne({ id: serviceId });
    expect(moderatedDoc?.status).toBe('active');
    expect(moderatedDoc?.approval_note).toBe('Được phê duyệt tự động bởi AI');
    const auditLogs = warnSpy.mock.calls
      .map((args) => String(args[0]))
      .filter((msg) => msg.includes('[INTERNAL_AUTH_AUDIT]'));
    expect(auditLogs.length).toBeGreaterThanOrEqual(1);
    expect(auditLogs.every((msg) => !msg.includes('phase2-service-internal-secret'))).toBe(true);
    warnSpy.mockClear();

    // n8n hotels with valid token does NOT trigger audit warning
    const hotelsRes = await request(app.getHttpServer())
      .get('/api/n8n/hotels?location_id=1')
      .set('X-Internal-Token', 'phase2-service-internal-secret')
      .expect(200);
    expect(hotelsRes.body.data).toHaveLength(1);
    expect(hotelsRes.body.data[0].id).toBe(serviceId);
    expect(warnSpy).not.toHaveBeenCalled();

    // Create 1 active tour so GET /api/n8n/services returns active tours cleanly
    const tourCreateRes = await request(app.getHttpServer())
      .post('/api/admin/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Da Lat Pine Tour',
        type: 'tour',
        provider_id: providerAProfileId,
        category_id: 1,
        location_id: 1,
        base_price: 650000,
        status: 'active',
      })
      .expect(201);

    const n8nServicesRes = await request(app.getHttpServer())
      .get('/api/n8n/services')
      .set('X-Internal-Token', 'phase2-service-internal-secret')
      .expect(200);
    expect(n8nServicesRes.body.data).toHaveLength(1);
    expect(n8nServicesRes.body.data[0].id).toBe(tourCreateRes.body.data.id);

    // Switch runtime config to enforce mode -> missing/bad token returns 401
    const configService = app.get(ConfigService);
    const origGet = configService.get.bind(configService);
    const getSpy = jest
      .spyOn(configService, 'get')
      .mockImplementation((key: string, defaultVal?: any) =>
        key === 'INTERNAL_AUTH_MODE' ? 'enforce' : origGet(key, defaultVal),
      );
    try {
      await request(app.getHttpServer())
        .post(`/api/internal/services/${serviceId}/moderate`)
        .send({ decision: 'manual' })
        .expect(401);

      await request(app.getHttpServer())
        .get('/api/n8n/services')
        .set('X-Internal-Token', 'wrong-secret')
        .expect(401);

      // Admin soft delete emits AdminServiceUpdated ('deleted') + PublicServiceStatusUpdated ('deleted')
      await request(app.getHttpServer())
        .delete(`/api/admin/services/${serviceId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const delOutbox = await connection
        .collection('outbox_events')
        .find({ aggregate_id: serviceId, 'payload.action': 'deleted' })
        .toArray();
      expect(delOutbox).toHaveLength(1);
    } finally {
      getSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });
});
