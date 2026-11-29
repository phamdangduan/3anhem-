import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { Connection } from 'mongoose';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { AppModule } from '../../src/app.module';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { validateEnv } from '../../src/config/env.validation';
import { LEGACY_ANOMALOUS_RECORD } from '../../src/modules/booking/quarantine.constants';
import { ReviewService } from '../../src/modules/review/review.service';
import { RedisService } from '../../src/redis/redis.service';

function makeDevJwt(sub: string, email: string, name = 'Tester'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ sub, email, email_verified: true, name }),
  ).toString('base64url');
  return `${header}.${body}.sig`;
}

describe('Phase 5 Wave 5.2 Review & Report Integration Tests', () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/stb_phase5_wave2_test?directConnection=true';
  let app: INestApplication;
  let connection: Connection;
  let redisService: RedisService;
  let reviewService: ReviewService;

  let adminId: string;
  let providerAUserId: string;
  let providerAProfileId: string;
  let providerBUserId: string;
  let providerBProfileId: string;
  let tourist1Id: string;
  let tourist2Id: string;
  let strangerId: string;

  let adminToken: string;
  let providerAToken: string;
  let providerBToken: string;
  let tourist1Token: string;
  let tourist2Token: string;
  let strangerToken: string;

  let serviceAId: string;
  let serviceASlug: string;
  let serviceBId: string;
  let booking1Id: string;
  let booking2Id: string;

  const createdUids: string[] = [];

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.ALLOW_SANDBOX_WALLET_SEED = 'false';
    process.env.INTERNAL_AUTH_MODE = 'audit';
    process.env.INTERNAL_API_SECRET = 'phase5-w2-internal-secret';
    process.env.MONGODB_URI = testDbUri;
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '6379';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    process.env.APP_URL = 'http://localhost:8001';
    process.env.GEMINI_ENABLED = 'false';
    process.env.MAIL_ENABLED = 'false';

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
    reviewService = moduleFixture.get(ReviewService);
  });

  beforeEach(async () => {
    await Promise.all([
      connection.collection('users').deleteMany({}),
      connection.collection('provider_profiles').deleteMany({}),
      connection.collection('categories').deleteMany({}),
      connection.collection('locations').deleteMany({}),
      connection.collection('services').deleteMany({}),
      connection.collection('hotel_room_types').deleteMany({}),
      connection.collection('service_availabilities').deleteMany({}),
      connection.collection('bookings').deleteMany({}),
      connection.collection('quarantined_bookings').deleteMany({}),
      connection.collection('reviews').deleteMany({}),
      connection.collection('reports').deleteMany({}),
    ]);

    for (const uid of createdUids.splice(0, createdUids.length)) {
      await redisService.del(`user_role_${uid}`);
    }

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const now = new Date();

    const makeUser = async (
      role: 'tourist' | 'provider' | 'admin',
      name: string,
      emailPrefix: string,
      avatarUrl: string | null = null,
    ) => {
      const id = uuidv4();
      const uid = `fb-${emailPrefix}-${suffix}`;
      const email = `${emailPrefix}-${suffix}@stb.local`;
      createdUids.push(uid);
      await connection.collection('users').insertOne({
        id,
        firebase_uid: uid,
        email,
        display_name: name,
        avatar_url: avatarUrl,
        role,
        status: 'active',
        social_active: false,
        created_at: now,
        updated_at: now,
      });
      return { id, token: makeDevJwt(uid, email, name) };
    };

    const admin = await makeUser('admin', 'Admin Moderator', 'admin');
    const provA = await makeUser('provider', 'Chu So Huu A', 'prova');
    const provB = await makeUser('provider', 'Chu So Huu B', 'provb');
    const t1 = await makeUser('tourist', 'Nguyen Van A', 't1', '/images/users/t1.jpg');
    const t2 = await makeUser('tourist', 'Tran Thi B', 't2', 'https://cdn.example.com/t2.png');
    const str = await makeUser('tourist', 'Nguoi La', 'stranger');

    adminId = admin.id;
    adminToken = admin.token;
    providerAUserId = provA.id;
    providerAToken = provA.token;
    providerBUserId = provB.id;
    providerBToken = provB.token;
    tourist1Id = t1.id;
    tourist1Token = t1.token;
    tourist2Id = t2.id;
    tourist2Token = t2.token;
    strangerId = str.id;
    strangerToken = str.token;

    providerAProfileId = uuidv4();
    providerBProfileId = uuidv4();
    await connection.collection('provider_profiles').insertMany([
      {
        id: providerAProfileId,
        user_id: providerAUserId,
        business_name: 'Dalat Dream Co',
        status: 'approved',
        created_at: now,
        updated_at: now,
      },
      {
        id: providerBProfileId,
        user_id: providerBUserId,
        business_name: 'Phu Quoc Star Co',
        status: 'approved',
        created_at: now,
        updated_at: now,
      },
    ]);

    await connection.collection('categories').insertOne({
      id: 1,
      name: 'Tour',
      slug: 'tour',
      icon: null,
      created_at: now,
      updated_at: now,
    });
    await connection.collection('locations').insertOne({
      id: 1,
      name: 'Đà Lạt',
      slug: 'da-lat',
      parent_id: null,
      created_at: now,
      updated_at: now,
    });

    serviceAId = uuidv4();
    serviceASlug = `tour-da-lat-${suffix}`;
    serviceBId = uuidv4();
    await connection.collection('services').insertMany([
      {
        id: serviceAId,
        provider_id: providerAProfileId,
        category_id: 1,
        location_id: 1,
        name: 'Tour Khám Phá Đà Lạt',
        slug: serviceASlug,
        type: 'tour',
        status: 'active',
        description: 'Tour tham quan rừng thông',
        base_price: 500000,
        price_unit: 'per_person',
        rating_avg: 0,
        total_bookings: 2,
        is_popular: false,
        tour_detail: { duration_days: 1, duration_nights: 0, max_guests: 20 },
        hotel_detail: null,
        homestay_detail: null,
        vehicle_detail: null,
        media: [{ id: uuidv4(), url: '/images/services/dl.jpg', is_cover: true, sort_order: 0, type: 'image', created_at: now }],
        schedules: [],
        amenities: [],
        includes: [],
        excludes: [],
        tags: [],
        deleted_at: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: serviceBId,
        provider_id: providerBProfileId,
        category_id: 1,
        location_id: 1,
        name: 'Tour Đảo Phú Quốc',
        slug: `tour-phu-quoc-${suffix}`,
        type: 'tour',
        status: 'active',
        description: 'Tour biển đảo',
        base_price: 800000,
        price_unit: 'per_person',
        rating_avg: 0,
        total_bookings: 1,
        is_popular: false,
        tour_detail: { duration_days: 1, duration_nights: 0, max_guests: 20 },
        hotel_detail: null,
        homestay_detail: null,
        vehicle_detail: null,
        media: [],
        schedules: [],
        amenities: [],
        includes: [],
        excludes: [],
        tags: [],
        deleted_at: null,
        created_at: now,
        updated_at: now,
      },
    ]);

    booking1Id = uuidv4();
    booking2Id = uuidv4();
    const b3Id = uuidv4();
    await connection.collection('bookings').insertMany([
      {
        id: booking1Id,
        booking_code: `BK-T1-${suffix}`,
        user_id: tourist1Id,
        service_id: serviceAId,
        provider_id: providerAProfileId,
        quantity: 1,
        check_in_date: '2026-12-01',
        num_adults: 1,
        num_children: 0,
        unit_price: 500000,
        subtotal: 500000,
        discount_amount: 0,
        coupon_refunded: false,
        inventory_restored: false,
        total_amount: 500000,
        deposit_amount: 150000,
        remaining_amount: 350000,
        escrow_held: 0,
        status: 'completed',
        payment_status: 'paid',
        contact_name: 'Nguyen Van A',
        contact_phone: '0900000001',
        created_at: now,
        updated_at: now,
      },
      {
        id: booking2Id,
        booking_code: `BK-T2-${suffix}`,
        user_id: tourist2Id,
        service_id: serviceAId,
        provider_id: providerAProfileId,
        quantity: 1,
        check_in_date: '2026-12-02',
        num_adults: 1,
        num_children: 0,
        unit_price: 500000,
        subtotal: 500000,
        discount_amount: 0,
        coupon_refunded: false,
        inventory_restored: false,
        total_amount: 500000,
        deposit_amount: 150000,
        remaining_amount: 350000,
        escrow_held: 0,
        status: 'completed',
        payment_status: 'paid',
        contact_name: 'Tran Thi B',
        contact_phone: '0900000002',
        created_at: now,
        updated_at: now,
      },
      {
        id: b3Id,
        booking_code: `BK-STR-${suffix}`,
        user_id: strangerId,
        service_id: serviceBId,
        provider_id: providerBProfileId,
        quantity: 1,
        check_in_date: '2026-12-03',
        num_adults: 1,
        num_children: 0,
        unit_price: 800000,
        subtotal: 800000,
        discount_amount: 0,
        coupon_refunded: false,
        inventory_restored: false,
        total_amount: 800000,
        deposit_amount: 240000,
        remaining_amount: 560000,
        escrow_held: 0,
        status: 'completed',
        payment_status: 'paid',
        contact_name: 'Nguoi La',
        contact_phone: '0900000003',
        created_at: now,
        updated_at: now,
      },
    ]);
  });

  afterAll(async () => {
    for (const uid of createdUids.splice(0, createdUids.length)) {
      await redisService.del(`user_role_${uid}`);
    }
    if (connection) {
      await connection.dropDatabase();
    }
    await app?.close();
  });

  it('handles booking review ownership, quarantine, 422 validation, rating_avg, service feedback, and ServiceDetail user hydration', async () => {
    // 1. Stranger trying to review tourist1's booking -> 403
    await request(app.getHttpServer())
      .post('/api/reviews')
      .set('Authorization', `Bearer ${strangerToken}`)
      .send({
        booking_id: booking1Id,
        rating: 1,
        content: 'Đánh giá giả mạo không phải chủ đơn.',
      })
      .expect(403);

    // 2. Quarantined booking rejected with 422 LEGACY_ANOMALOUS_RECORD
    const qBookingId = uuidv4();
    await connection.collection('quarantined_bookings').insertOne({
      id: qBookingId,
      booking_code: 'BK-QUARANTINE-TEST',
      anomaly_reason: 'Test anomalous booking',
    });
    const qRes = await request(app.getHttpServer())
      .post('/api/reviews')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({
        booking_id: qBookingId,
        rating: 5,
        content: 'Đơn đặt chỗ bình thường để kiểm thử.',
      })
      .expect(422);
    expect(qRes.body.code).toBe(LEGACY_ANOMALOUS_RECORD);

    // 3. Validation 422 (nonexistent booking_id + invalid fields -> errors object)
    const valRes = await request(app.getHttpServer())
      .post('/api/reviews')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({
        booking_id: uuidv4(),
        rating: 6,
        content: 'Ngắn',
      })
      .expect(422);
    expect(valRes.body.success).toBe(false);
    expect(typeof valRes.body.errors).toBe('object');

    const missingBookingRes = await request(app.getHttpServer())
      .post('/api/reviews')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({
        booking_id: uuidv4(),
        rating: 5,
        content: 'Nội dung hợp lệ đủ dài hơn 10 ký tự.',
      })
      .expect(422);
    expect(Array.isArray(missingBookingRes.body.errors?.booking_id)).toBe(true);

    // 4. Tourist 1 submits booking review (rating 5, no images) -> rating_avg = 5
    const r1 = await request(app.getHttpServer())
      .post('/api/reviews')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({
        booking_id: booking1Id,
        rating: 5,
        content: 'Hướng dẫn viên cực kỳ nhiệt tình và chu đáo!',
      })
      .expect(201);
    expect(r1.body.success).toBe(true);
    expect(r1.body.data.images).toEqual([]);
    expect(r1.body.data.booking_id).toBe(booking1Id);

    let svcA = await connection.collection('services').findOne({ id: serviceAId });
    expect(Number(svcA?.rating_avg)).toBe(5);

    // Duplicate review for booking1Id fails safely (500 matching Laravel, leaves count=1 & rating=5)
    await request(app.getHttpServer())
      .post('/api/reviews')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({
        booking_id: booking1Id,
        rating: 1,
        content: 'Cố tình đánh giá trùng lặp đơn hàng.',
      })
      .expect(500);
    expect(await connection.collection('reviews').countDocuments({ booking_id: booking1Id })).toBe(1);

    // 5. Tourist 2 submits booking review (rating 4, multiple images) -> rating_avg = 4.5
    const multiImgs = [
      'https://cdn.example.com/multi-1.jpg',
      'https://cdn.example.com/multi-2.png?w=400,h=300',
    ];
    const r2 = await request(app.getHttpServer())
      .post('/api/reviews')
      .set('Authorization', `Bearer ${tourist2Token}`)
      .send({
        booking_id: booking2Id,
        rating: 4,
        content: 'Cảnh đẹp và lịch trình khá hợp lý.',
        images: multiImgs,
      })
      .expect(201);
    expect(r2.body.data.images).toEqual(multiImgs);
    svcA = await connection.collection('services').findOne({ id: serviceAId });
    expect(Number(svcA?.rating_avg)).toBe(4.5);

    // 6. POST /api/services/:id/feedbacks validation 422, 404, and 201 rating recalculation
    const fb422 = await request(app.getHttpServer())
      .post(`/api/services/${serviceAId}/feedbacks`)
      .set('Authorization', `Bearer ${strangerToken}`)
      .send({ content: '   ', rating: 0 })
      .expect(422);
    expect(fb422.body).toMatchObject({
      success: false,
      message: 'Dữ liệu không hợp lệ',
    });
    expect(Array.isArray(fb422.body.errors?.content)).toBe(true);
    expect(Array.isArray(fb422.body.errors?.rating)).toBe(true);

    await request(app.getHttpServer())
      .post(`/api/services/${uuidv4()}/feedbacks`)
      .set('Authorization', `Bearer ${strangerToken}`)
      .send({ content: 'Dịch vụ không tồn tại', rating: 5 })
      .expect(404);

    // Create two unverified feedbacks (verifies multiple booking_id=null allowed by partial unique index!)
    const fb1 = await request(app.getHttpServer())
      .post(`/api/services/${serviceAId}/feedbacks`)
      .set('Authorization', `Bearer ${strangerToken}`)
      .send({ content: 'Rất ấn tượng với cảnh sắc Đà Lạt!', rating: 5 })
      .expect(201);
    expect(fb1.body.data.booking_id).toBeNull();
    expect(fb1.body.data.is_verified).toBe(false);
    expect(fb1.body.data.user).toEqual({
      id: strangerId,
      display_name: 'Nguoi La',
      avatar_url: null,
    });
    // Ratings so far: 5, 4, 5 -> avg = 14/3 -> 4.67
    svcA = await connection.collection('services').findOne({ id: serviceAId });
    expect(Number(svcA?.rating_avg)).toBe(4.67);

    await request(app.getHttpServer())
      .post(`/api/services/${serviceAId}/feedbacks`)
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ content: 'Sẽ quay lại vào mùa hoa dã quỳ.', rating: 4 })
      .expect(201);
    // Ratings so far: 5, 4, 5, 4 -> avg = 18/4 = 4.5
    svcA = await connection.collection('services').findOne({ id: serviceAId });
    expect(Number(svcA?.rating_avg)).toBe(4.5);

    // 7. Public GET /api/general/get/services/:id/feedbacks (unauthenticated)
    const fbListRes = await request(app.getHttpServer())
      .get(`/api/general/get/services/${serviceAId}/feedbacks`)
      .expect(200);
    expect(fbListRes.body.success).toBe(true);
    expect(fbListRes.body.data).toHaveLength(4);
    expect(fbListRes.body.data[0].user).toBeDefined();

    // 8. ServiceDetail API (GET /api/general/get/services/detail/:slug) hydrates user on reviews
    const detailRes = await request(app.getHttpServer())
      .get(`/api/general/get/services/detail/${serviceASlug}`)
      .expect(200);
    expect(detailRes.body.success).toBe(true);
    expect(detailRes.body.data.total_reviews).toBe(4);
    expect(Number(detailRes.body.data.rating_avg)).toBe(4.5);
    const revT1 = detailRes.body.data.reviews.find((r: any) => r.id === r1.body.data.id);
    const revT2 = detailRes.body.data.reviews.find((r: any) => r.id === r2.body.data.id);
    expect(revT1.user).toEqual({
      id: tourist1Id,
      display_name: 'Nguyen Van A',
      avatar_url: 'http://localhost:8001/images/users/t1.jpg',
    });
    expect(revT2.images).toEqual(multiImgs);
    expect(revT2.user).toEqual({
      id: tourist2Id,
      display_name: 'Tran Thi B',
      avatar_url: 'https://cdn.example.com/t2.png',
    });
  });

  it('enforces Provider ownership, Admin filtering/reply, Delete rating_avg quirk (P5-Q5), and Transaction rollback', async () => {
    // Seed 2 reviews on serviceA (Provider A) and 1 review on serviceB (Provider B)
    const revA1Res = await request(app.getHttpServer())
      .post('/api/reviews')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({
        booking_id: booking1Id,
        rating: 5,
        content: 'Tour Đà Lạt buổi sáng tuyệt đẹp.',
      })
      .expect(201);
    const revA1Id = revA1Res.body.data.id;

    const revA2Res = await request(app.getHttpServer())
      .post(`/api/services/${serviceAId}/feedbacks`)
      .set('Authorization', `Bearer ${tourist2Token}`)
      .send({ rating: 3, content: 'Xe hơi chật nhưng tài xế thân thiện.' })
      .expect(201);
    const revA2Id = revA2Res.body.data.id;

    const revBRes = await request(app.getHttpServer())
      .post(`/api/services/${serviceBId}/feedbacks`)
      .set('Authorization', `Bearer ${strangerToken}`)
      .send({ rating: 2, content: 'Cano đi hơi lắc sóng mạnh.' })
      .expect(201);
    const revBId = revBRes.body.data.id;

    // Role checks on provider endpoints
    await request(app.getHttpServer())
      .get('/api/provider/reviews')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .expect(403);

    // Provider A sees ONLY serviceA's 2 reviews
    const provAList = await request(app.getHttpServer())
      .get('/api/provider/reviews')
      .set('Authorization', `Bearer ${providerAToken}`)
      .expect(200);
    expect(provAList.body.data).toHaveLength(2);

    // Provider B cannot reply to Provider A's review -> 403
    await request(app.getHttpServer())
      .post(`/api/provider/reviews/${revA1Id}/reply`)
      .set('Authorization', `Bearer ${providerBToken}`)
      .send({ reply: 'Phản hồi trái phép' })
      .expect(403);

    // Provider A validation 422 on empty reply, then 200 on valid reply
    const emptyReplyRes = await request(app.getHttpServer())
      .post(`/api/provider/reviews/${revA1Id}/reply`)
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({ reply: '   ' })
      .expect(422);
    expect(Array.isArray(emptyReplyRes.body.errors?.reply)).toBe(true);

    const provReplyRes = await request(app.getHttpServer())
      .post(`/api/provider/reviews/${revA1Id}/reply`)
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({ reply: 'Cảm ơn anh A rất nhiều!' })
      .expect(200);
    expect(provReplyRes.body.data.provider_reply).toBe('Cảm ơn anh A rất nhiều!');
    expect(provReplyRes.body.data.provider_reply_at).toBeTruthy();
    expect(provReplyRes.body.data.service.name).toBe('Tour Khám Phá Đà Lạt');

    // Non-admin blocked from admin review routes
    await request(app.getHttpServer())
      .get('/api/admin/reviews')
      .set('Authorization', `Bearer ${providerAToken}`)
      .expect(403);

    // Admin filters: replied=true -> 1 (revA1Id), replied=false -> 2 (revA2Id, revBId)
    const admReplied = await request(app.getHttpServer())
      .get('/api/admin/reviews?replied=true')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(admReplied.body.meta.total).toBe(1);
    expect(admReplied.body.data[0].id).toBe(revA1Id);
    expect(admReplied.body.data[0].booking?.booking_code).toContain('BK-T1-');

    const admRating3 = await request(app.getHttpServer())
      .get('/api/admin/reviews?rating=3')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(admRating3.body.meta.total).toBe(1);
    expect(admRating3.body.data[0].id).toBe(revA2Id);

    // Search matching service.name ('Phú Quốc') and user.display_name ('Nguyen Van A')
    const admSearchSvc = await request(app.getHttpServer())
      .get('/api/admin/reviews?search=Ph%C3%BA%20Qu%E1%BB%91c')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(admSearchSvc.body.meta.total).toBe(1);
    expect(admSearchSvc.body.data[0].id).toBe(revBId);

    const admSearchUser = await request(app.getHttpServer())
      .get('/api/admin/reviews?search=Nguyen%20Van%20A')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(admSearchUser.body.meta.total).toBe(1);
    expect(admSearchUser.body.data[0].id).toBe(revA1Id);

    // Admin pagination check
    const admPaginated = await request(app.getHttpServer())
      .get('/api/admin/reviews?per_page=2&page=2')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(admPaginated.body.meta).toEqual({
      current_page: 2,
      last_page: 2,
      per_page: 2,
      total: 3,
    });
    expect(admPaginated.body.data).toHaveLength(1);

    // Admin reply to revBId -> HTTP 200
    const admReply = await request(app.getHttpServer())
      .post(`/api/admin/reviews/${revBId}/reply`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reply: 'Admin đã ghi nhận góp ý.' })
      .expect(200);
    expect(admReply.body.data.provider_reply).toBe('Admin đã ghi nhận góp ý.');

    // Admin DELETE preserves P5-Q5 quirk: deletes review WITHOUT recalculating service.rating_avg!
    const svcABeforeDelete = await connection.collection('services').findOne({ id: serviceAId });
    expect(Number(svcABeforeDelete?.rating_avg)).toBe(4); // (5 + 3) / 2 = 4

    await request(app.getHttpServer())
      .delete(`/api/admin/reviews/${revA2Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(await connection.collection('reviews').countDocuments({ id: revA2Id })).toBe(0);
    const svcAAfterDelete = await connection.collection('services').findOne({ id: serviceAId });
    expect(Number(svcAAfterDelete?.rating_avg)).toBe(4); // Intentionally NOT recalculated to 5

    // Transaction rollback safety: error inside recomputeServiceRatingInSession rolls back inserted review & feedback
    const countBeforeRb = await connection.collection('reviews').countDocuments({});
    const spyFeedback = jest
      .spyOn(reviewService, 'recomputeServiceRatingInSession')
      .mockRejectedValueOnce(new Error('Simulated Mongo tx abort (feedback)'));
    try {
      await request(app.getHttpServer())
        .post(`/api/services/${serviceAId}/feedbacks`)
        .set('Authorization', `Bearer ${tourist1Token}`)
        .send({ rating: 1, content: 'Feedback này phải bị rollback hoàn toàn.' })
        .expect(500);
    } finally {
      spyFeedback.mockRestore();
    }
    expect(await connection.collection('reviews').countDocuments({})).toBe(countBeforeRb);

    const spyBookingReview = jest
      .spyOn(reviewService, 'recomputeServiceRatingInSession')
      .mockRejectedValueOnce(new Error('Simulated Mongo tx abort (booking review)'));
    try {
      await request(app.getHttpServer())
        .post('/api/reviews')
        .set('Authorization', `Bearer ${tourist2Token}`)
        .send({
          booking_id: booking2Id,
          rating: 1,
          content: 'Booking review này cũng phải bị rollback hoàn toàn.',
        })
        .expect(500);
    } finally {
      spyBookingReview.mockRestore();
    }
    expect(await connection.collection('reviews').countDocuments({ booking_id: booking2Id })).toBe(0);
    expect(await connection.collection('reviews').countDocuments({})).toBe(countBeforeRb);
    const svcAAfterRb = await connection.collection('services').findOne({ id: serviceAId });
    expect(Number(svcAAfterRb?.rating_avg)).toBe(4);
  });

  it('implements Admin Report list, detail (service.provider.user), filter/pagination, 422 validation, and atomic resolve', async () => {
    const now = new Date();
    const rpt1Id = uuidv4();
    const rpt2Id = uuidv4();
    const rpt3Id = uuidv4();

    await connection.collection('reports').insertMany([
      {
        id: rpt1Id,
        reporter_id: tourist1Id,
        post_id: null,
        service_id: serviceAId,
        type: 'misleading',
        status: 'pending',
        description: 'Mô tả giá không đúng thực tế.',
        reviewed_by: null,
        reviewed_at: null,
        resolution_note: null,
        created_at: new Date(now.getTime() - 3000),
      },
      {
        id: rpt2Id,
        reporter_id: tourist2Id,
        post_id: 'post-ext-1',
        service_id: null,
        type: 'spam',
        status: 'resolved',
        description: 'Bài viết spam liên kết ngoài.',
        reviewed_by: adminId,
        reviewed_at: new Date(now.getTime() - 1000),
        resolution_note: 'Đã ẩn nội dung spam.',
        created_at: new Date(now.getTime() - 2000),
      },
      {
        id: rpt3Id,
        reporter_id: strangerId,
        post_id: null,
        service_id: serviceBId,
        type: 'fraud',
        status: 'pending',
        description: 'Yêu cầu chuyển khoản ngoài hệ thống.',
        reviewed_by: null,
        reviewed_at: null,
        resolution_note: null,
        created_at: now,
      },
    ]);

    // 1. Non-admin access blocked (403); public create route intentionally does not exist (404)
    await request(app.getHttpServer())
      .get('/api/admin/reports')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/admin/reports')
      .set('Authorization', `Bearer ${providerAToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/reports')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ service_id: serviceAId, type: 'spam' })
      .expect(404);

    // 2. List with filters (status, type) and pagination
    const listPending = await request(app.getHttpServer())
      .get('/api/admin/reports?status=pending&per_page=1&page=2')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(listPending.body.meta).toEqual({
      current_page: 2,
      last_page: 2,
      per_page: 1,
      total: 2,
    });
    expect(listPending.body.data).toHaveLength(1);
    expect(listPending.body.data[0].id).toBe(rpt1Id);
    expect(listPending.body.data[0].reporter).toMatchObject({
      id: tourist1Id,
      display_name: 'Nguyen Van A',
    });
    expect(listPending.body.data[0].service).toEqual({
      id: serviceAId,
      name: 'Tour Khám Phá Đà Lạt',
      slug: serviceASlug,
    });

    const listType = await request(app.getHttpServer())
      .get('/api/admin/reports?type=spam')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(listType.body.meta.total).toBe(1);
    expect(listType.body.data[0].reviewer).toEqual({
      id: adminId,
      display_name: 'Admin Moderator',
    });

    // 3. Detail endpoint hydrates reporter, reviewer, and service.provider.user
    await request(app.getHttpServer())
      .get(`/api/admin/reports/${uuidv4()}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);

    const detailRes = await request(app.getHttpServer())
      .get(`/api/admin/reports/${rpt1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(detailRes.body.data.reporter.id).toBe(tourist1Id);
    expect(detailRes.body.data.reviewer).toBeNull();
    expect(detailRes.body.data.service.provider.id).toBe(providerAProfileId);
    expect(detailRes.body.data.service.provider.user).toEqual({
      id: providerAUserId,
      display_name: 'Chu So Huu A',
    });

    // 4. Resolve validation (422) & 404
    const badStatusRes = await request(app.getHttpServer())
      .patch(`/api/admin/reports/${rpt1Id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'pending', resolution_note: 'Không hợp lệ' })
      .expect(422);
    expect(Array.isArray(badStatusRes.body.errors?.status)).toBe(true);

    await request(app.getHttpServer())
      .patch(`/api/admin/reports/${uuidv4()}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'resolved', resolution_note: 'Missing report' })
      .expect(404);

    // 5. Resolve as 'resolved' and 'dismissed' updates reviewed_by, reviewed_at, resolution_note
    const resolveRes = await request(app.getHttpServer())
      .patch(`/api/admin/reports/${rpt1Id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'resolved', resolution_note: 'Đã yêu cầu nhà cung cấp chỉnh sửa giá.' })
      .expect(200);
    expect(resolveRes.body.success).toBe(true);
    expect(resolveRes.body.data.status).toBe('resolved');
    expect(resolveRes.body.data.reviewed_by).toBe(adminId);
    expect(resolveRes.body.data.reviewed_at).toBeTruthy();
    expect(resolveRes.body.data.resolution_note).toBe(
      'Đã yêu cầu nhà cung cấp chỉnh sửa giá.',
    );

    const dismissRes = await request(app.getHttpServer())
      .patch(`/api/admin/reports/${rpt3Id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'dismissed' })
      .expect(200);
    expect(dismissRes.body.data.status).toBe('dismissed');
    expect(dismissRes.body.data.resolution_note).toBeNull();
    expect(dismissRes.body.data.reviewed_by).toBe(adminId);

    // Subsequent GET /api/admin/reports/:id now populates reviewer after resolve
    const resolvedDetail = await request(app.getHttpServer())
      .get(`/api/admin/reports/${rpt1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(resolvedDetail.body.data.reviewer).toEqual({
      id: adminId,
      display_name: 'Admin Moderator',
    });
  });
});
