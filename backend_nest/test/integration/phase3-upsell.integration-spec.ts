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
import {
  APPROVED_QUARANTINE_BOOKING_IDS,
  APPROVED_QUARANTINE_CODES,
  LEGACY_ANOMALOUS_RECORD,
} from '../../src/modules/booking/quarantine.constants';
import { OutboxRelayService } from '../../src/modules/outbox/outbox-relay.service';
import { OUTBOX_TRANSPORT, OutboxTransport } from '../../src/modules/outbox/outbox.dispatcher';
import { UpsellService } from '../../src/modules/upsell/upsell.service';
import { RedisService } from '../../src/redis/redis.service';

function makeDevJwt(sub: string, email: string, name = 'Tester'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ sub, email, email_verified: true, name }),
  ).toString('base64url');
  return `${header}.${body}.sig`;
}

function vnDateOffset(days: number): string {
  const target = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(target);
}

describe('Phase 3 Upsell RBAC, Int64/Long, Quarantine & Outbox Mail Integration Tests (TC-P3-03, TC-P3-04)', () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/stb_phase3_test_upsell?directConnection=true';
  let app: INestApplication;
  let connection: Connection;
  let redisService: RedisService;
  let outboxRelay: OutboxRelayService;
  let outboxTransport: OutboxTransport;
  let upsellService: UpsellService;

  let adminUserId: string;
  let providerAUserId: string;
  let providerBUserId: string;
  let touristUserId: string;

  let providerAProfileId: string;
  let providerBProfileId: string;

  let hotelAServiceId: string;
  let stdRoomAId: string;
  let vipRoomAId: string;
  let perkTourAServiceId: string;
  let hotelBServiceId: string;
  let roomBId: string;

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
    process.env.INTERNAL_API_SECRET = 'phase3-upsell-internal-secret';
    process.env.MONGODB_URI = testDbUri;
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '6379';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    process.env.APP_URL = 'http://localhost:3000';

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
    outboxRelay = moduleFixture.get(OutboxRelayService);
    outboxTransport = moduleFixture.get<OutboxTransport>(OUTBOX_TRANSPORT);
    upsellService = moduleFixture.get(UpsellService);
  });

  beforeEach(async () => {
    await Promise.all([
      connection.collection('users').deleteMany({}),
      connection.collection('provider_profiles').deleteMany({}),
      connection.collection('services').deleteMany({}),
      connection.collection('hotel_room_types').deleteMany({}),
      connection.collection('bookings').deleteMany({}),
      connection.collection('quarantined_bookings').deleteMany({}),
      connection.collection('service_upsells').deleteMany({}),
      connection.collection('outbox_events').deleteMany({}),
      connection.collection('counters').updateOne(
        { _id: 'service_upsells' as any },
        { $set: { seq: Long.ZERO, kind: 'bigint', updatedAt: new Date() } },
        { upsert: true },
      ),
    ]);

    for (const uid of createdUids.splice(0, createdUids.length)) {
      await redisService.del(`user_role_${uid}`);
    }

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const adminUid = `fb-p3u-admin-${suffix}`;
    const provAUid = `fb-p3u-provA-${suffix}`;
    const provBUid = `fb-p3u-provB-${suffix}`;
    const touristUid = `fb-p3u-tourist-${suffix}`;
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
        email: 'admin-u3@stb.local',
        display_name: 'Admin U3',
        role: 'admin',
        status: 'active',
        social_active: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: providerAUserId,
        firebase_uid: provAUid,
        email: 'provA-u3@stb.local',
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
        email: 'provB-u3@stb.local',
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
        email: 'tourist-u3@stb.local',
        display_name: 'Tourist U3',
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
        business_name: 'Hotel A Group',
        status: 'approved',
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: providerBProfileId,
        user_id: providerBUserId,
        business_name: 'Hotel B Group',
        status: 'approved',
        created_at: new Date(),
        updated_at: new Date(),
      },
    ]);

    hotelAServiceId = uuidv4();
    stdRoomAId = uuidv4();
    vipRoomAId = uuidv4();
    perkTourAServiceId = uuidv4();
    hotelBServiceId = uuidv4();
    roomBId = uuidv4();

    await connection.collection('services').insertMany([
      {
        id: hotelAServiceId,
        provider_id: providerAProfileId,
        name: 'Luxury Resort A',
        slug: `luxury-resort-a-${suffix}`,
        type: 'hotel',
        status: 'active',
        base_price: 1500000,
        price_unit: 'per_night',
        address: 'Phú Quốc',
        deleted_at: null,
        media: [],
        schedules: [],
      },
      {
        id: perkTourAServiceId,
        provider_id: providerAProfileId,
        name: 'Airport Shuttle A',
        slug: `shuttle-a-${suffix}`,
        type: 'vehicle',
        status: 'active',
        base_price: 400000,
        price_unit: 'per_person',
        address: 'Phú Quốc',
        deleted_at: null,
        media: [],
        schedules: [],
      },
      {
        id: hotelBServiceId,
        provider_id: providerBProfileId,
        name: 'Resort B',
        slug: `resort-b-${suffix}`,
        type: 'hotel',
        status: 'active',
        base_price: 1200000,
        price_unit: 'per_night',
        address: 'Nha Trang',
        deleted_at: null,
        media: [],
        schedules: [],
      },
    ]);

    await connection.collection('hotel_room_types').insertMany([
      {
        id: stdRoomAId,
        service_id: hotelAServiceId,
        name: 'Standard Garden Room',
        rank: 'standard',
        base_price: 1500000,
        inventory: 3,
        status: 'active',
      },
      {
        id: vipRoomAId,
        service_id: hotelAServiceId,
        name: 'Oceanfront Suite',
        rank: 'vip',
        base_price: 2500000,
        inventory: 1,
        status: 'active',
      },
      {
        id: roomBId,
        service_id: hotelBServiceId,
        name: 'Provider B Room',
        rank: 'standard',
        base_price: 1200000,
        inventory: 5,
        status: 'active',
      },
    ]);

    adminToken = makeDevJwt(adminUid, 'admin-u3@stb.local', 'Admin U3');
    providerAToken = makeDevJwt(provAUid, 'provA-u3@stb.local', 'Provider A');
    providerBToken = makeDevJwt(provBUid, 'provB-u3@stb.local', 'Provider B');
    touristToken = makeDevJwt(touristUid, 'tourist-u3@stb.local', 'Tourist U3');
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

  it('TC-P3-04: enforces Upsell RBAC, ignores spoofed provider_id, verifies BSON Int64/Long + SafeInt >MAX_SAFE_INTEGER, and allows Admin cleanly', async () => {
    // 1. Tourist blocked (403) on ALL provider upsell routes
    const tGet = await request(app.getHttpServer())
      .get('/api/provider/upsells')
      .set('Authorization', `Bearer ${touristToken}`);
    const tPost = await request(app.getHttpServer())
      .post('/api/provider/upsells')
      .set('Authorization', `Bearer ${touristToken}`)
      .send({ trigger_service_id: hotelAServiceId });
    const tDel = await request(app.getHttpServer())
      .delete('/api/provider/upsells/1')
      .set('Authorization', `Bearer ${touristToken}`);

    expect(tGet.status).toBe(403);
    expect(tPost.status).toBe(403);
    expect(tDel.status).toBe(403);

    // 2. Provider A creates upsell while attempting to spoof provider_id = providerBUserId
    const createRes = await request(app.getHttpServer())
      .post('/api/provider/upsells')
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({
        provider_id: providerBUserId,
        service_id: hotelAServiceId,
        trigger_service_id: hotelAServiceId,
        trigger_room_type_id: stdRoomAId,
        trigger_quantity: 1,
        target_service_id: hotelAServiceId,
        target_room_type_id: vipRoomAId,
        perk_service_id: perkTourAServiceId,
        perk_discount_percent: 50,
        description: 'Nâng cấp Oceanfront Suite + ưu đãi 50% đưa đón',
      });

    expect(createRes.status).toBe(200);
    expect(createRes.body.success).toBe(true);
    expect(createRes.body.data.provider_id).toBe(providerAUserId);
    expect(createRes.body.data.id).toBe(1);

    const rawDoc = await connection.collection('service_upsells').findOne({}, { promoteLongs: false } as any);
    expect(rawDoc?.id).toBeInstanceOf(Long);
    expect(rawDoc?.id.toString()).toBe('1');

    // 3. Provider A cannot use Provider B's service in upsell (403)
    const crossSvcRes = await request(app.getHttpServer())
      .post('/api/provider/upsells')
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({
        trigger_service_id: hotelBServiceId,
        target_service_id: hotelAServiceId,
      });
    expect(crossSvcRes.status).toBe(403);

    // 4. Provider B cannot list Provider A's upsells, nor read/delete by ID (403)
    const bList = await request(app.getHttpServer())
      .get('/api/provider/upsells')
      .set('Authorization', `Bearer ${providerBToken}`);
    expect(bList.status).toBe(200);
    expect(bList.body.data).toHaveLength(0);

    const bShow = await request(app.getHttpServer())
      .get('/api/provider/upsells/1')
      .set('Authorization', `Bearer ${providerBToken}`);
    expect(bShow.status).toBe(403);

    const bDel = await request(app.getHttpServer())
      .delete('/api/provider/upsells/1')
      .set('Authorization', `Bearer ${providerBToken}`);
    expect(bDel.status).toBe(403);

    // 5. Admin can inspect and delete cleanly; >MAX_SAFE_INTEGER Long serializes without truncation
    await connection.collection('counters').updateOne(
      { _id: 'service_upsells' as any },
      { $set: { seq: Long.fromString('9007199254740991'), kind: 'bigint', updatedAt: new Date() } },
    );

    const bigIntCreateRes = await request(app.getHttpServer())
      .post('/api/provider/upsells')
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({
        trigger_service_id: hotelAServiceId,
        trigger_room_type_id: null,
        target_service_id: hotelAServiceId,
        target_room_type_id: vipRoomAId,
      });
    expect(bigIntCreateRes.status).toBe(200);
    expect(bigIntCreateRes.body.data.id).toBe('9007199254740992');
    expect(typeof bigIntCreateRes.body.data.id).toBe('string');

    const adminList = await request(app.getHttpServer())
      .get('/api/provider/upsells')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminList.status).toBe(200);
    expect(adminList.body.data).toHaveLength(2);

    const adminDel = await request(app.getHttpServer())
      .delete('/api/provider/upsells/9007199254740992')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDel.status).toBe(200);
    expect(adminDel.body.success).toBe(true);
  });

  it('TC-P3-04b: enqueues UpsellInvitationMail via Outbox atomically, deduplicates idempotently, and dispatches via OutboxRelayService', async () => {
    await request(app.getHttpServer())
      .post('/api/provider/upsells')
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({
        trigger_service_id: hotelAServiceId,
        trigger_room_type_id: stdRoomAId,
        trigger_quantity: 1,
        target_service_id: hotelAServiceId,
        target_room_type_id: vipRoomAId,
      })
      .expect(200);

    const bookingId = uuidv4();
    await connection.collection('bookings').insertOne({
      id: bookingId,
      booking_code: 'BK-UPMAIL-261128',
      user_id: touristUserId,
      service_id: hotelAServiceId,
      provider_id: providerAProfileId,
      room_type_id: stdRoomAId,
      quantity: 1,
      check_in_date: vnDateOffset(3),
      check_out_date: vnDateOffset(5),
      num_adults: 2,
      num_children: 0,
      unit_price: 1500000,
      subtotal: 3000000,
      discount_amount: 0,
      coupon_refunded: false,
      inventory_restored: false,
      total_amount: 3000000,
      deposit_amount: 3000000,
      remaining_amount: 0,
      escrow_held: 0,
      status: 'confirmed',
      payment_status: 'paid',
      payment_method: 'sepay',
      payment_type: 'full_100',
      contact_name: 'Nguyen Upgrade',
      contact_email: 'upgrade-guest@stb.local',
      contact_phone: '0909333222',
      created_at: new Date(),
      updated_at: new Date(),
    });

    // Trigger twice -> strictly 1 Outbox email doc
    const invite1 = await request(app.getHttpServer())
      .post(`/api/provider/upsells/bookings/${bookingId}/send-invitation`)
      .set('Authorization', `Bearer ${providerAToken}`);
    expect(invite1.status).toBe(200);
    expect(invite1.body.data.enqueued).toBe(true);

    const invite2 = await request(app.getHttpServer())
      .post(`/api/provider/upsells/bookings/${bookingId}/send-invitation`)
      .set('Authorization', `Bearer ${providerAToken}`);
    expect(invite2.status).toBe(200);
    expect(invite2.body.data.enqueued).toBe(false);
    expect(invite2.body.data.reason).toBe('already_enqueued');

    const mailOutboxDocs = await connection
      .collection('outbox_events')
      .find({ dispatch_type: 'email', event_name: 'UpsellInvitationMail' })
      .toArray();
    expect(mailOutboxDocs).toHaveLength(1);
    expect(mailOutboxDocs[0].status).toBe('pending');
    expect(mailOutboxDocs[0].payload.to).toBe('upgrade-guest@stb.local');
    expect(mailOutboxDocs[0].payload.targetRoom).toBe('Oceanfront Suite');

    // OutboxRelayService: transient dispatch error triggers retry/backoff, then subsequent attempt succeeds cleanly
    const dispatchSpy = jest
      .spyOn(outboxTransport, 'dispatch')
      .mockRejectedValueOnce(new Error('Simulated SMTP timeout'))
      .mockResolvedValueOnce(undefined);
    try {
      const retryResult = await outboxRelay.processBatchOnce();
      expect(retryResult).toEqual({ sent: 0, retried: 1, dlq: 0 });

      const retriedDoc = await connection.collection('outbox_events').findOne({ _id: mailOutboxDocs[0]._id });
      expect(retriedDoc?.status).toBe('pending');
      expect(retriedDoc?.attempts).toBe(1);
      expect(retriedDoc?.last_error).toContain('Simulated SMTP timeout');
      expect(new Date(retriedDoc!.next_retry_at).getTime()).toBeGreaterThan(Date.now());

      // Fast-forward next_retry_at so next relay cycle delivers UpsellInvitationMail
      await connection
        .collection('outbox_events')
        .updateOne({ _id: mailOutboxDocs[0]._id }, { $set: { next_retry_at: new Date(Date.now() - 1000) } });

      const relayResult = await outboxRelay.processBatchOnce();
      expect(relayResult).toEqual({ sent: 1, retried: 0, dlq: 0 });
      expect(dispatchSpy).toHaveBeenCalledTimes(2);
      expect(dispatchSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          dispatch_type: 'email',
          event_name: 'UpsellInvitationMail',
        }),
      );
      const sentDoc = await connection.collection('outbox_events').findOne({ _id: mailOutboxDocs[0]._id });
      expect(sentDoc?.status).toBe('sent');
      expect(sentDoc?.processed_at).toBeTruthy();
      console.info('[TC-P3-04b AUDIT] UpsellInvitationMail atomic enqueue, idempotent dedupe, retry backoff -> sent verified');
    } finally {
      dispatchSpy.mockRestore();
    }

    // Rollback atomicity test: mid-tx exception after enqueue leaves 0 new outbox rows
    const secondBooking = await connection.collection('bookings').findOne({ id: bookingId });
    await connection.collection('outbox_events').deleteMany({});
    const session = await connection.startSession();
    try {
      await expect(
        session.withTransaction(async () => {
          await upsellService.enqueueUpsellInvitationInSession(session, secondBooking as any);
          throw new Error('Abort tx deliberately');
        }),
      ).rejects.toThrow('Abort tx deliberately');
    } finally {
      await session.endSession();
    }
    expect(await connection.collection('outbox_events').countDocuments({})).toBe(0);
  });

  it('TC-P3-03 & Upgrade Flow: blocks quarantined upgrade (422 LEGACY_ANOMALOUS_RECORD), executes conditional atomic upgrade, and logs InternalTokenGuard audit mode', async () => {
    await request(app.getHttpServer())
      .post('/api/provider/upsells')
      .set('Authorization', `Bearer ${providerAToken}`)
      .send({
        trigger_service_id: hotelAServiceId,
        trigger_room_type_id: stdRoomAId,
        target_service_id: hotelAServiceId,
        target_room_type_id: vipRoomAId,
        perk_service_id: perkTourAServiceId,
        perk_discount_percent: 50,
      })
      .expect(200);

    // 1. Quarantined booking cannot be upgraded
    const qId = APPROVED_QUARANTINE_BOOKING_IDS[0];
    await connection.collection('quarantined_bookings').insertOne({
      id: qId,
      booking_code: APPROVED_QUARANTINE_CODES[0],
      user_id: touristUserId,
      service_id: hotelAServiceId,
      provider_id: providerAProfileId,
      payment_type: 'deposit_30',
      payment_status: 'paid',
      status: 'confirmed',
      total_amount: 1500000,
      deposit_amount: null,
      remaining_amount: null,
      anomaly_reason: 'Gate C quarantine test',
      quarantined_at: new Date(),
      raw_record: null,
    });

    const qUpgradeRes = await request(app.getHttpServer())
      .post(`/api/user/bookings/${qId}/upgrade`)
      .set('Authorization', `Bearer ${touristToken}`);
    expect(qUpgradeRes.status).toBe(422);
    expect(qUpgradeRes.body.code).toBe(LEGACY_ANOMALOUS_RECORD);

    const qInviteRes = await request(app.getHttpServer())
      .post(`/api/provider/upsells/bookings/${qId}/send-invitation`)
      .set('Authorization', `Bearer ${providerAToken}`);
    expect(qInviteRes.status).toBe(422);
    expect(qInviteRes.body.code).toBe(LEGACY_ANOMALOUS_RECORD);
    expect(await connection.collection('outbox_events').countDocuments({})).toBe(0);

    // 2. Preview + Concurrent x2 Upgrade on vipRoomAId (inventory = 1): strictly 1 winner
    const normalBookingId = uuidv4();
    await connection.collection('bookings').insertOne({
      id: normalBookingId,
      booking_code: 'BK-NORM-261128',
      user_id: touristUserId,
      service_id: hotelAServiceId,
      provider_id: providerAProfileId,
      room_type_id: stdRoomAId,
      quantity: 1,
      check_in_date: vnDateOffset(4),
      check_out_date: vnDateOffset(6),
      num_adults: 2,
      num_children: 0,
      unit_price: 1500000,
      subtotal: 3000000,
      discount_amount: 0,
      coupon_refunded: false,
      inventory_restored: false,
      total_amount: 3000000,
      deposit_amount: 900000,
      remaining_amount: 2100000,
      escrow_held: 900000,
      status: 'confirmed',
      payment_status: 'paid',
      payment_method: 'sepay',
      payment_type: 'deposit_30',
      contact_name: 'Upgrade Winner',
      contact_email: 'winner@stb.local',
      contact_phone: '0909888999',
      created_at: new Date(),
      updated_at: new Date(),
    });

    const checkRes = await request(app.getHttpServer())
      .post('/api/upsells/check')
      .set('Authorization', `Bearer ${touristToken}`)
      .send({ items: [{ service_id: hotelAServiceId, room_type_id: stdRoomAId }] });
    expect(checkRes.status).toBe(200);
    expect(checkRes.body.data).toHaveLength(1);

    const previewRes = await request(app.getHttpServer())
      .get(`/api/user/bookings/${normalBookingId}/upsell-preview`)
      .set('Authorization', `Bearer ${touristToken}`);
    expect(previewRes.status).toBe(200);
    // 2 nights * 2,500,000 + 50% * 400,000 = 5,200,000
    expect(previewRes.body.data.comparison.new_total).toBe(5200000);

    const [up1, up2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/user/bookings/${normalBookingId}/upgrade`)
        .set('Authorization', `Bearer ${touristToken}`),
      request(app.getHttpServer())
        .post(`/api/user/bookings/${normalBookingId}/upgrade`)
        .set('Authorization', `Bearer ${touristToken}`),
    ]);

    const upWins = [up1, up2].filter((r) => r.status === 200);
    const upFails = [up1, up2].filter((r) => r.status !== 200);
    expect(upWins).toHaveLength(1);
    expect(upFails).toHaveLength(1);

    const newBk = upWins[0].body.data;
    expect(newBk.upgraded_from_booking_id).toBe(normalBookingId);
    expect(newBk.room_type_id).toBe(vipRoomAId);
    expect(newBk.total_amount).toBe(5200000);
    expect(newBk.deposit_amount + newBk.remaining_amount).toBe(5200000);

    const stdAfter = await connection.collection('hotel_room_types').findOne({ id: stdRoomAId });
    const vipAfter = await connection.collection('hotel_room_types').findOne({ id: vipRoomAId });
    expect(stdAfter?.inventory).toBe(4);
    expect(vipAfter?.inventory).toBe(0);

    // 3. InternalTokenGuard audit telemetry on internal/n8n upsells routes
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      const noTokenRes = await request(app.getHttpServer()).get('/api/n8n/upsells/internal-list');
      expect(noTokenRes.status).toBe(200);
      expect(noTokenRes.body.data).toHaveLength(1);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[INTERNAL_AUTH_AUDIT]'));

      const validTokenRes = await request(app.getHttpServer())
        .get('/api/internal/upsells/list')
        .set('X-Internal-Token', 'phase3-upsell-internal-secret');
      expect(validTokenRes.status).toBe(200);
      expect(validTokenRes.body.data).toHaveLength(1);
    } finally {
      warnSpy.mockRestore();
    }
  });
});
