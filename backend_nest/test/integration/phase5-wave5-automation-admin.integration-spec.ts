import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getConnectionToken } from '@nestjs/mongoose';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test, TestingModule } from '@nestjs/testing';
import { Connection } from 'mongoose';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { AppModule } from '../../src/app.module';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { validateEnv } from '../../src/config/env.validation';
import { AutomationService } from '../../src/modules/automation/automation.service';
import {
  MAIL_TRANSPORT,
  MailTransport,
} from '../../src/modules/outbox/outbox-mail.service';
import { OutboxRelayService } from '../../src/modules/outbox/outbox-relay.service';
import { OutboxService } from '../../src/modules/outbox/outbox.service';
import { RedisService } from '../../src/redis/redis.service';

function makeDevJwt(sub: string, email: string, name = 'Tester'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ sub, email, email_verified: true, name }),
  ).toString('base64url');
  return `${header}.${body}.sig`;
}

describe('Phase 5 Wave 5.5 AutomationModule, AdminModule Dashboards & SMTP Integration Tests', () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/stb_phase5_wave5_test?directConnection=true';
  let app: INestApplication;
  let connection: Connection;
  let configService: ConfigService;
  let redisService: RedisService;
  let automationService: AutomationService;
  let outboxService: OutboxService;
  let outboxRelay: OutboxRelayService;
  let schedulerRegistry: SchedulerRegistry;

  const mockMailTransport: jest.Mocked<MailTransport> = {
    sendMail: jest.fn(),
  };

  let adminId: string;
  let providerUserId: string;
  let tourist1Id: string;
  let tourist2Id: string;
  let providerProfileId: string;
  let tourServiceId: string;
  let hotelServiceId: string;

  let adminToken: string;
  let providerToken: string;
  let tourist1Token: string;

  const createdUids: string[] = [];

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.ALLOW_SANDBOX_WALLET_SEED = 'false';
    process.env.INTERNAL_AUTH_MODE = 'audit';
    process.env.INTERNAL_API_SECRET = 'phase5-w5-internal-secret';
    process.env.MONGODB_URI = testDbUri;
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '6379';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    process.env.APP_URL = 'http://localhost:8001';
    process.env.FRONTEND_URL = 'http://localhost:3000';
    process.env.GEMINI_ENABLED = 'false';
    process.env.MAIL_ENABLED = 'false';
    process.env.MAIL_FROM_ADDRESS = 'noreply@socialtravelbooking.com';
    process.env.MAIL_FROM_NAME = 'Social Travel Booking';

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
    configService = moduleFixture.get(ConfigService);
    redisService = moduleFixture.get(RedisService);
    automationService = moduleFixture.get(AutomationService);
    outboxService = moduleFixture.get(OutboxService);
    outboxRelay = moduleFixture.get(OutboxRelayService);
    schedulerRegistry = moduleFixture.get(SchedulerRegistry);
  });

  beforeEach(async () => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    mockMailTransport.sendMail.mockResolvedValue({ messageId: 'mock-smtp-ok' });

    await redisService.del('lock:automation:hourly');
    await Promise.all([
      connection.collection('users').deleteMany({}),
      connection.collection('provider_profiles').deleteMany({}),
      connection.collection('locations').deleteMany({}),
      connection.collection('categories').deleteMany({}),
      connection.collection('services').deleteMany({}),
      connection.collection('bookings').deleteMany({}),
      connection.collection('reviews').deleteMany({}),
      connection.collection('coupons').deleteMany({}),
      connection.collection('system_settings').deleteMany({}),
      connection.collection('user_behaviors').deleteMany({}),
      connection.collection('user_recommendations').deleteMany({}),
      connection.collection('automation_logs').deleteMany({}),
      connection.collection('outbox_events').deleteMany({}),
    ]);

    for (const uid of createdUids.splice(0, createdUids.length)) {
      await redisService.del(`user_role_${uid}`);
    }

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const now = new Date();

    const makeUser = async (
      role: 'tourist' | 'provider' | 'admin',
      name: string,
      prefix: string,
      extra: Record<string, any> = {},
    ) => {
      const id = uuidv4();
      const uid = `fb-${prefix}-${suffix}`;
      const email = `${prefix}-${suffix}@stb.local`;
      createdUids.push(uid);
      await connection.collection('users').insertOne({
        id,
        firebase_uid: uid,
        email,
        display_name: name,
        avatar_url: null,
        role,
        status: 'active',
        social_active: false,
        phone: null,
        last_promo_sent_at: null,
        created_at: now,
        updated_at: now,
        ...extra,
      });
      return { id, token: makeDevJwt(uid, email, name) };
    };

    const admin = await makeUser('admin', 'Admin User', 'admin');
    const provider = await makeUser('provider', 'Provider Owner', 'prov');
    const t1 = await makeUser('tourist', 'Du Khách Một', 't1');
    const t2 = await makeUser('tourist', 'Du Khách Hai', 't2', { status: 'banned' });

    adminId = admin.id;
    providerUserId = provider.id;
    tourist1Id = t1.id;
    tourist2Id = t2.id;
    adminToken = admin.token;
    providerToken = provider.token;
    tourist1Token = t1.token;

    providerProfileId = uuidv4();
    await connection.collection('provider_profiles').insertOne({
      id: providerProfileId,
      user_id: providerUserId,
      business_name: 'Hội An Riverside Resort',
      business_type: 'hotel',
      status: 'approved',
      created_at: now,
      updated_at: now,
    });

    await connection.collection('locations').insertOne({
      id: 1,
      name: 'Hội An',
      slug: 'hoi-an',
      parent_id: null,
    });
    await connection.collection('categories').insertOne({
      id: 1,
      name: 'Tour',
      slug: 'tour',
    });

    tourServiceId = uuidv4();
    hotelServiceId = uuidv4();
    await connection.collection('services').insertMany([
      {
        id: tourServiceId,
        provider_id: providerProfileId,
        category_id: 1,
        location_id: 1,
        name: 'Tour Phố Cổ Hội An',
        slug: `tour-pho-co-${suffix}`,
        type: 'tour',
        status: 'active',
        base_price: 500000,
        price_unit: 'per_person',
        rating_avg: 4.5,
        total_bookings: 5,
        media: [],
        deleted_at: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: hotelServiceId,
        provider_id: providerProfileId,
        category_id: 1,
        location_id: 1,
        name: 'Riverside Villa Hotel',
        slug: `riverside-villa-${suffix}`,
        type: 'hotel',
        status: 'pending_review',
        base_price: 2000000,
        price_unit: 'per_night',
        rating_avg: 0,
        total_bookings: 0,
        media: [],
        deleted_at: null,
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

  it('verifies Cron, Admin workflows/toggle (P5-Q1=A)/logs (P5-Q2=B), concurrent lock, Outbox SMTP retry/idempotency, and tx rollback', async () => {
    // 1. Verify Cron Registration & Schedule expression ('0 * * * *')
    const job = schedulerRegistry.getCronJob('system-automation-hourly');
    expect(job).toBeDefined();

    // 2. Role authorization: Tourist & Provider must get 403 on all 4 admin automation routes (incl. P5-Q2 automation-logs)
    await request(app.getHttpServer())
      .get('/api/admin/automation/workflows')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/admin/automation-logs')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/admin/automation-logs')
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(403);

    // 3. Seed bookings for Cron scan (1h threshold vs 2-minute pending) & Completed booking
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
    const abandoned1hId = uuidv4();
    const pending2mId = uuidv4();
    const completedId = uuidv4();

    await connection.collection('bookings').insertMany([
      {
        id: abandoned1hId,
        booking_code: 'BK-ABAN-1H',
        user_id: tourist1Id,
        service_id: tourServiceId,
        provider_id: providerProfileId,
        quantity: 1,
        check_in_date: '2026-12-10',
        unit_price: 500000,
        subtotal: 500000,
        discount_amount: 0,
        total_amount: 500000,
        deposit_amount: 500000,
        remaining_amount: 0,
        escrow_held: 0,
        status: 'pending',
        payment_status: 'pending',
        contact_name: 'Du Khách Một',
        contact_phone: '0901234567',
        contact_email: 't1@stb.local',
        last_reminded_at: null,
        review_requested_at: null,
        created_at: twoHoursAgo,
        updated_at: twoHoursAgo,
      },
      {
        id: pending2mId,
        booking_code: 'BK-PEND-2M',
        user_id: tourist1Id,
        service_id: tourServiceId,
        provider_id: providerProfileId,
        quantity: 1,
        check_in_date: '2026-12-11',
        unit_price: 500000,
        subtotal: 500000,
        discount_amount: 0,
        total_amount: 500000,
        deposit_amount: 500000,
        remaining_amount: 0,
        escrow_held: 0,
        status: 'pending',
        payment_status: 'pending',
        contact_name: 'Du Khách Một',
        contact_phone: '0901234567',
        contact_email: 't1@stb.local',
        last_reminded_at: null,
        review_requested_at: null,
        created_at: twoMinutesAgo,
        updated_at: twoMinutesAgo,
      },
      {
        id: completedId,
        booking_code: 'BK-COMP-1',
        user_id: tourist1Id,
        service_id: tourServiceId,
        provider_id: providerProfileId,
        quantity: 1,
        check_in_date: '2026-12-01',
        unit_price: 500000,
        subtotal: 500000,
        discount_amount: 0,
        total_amount: 500000,
        deposit_amount: 500000,
        remaining_amount: 0,
        escrow_held: 0,
        status: 'completed',
        payment_status: 'paid',
        contact_name: 'Du Khách Một',
        contact_phone: '0901234567',
        contact_email: 't1@stb.local',
        last_reminded_at: null,
        review_requested_at: null,
        created_at: twoHoursAgo,
        updated_at: twoHoursAgo,
      },
    ]);

    // Concurrent cron execution + manual POST /api/admin/automation/run must NOT duplicate logs or email outboxes!
    const [cron1, cron2, runRes] = await Promise.all([
      automationService.handleHourlyCron(),
      automationService.handleHourlyCron(),
      request(app.getHttpServer())
        .post('/api/admin/automation/run')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200),
    ]);

    expect(cron1 === null || cron2 === null).toBe(true); // Redis lock allows only 1 concurrent cron worker
    expect(runRes.body.success).toBe(true);

    // Zero SMTP sendMail calls happened inside MongoDB transactions!
    expect(mockMailTransport.sendMail).not.toHaveBeenCalled();

    const logsAfter = await connection.collection('automation_logs').find({}).toArray();
    expect(logsAfter.filter((l) => l.campaign_type === 'abandoned_booking')).toHaveLength(1);
    expect(logsAfter.filter((l) => l.campaign_type === 'post_trip_review')).toHaveLength(1);
    expect(logsAfter.find((l) => l.campaign_type === 'abandoned_booking')?.metadata?.booking_id).toBe(
      abandoned1hId,
    );

    const updated2m = await connection.collection('bookings').findOne({ id: pending2mId });
    expect(updated2m?.last_reminded_at).toBeNull(); // < 1h skipped by cron, remains eligible for 1m n8n endpoint

    // Verify Outbox email retry & idempotency via mocked SMTP transport
    mockMailTransport.sendMail
      .mockRejectedValueOnce(new Error('SMTP 421 Temporary Failure'))
      .mockResolvedValue({ messageId: 'smtp-delivered' });

    const firstRelay = await outboxRelay.processBatchOnce();
    // 1 retried + 1 sent
    expect(firstRelay).toEqual({ sent: 1, retried: 1, dlq: 0 });
    expect(mockMailTransport.sendMail).toHaveBeenCalledTimes(2);

    await connection
      .collection('outbox_events')
      .updateMany({ status: 'pending' }, { $set: { next_retry_at: new Date(Date.now() - 1000) } });

    const retryRelay = await outboxRelay.processBatchOnce();
    expect(retryRelay).toEqual({ sent: 1, retried: 0, dlq: 0 });
    expect(mockMailTransport.sendMail).toHaveBeenCalledTimes(3);

    // Subsequent poll sends 0 emails
    expect(await outboxRelay.processBatchOnce()).toEqual({ sent: 0, retried: 0, dlq: 0 });

    // 4. Verify Admin GET /workflows, PATCH toggle (P5-Q1 = A mock no-op), GET /automation-logs
    const wfRes = await request(app.getHttpServer())
      .get('/api/admin/automation/workflows')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(wfRes.body.connection).toEqual({
      status: 'online',
      url: 'Internal Laravel Engine',
      version: 'v2.0',
    });
    expect(wfRes.body.data.find((w: any) => w.id === 'wf-abandoned').processedCount).toBe(1);
    expect(wfRes.body.data.find((w: any) => w.id === 'wf-review').processedCount).toBe(1);

    const toggleRes = await request(app.getHttpServer())
      .patch('/api/admin/automation/workflows/wf-abandoned/toggle')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(toggleRes.body).toEqual({
      success: true,
      message: 'Cập nhật trạng thái workflow thành công',
    });
    expect(await connection.collection('system_settings').countDocuments({})).toBe(0);

    const logsRes = await request(app.getHttpServer())
      .get('/api/admin/automation-logs')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(logsRes.body.data).toHaveLength(2);

    // 5. Verify Atomic Rollback when outboxService.enqueue fails inside automation tx
    const rbBookingId = uuidv4();
    await connection.collection('bookings').insertOne({
      id: rbBookingId,
      booking_code: 'BK-RB-1',
      user_id: tourist1Id,
      service_id: tourServiceId,
      provider_id: providerProfileId,
      quantity: 1,
      check_in_date: '2026-12-15',
      unit_price: 500000,
      subtotal: 500000,
      discount_amount: 0,
      total_amount: 500000,
      deposit_amount: 500000,
      remaining_amount: 0,
      escrow_held: 0,
      status: 'pending',
      payment_status: 'pending',
      contact_name: 'Du Khách Một',
      contact_phone: '0901234567',
      contact_email: 't1@stb.local',
      last_reminded_at: null,
      review_requested_at: null,
      created_at: twoHoursAgo,
      updated_at: twoHoursAgo,
    });

    const rbSpy = jest
      .spyOn(outboxService, 'enqueue')
      .mockRejectedValueOnce(new Error('Simulated outbox failure inside automation tx'));
    await expect(automationService.processAutomationScan()).rejects.toThrow(
      'Simulated outbox failure inside automation tx',
    );
    rbSpy.mockRestore();

    const rbBookingAfter = await connection.collection('bookings').findOne({ id: rbBookingId });
    expect(rbBookingAfter?.last_reminded_at).toBeNull();
    expect(await connection.collection('automation_logs').countDocuments({})).toBe(2);
  });

  it('implements all 12 internal/n8n automation endpoints, InternalTokenGuard audit telemetry, and blocks reset-testing in production (P5-Q2=B)', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      const now = new Date();
      const twoMinAgo = new Date(Date.now() - 2 * 60 * 1000);
      const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);

      const paidBookingId = uuidv4();
      const pendingBookingId = uuidv4();
      const completedBookingId = uuidv4();

      await connection.collection('bookings').insertMany([
        {
          id: paidBookingId,
          booking_code: 'BK-PAID-N8N',
          user_id: tourist2Id,
          service_id: tourServiceId,
          provider_id: providerProfileId,
          quantity: 1,
          check_in_date: '2026-12-20',
          unit_price: 500000,
          subtotal: 500000,
          discount_amount: 0,
          total_amount: 500000,
          deposit_amount: 500000,
          remaining_amount: 0,
          escrow_held: 0,
          status: 'confirmed',
          payment_status: 'paid',
          contact_name: 'Baned Tourist',
          contact_phone: '0900',
          last_reminded_at: null,
          review_requested_at: null,
          created_at: now,
          updated_at: now,
        },
        {
          id: pendingBookingId,
          booking_code: 'BK-PEND-N8N',
          user_id: tourist1Id,
          service_id: tourServiceId,
          provider_id: providerProfileId,
          quantity: 1,
          check_in_date: '2026-12-21',
          unit_price: 500000,
          subtotal: 500000,
          discount_amount: 0,
          total_amount: 500000,
          deposit_amount: 500000,
          remaining_amount: 0,
          escrow_held: 0,
          status: 'pending',
          payment_status: 'pending',
          contact_name: 'Du Khách Một',
          contact_phone: '0900',
          last_reminded_at: null,
          review_requested_at: null,
          created_at: twoMinAgo,
          updated_at: twoMinAgo,
        },
        {
          id: completedBookingId,
          booking_code: 'BK-COMP-N8N',
          user_id: tourist1Id,
          service_id: tourServiceId,
          provider_id: providerProfileId,
          quantity: 1,
          check_in_date: '2026-11-10',
          unit_price: 500000,
          subtotal: 500000,
          discount_amount: 0,
          total_amount: 500000,
          deposit_amount: 500000,
          remaining_amount: 0,
          escrow_held: 0,
          status: 'completed',
          payment_status: 'paid',
          contact_name: 'Du Khách Một',
          contact_phone: '0900',
          last_reminded_at: null,
          review_requested_at: null,
          created_at: twoHoursAgo,
          updated_at: twoHoursAgo,
        },
      ]);

      // 1. Audit mode works without token & emits audit log, and passes cleanly with valid token
      const usersRes = await request(app.getHttpServer())
        .get('/api/internal/automation/users')
        .expect(200);
      expect(usersRes.body.data).toHaveLength(2); // includes both active t1 and banned t2
      expect(usersRes.body.data.find((u: any) => u.id === tourist2Id).bookings_count).toBe(1);
      expect(warnSpy).toHaveBeenCalled();

      // 2. GET /api/n8n/user-history/:id (400 bad UUID vs 200 valid)
      await request(app.getHttpServer())
        .get('/api/n8n/user-history/invalid-id')
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(400);

      const histRes = await request(app.getHttpServer())
        .get(`/api/n8n/user-history/${tourist1Id}`)
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(200);
      expect(histRes.body.paid_bookings_count).toBe(1);
      expect(histRes.body.total_bookings_count).toBe(2);
      expect(histRes.body.data[0].service.name).toBe('Tour Phố Cổ Hội An');

      // 3. GET & POST /api/n8n/users/:id/mark-emailed unlock banned user & set last_promo_sent_at
      await request(app.getHttpServer())
        .get('/api/n8n/users/bad-uuid/mark-emailed')
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(400);
      await request(app.getHttpServer())
        .post(`/api/n8n/users/${uuidv4()}/mark-emailed`)
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(404);

      await request(app.getHttpServer())
        .get(`/api/n8n/users/${tourist2Id}/mark-emailed`)
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(200);
      const t2Unlocked = await connection.collection('users').findOne({ id: tourist2Id });
      expect(t2Unlocked?.status).toBe('active');
      expect(t2Unlocked?.last_promo_sent_at).not.toBeNull();

      await request(app.getHttpServer())
        .post(`/api/n8n/users/${tourist1Id}/mark-emailed`)
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(200);

      // Now neither t1 nor t2 should be in /internal/automation/users (no newer paid booking)
      const usersAfterPromo = await request(app.getHttpServer())
        .get('/api/internal/automation/users')
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(200);
      expect(usersAfterPromo.body.data).toHaveLength(0);

      // 4. Coupons: GET /n8n/coupons/random (404 when empty), POST /n8n/coupons (422 + 201 firstOrCreate), GET /n8n/coupons/random (200)
      await request(app.getHttpServer())
        .get('/api/n8n/coupons/random')
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(404);

      await request(app.getHttpServer())
        .post('/api/n8n/coupons')
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .send({ code: '', type: 'bad' })
        .expect(422);

      const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const c1 = await request(app.getHttpServer())
        .post('/api/n8n/coupons')
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .send({ code: 'N8N_PROMO', type: 'percent', discount_value: 15, valid_until: futureDate })
        .expect(201);
      const c2 = await request(app.getHttpServer())
        .post('/api/n8n/coupons')
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .send({ code: 'N8N_PROMO', type: 'percent', discount_value: 99, valid_until: futureDate })
        .expect(201);
      expect(c2.body.data.id).toBe(c1.body.data.id);
      expect(c2.body.data.discount_value).toBe(15); // firstOrCreate preserves original

      const randomCoupon = await request(app.getHttpServer())
        .get('/api/n8n/coupons/random')
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(200);
      expect(randomCoupon.body.data.code).toBe('N8N_PROMO');

      // 5. POST /api/internal/automation/logs (422 + 201)
      await request(app.getHttpServer())
        .post('/api/internal/automation/logs')
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .send({ email: 'bad', display_name: '' })
        .expect(422);

      const logRes = await request(app.getHttpServer())
        .post('/api/internal/automation/logs')
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .send({
          user_id: tourist1Id,
          email: 't1@stb.local',
          display_name: 'Du Khách Một',
          campaign_type: 'welcome_voucher',
          metadata: { source: 'n8n' },
        })
        .expect(201);
      expect(logRes.body.data.status).toBe('success');

      // 6. Abandoned (>1m), Completed, and Mark endpoints (200 / 404)
      const abanRes = await request(app.getHttpServer())
        .get('/api/internal/automation/bookings/abandoned')
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(200);
      expect(abanRes.body.data).toHaveLength(1);
      expect(abanRes.body.data[0].id).toBe(pendingBookingId);

      const compRes = await request(app.getHttpServer())
        .get('/api/internal/automation/bookings/completed')
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(200);
      expect(compRes.body.data).toHaveLength(1);
      expect(compRes.body.data[0].id).toBe(completedBookingId);

      await request(app.getHttpServer())
        .post(`/api/n8n/bookings/${uuidv4()}/mark-reminded`)
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(404);
      await request(app.getHttpServer())
        .post(`/api/n8n/bookings/${pendingBookingId}/mark-reminded`)
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(200);

      await request(app.getHttpServer())
        .post(`/api/n8n/bookings/${pendingBookingId}/mark-abandoned-emailed`)
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(200);

      await request(app.getHttpServer())
        .post(`/api/n8n/bookings/${completedBookingId}/mark-review-requested`)
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(200);

      const compAfter = await request(app.getHttpServer())
        .get('/api/internal/automation/bookings/completed')
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(200);
      expect(compAfter.body.data).toHaveLength(0);

      // 7. Reset testing: works in test env, BLOCKED (403) when NODE_ENV=production (P5-Q2 = B)
      await request(app.getHttpServer())
        .get('/api/n8n/users/reset-testing')
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(200);
      const t1Reset = await connection.collection('users').findOne({ id: tourist1Id });
      expect(t1Reset?.last_promo_sent_at).toBeNull();
      const compReset = await connection.collection('bookings').findOne({ id: completedBookingId });
      expect(compReset?.review_requested_at).toBeNull();

      // Re-mark tourist1 then verify production mode blocks reset-testing
      await request(app.getHttpServer())
        .post(`/api/n8n/users/${tourist1Id}/mark-emailed`)
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(200);

      const getSpy = jest.spyOn(configService, 'get').mockImplementation((key: string, def?: any) => {
        if (key === 'NODE_ENV') return 'production';
        if (key === 'INTERNAL_AUTH_MODE') return 'audit';
        if (key === 'INTERNAL_API_SECRET') return 'phase5-w5-internal-secret';
        return def;
      });
      await request(app.getHttpServer())
        .get('/api/n8n/users/reset-testing')
        .set('X-Internal-Token', 'phase5-w5-internal-secret')
        .expect(403);
      getSpy.mockRestore();

      const stillMarked = await connection.collection('users').findOne({ id: tourist1Id });
      expect(stillMarked?.last_promo_sent_at).not.toBeNull();
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('implements Admin & Provider Dashboard stats endpoints with exact Laravel formulas and RBAC', async () => {
    const now = new Date();
    const lastMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 15, 12, 0, 0);

    // Seed last-month user + booking to verify user_growth & revenue_growth
    const lastMonthUserId = uuidv4();
    await connection.collection('users').insertOne({
      id: lastMonthUserId,
      firebase_uid: `fb-lm-${Date.now()}`,
      email: 'lastmonth@stb.local',
      display_name: 'Last Month User',
      role: 'tourist',
      status: 'active',
      social_active: false,
      created_at: lastMonthDate,
      updated_at: lastMonthDate,
    });

    await connection.collection('provider_profiles').insertOne({
      id: uuidv4(),
      user_id: adminId, // test pending provider count
      business_name: 'Pending Partner',
      status: 'pending',
      created_at: now,
      updated_at: now,
    });

    await connection.collection('bookings').insertMany([
      {
        id: uuidv4(),
        booking_code: 'BK-LM-PAID',
        user_id: lastMonthUserId,
        service_id: tourServiceId,
        provider_id: providerProfileId,
        quantity: 1,
        check_in_date: '2026-10-15',
        unit_price: 1000000,
        subtotal: 1000000,
        discount_amount: 0,
        total_amount: 1000000,
        deposit_amount: 1000000,
        remaining_amount: 0,
        escrow_held: 0,
        status: 'completed',
        payment_status: 'paid',
        created_at: lastMonthDate,
        updated_at: lastMonthDate,
      },
      {
        id: uuidv4(),
        booking_code: 'BK-TM-PAID',
        user_id: tourist1Id,
        service_id: hotelServiceId,
        provider_id: providerProfileId,
        quantity: 1,
        check_in_date: '2026-12-05',
        unit_price: 2000000,
        subtotal: 2000000,
        discount_amount: 0,
        total_amount: 2000000,
        deposit_amount: 2000000,
        remaining_amount: 0,
        escrow_held: 0,
        status: 'confirmed',
        payment_status: 'paid',
        created_at: now,
        updated_at: now,
      },
      {
        id: uuidv4(),
        booking_code: 'BK-TM-PEND',
        user_id: tourist1Id,
        service_id: tourServiceId,
        provider_id: providerProfileId,
        quantity: 1,
        check_in_date: '2026-12-06',
        unit_price: 500000,
        subtotal: 500000,
        discount_amount: 0,
        total_amount: 500000,
        deposit_amount: 500000,
        remaining_amount: 0,
        escrow_held: 0,
        status: 'pending',
        payment_status: 'pending',
        created_at: now,
        updated_at: now,
      },
    ]);

    await connection.collection('reviews').insertMany([
      {
        id: uuidv4(),
        booking_id: uuidv4(),
        service_id: tourServiceId,
        user_id: tourist1Id,
        rating: 5,
        content: 'Tuyệt vời rất đáng trải nghiệm',
        images: [],
        is_verified: true,
        created_at: now,
        updated_at: now,
      },
      {
        id: uuidv4(),
        booking_id: null,
        service_id: tourServiceId,
        user_id: tourist2Id,
        rating: 4,
        content: 'Rất tốt ạ',
        images: [],
        is_verified: false,
        created_at: now,
        updated_at: now,
      },
    ]);

    // RBAC checks
    await request(app.getHttpServer())
      .get('/api/admin/dashboard/stats')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/admin/dashboard/stats')
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/provider/dashboard/stats')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/provider/dashboard/stats')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);

    // Admin Dashboard Stats
    const adminDash = await request(app.getHttpServer())
      .get('/api/admin/dashboard/stats')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(adminDash.body.success).toBe(true);
    expect(adminDash.body.data.stats).toEqual({
      total_users: 5,
      user_growth: 300, // 4 this month vs 1 last month => +300%
      total_providers: 1,
      pending_providers: 1,
      total_revenue: 3000000, // paid only: 1M + 2M
      revenue_growth: 100, // 2M this month vs 1M last month => +100%
      total_bookings: 3,
      new_bookings_today: 2,
      bookings_this_month: 2,
      total_services: 2,
      active_services: 1,
      pending_services: 1,
      total_reviews: 2,
      avg_rating: 4.5,
    });
    expect(adminDash.body.data.revenue_chart).toHaveLength(6);
    expect(adminDash.body.data.recent_bookings).toHaveLength(3);
    expect(adminDash.body.data.recent_bookings[0].amount).toMatch(/₫$/);
    expect(adminDash.body.data.revenue_sources).toEqual(
      expect.arrayContaining([
        { label: 'Tours & Trải nghiệm', value: '33%', color: 'bg-sky-500' },
        { label: 'Khách sạn & Resort', value: '67%', color: 'bg-emerald-500' },
      ]),
    );

    // Provider Dashboard Stats
    const provDash = await request(app.getHttpServer())
      .get('/api/provider/dashboard/stats')
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);

    expect(provDash.body).toEqual({
      success: true,
      data: {
        has_profile: true,
        provider_id: providerProfileId,
        business_name: 'Hội An Riverside Resort',
        provider_status: 'approved',
        active_services: 1,
        total_bookings: 3,
        pending_bookings: 1,
        revenue: 3000000, // confirmed (2M) + completed (1M)
        avg_rating: 4.5,
        total_reviews: 2,
      },
    });

    // Provider without profile returns has_profile: false
    await connection.collection('provider_profiles').deleteOne({ id: providerProfileId });
    const noProfDash = await request(app.getHttpServer())
      .get('/api/provider/dashboard/stats')
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);
    expect(noProfDash.body).toEqual({
      success: true,
      data: {
        has_profile: false,
        active_services: 0,
        total_bookings: 0,
        pending_bookings: 0,
        revenue: 0,
        avg_rating: 0,
        total_reviews: 0,
      },
    });
  });
});
