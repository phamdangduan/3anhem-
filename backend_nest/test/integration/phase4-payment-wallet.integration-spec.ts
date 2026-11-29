import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { Connection, mongo } from 'mongoose';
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
import { OutboxService } from '../../src/modules/outbox/outbox.service';
import { WalletLedgerService } from '../../src/modules/wallet/wallet-ledger.service';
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

describe('Phase 4 Wallet, Payment, SePay, Withdrawal & Clearing Integration (CMP-P4-01..10)', () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/stb_phase4_test_wallet?directConnection=true';
  let app: INestApplication;
  let connection: Connection;
  let redisService: RedisService;
  let outboxService: OutboxService;
  let configService: ConfigService;
  let walletLedgerService: WalletLedgerService;

  let adminUserId: string;
  let providerUserId: string;
  let providerProfileId: string;
  let otherProviderUserId: string;
  let otherProviderProfileId: string;
  let tourist1UserId: string;
  let tourist2UserId: string;

  let adminToken: string;
  let providerToken: string;
  let otherProviderToken: string;
  let tourist1Token: string;
  let tourist2Token: string;

  let tourServiceId: string;
  let hotelServiceId: string;
  let stdRoomId: string;
  let vipRoomId: string;

  const createdUids: string[] = [];

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.ALLOW_SANDBOX_WALLET_SEED = 'false';
    process.env.INTERNAL_AUTH_MODE = 'audit';
    process.env.INTERNAL_API_SECRET = 'phase4-wallet-secret';
    process.env.MONGODB_URI = testDbUri;
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '6379';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    process.env.SEPAY_ACCOUNT_NUMBER = '0777862705';
    process.env.SEPAY_BANK_CODE = 'MB';
    process.env.SEPAY_ACCOUNT_NAME = 'PHAM DANG DUAN';
    process.env.SEPAY_WEBHOOK_TOKEN = '';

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
    outboxService = moduleFixture.get(OutboxService);
    configService = moduleFixture.get(ConfigService);
    walletLedgerService = moduleFixture.get(WalletLedgerService);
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
      connection.collection('service_upsells').deleteMany({}),
      connection.collection('bookings').deleteMany({}),
      connection.collection('quarantined_bookings').deleteMany({}),
      connection.collection('wallets').deleteMany({}),
      connection.collection('wallet_transactions').deleteMany({}),
      connection.collection('withdrawal_requests').deleteMany({}),
      connection.collection('outbox_events').deleteMany({}),
    ]);

    for (const uid of createdUids.splice(0, createdUids.length)) {
      await redisService.del(`user_role_${uid}`);
    }

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const adminUid = `fb-p4-admin-${suffix}`;
    const provUid = `fb-p4-prov-${suffix}`;
    const otherProvUid = `fb-p4-prov2-${suffix}`;
    const t1Uid = `fb-p4-t1-${suffix}`;
    const t2Uid = `fb-p4-t2-${suffix}`;
    createdUids.push(adminUid, provUid, otherProvUid, t1Uid, t2Uid);

    adminUserId = uuidv4();
    providerUserId = uuidv4();
    providerProfileId = uuidv4();
    otherProviderUserId = uuidv4();
    otherProviderProfileId = uuidv4();
    tourist1UserId = uuidv4();
    tourist2UserId = uuidv4();

    await connection.collection('users').insertMany([
      {
        id: adminUserId,
        firebase_uid: adminUid,
        email: 'admin@gmail.com',
        display_name: 'Admin P4',
        role: 'admin',
        status: 'active',
        social_active: false,
        created_at: new Date('2026-10-31T09:21:14Z'),
        updated_at: new Date('2026-10-31T09:21:14Z'),
      },
      {
        id: providerUserId,
        firebase_uid: provUid,
        email: 'provider-p4@stb.local',
        display_name: 'Provider P4',
        role: 'provider',
        status: 'active',
        social_active: false,
        created_at: new Date('2026-10-31T09:21:14Z'),
        updated_at: new Date('2026-10-31T09:21:14Z'),
      },
      {
        id: otherProviderUserId,
        firebase_uid: otherProvUid,
        email: 'other-provider-p4@stb.local',
        display_name: 'Other Provider P4',
        role: 'provider',
        status: 'active',
        social_active: false,
        created_at: new Date('2026-10-31T09:21:14Z'),
        updated_at: new Date('2026-10-31T09:21:14Z'),
      },
      {
        id: tourist1UserId,
        firebase_uid: t1Uid,
        email: 'tourist1-p4@stb.local',
        display_name: 'Tourist One P4',
        role: 'tourist',
        status: 'active',
        social_active: false,
        created_at: new Date('2026-10-31T09:21:14Z'),
        updated_at: new Date('2026-10-31T09:21:14Z'),
      },
      {
        id: tourist2UserId,
        firebase_uid: t2Uid,
        email: 'tourist2-p4@stb.local',
        display_name: 'Tourist Two P4',
        role: 'tourist',
        status: 'active',
        social_active: false,
        created_at: new Date('2026-10-31T09:21:14Z'),
        updated_at: new Date('2026-10-31T09:21:14Z'),
      },
    ]);

    await connection.collection('provider_profiles').insertMany([
      {
        id: providerProfileId,
        user_id: providerUserId,
        business_name: 'Highland Tours & Stay',
        phone: '0909111222',
        status: 'approved',
      },
      {
        id: otherProviderProfileId,
        user_id: otherProviderUserId,
        business_name: 'Other Travel Co',
        phone: '0909333444',
        status: 'approved',
      },
    ]);

    tourServiceId = uuidv4();
    hotelServiceId = uuidv4();
    stdRoomId = uuidv4();
    vipRoomId = uuidv4();

    await connection.collection('services').insertMany([
      {
        id: tourServiceId,
        provider_id: providerProfileId,
        name: 'Huế Heritage Tour',
        slug: `hue-tour-${suffix}`,
        type: 'tour',
        status: 'active',
        base_price: 1000000,
        price_unit: 'per_person',
        tour_detail: { max_guests: 20, duration_days: 1 },
        media: [],
        schedules: [],
        deleted_at: null,
      },
      {
        id: hotelServiceId,
        provider_id: providerProfileId,
        name: 'Hội An Resort',
        slug: `hoi-an-resort-${suffix}`,
        type: 'hotel',
        status: 'active',
        base_price: 1000000,
        price_unit: 'per_night',
        hotel_detail: { star_rating: 5 },
        media: [],
        schedules: [],
        deleted_at: null,
      },
    ]);

    await connection.collection('hotel_room_types').insertMany([
      {
        id: stdRoomId,
        service_id: hotelServiceId,
        name: 'Deluxe Garden',
        rank: 'standard',
        base_price: 1000000,
        inventory: 5,
        status: 'active',
      },
      {
        id: vipRoomId,
        service_id: hotelServiceId,
        name: 'Royal Villa',
        rank: 'vip',
        base_price: 2000000,
        inventory: 2,
        status: 'active',
      },
    ]);

    adminToken = makeDevJwt(adminUid, 'admin@gmail.com', 'Admin P4');
    providerToken = makeDevJwt(provUid, 'provider-p4@stb.local', 'Provider P4');
    otherProviderToken = makeDevJwt(otherProvUid, 'other-provider-p4@stb.local', 'Other Provider P4');
    tourist1Token = makeDevJwt(t1Uid, 'tourist1-p4@stb.local', 'Tourist One P4');
    tourist2Token = makeDevJwt(t2Uid, 'tourist2-p4@stb.local', 'Tourist Two P4');
  });

  afterAll(async () => {
    for (const uid of createdUids) {
      await redisService?.del(`user_role_${uid}`);
    }
    if (connection) {
      await connection.dropDatabase();
    }
    await app?.close();
  });

  async function seedWallet(userId: string, balance: number, escrowBalance = 0): Promise<string> {
    const id = uuidv4();
    await connection.collection('wallets').insertOne({
      id,
      user_id: userId,
      balance,
      escrow_balance: escrowBalance,
      locked_balance: 0,
      currency: 'VND',
      created_at: new Date(),
      updated_at: new Date(),
    });
    return id;
  }

  async function createTourBooking(token: string, adults = 2): Promise<Record<string, any>> {
    const res = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        service_id: tourServiceId,
        check_in_date: vnDateOffset(2),
        num_adults: adults,
        num_children: 0,
        contact_name: 'Khách Kiểm Thử',
        contact_email: 'guest@stb.local',
        contact_phone: '0901234567',
        payment_method: 'sepay',
      });
    expect(res.status).toBe(201);
    return res.body.data;
  }

  it('CMP-P4-01: Wallet full_100 payment + Check-in Clearing matches PaymentEscrowTest #1 (2x escrow + 95%/5% split + Outbox + Ledger)', async () => {
    await seedWallet(tourist1UserId, 3000000);
    await seedWallet(adminUserId, 0);
    await seedWallet(providerUserId, 0);

    const booking = await createTourBooking(tourist1Token, 2); // total = 2,000,000
    await connection.collection('outbox_events').deleteMany({});

    // POST /api/payment/initiate MUST return HTTP 200 matching Laravel
    const initRes = await request(app.getHttpServer())
      .post('/api/payment/initiate')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({
        booking_id: booking.id,
        payment_method: 'wallet',
        payment_type: 'full_100',
      });

    expect(initRes.status).toBe(200);
    expect(initRes.body.success).toBe(true);
    expect(initRes.body.data.payment_status).toBe('paid');
    expect(initRes.body.data.status).toBe('confirmed');
    // Preserves Laravel PaymentController L63-70 (30%/70% saved even for full_100)
    expect(initRes.body.data.deposit_amount).toBe(600000);
    expect(initRes.body.data.remaining_amount).toBe(1400000);

    // Check before/after wallets: tourist 3M -> 1M; provider & admin escrow both +2M (P4-Q2)
    const touristW = await connection.collection('wallets').findOne({ user_id: tourist1UserId });
    const provW = await connection.collection('wallets').findOne({ user_id: providerUserId });
    const adminW = await connection.collection('wallets').findOne({ user_id: adminUserId });
    expect(touristW?.balance).toBe(1000000);
    expect(provW?.escrow_balance).toBe(2000000);
    expect(adminW?.escrow_balance).toBe(2000000);

    // Check wallet_transactions before/after & types
    const payTxs = await connection.collection('wallet_transactions').find({ booking_id: booking.id }).toArray();
    expect(payTxs).toHaveLength(3); // 1 booking_payment (-2M) + 2 deposit (+2M)
    const touristDebit = payTxs.find((t) => t.wallet_id === touristW?.id);
    expect(touristDebit).toMatchObject({
      type: 'booking_payment',
      amount: -2000000,
      balance_before: 3000000,
      balance_after: 1000000,
    });

    // Check Outbox events (WalletUpdated x3 + BookingStatusUpdated x1)
    const payOutboxes = await connection.collection('outbox_events').find({}).toArray();
    expect(payOutboxes.filter((e) => e.event_name === 'WalletUpdated')).toHaveLength(3);
    expect(payOutboxes.filter((e) => e.event_name === 'BookingStatusUpdated')).toHaveLength(1);

    // Provider confirms Check-in -> 'ongoing' -> Clearing 95% (1,900,000) / 5% (100,000)
    await connection.collection('outbox_events').deleteMany({});
    const ongoingRes = await request(app.getHttpServer())
      .patch(`/api/provider/bookings/${booking.id}/status`)
      .set('Authorization', `Bearer ${providerToken}`)
      .send({ status: 'ongoing' });

    expect(ongoingRes.status).toBe(200);
    expect(ongoingRes.body.data.status).toBe('ongoing');
    expect(ongoingRes.body.data.is_checked_in).toBe(true);

    const provAfterClear = await connection.collection('wallets').findOne({ user_id: providerUserId });
    const adminAfterClear = await connection.collection('wallets').findOne({ user_id: adminUserId });
    expect(provAfterClear?.escrow_balance).toBe(0);
    expect(provAfterClear?.balance).toBe(1900000);
    expect(adminAfterClear?.escrow_balance).toBe(0);
    expect(adminAfterClear?.balance).toBe(100000);

    const clearTxs = await connection
      .collection('wallet_transactions')
      .find({ booking_id: booking.id, type: { $in: ['revenue_allocation', 'platform_fee'] } })
      .toArray();
    expect(clearTxs).toHaveLength(2);
    expect(clearTxs.find((t) => t.type === 'revenue_allocation')).toMatchObject({
      amount: 1900000,
      balance_before: 0,
      balance_after: 1900000,
    });
    expect(clearTxs.find((t) => t.type === 'platform_fee')).toMatchObject({
      amount: 100000,
      balance_before: 0,
      balance_after: 100000,
    });

    const clearOutboxes = await connection.collection('outbox_events').find({}).toArray();
    expect(clearOutboxes.filter((e) => e.event_name === 'WalletUpdated')).toHaveLength(2);
    expect(clearOutboxes.filter((e) => e.event_name === 'BookingStatusUpdated')).toHaveLength(1);
    expect(clearOutboxes.filter((e) => e.event_name === 'BookingChatSystemMessage')).toHaveLength(1);
  });

  it('CMP-P4-02 & CMP-P4-03 & CMP-P4-04: SePay deposit_30 QR, double webhook, UpsellInvitationMail Outbox, confirm-cash-payment (2x escrow), & clearing (25%/5%)', async () => {
    await seedWallet(adminUserId, 0);
    await seedWallet(providerUserId, 0);

    // Seed eligible Upsell so initial SePay webhook triggers UpsellInvitationMail via Outbox
    await connection.collection('service_upsells').insertOne({
      id: 1,
      provider_id: providerUserId,
      trigger_service_id: hotelServiceId,
      trigger_room_type_id: stdRoomId,
      target_service_id: hotelServiceId,
      target_room_type_id: vipRoomId,
      perk_service_id: null,
      perk_discount_percent: 0,
      trigger_quantity: 1,
      is_active: true,
    });

    const createHotelRes = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({
        service_id: hotelServiceId,
        room_type_id: stdRoomId,
        check_in_date: vnDateOffset(3),
        check_out_date: vnDateOffset(4),
        num_adults: 1,
        contact_name: 'Khách Cọc SePay',
        contact_email: 'deposit@stb.local',
        contact_phone: '0900000002',
        payment_method: 'sepay',
      });
    expect(createHotelRes.status).toBe(201);
    const booking = createHotelRes.body.data; // 1,000,000

    // CMP-P4-04: Initiate SePay deposit_30 (HTTP 200)
    const qrInit = await request(app.getHttpServer())
      .post('/api/payment/initiate')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({
        booking_id: booking.id,
        payment_method: 'sepay',
        payment_type: 'deposit_30',
      });
    expect(qrInit.status).toBe(200);
    expect(qrInit.body.data).toMatchObject({
      booking_id: booking.id,
      booking_code: booking.booking_code,
      payment_type: 'deposit_30',
      label: 'Đặt cọc 30%',
      amount: 300000,
      total_amount: 1000000,
      payment_method: 'sepay',
      account_name: 'PHAM DANG DUAN',
      bank_account: '0777862705',
      bank_code: 'MB',
      transfer_content: `TOCCOC ${booking.booking_code}`,
      fallback_qr_url: '/images/user_qr.png',
    });
    expect(qrInit.body.data.qr_url).toContain('acc=0777862705');
    expect(qrInit.body.data.qr_url).toContain('amount=300000');

    // CMP-P4-02: Fire TOCCOC webhook TWICE concurrently -> strict 1 credit of 300,000 + UpsellInvitationMail Outbox
    await connection.collection('outbox_events').deleteMany({});
    const webhookBody = {
      transferContent: `TOCCOC ${booking.booking_code}`,
      transferAmount: 300000,
    };
    const [wh1, wh2] = await Promise.all([
      request(app.getHttpServer()).post('/api/payment/sepay/webhook').send(webhookBody),
      request(app.getHttpServer()).post('/api/payment/sepay/webhook').send(webhookBody),
    ]);
    expect(wh1.status).toBe(200);
    expect(wh2.status).toBe(200);

    const provAfterWh = await connection.collection('wallets').findOne({ user_id: providerUserId });
    const adminAfterWh = await connection.collection('wallets').findOne({ user_id: adminUserId });
    expect(provAfterWh?.escrow_balance).toBe(300000);
    expect(adminAfterWh?.escrow_balance).toBe(300000);
    expect(
      await connection
        .collection('wallet_transactions')
        .countDocuments({ booking_id: booking.id, type: 'deposit' }),
    ).toBe(2); // 1 provider + 1 admin

    const upsellMailOutbox = await connection
      .collection('outbox_events')
      .findOne({ aggregate_id: booking.id, event_name: 'UpsellInvitationMail' });
    expect(upsellMailOutbox).toBeTruthy();

    // Remaining QR before paying remaining 70%
    const remQr = await request(app.getHttpServer())
      .post('/api/payment/initiate')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({
        booking_id: booking.id,
        payment_method: 'sepay',
      });
    expect(remQr.status).toBe(200);
    expect(remQr.body.data.payment_type).toBe('remaining_70');
    expect(remQr.body.data.amount).toBe(700000);
    expect(remQr.body.data.transfer_content).toBe(`TOCNON ${booking.booking_code}`);

    // CMP-P4-03: Ownership & RBAC on confirm-cash-payment
    await request(app.getHttpServer())
      .post(`/api/provider/bookings/${booking.id}/confirm-cash-payment`)
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({})
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/provider/bookings/${booking.id}/confirm-cash-payment`)
      .set('Authorization', `Bearer ${otherProviderToken}`)
      .send({})
      .expect(403);

    // Confirm 70% cash with empty body {} -> adds 700k to escrow of BOTH wallets (Laravel parity -> 1,000,000)
    const cashRes = await request(app.getHttpServer())
      .post(`/api/provider/bookings/${booking.id}/confirm-cash-payment`)
      .set('Authorization', `Bearer ${providerToken}`)
      .send({});
    expect(cashRes.status).toBe(200);
    expect(cashRes.body.data.remaining_payment_method).toBe('cash');
    expect(cashRes.body.data.remaining_paid_at).toBeTruthy();

    expect((await connection.collection('wallets').findOne({ user_id: providerUserId }))?.escrow_balance).toBe(1000000);
    expect((await connection.collection('wallets').findOne({ user_id: adminUserId }))?.escrow_balance).toBe(1000000);

    // Repeat confirm-cash-payment -> 404
    await request(app.getHttpServer())
      .post(`/api/provider/bookings/${booking.id}/confirm-cash-payment`)
      .set('Authorization', `Bearer ${providerToken}`)
      .send({ booking_id: booking.id })
      .expect(404);

    // Check-in ('ongoing') Clearing: releases 300k deposit_amount; Provider +250k, Admin +50k; 700k cash remains in escrow (P4-Q2)
    const ongoingRes = await request(app.getHttpServer())
      .patch(`/api/provider/bookings/${booking.id}/status`)
      .set('Authorization', `Bearer ${providerToken}`)
      .send({ status: 'ongoing' });
    expect(ongoingRes.status).toBe(200);

    const provFinal = await connection.collection('wallets').findOne({ user_id: providerUserId });
    const adminFinal = await connection.collection('wallets').findOne({ user_id: adminUserId });
    expect(provFinal?.balance).toBe(250000);
    expect(adminFinal?.balance).toBe(50000);
    expect(provFinal?.escrow_balance).toBe(700000);
    expect(adminFinal?.escrow_balance).toBe(700000);

    const cashClearTxs = await connection
      .collection('wallet_transactions')
      .find({ booking_id: booking.id, type: { $in: ['revenue_allocation', 'platform_fee'] } })
      .toArray();
    expect(cashClearTxs).toHaveLength(2);
    expect(cashClearTxs.find((t) => t.type === 'revenue_allocation')).toMatchObject({
      wallet_id: provFinal?.id,
      amount: 250000,
      balance_before: 0,
      balance_after: 250000,
    });
    expect(cashClearTxs.find((t) => t.type === 'platform_fee')).toMatchObject({
      wallet_id: adminFinal?.id,
      amount: 50000,
      balance_before: 0,
      balance_after: 50000,
    });
  });

  it('CMP-P4-05 & CMP-P4-06: SePay webhook edge rules (dashes, 1,000đ tolerance, token auth, UP ignore, cancelled, TOCNON), status polling & simulate_paid', async () => {
    await seedWallet(tourist1UserId, 5000000);
    await seedWallet(adminUserId, 0);
    await seedWallet(providerUserId, 0);

    const b1 = await createTourBooking(tourist1Token, 1); // 1,000,000
    const b1CodeNoDashes = b1.booking_code.replace(/-/g, '');

    // Missing code -> 200; UP-... ignored -> 200; shortfall > 1,000đ -> 200 unpaid
    const noCode = await request(app.getHttpServer())
      .post('/api/payment/sepay/webhook')
      .send({ content: 'CHUYEN KHOAN KHONG MA', amount: 1000000 });
    expect(noCode.status).toBe(200);

    const upIgnored = await request(app.getHttpServer())
      .post('/api/payment/sepay/webhook')
      .send({ content: 'THANHTOAN UP-ABC123-261128', amount: 1000000 });
    expect(upIgnored.status).toBe(200);

    const shortfall = await request(app.getHttpServer())
      .post('/api/payment/sepay/webhook')
      .send({ transferContent: `THANHTOAN ${b1CodeNoDashes}`, transferAmount: 998000 });
    expect(shortfall.status).toBe(200);
    expect((await connection.collection('bookings').findOne({ id: b1.id }))?.payment_status).toBe('pending');

    // Enforce SEPAY_WEBHOOK_TOKEN when non-empty (401 without valid Apikey)
    const origGet = configService.get.bind(configService);
    const spy = jest.spyOn(configService, 'get').mockImplementation((key: string, defaultVal?: any) => {
      if (key === 'SEPAY_WEBHOOK_TOKEN') return 'sepay-secret-token-xyz';
      return origGet(key, defaultVal);
    });
    try {
      await request(app.getHttpServer())
        .post('/api/payment/sepay/webhook')
        .send({ transferContent: `THANHTOAN ${b1CodeNoDashes}`, transferAmount: 999000 })
        .expect(401);

      // With valid Apikey and 1,000đ tolerance + stripped dashes -> succeeds!
      const validWh = await request(app.getHttpServer())
        .post('/api/payment/sepay/webhook')
        .set('Authorization', 'Apikey sepay-secret-token-xyz')
        .send({ transferContent: `THANHTOAN ${b1CodeNoDashes}`, transferAmount: 999000 });
      expect(validWh.status).toBe(200);
      expect((await connection.collection('bookings').findOne({ id: b1.id }))?.payment_status).toBe('paid');
    } finally {
      spy.mockRestore();
    }

    // Delayed webhook on a cancelled booking follows Laravel parity (flips back to confirmed)
    const bCancelled = await createTourBooking(tourist1Token, 1);
    await request(app.getHttpServer())
      .post(`/api/user/bookings/${bCancelled.id}/cancel`)
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ cancel_reason: 'Hủy trước khi CK' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/payment/sepay/webhook')
      .send({ transferContent: `THANHTOAN ${bCancelled.booking_code}`, transferAmount: 1000000 })
      .expect(200);
    expect((await connection.collection('bookings').findOne({ id: bCancelled.id }))?.status).toBe('confirmed');

    // CMP-P4-06: checkStatus 14-field parity + simulate_paid + TOCNON remaining online
    const bSim = await createTourBooking(tourist1Token, 1); // 1,000,000
    await request(app.getHttpServer())
      .post('/api/payment/initiate')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ booking_id: bSim.id, payment_method: 'sepay', payment_type: 'deposit_30' })
      .expect(200);

    const statusBefore = await request(app.getHttpServer())
      .get(`/api/payment/status/${bSim.id}`)
      .set('Authorization', `Bearer ${tourist1Token}`);
    expect(statusBefore.status).toBe(200);
    expect(statusBefore.body.data).toMatchObject({
      booking_id: bSim.id,
      booking_code: bSim.booking_code,
      payment_status: 'pending',
      payment_type: 'deposit_30',
      deposit_amount: 300000,
      remaining_amount: 700000,
      needs_remaining_payment: false,
    });

    const statusSim = await request(app.getHttpServer())
      .get(`/api/payment/status/${bSim.id}?simulate_paid=true`)
      .set('Authorization', `Bearer ${tourist1Token}`);
    expect(statusSim.status).toBe(200);
    expect(statusSim.body.data.payment_status).toBe('paid');
    expect(statusSim.body.data.status).toBe('confirmed');
    expect(statusSim.body.data.deposit_paid_at).toBeTruthy();
    expect(statusSim.body.data.needs_remaining_payment).toBe(true);

    // Remaining 70% via TOCNON webhook -> remaining_payment_method = 'sepay', needs_remaining_payment = false
    await request(app.getHttpServer())
      .post('/api/payment/sepay/webhook')
      .send({ transferContent: `TOCNON ${bSim.booking_code}`, transferAmount: 700000 })
      .expect(200);

    const statusAfterRem = await request(app.getHttpServer())
      .get(`/api/payment/status/${bSim.id}`)
      .set('Authorization', `Bearer ${tourist1Token}`);
    expect(statusAfterRem.body.data.remaining_payment_method).toBe('sepay');
    expect(statusAfterRem.body.data.remaining_paid_at).toBeTruthy();
    expect(statusAfterRem.body.data.needs_remaining_payment).toBe(false);
  });

  it('CMP-P4-07 & CMP-P4-08 & CMP-P4-09: Pre-remaining Check-in Clearing, Withdrawal parity + Concurrency, Historical 50M & gemini-bot Admin parity', async () => {
    // Seed gemini-bot BEFORE admin@gmail.com to verify P4-Q6 (Laravel User::where('role','admin')->first())
    const geminiBotId = '00000000-0000-0000-0000-000000000000';
    await connection.collection('users').insertOne({
      id: geminiBotId,
      firebase_uid: 'gemini-bot-system',
      email: 'gemini-bot@socialtravel.com',
      display_name: 'Trợ lý ảo Gemini',
      role: 'admin',
      status: 'active',
      social_active: false,
      created_at: new Date('2026-10-31T09:20:58Z'),
      updated_at: new Date('2026-10-31T09:20:58Z'),
    });

    // Historical 50M wallets (P4-Q1)
    await seedWallet(tourist1UserId, 50000000);
    await seedWallet(geminiBotId, 50000000);
    await seedWallet(adminUserId, 50000000);
    await seedWallet(providerUserId, 50000000);

    // GET /api/wallet/balance on tourist2 (no wallet) returns 0 WITHOUT inserting wallet doc
    const noWalletBal = await request(app.getHttpServer())
      .get('/api/wallet/balance')
      .set('Authorization', `Bearer ${tourist2Token}`)
      .expect(200);
    expect(noWalletBal.body.data).toEqual({
      balance: 0,
      escrow_balance: 0,
      locked_balance: 0,
      currency: 'VND',
    });
    expect(await connection.collection('wallets').findOne({ user_id: tourist2UserId })).toBeNull();

    // Tourist1 pays 2,000,000 booking with 50M wallet (deposit_30: pays 600k deposit)
    const bDep = await createTourBooking(tourist1Token, 2); // 2,000,000
    await request(app.getHttpServer())
      .post('/api/payment/initiate')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ booking_id: bDep.id, payment_method: 'wallet', payment_type: 'deposit_30' })
      .expect(200);

    const t1Bal = await request(app.getHttpServer())
      .get('/api/wallet/balance')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .expect(200);
    expect(t1Bal.body.data.balance).toBe(49400000);

    // CMP-P4-07 (P4-Q4): Check-in ('ongoing') BEFORE 70% remaining paid runs Laravel Clearing verbatim (95%/5% + escrow clamped to 0)
    expect((await connection.collection('wallets').findOne({ user_id: providerUserId }))?.escrow_balance).toBe(
      600000,
    );
    expect((await connection.collection('wallets').findOne({ user_id: geminiBotId }))?.escrow_balance).toBe(600000);
    await connection.collection('outbox_events').deleteMany({});

    await request(app.getHttpServer())
      .patch(`/api/provider/bookings/${bDep.id}/status`)
      .set('Authorization', `Bearer ${providerToken}`)
      .send({ status: 'ongoing' })
      .expect(200);

    // gemini-bot received the 5% fee (100,000) matching Laravel User::where('role','admin')->first(), both escrows clamped to 0
    const geminiWallet = await connection.collection('wallets').findOne({ user_id: geminiBotId });
    expect(geminiWallet?.balance).toBe(50100000);
    expect(geminiWallet?.escrow_balance).toBe(0);
    const provWallet = await connection.collection('wallets').findOne({ user_id: providerUserId });
    expect(provWallet?.balance).toBe(51900000);
    expect(provWallet?.escrow_balance).toBe(0);

    const depClearTxs = await connection
      .collection('wallet_transactions')
      .find({ booking_id: bDep.id, type: { $in: ['revenue_allocation', 'platform_fee'] } })
      .toArray();
    expect(depClearTxs).toHaveLength(2);
    expect(depClearTxs.find((t) => t.type === 'revenue_allocation')).toMatchObject({
      wallet_id: provWallet?.id,
      amount: 1900000,
      balance_before: 50000000,
      balance_after: 51900000,
    });
    expect(depClearTxs.find((t) => t.type === 'platform_fee')).toMatchObject({
      wallet_id: geminiWallet?.id,
      amount: 100000,
      balance_before: 50000000,
      balance_after: 50100000,
    });

    const depClearWalletOutboxes = await connection
      .collection('outbox_events')
      .find({ event_name: 'WalletUpdated' })
      .toArray();
    expect(depClearWalletOutboxes).toHaveLength(2);
    expect(
      depClearWalletOutboxes.some(
        (ev) => ev.channel?.includes(`private-User.${providerUserId}`) && ev.payload?.wallet?.balance === 51900000,
      ),
    ).toBe(true);
    expect(
      depClearWalletOutboxes.some(
        (ev) => ev.channel?.includes(`private-User.${geminiBotId}`) && ev.payload?.wallet?.balance === 50100000,
      ),
    ).toBe(true);

    // CMP-P4-08 (WithdrawalTest): Store without locking balance; exceed check (pending sum)
    await connection.collection('wallets').updateOne({ user_id: providerUserId }, { $set: { balance: 1000000 } });
    const w1 = await request(app.getHttpServer())
      .post('/api/provider/withdrawal-requests')
      .set('Authorization', `Bearer ${providerToken}`)
      .send({
        amount: 600000,
        bank_name: 'MB Bank',
        bank_account_number: '0123456789',
        bank_account_name: 'PROVIDER P4',
      });
    expect(w1.status).toBe(200);
    // Balance MUST stay 1,000,000 & locked_balance = 0 (P4-Q3)
    expect((await connection.collection('wallets').findOne({ user_id: providerUserId }))?.balance).toBe(1000000);
    expect((await connection.collection('wallets').findOne({ user_id: providerUserId }))?.locked_balance).toBe(0);

    // Second request exceeding remaining available (1M - 600k = 400k) -> 400
    await request(app.getHttpServer())
      .post('/api/provider/withdrawal-requests')
      .set('Authorization', `Bearer ${providerToken}`)
      .send({
        amount: 500000,
        bank_name: 'MB Bank',
        bank_account_number: '0123456789',
        bank_account_name: 'PROVIDER P4',
      })
      .expect(400);

    // Second valid request 400,000 for reject test
    await request(app.getHttpServer())
      .post('/api/provider/withdrawal-requests')
      .set('Authorization', `Bearer ${providerToken}`)
      .send({
        amount: 400000,
        bank_name: 'Vietcombank',
        bank_account_number: '9988776655',
        bank_account_name: 'PROVIDER P4',
      })
      .expect(200);

    const userWithdrawList = await request(app.getHttpServer())
      .get('/api/provider/withdrawal-requests')
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);
    expect(userWithdrawList.body.data.requests).toHaveLength(2);
    const req600k = userWithdrawList.body.data.requests.find((r: any) => r.amount === 600000);
    const req400k = userWithdrawList.body.data.requests.find((r: any) => r.amount === 400000);

    const adminListRes = await request(app.getHttpServer())
      .get('/api/admin/withdrawal-requests?status=pending')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminListRes.body.data.data).toHaveLength(2);
    expect(adminListRes.body.data.total).toBe(2);

    // Concurrent x2 Admin approve on req600k -> strictly 1 succeeds (200), 1 rejected (400), balance deducted ONCE (1M -> 400k)
    const [app1, app2] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/api/admin/withdrawal-requests/${req600k.id}/approve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ admin_note: 'Đã chuyển khoản' }),
      request(app.getHttpServer())
        .patch(`/api/admin/withdrawal-requests/${req600k.id}/approve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ admin_note: 'Duyệt trùng' }),
    ]);
    expect([app1, app2].filter((r) => r.status === 200)).toHaveLength(1);
    expect([app1, app2].filter((r) => r.status === 400)).toHaveLength(1);
    expect((await connection.collection('wallets').findOne({ user_id: providerUserId }))?.balance).toBe(400000);
    expect(
      await connection
        .collection('wallet_transactions')
        .countDocuments({ type: 'withdrawal' }),
    ).toBe(1);

    // Admin reject req400k -> balance stays 400,000
    await request(app.getHttpServer())
      .patch(`/api/admin/withdrawal-requests/${req400k.id}/reject`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ admin_note: 'Sai tên tài khoản' })
      .expect(200);
    expect((await connection.collection('wallets').findOne({ user_id: providerUserId }))?.balance).toBe(400000);

    // Provider wallet & report + Admin wallet endpoints
    const provWalletRes = await request(app.getHttpServer())
      .get('/api/provider/wallet')
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);
    expect(provWalletRes.body.data.wallet.balance).toBe(400000);
    expect(provWalletRes.body.data.total_earned).toBe(0); // Laravel L47-49 filters type='booking_payment' (P4-Q2)
    expect(Array.isArray(provWalletRes.body.data.transactions)).toBe(true);

    const provReportRes = await request(app.getHttpServer())
      .get('/api/provider/wallet/report')
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);
    expect(provReportRes.body.data).toEqual([]);

    const adminWalletRes = await request(app.getHttpServer())
      .get('/api/admin/wallet')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminWalletRes.body.data.wallet.balance).toBe(50100000); // gemini-bot balance (P4-Q6)
    expect(adminWalletRes.body.data.pending_withdrawals_count).toBe(0);
  });

  it('CMP-P4-10 & Atomicity / Concurrency Guards: Quarantine 422, Rollback on Outbox error, and Concurrent Wallet Over-Debit Protection', async () => {
    const qId = APPROVED_QUARANTINE_BOOKING_IDS[0];
    const qCode = APPROVED_QUARANTINE_CODES[0];
    await connection.collection('quarantined_bookings').insertOne({
      id: qId,
      booking_code: qCode,
      user_id: tourist1UserId,
      service_id: hotelServiceId,
      provider_id: providerProfileId,
      payment_type: 'deposit_30',
      payment_status: 'pending',
      status: 'pending',
      total_amount: 2000000,
      deposit_amount: null,
      remaining_amount: null,
      anomaly_reason: 'Gate C quarantine test',
      quarantined_at: new Date(),
      raw_record: null,
    });

    await request(app.getHttpServer())
      .post('/api/payment/initiate')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ booking_id: qId, payment_method: 'sepay', payment_type: 'full_100' })
      .expect(422);

    const statusQRes = await request(app.getHttpServer())
      .get(`/api/payment/status/${qId}`)
      .set('Authorization', `Bearer ${tourist1Token}`);
    expect(statusQRes.status).toBe(422);
    expect(statusQRes.body.code).toBe(LEGACY_ANOMALOUS_RECORD);

    await request(app.getHttpServer())
      .post(`/api/provider/bookings/${qId}/confirm-cash-payment`)
      .set('Authorization', `Bearer ${providerToken}`)
      .send({})
      .expect(422);

    // Concurrent wallet debit race: balance = 1,000,000, two 1,000,000 bookings paid simultaneously -> strictly 1 succeeds, 1 returns 400
    await seedWallet(tourist1UserId, 1000000);
    await seedWallet(adminUserId, 0);
    await seedWallet(providerUserId, 0);

    const bRace1 = await createTourBooking(tourist1Token, 1); // 1,000,000
    const bRace2 = await createTourBooking(tourist1Token, 1); // 1,000,000

    const [p1, p2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/payment/initiate')
        .set('Authorization', `Bearer ${tourist1Token}`)
        .send({ booking_id: bRace1.id, payment_method: 'wallet', payment_type: 'full_100' }),
      request(app.getHttpServer())
        .post('/api/payment/initiate')
        .set('Authorization', `Bearer ${tourist1Token}`)
        .send({ booking_id: bRace2.id, payment_method: 'wallet', payment_type: 'full_100' }),
    ]);

    expect([p1, p2].filter((r) => r.status === 200)).toHaveLength(1);
    expect([p1, p2].filter((r) => r.status === 400)).toHaveLength(1);
    expect((await connection.collection('wallets').findOne({ user_id: tourist1UserId }))?.balance).toBe(0);
    expect(
      await connection.collection('wallet_transactions').countDocuments({ type: 'booking_payment' }),
    ).toBe(1);

    // Atomicity / Rollback test: Simulate OutboxService.enqueue throwing mid-transaction during wallet payment
    const bRollback = await createTourBooking(tourist2Token, 1);
    await seedWallet(tourist2UserId, 2000000);
    await connection.collection('outbox_events').deleteMany({});

    const enqueueSpy = jest
      .spyOn(outboxService, 'enqueue')
      .mockRejectedValueOnce(new Error('Simulated Phase 4 outbox failure'));
    try {
      const failRes = await request(app.getHttpServer())
        .post('/api/payment/initiate')
        .set('Authorization', `Bearer ${tourist2Token}`)
        .send({ booking_id: bRollback.id, payment_method: 'wallet', payment_type: 'full_100' });
      expect(failRes.status).toBe(500);

      // Booking, tourist wallet, escrow, transactions, outbox remain completely untouched
      const bkAfter = await connection.collection('bookings').findOne({ id: bRollback.id });
      expect(bkAfter?.payment_status).toBe('pending');
      expect(bkAfter?.status).toBe('pending');
      expect((await connection.collection('wallets').findOne({ user_id: tourist2UserId }))?.balance).toBe(2000000);
      expect(
        await connection.collection('wallet_transactions').countDocuments({ booking_id: bRollback.id }),
      ).toBe(0);
      expect(await connection.collection('outbox_events').countDocuments({})).toBe(0);
    } finally {
      enqueueSpy.mockRestore();
    }
  });

  it('Atomicity & Retry Safety: Rollback on confirm-cash-payment & ongoing Clearing Outbox errors + Single-Execution on E11000 & TransientTransactionError retries', async () => {
    await seedWallet(tourist1UserId, 2000000);
    await seedWallet(providerUserId, 0);
    await seedWallet(adminUserId, 0);

    const bCash = await createTourBooking(tourist1Token, 1); // 1,000,000 => deposit 300k, remaining 700k
    await request(app.getHttpServer())
      .post('/api/payment/initiate')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ booking_id: bCash.id, payment_method: 'wallet', payment_type: 'deposit_30' })
      .expect(200);

    // Clear pre-existing outbox events before rollback assertions
    await connection.collection('outbox_events').deleteMany({});
    const txCountBefore = await connection.collection('wallet_transactions').countDocuments({});
    const provBefore = await connection.collection('wallets').findOne({ user_id: providerUserId });
    const adminBefore = await connection.collection('wallets').findOne({ user_id: adminUserId });

    // 1) confirm-cash-payment rolls back completely when OutboxService.enqueue fails
    const cashSpy = jest
      .spyOn(outboxService, 'enqueue')
      .mockRejectedValueOnce(new Error('Simulated confirm-cash outbox failure'));
    try {
      const cashFailRes = await request(app.getHttpServer())
        .post(`/api/provider/bookings/${bCash.id}/confirm-cash-payment`)
        .set('Authorization', `Bearer ${providerToken}`)
        .send({});
      expect(cashFailRes.status).toBe(500);
    } finally {
      cashSpy.mockRestore();
    }

    const bkAfterCashFail = await connection.collection('bookings').findOne({ id: bCash.id });
    expect(bkAfterCashFail?.remaining_paid_at ?? null).toBeNull();
    expect(bkAfterCashFail?.remaining_payment_method ?? null).toBeNull();
    expect((await connection.collection('wallets').findOne({ user_id: providerUserId }))?.escrow_balance).toBe(
      provBefore?.escrow_balance,
    );
    expect((await connection.collection('wallets').findOne({ user_id: adminUserId }))?.escrow_balance).toBe(
      adminBefore?.escrow_balance,
    );
    expect(await connection.collection('wallet_transactions').countDocuments({})).toBe(txCountBefore);
    expect(await connection.collection('outbox_events').countDocuments({})).toBe(0);

    // 2) ongoing Clearing rolls back completely (booking stays confirmed, 0 wallet/transaction/outbox changes)
    const ongoingSpy = jest
      .spyOn(outboxService, 'enqueue')
      .mockRejectedValueOnce(new Error('Simulated clearing outbox failure'));
    try {
      const ongoingFailRes = await request(app.getHttpServer())
        .patch(`/api/provider/bookings/${bCash.id}/status`)
        .set('Authorization', `Bearer ${providerToken}`)
        .send({ status: 'ongoing' });
      expect(ongoingFailRes.status).toBe(500);
    } finally {
      ongoingSpy.mockRestore();
    }

    const bkAfterOngoingFail = await connection.collection('bookings').findOne({ id: bCash.id });
    expect(bkAfterOngoingFail?.status).toBe('confirmed');
    const provAfterOngoingFail = await connection.collection('wallets').findOne({ user_id: providerUserId });
    const adminAfterOngoingFail = await connection.collection('wallets').findOne({ user_id: adminUserId });
    expect(provAfterOngoingFail?.balance).toBe(provBefore?.balance);
    expect(provAfterOngoingFail?.escrow_balance).toBe(provBefore?.escrow_balance);
    expect(adminAfterOngoingFail?.balance).toBe(adminBefore?.balance);
    expect(adminAfterOngoingFail?.escrow_balance).toBe(adminBefore?.escrow_balance);
    expect(await connection.collection('wallet_transactions').countDocuments({})).toBe(txCountBefore);
    expect(await connection.collection('outbox_events').countDocuments({})).toBe(0);

    // 3) Simulated cold-wallet E11000 retry applies ledger/wallet changes strictly ONCE
    const coldUserId = uuidv4();
    let e11000Attempts = 0;
    await walletLedgerService.runAtomicWalletTransaction(async (session) => {
      e11000Attempts += 1;
      await walletLedgerService.addToEscrowInTransaction(
        session,
        providerProfileId,
        100000,
        { id: bCash.id, booking_code: bCash.booking_code },
        'retry-e11000-test',
      );
      if (e11000Attempts === 1) {
        const dupErr: any = new Error('E11000 duplicate key error collection: wallets index: user_id_1');
        dupErr.code = 11000;
        dupErr.keyPattern = { user_id: 1 };
        throw dupErr;
      }
    });
    expect(e11000Attempts).toBe(2);
    expect((await connection.collection('wallets').findOne({ user_id: providerUserId }))?.escrow_balance).toBe(
      Number(provBefore?.escrow_balance ?? 0) + 100000,
    );
    expect(
      await connection
        .collection('wallet_transactions')
        .countDocuments({ booking_id: bCash.id, type: 'deposit', amount: 100000 }),
    ).toBe(2); // 1 provider + 1 admin (NOT 4!)

    // 4) Simulated MongoDB TransientTransactionError retry inside session.withTransaction applies strictly ONCE
    await seedWallet(coldUserId, 500000);
    let transientAttempts = 0;
    await walletLedgerService.runAtomicWalletTransaction(async (session) => {
      transientAttempts += 1;
      await walletLedgerService.debitBookingPaymentInTransaction(
        session,
        coldUserId,
        150000,
        { id: bCash.id, booking_code: bCash.booking_code },
        'Retry safety test debit',
        'Số dư ví không đủ.',
        'retry-transient-test',
      );
      if (transientAttempts === 1) {
        throw new mongo.MongoServerError({
          message: 'Simulated WriteConflict TransientTransactionError',
          code: 112,
          errorLabels: ['TransientTransactionError'],
        });
      }
    });
    expect(transientAttempts).toBe(2);
    expect((await connection.collection('wallets').findOne({ user_id: coldUserId }))?.balance).toBe(350000);
    expect(
      await connection
        .collection('wallet_transactions')
        .countDocuments({ booking_id: bCash.id, type: 'booking_payment', amount: -150000 }),
    ).toBe(1);

    // 5) Real MongoDB concurrent cold-wallet race (empty wallets collection -> WriteConflict/E11000 retry creates 1 wallet/user cleanly)
    await connection.collection('wallets').deleteMany({});
    await Promise.all([
      walletLedgerService.runAtomicWalletTransaction((session) =>
        walletLedgerService.addToEscrowInTransaction(
          session,
          providerProfileId,
          120000,
          { id: bCash.id, booking_code: bCash.booking_code },
          `cold-race-1-${uuidv4()}`,
        ),
      ),
      walletLedgerService.runAtomicWalletTransaction((session) =>
        walletLedgerService.addToEscrowInTransaction(
          session,
          providerProfileId,
          130000,
          { id: bCash.id, booking_code: bCash.booking_code },
          `cold-race-2-${uuidv4()}`,
        ),
      ),
    ]);

    expect(await connection.collection('wallets').countDocuments({ user_id: providerUserId })).toBe(1);
    expect(await connection.collection('wallets').countDocuments({ user_id: adminUserId })).toBe(1);
    expect((await connection.collection('wallets').findOne({ user_id: providerUserId }))?.escrow_balance).toBe(250000);
    expect((await connection.collection('wallets').findOne({ user_id: adminUserId }))?.escrow_balance).toBe(250000);
  });
});
