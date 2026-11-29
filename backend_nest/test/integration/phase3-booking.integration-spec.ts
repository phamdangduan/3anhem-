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
import {
  APPROVED_QUARANTINE_BOOKING_IDS,
  APPROVED_QUARANTINE_CODES,
  LEGACY_ANOMALOUS_RECORD,
} from '../../src/modules/booking/quarantine.constants';
import { OutboxService } from '../../src/modules/outbox/outbox.service';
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

describe('Phase 3 Booking & Coupon Integration Tests (TC-P3-01, TC-P3-02, TC-P3-03)', () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/stb_phase3_test_booking?directConnection=true';
  let app: INestApplication;
  let connection: Connection;
  let redisService: RedisService;
  let outboxService: OutboxService;

  let adminUserId: string;
  let providerUserId: string;
  let providerProfileId: string;
  let tourist1UserId: string;
  let tourist2UserId: string;

  let adminToken: string;
  let providerToken: string;
  let tourist1Token: string;
  let tourist2Token: string;

  let hotelServiceId: string;
  let roomTypeId: string;
  let tourServiceId: string;

  const createdUids: string[] = [];

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.ALLOW_SANDBOX_WALLET_SEED = 'false';
    process.env.INTERNAL_AUTH_MODE = 'audit';
    process.env.INTERNAL_API_SECRET = 'phase3-booking-secret';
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
    outboxService = moduleFixture.get(OutboxService);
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
      connection.collection('coupons').deleteMany({}),
      connection.collection('coupon_users').deleteMany({}),
      connection.collection('bookings').deleteMany({}),
      connection.collection('quarantined_bookings').deleteMany({}),
      connection.collection('wallets').deleteMany({}),
      connection.collection('wallet_transactions').deleteMany({}),
      connection.collection('outbox_events').deleteMany({}),
    ]);

    for (const uid of createdUids.splice(0, createdUids.length)) {
      await redisService.del(`user_role_${uid}`);
    }

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
    const adminUid = `fb-p3-admin-${suffix}`;
    const provUid = `fb-p3-prov-${suffix}`;
    const t1Uid = `fb-p3-t1-${suffix}`;
    const t2Uid = `fb-p3-t2-${suffix}`;
    createdUids.push(adminUid, provUid, t1Uid, t2Uid);

    adminUserId = uuidv4();
    providerUserId = uuidv4();
    providerProfileId = uuidv4();
    tourist1UserId = uuidv4();
    tourist2UserId = uuidv4();

    await connection.collection('users').insertMany([
      {
        id: adminUserId,
        firebase_uid: adminUid,
        email: 'admin-p3@stb.local',
        display_name: 'Admin P3',
        role: 'admin',
        status: 'active',
        social_active: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: providerUserId,
        firebase_uid: provUid,
        email: 'provider-p3@stb.local',
        display_name: 'Provider P3',
        role: 'provider',
        status: 'active',
        social_active: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: tourist1UserId,
        firebase_uid: t1Uid,
        email: 'tourist1-p3@stb.local',
        display_name: 'Tourist One',
        role: 'tourist',
        status: 'active',
        social_active: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: tourist2UserId,
        firebase_uid: t2Uid,
        email: 'tourist2-p3@stb.local',
        display_name: 'Tourist Two',
        role: 'tourist',
        status: 'active',
        social_active: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
    ]);

    await connection.collection('provider_profiles').insertOne({
      id: providerProfileId,
      user_id: providerUserId,
      business_name: 'Mekong Stay & Tours',
      phone: '0909888777',
      status: 'approved',
      created_at: new Date(),
      updated_at: new Date(),
    });

    await connection.collection('categories').insertOne({
      id: 1,
      name: 'Khách sạn',
      slug: 'khach-san',
      icon: 'Hotel',
    });
    await connection.collection('locations').insertOne({
      id: 1,
      name: 'Đà Lạt',
      slug: 'da-lat',
      country_code: 'VN',
      is_popular: true,
    });

    hotelServiceId = uuidv4();
    roomTypeId = uuidv4();
    tourServiceId = uuidv4();

    await connection.collection('services').insertMany([
      {
        id: hotelServiceId,
        provider_id: providerProfileId,
        category_id: 1,
        location_id: 1,
        name: 'Dalat Highland Hotel',
        slug: `dalat-highland-hotel-${suffix}`,
        type: 'hotel',
        status: 'active',
        base_price: 1200000,
        price_unit: 'per_night',
        address: '01 Trần Phú, Đà Lạt',
        hotel_detail: { star_rating: 4, checkin_time: '14:00', checkout_time: '12:00' },
        media: [],
        schedules: [],
        deleted_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: tourServiceId,
        provider_id: providerProfileId,
        category_id: 1,
        location_id: 1,
        name: 'Langbiang Sunrise Trek',
        slug: `langbiang-sunrise-${suffix}`,
        type: 'tour',
        status: 'active',
        base_price: 500000,
        price_unit: 'per_person',
        address: 'Lạc Dương, Lâm Đồng',
        tour_detail: { duration_days: 1, duration_nights: 0, max_guests: 10 },
        media: [],
        schedules: [],
        deleted_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      },
    ]);

    await connection.collection('hotel_room_types').insertOne({
      id: roomTypeId,
      service_id: hotelServiceId,
      name: 'Standard Room',
      rank: 'standard',
      base_price: 1000003,
      inventory: 1,
      total_bedrooms: 1,
      total_bathrooms: 1,
      capacity_adults: 2,
      amenities: ['wifi'],
      images: [],
      status: 'active',
      created_at: new Date(),
      updated_at: new Date(),
    });

    adminToken = makeDevJwt(adminUid, 'admin-p3@stb.local', 'Admin P3');
    providerToken = makeDevJwt(provUid, 'provider-p3@stb.local', 'Provider P3');
    tourist1Token = makeDevJwt(t1Uid, 'tourist1-p3@stb.local', 'Tourist One');
    tourist2Token = makeDevJwt(t2Uid, 'tourist2-p3@stb.local', 'Tourist Two');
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

  it('TC-P3-01: enforces x20 concurrent booking race with strictly 1 winner, 19 x 409 OUT_OF_STOCK, and 0 overbooking', async () => {
    const checkIn = vnDateOffset(2);
    const checkOut = vnDateOffset(3);

    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, idx) =>
        request(app.getHttpServer())
          .post('/api/bookings')
          .set('Authorization', `Bearer ${tourist1Token}`)
          .send({
            service_id: hotelServiceId,
            room_type_id: roomTypeId,
            check_in_date: checkIn,
            check_out_date: checkOut,
            num_adults: 2,
            num_children: 0,
            contact_name: `Guest ${idx}`,
            contact_email: `guest${idx}@stb.local`,
            contact_phone: '0909000111',
            payment_method: 'sepay',
            payment_type: 'deposit_30',
          }),
      ),
    );

    const created = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(created).toHaveLength(1);
    expect(conflicts).toHaveLength(19);
    for (const c of conflicts) {
      expect(c.body.code).toBe('OUT_OF_STOCK');
    }

    const winner = created[0].body.data;
    expect(winner.total_amount).toBe(1000003);
    expect(winner.deposit_amount).toBe(Math.round((1000003 * 30) / 100));
    expect(winner.deposit_amount + winner.remaining_amount).toBe(winner.total_amount);

    const roomDoc = await connection.collection('hotel_room_types').findOne({ id: roomTypeId });
    expect(roomDoc?.inventory).toBe(0);

    const bookingCount = await connection.collection('bookings').countDocuments({});
    expect(bookingCount).toBe(1);

    const outboxCount = await connection
      .collection('outbox_events')
      .countDocuments({ aggregate_type: 'booking', event_name: 'BookingStatusUpdated' });
    expect(outboxCount).toBe(1);

    // Also test homestay room inventory race x20 (identical stay inventory lock & decrement path)
    const homestayServiceId = uuidv4();
    const homestayRoomId = uuidv4();
    await connection.collection('services').insertOne({
      id: homestayServiceId,
      provider_id: providerProfileId,
      category_id: 1,
      location_id: 1,
      name: 'Da Lat Pine Homestay',
      slug: `da-lat-pine-homestay-${Date.now()}`,
      type: 'homestay',
      status: 'active',
      base_price: 1800000,
      price_unit: 'per_night',
      address: '05 Hùng Vương, Đà Lạt',
      homestay_detail: { checkin_time: '14:00', checkout_time: '12:00' },
      media: [],
      schedules: [],
      deleted_at: null,
      created_at: new Date(),
      updated_at: new Date(),
    });
    await connection.collection('hotel_room_types').insertOne({
      id: homestayRoomId,
      service_id: homestayServiceId,
      name: 'Nguyên căn',
      rank: 'entire_property',
      base_price: 1800000,
      inventory: 1,
      status: 'active',
      created_at: new Date(),
      updated_at: new Date(),
    });

    const homestayRace = await Promise.all(
      Array.from({ length: 20 }, (_, idx) =>
        request(app.getHttpServer())
          .post('/api/bookings')
          .set('Authorization', `Bearer ${tourist1Token}`)
          .send({
            service_id: homestayServiceId,
            room_type_id: homestayRoomId,
            check_in_date: checkIn,
            check_out_date: checkOut,
            num_adults: 4,
            contact_name: `HomeGuest ${idx}`,
            contact_email: `homeguest${idx}@stb.local`,
            contact_phone: '0909000222',
            payment_method: 'sepay',
            payment_type: 'full_100',
          }),
      ),
    );
    expect(homestayRace.filter((r) => r.status === 201)).toHaveLength(1);
    expect(homestayRace.filter((r) => r.status === 409)).toHaveLength(19);
    const homestayRoomAfter = await connection
      .collection('hotel_room_types')
      .findOne({ id: homestayRoomId });
    expect(homestayRoomAfter?.inventory).toBe(0);
    console.info(
      `[TC-P3-01 AUDIT] hotel_race: 201=${created.length}, 409=${conflicts.length}, room_inv=${roomDoc?.inventory}, bookings=${bookingCount}, outbox=${outboxCount} | homestay_race: 201=1, 409=19, room_inv=${homestayRoomAfter?.inventory}`,
    );
  });

  it('TC-P3-01b: enforces x20 concurrent tour slot race, SystemHoliday blocking (422), and Outbox rollback atomicity', async () => {
    const tourDate = vnDateOffset(5);
    await connection.collection('service_availabilities').insertOne({
      id: uuidv4(),
      service_id: tourServiceId,
      available_date: tourDate,
      total_slots: 3,
      booked_slots: 0,
      price_override: null,
      is_blocked: false,
      created_at: new Date(),
      updated_at: new Date(),
    });

    const raceRes = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        request(app.getHttpServer())
          .post('/api/bookings')
          .set('Authorization', `Bearer ${tourist1Token}`)
          .send({
            service_id: tourServiceId,
            check_in_date: tourDate,
            num_adults: 2,
            num_children: 0,
            contact_name: `Hiker ${i}`,
            contact_email: `hiker${i}@stb.local`,
            contact_phone: '0909222333',
            payment_method: 'sepay',
            payment_type: 'full_100',
          }),
      ),
    );

    expect(raceRes.filter((r) => r.status === 201)).toHaveLength(1);
    expect(raceRes.filter((r) => r.status === 409)).toHaveLength(19);

    const avail = await connection
      .collection('service_availabilities')
      .findOne({ service_id: tourServiceId, available_date: tourDate });
    expect(avail?.booked_slots).toBe(2);
    expect(avail!.booked_slots <= avail!.total_slots).toBe(true);

    // Vehicle availability slot race x20 (per service_availabilities)
    const vehicleServiceId = uuidv4();
    const vehicleDate = vnDateOffset(6);
    await connection.collection('services').insertOne({
      id: vehicleServiceId,
      provider_id: providerProfileId,
      category_id: 1,
      location_id: 1,
      name: 'Private SUV Limousine',
      slug: `private-suv-${Date.now()}`,
      type: 'vehicle',
      status: 'active',
      base_price: 750000,
      price_unit: 'per_person',
      address: 'Đà Lạt',
      vehicle_detail: { vehicle_type: 'SUV', seats: 4, transmission: 'auto', fuel_type: 'petrol', inventory: 2 },
      media: [],
      schedules: [],
      deleted_at: null,
      created_at: new Date(),
      updated_at: new Date(),
    });
    await connection.collection('service_availabilities').insertOne({
      id: uuidv4(),
      service_id: vehicleServiceId,
      available_date: vehicleDate,
      total_slots: 3,
      booked_slots: 0,
      price_override: null,
      is_blocked: false,
      created_at: new Date(),
      updated_at: new Date(),
    });

    const vehicleRace = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        request(app.getHttpServer())
          .post('/api/bookings')
          .set('Authorization', `Bearer ${tourist1Token}`)
          .send({
            service_id: vehicleServiceId,
            check_in_date: vehicleDate,
            num_adults: 2,
            num_children: 0,
            contact_name: `Rider ${i}`,
            contact_email: `rider${i}@stb.local`,
            contact_phone: '0909333444',
            payment_method: 'sepay',
            payment_type: 'full_100',
          }),
      ),
    );
    expect(vehicleRace.filter((r) => r.status === 201)).toHaveLength(1);
    expect(vehicleRace.filter((r) => r.status === 409)).toHaveLength(19);
    const vehAvail = await connection
      .collection('service_availabilities')
      .findOne({ service_id: vehicleServiceId, available_date: vehicleDate });
    expect(vehAvail?.booked_slots).toBe(2);
    expect(vehAvail!.booked_slots <= vehAvail!.total_slots).toBe(true);
    console.info(
      `[TC-P3-01b AUDIT] tour_race: 201=1, 409=19, booked_slots=${avail?.booked_slots}/${avail?.total_slots} | vehicle_race: 201=1, 409=19, booked_slots=${vehAvail?.booked_slots}/${vehAvail?.total_slots}`,
    );

    // SystemHoliday blocking check
    const holidayDate = vnDateOffset(8);
    await connection.collection('system_holidays').insertOne({
      id: uuidv4(),
      date: holidayDate,
      name: 'Quốc tang Test',
      type: 'national_mourning',
      description: 'Tạm ngưng phục vụ',
      is_block_booking: true,
      created_at: new Date(),
      updated_at: new Date(),
    });

    const holidayRes = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({
        service_id: hotelServiceId,
        room_type_id: roomTypeId,
        check_in_date: holidayDate,
        check_out_date: vnDateOffset(9),
        num_adults: 1,
        contact_name: 'Holiday Tester',
        contact_email: 'holiday@stb.local',
        contact_phone: '0909444555',
        payment_method: 'sepay',
      });
    expect(holidayRes.status).toBe(422);
    expect(holidayRes.body.holiday?.name).toBe('Quốc tang Test');

    // Outbox failure inside ACID transaction MUST roll back inventory decrement & booking doc
    await connection.collection('hotel_room_types').updateOne({ id: roomTypeId }, { $set: { inventory: 2 } });
    const beforeBookingCount = await connection.collection('bookings').countDocuments({});
    const spy = jest.spyOn(outboxService, 'enqueue').mockRejectedValueOnce(new Error('Simulated outbox failure'));
    try {
      const failRes = await request(app.getHttpServer())
        .post('/api/bookings')
        .set('Authorization', `Bearer ${tourist1Token}`)
        .send({
          service_id: hotelServiceId,
          room_type_id: roomTypeId,
          check_in_date: vnDateOffset(2),
          check_out_date: vnDateOffset(3),
          num_adults: 1,
          contact_name: 'Rollback Guest',
          contact_email: 'rollback@stb.local',
          contact_phone: '0909777888',
          payment_method: 'sepay',
        });
      expect(failRes.status).toBeGreaterThanOrEqual(500);

      const roomAfter = await connection.collection('hotel_room_types').findOne({ id: roomTypeId });
      expect(roomAfter?.inventory).toBe(2);
      expect(await connection.collection('bookings').countDocuments({})).toBe(beforeBookingCount);
    } finally {
      spy.mockRestore();
    }
  });

  it('TC-P3-02: enforces coupon quota race, private coupon RBAC, rollback on failure, and idempotent single refund on concurrent cancel', async () => {
    const publicCouponId = uuidv4();
    const privateCouponId = uuidv4();

    await connection.collection('coupons').insertMany([
      {
        id: publicCouponId,
        code: 'RACEONE',
        type: 'fixed',
        discount_value: 200000,
        min_order_amount: 500000,
        max_discount: null,
        usage_limit: 1,
        used_count: 0,
        per_user_limit: 1,
        valid_from: null,
        valid_until: new Date(Date.now() + 86_400_000),
        is_public: true,
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: privateCouponId,
        code: 'VIPONLY',
        type: 'percent',
        discount_value: 20,
        min_order_amount: 500000,
        max_discount: 150000,
        usage_limit: 5,
        used_count: 0,
        per_user_limit: 1,
        valid_from: null,
        valid_until: new Date(Date.now() + 86_400_000),
        is_public: false,
        created_at: new Date(),
        updated_at: new Date(),
      },
    ]);

    await connection.collection('coupon_users').insertOne({
      id: uuidv4(),
      coupon_id: privateCouponId,
      user_id: tourist1UserId,
      is_used: false,
      usage_count: 0,
      used_at: null,
    });

    // 1. Private coupon RBAC: unassigned tourist2 rejected (403); room inventory untouched
    await connection.collection('hotel_room_types').updateOne({ id: roomTypeId }, { $set: { inventory: 5 } });
    const unauthPrivateRes = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${tourist2Token}`)
      .send({
        service_id: hotelServiceId,
        room_type_id: roomTypeId,
        check_in_date: vnDateOffset(4),
        check_out_date: vnDateOffset(5),
        num_adults: 1,
        coupon_code: 'VIPONLY',
        contact_name: 'Unassigned Guest',
        contact_email: 't2@stb.local',
        contact_phone: '0901112222',
        payment_method: 'sepay',
      });
    expect(unauthPrivateRes.status).toBe(403);
    expect((await connection.collection('hotel_room_types').findOne({ id: roomTypeId }))?.inventory).toBe(5);

    // 2. Concurrent coupon quota race across tourist1 & tourist2 (usage_limit = 1)
    const [race1, race2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/bookings')
        .set('Authorization', `Bearer ${tourist1Token}`)
        .send({
          service_id: hotelServiceId,
          room_type_id: roomTypeId,
          check_in_date: vnDateOffset(4),
          check_out_date: vnDateOffset(5),
          num_adults: 1,
          coupon_code: 'raceone',
          contact_name: 'T1',
          contact_email: 't1@stb.local',
          contact_phone: '0901111111',
          payment_method: 'sepay',
        }),
      request(app.getHttpServer())
        .post('/api/bookings')
        .set('Authorization', `Bearer ${tourist2Token}`)
        .send({
          service_id: hotelServiceId,
          room_type_id: roomTypeId,
          check_in_date: vnDateOffset(4),
          check_out_date: vnDateOffset(5),
          num_adults: 1,
          coupon_code: 'RACEONE',
          contact_name: 'T2',
          contact_email: 't2@stb.local',
          contact_phone: '0902222222',
          payment_method: 'sepay',
        }),
    ]);

    const raceSuccess = [race1, race2].filter((r) => r.status === 201);
    const raceFail = [race1, race2].filter((r) => r.status !== 201);
    expect(raceSuccess).toHaveLength(1);
    expect(raceFail).toHaveLength(1);

    const winnerBooking = raceSuccess[0].body.data;
    const winnerToken = winnerBooking.user_id === tourist1UserId ? tourist1Token : tourist2Token;
    expect(winnerBooking.discount_amount).toBe(200000);
    expect(winnerBooking.total_amount).toBe(1000003 - 200000);

    let couponAfter = await connection.collection('coupons').findOne({ id: publicCouponId });
    expect(couponAfter?.used_count).toBe(1);
    expect((await connection.collection('hotel_room_types').findOne({ id: roomTypeId }))?.inventory).toBe(4);

    // 3. Concurrent duplicate cancel attempts MUST refund coupon & restore inventory STRICTLY ONCE
    const [cancel1, cancel2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/user/bookings/${winnerBooking.id}/cancel`)
        .set('Authorization', `Bearer ${winnerToken}`)
        .send({ cancel_reason: 'Hủy lần 1' }),
      request(app.getHttpServer())
        .post(`/api/user/bookings/${winnerBooking.id}/cancel`)
        .set('Authorization', `Bearer ${winnerToken}`)
        .send({ cancel_reason: 'Hủy lần 2' }),
    ]);

    expect([cancel1, cancel2].filter((r) => r.status === 200)).toHaveLength(1);
    expect([cancel1, cancel2].filter((r) => r.status === 400)).toHaveLength(1);

    couponAfter = await connection.collection('coupons').findOne({ id: publicCouponId });
    expect(couponAfter?.used_count).toBe(0);

    const pivotAfter = await connection
      .collection('coupon_users')
      .findOne({ coupon_id: publicCouponId, user_id: winnerBooking.user_id });
    expect(pivotAfter?.usage_count).toBe(0);
    expect(pivotAfter?.is_used).toBe(false);

    expect((await connection.collection('hotel_room_types').findOne({ id: roomTypeId }))?.inventory).toBe(5);
    const bookingDoc = await connection.collection('bookings').findOne({ id: winnerBooking.id });
    expect(bookingDoc?.coupon_refunded).toBe(true);
    expect(bookingDoc?.inventory_restored).toBe(true);

    // 4. Assigned user uses private coupon VIPONLY (percent 20% capped at 150000), then cancels -> refunded
    const privSuccess = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({
        service_id: hotelServiceId,
        room_type_id: roomTypeId,
        check_in_date: vnDateOffset(4),
        check_out_date: vnDateOffset(5),
        num_adults: 1,
        coupon_code: 'VIPONLY',
        contact_name: 'Assigned VIP',
        contact_email: 'vip@stb.local',
        contact_phone: '0901999888',
        payment_method: 'sepay',
      });
    expect(privSuccess.status).toBe(201);
    expect(privSuccess.body.data.discount_amount).toBe(150000);
    expect(privSuccess.body.data.total_amount).toBe(1000003 - 150000);

    const privPivotUsed = await connection
      .collection('coupon_users')
      .findOne({ coupon_id: privateCouponId, user_id: tourist1UserId });
    expect(privPivotUsed?.is_used).toBe(true);
    expect(privPivotUsed?.usage_count).toBe(1);

    await request(app.getHttpServer())
      .post(`/api/user/bookings/${privSuccess.body.data.id}/cancel`)
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ cancel_reason: 'Hủy VIP test' })
      .expect(200);

    const privPivotRefunded = await connection
      .collection('coupon_users')
      .findOne({ coupon_id: privateCouponId, user_id: tourist1UserId });
    expect(privPivotRefunded?.is_used).toBe(false);
    expect(privPivotRefunded?.usage_count).toBe(0);

    // 5. Public coupon with per_user_limit = 2, usage_limit = 5 + Admin/Tourist retry double-cancel protection
    const multiCouponId = uuidv4();
    await connection.collection('coupons').insertOne({
      id: multiCouponId,
      code: 'TWICE2026',
      type: 'fixed',
      discount_value: 100000,
      min_order_amount: 500000,
      max_discount: null,
      usage_limit: 5,
      used_count: 0,
      per_user_limit: 2,
      valid_from: null,
      valid_until: new Date(Date.now() + 86_400_000),
      is_public: true,
      created_at: new Date(),
      updated_at: new Date(),
    });

    const mkMultiPayload = (tag: string) => ({
      service_id: hotelServiceId,
      room_type_id: roomTypeId,
      check_in_date: vnDateOffset(4),
      check_out_date: vnDateOffset(5),
      num_adults: 1,
      coupon_code: 'TWICE2026',
      contact_name: tag,
      contact_email: `${tag}@stb.local`,
      contact_phone: '0901888777',
      payment_method: 'sepay',
    });

    const m1 = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send(mkMultiPayload('m1'))
      .expect(201);
    const m2 = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send(mkMultiPayload('m2'))
      .expect(201);
    // 3rd attempt blocked by per_user_limit = 2
    const m3 = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send(mkMultiPayload('m3'));
    expect(m3.status).toBe(400);

    let multiPivot = await connection
      .collection('coupon_users')
      .findOne({ coupon_id: multiCouponId, user_id: tourist1UserId });
    expect(multiPivot?.usage_count).toBe(2);
    expect(multiPivot?.is_used).toBe(true);

    // Admin cancels m2 once + retries once -> coupon refunded strictly ONCE (usage_count 2 -> 1)
    await request(app.getHttpServer())
      .patch(`/api/admin/bookings/${m2.body.data.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'cancelled', cancel_reason: 'Admin cancel audit double refund' })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/admin/bookings/${m2.body.data.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'cancelled', cancel_reason: 'Retry admin cancel audit' })
      .expect(400);
    // Subsequent tourist cancel retry on m2 also rejected and cannot double-refund
    await request(app.getHttpServer())
      .post(`/api/user/bookings/${m2.body.data.id}/cancel`)
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({ cancel_reason: 'Retry user cancel after admin cancel' })
      .expect(400);

    multiPivot = await connection
      .collection('coupon_users')
      .findOne({ coupon_id: multiCouponId, user_id: tourist1UserId });
    expect(multiPivot?.usage_count).toBe(1);
    expect(multiPivot?.is_used).toBe(false);
    const multiDoc = await connection.collection('coupons').findOne({ id: multiCouponId });
    expect(multiDoc?.used_count).toBe(1);

    // Tourist can now re-use freed slot for m4
    await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send(mkMultiPayload(`m4_${m1.body.data.booking_code}`))
      .expect(201);
    console.info('[TC-P3-02 AUDIT] public/private + per_user_limit=2 + admin/tourist retry double-refund prevention verified');
  });

  it('TC-P3-03: blocks all mutations on read-only quarantined_bookings with HTTP 422 LEGACY_ANOMALOUS_RECORD and 0 side effects', async () => {
    const qId = APPROVED_QUARANTINE_BOOKING_IDS[0];
    const qCode = APPROVED_QUARANTINE_CODES[0];
    const quarantinedPayload = {
      id: qId,
      booking_code: qCode,
      user_id: tourist1UserId,
      service_id: hotelServiceId,
      provider_id: providerProfileId,
      payment_type: 'deposit_30',
      payment_status: 'paid',
      status: 'confirmed',
      total_amount: 2000000,
      deposit_amount: null,
      remaining_amount: null,
      anomaly_reason: 'PG deposit_30 null amounts (Gate C locked)',
      quarantined_at: new Date(),
      raw_record: { id: qId, booking_code: qCode },
    };

    await connection.collection('quarantined_bookings').insertOne(quarantinedPayload);

    const mutationResponses = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/user/bookings/${qId}/cancel`)
        .set('Authorization', `Bearer ${tourist1Token}`)
        .send({ cancel_reason: 'Should fail' }),
      request(app.getHttpServer())
        .post(`/api/user/bookings/${qId}/check-in`)
        .set('Authorization', `Bearer ${tourist1Token}`)
        .send(),
      request(app.getHttpServer())
        .post(`/api/user/bookings/${qId}/undo-check-in`)
        .set('Authorization', `Bearer ${tourist1Token}`)
        .send(),
      request(app.getHttpServer())
        .post(`/api/user/bookings/${qId}/check-out`)
        .set('Authorization', `Bearer ${tourist1Token}`)
        .send(),
      request(app.getHttpServer())
        .patch(`/api/provider/bookings/${qId}/status`)
        .set('Authorization', `Bearer ${providerToken}`)
        .send({ status: 'ongoing' }),
      request(app.getHttpServer())
        .patch(`/api/admin/bookings/${qId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'cancelled', cancel_reason: 'Admin override attempt on anomaly' }),
      request(app.getHttpServer())
        .post(`/api/user/bookings/${qCode}/cancel`)
        .set('Authorization', `Bearer ${tourist1Token}`)
        .send({ cancel_reason: 'Attempt by booking_code' }),
    ]);

    for (const res of mutationResponses) {
      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe(LEGACY_ANOMALOUS_RECORD);
    }

    // Read-only collection & inventory & outbox remain completely untouched
    const qCount = await connection.collection('quarantined_bookings').countDocuments({});
    expect(qCount).toBe(1);
    const outboxCount = await connection.collection('outbox_events').countDocuments({});
    expect(outboxCount).toBe(0);
    expect((await connection.collection('hotel_room_types').findOne({ id: roomTypeId }))?.inventory).toBe(1);

    // Admin can inspect read-only list; Tourist blocked (403)
    const adminQRes = await request(app.getHttpServer())
      .get('/api/admin/bookings/quarantined')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminQRes.status).toBe(200);
    expect(adminQRes.body.data).toHaveLength(1);
    expect(adminQRes.body.data[0].booking_code).toBe(qCode);

    const touristQRes = await request(app.getHttpServer())
      .get('/api/admin/bookings/quarantined')
      .set('Authorization', `Bearer ${tourist1Token}`);
    expect(touristQRes.status).toBe(403);
  });

  it('verifies full check-in / provider ongoing (no wallet logic) / check-out / by-code / admin list parity', async () => {
    const todayVn = vnDateOffset(0);
    const createRes = await request(app.getHttpServer())
      .post('/api/bookings')
      .set('Authorization', `Bearer ${tourist1Token}`)
      .send({
        service_id: tourServiceId,
        check_in_date: todayVn,
        num_adults: 2,
        num_children: 1,
        contact_name: 'Lifecycle Guest',
        contact_email: 'lifecycle@stb.local',
        contact_phone: '0909666777',
        payment_method: 'sepay',
        payment_type: 'full_100',
      });
    expect(createRes.status).toBe(201);
    const bookingId = createRes.body.data.id;
    const bookingCode = createRes.body.data.booking_code;

    // Simulate paid & confirmed state prior to Phase 4 payment webhook
    await connection.collection('bookings').updateOne(
      { id: bookingId },
      { $set: { status: 'confirmed', payment_status: 'paid', paid_at: new Date() } },
    );

    // Tourist Check-in request -> undo -> Check-in request
    const ci1 = await request(app.getHttpServer())
      .post(`/api/user/bookings/${bookingId}/check-in`)
      .set('Authorization', `Bearer ${tourist1Token}`);
    expect(ci1.status).toBe(200);
    expect(ci1.body.data.tourist_check_in_at).toBeTruthy();

    const undo = await request(app.getHttpServer())
      .post(`/api/user/bookings/${bookingId}/undo-check-in`)
      .set('Authorization', `Bearer ${tourist1Token}`);
    expect(undo.status).toBe(200);
    expect(undo.body.data.tourist_check_in_at).toBeNull();

    const ci2 = await request(app.getHttpServer())
      .post(`/api/user/bookings/${bookingId}/check-in`)
      .set('Authorization', `Bearer ${tourist1Token}`);
    expect(ci2.status).toBe(200);

    // Provider confirms Check-in (status -> ongoing) & triggers Phase 4 revenue clearing (95%/5%)
    const provOngoing = await request(app.getHttpServer())
      .patch(`/api/provider/bookings/${bookingId}/status`)
      .set('Authorization', `Bearer ${providerToken}`)
      .send({ status: 'ongoing' });
    expect(provOngoing.status).toBe(200);
    expect(provOngoing.body.data.status).toBe('ongoing');
    expect(provOngoing.body.data.is_checked_in).toBe(true);

    const walletsAfterOngoing = await connection.collection('wallets').find({}).toArray();
    expect(walletsAfterOngoing).toHaveLength(2);
    const provWalletAfter = walletsAfterOngoing.find((w) => w.user_id === providerUserId);
    const adminWalletAfter = walletsAfterOngoing.find((w) => w.user_id === adminUserId);
    expect(provWalletAfter?.balance).toBe(1187500);
    expect(adminWalletAfter?.balance).toBe(62500);

    // Tourist Check-out (tour without check_out_date completes cleanly)
    const coRes = await request(app.getHttpServer())
      .post(`/api/user/bookings/${bookingId}/check-out`)
      .set('Authorization', `Bearer ${tourist1Token}`);
    expect(coRes.status).toBe(200);
    expect(coRes.body.data.status).toBe('completed');

    // Deep-link & by-code & admin search routes
    const byCode = await request(app.getHttpServer())
      .get(`/api/user/bookings/by-code/${bookingCode}`)
      .set('Authorization', `Bearer ${tourist1Token}`);
    expect(byCode.status).toBe(200);
    expect(byCode.body.data.id).toBe(bookingId);

    const adminSearch = await request(app.getHttpServer())
      .get(`/api/admin/bookings?search=${bookingCode}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminSearch.status).toBe(200);
    expect(adminSearch.body.data).toHaveLength(1);
    expect(adminSearch.body.meta.total).toBe(1);
  });

  it('verifies GAP-01 (BookingStatusUpdated payload), GAP-02 (same-day check_out_date === check_in_date), and GAP-03 (service.room_types[] on detail APIs)', async () => {
    const provProfile = await connection.collection('provider_profiles').findOne({ id: providerProfileId });
    const provUserId = provProfile?.user_id as string;
    const prevProvUser = await connection.collection('users').findOne({ id: provUserId });
    const prevAvatarUrl = prevProvUser?.avatar_url ?? null;

    const gapHotelId = uuidv4();
    const gapTourId = uuidv4();
    const gapStdRoomId = uuidv4();
    const gapVipRoomId = uuidv4();

    await connection.collection('users').updateOne(
      { id: provUserId },
      { $set: { avatar_url: '/storage/avatars/gap-provider.jpg' } },
    );

    await connection.collection('services').insertMany([
      {
        id: gapHotelId,
        provider_id: providerProfileId,
        name: 'GAP Parity Hotel',
        slug: `gap-parity-hotel-${uuidv4().slice(0, 8)}`,
        type: 'hotel',
        status: 'active',
        base_price: 1200000,
        price_unit: 'per_night',
        address: 'Đà Nẵng',
        deleted_at: null,
        media: [{ id: uuidv4(), url: '/storage/services/gap01-hotel.jpg', media_type: 'image', is_primary: true }],
        schedules: [],
      },
      {
        id: gapTourId,
        provider_id: providerProfileId,
        name: 'GAP Parity Tour',
        slug: `gap-parity-tour-${uuidv4().slice(0, 8)}`,
        type: 'tour',
        status: 'active',
        base_price: 550000,
        price_unit: 'per_person',
        max_guests: 10,
        address: 'Hội An',
        deleted_at: null,
        media: [],
        schedules: [],
      },
    ]);

    await connection.collection('hotel_room_types').insertMany([
      {
        id: gapStdRoomId,
        service_id: gapHotelId,
        name: 'GAP Standard Room',
        rank: 'standard',
        base_price: 1200000,
        inventory: 5,
        status: 'active',
      },
      {
        id: gapVipRoomId,
        service_id: gapHotelId,
        name: 'GAP VIP Suite',
        rank: 'vip',
        base_price: 2500000,
        inventory: 2,
        status: 'active',
      },
    ]);

    try {
      const todayVn = vnDateOffset(0);
      const checkInFuture = vnDateOffset(3);

      // GAP-02: check_out_date < check_in_date still rejected (400)
      const invalidDateRes = await request(app.getHttpServer())
        .post('/api/bookings')
        .set('Authorization', `Bearer ${tourist1Token}`)
        .send({
          service_id: gapTourId,
          check_in_date: checkInFuture,
          check_out_date: vnDateOffset(2),
          num_adults: 2,
          num_children: 0,
          contact_name: 'Date Invalid',
          contact_email: 'invalid@stb.local',
          contact_phone: '0901234000',
          payment_method: 'sepay',
        });
      expect(invalidDateRes.status).toBe(400);

      // GAP-02: same-day tour booking (check_out_date === check_in_date) succeeds with 1 day total
      const sameDayTourRes = await request(app.getHttpServer())
        .post('/api/bookings')
        .set('Authorization', `Bearer ${tourist1Token}`)
        .send({
          service_id: gapTourId,
          check_in_date: todayVn,
          check_out_date: todayVn,
          num_adults: 2,
          num_children: 0,
          contact_name: 'SameDay Tour',
          contact_email: 'tour@stb.local',
          contact_phone: '0901234001',
          payment_method: 'sepay',
        });
      expect(sameDayTourRes.status).toBe(201);
      const tourBookingId = sameDayTourRes.body.data.id;
      expect(sameDayTourRes.body.data.check_in_date).toBe(todayVn);
      expect(sameDayTourRes.body.data.check_out_date).toBe(todayVn);
      expect(sameDayTourRes.body.data.total_amount).toBe(1100000);

      // GAP-02: same-day hotel booking (check_out_date === check_in_date) succeeds with nights = 1
      const sameDayHotelRes = await request(app.getHttpServer())
        .post('/api/bookings')
        .set('Authorization', `Bearer ${tourist1Token}`)
        .send({
          service_id: gapHotelId,
          room_type_id: gapStdRoomId,
          check_in_date: todayVn,
          check_out_date: todayVn,
          num_adults: 2,
          num_children: 0,
          contact_name: 'SameDay Hotel',
          contact_email: 'hotel@stb.local',
          contact_phone: '0901234002',
          payment_method: 'sepay',
        });
      expect(sameDayHotelRes.status).toBe(201);
      const hotelBookingId = sameDayHotelRes.body.data.id;
      expect(sameDayHotelRes.body.data.total_amount).toBe(1200000);

      // GAP-03: Booking detail endpoints return service.room_types[] for Checkout.jsx lookup
      const detailRes = await request(app.getHttpServer())
        .get(`/api/user/booking-details/${hotelBookingId}`)
        .set('Authorization', `Bearer ${tourist1Token}`);
      expect(detailRes.status).toBe(200);
      expect(Array.isArray(detailRes.body.data.service?.room_types)).toBe(true);
      expect(detailRes.body.data.service.room_types).toHaveLength(2);
      const matchedDetailRoom = detailRes.body.data.service.room_types.find(
        (r: Record<string, any>) => r.id === detailRes.body.data.room_type_id,
      );
      expect(matchedDetailRoom).toBeTruthy();
      expect(matchedDetailRoom.name).toBe('GAP Standard Room');

      const userShowRes = await request(app.getHttpServer())
        .get(`/api/user/bookings/${hotelBookingId}`)
        .set('Authorization', `Bearer ${tourist1Token}`);
      expect(userShowRes.status).toBe(200);
      expect(userShowRes.body.data.service.room_types).toHaveLength(2);

      const publicDeepLinkRes = await request(app.getHttpServer()).get(`/api/bookings/${hotelBookingId}`);
      expect(publicDeepLinkRes.status).toBe(200);
      expect(publicDeepLinkRes.body.data.service.room_types).toHaveLength(2);

      // Tour booking detail cleanly returns room_types: []
      const tourDetailRes = await request(app.getHttpServer())
        .get(`/api/user/booking-details/${tourBookingId}`)
        .set('Authorization', `Bearer ${tourist1Token}`);
      expect(tourDetailRes.status).toBe(200);
      expect(tourDetailRes.body.data.service.room_types).toEqual([]);

      // GAP-01: Outbox BookingStatusUpdated event includes service.price, service.image, provider.avatar_url
      const hotelCreatedOutbox = await connection
        .collection('outbox_events')
        .findOne({ aggregate_id: hotelBookingId, event_name: 'BookingStatusUpdated' });
      expect(hotelCreatedOutbox).toBeTruthy();
      expect(hotelCreatedOutbox?.payload?.booking?.service?.price).toBe(1200000);
      expect(hotelCreatedOutbox?.payload?.booking?.service?.image).toContain('/storage/services/gap01-hotel.jpg');
      expect(hotelCreatedOutbox?.payload?.booking?.service?.image).toBe(
        hotelCreatedOutbox?.payload?.booking?.service?.media?.[0]?.url,
      );
      expect(hotelCreatedOutbox?.payload?.booking?.provider?.avatar_url).toContain('/storage/avatars/gap-provider.jpg');

      const tourCreatedOutbox = await connection
        .collection('outbox_events')
        .findOne({ aggregate_id: tourBookingId, event_name: 'BookingStatusUpdated' });
      expect(tourCreatedOutbox).toBeTruthy();
      expect(tourCreatedOutbox?.payload?.booking?.service?.price).toBe(550000);
      expect(tourCreatedOutbox?.payload?.booking?.service?.image).toBeNull();
      expect(tourCreatedOutbox?.payload?.booking?.provider?.avatar_url).toContain('/storage/avatars/gap-provider.jpg');

      // Also verify cancelled outbox event keeps full GAP-01 payload
      await request(app.getHttpServer())
        .post(`/api/user/bookings/${hotelBookingId}/cancel`)
        .set('Authorization', `Bearer ${tourist1Token}`)
        .send({ cancel_reason: 'GAP-01 cancel event check' })
        .expect(200);

      const hotelEvents = await connection
        .collection('outbox_events')
        .find({ aggregate_id: hotelBookingId, event_name: 'BookingStatusUpdated' })
        .toArray();
      const cancelEvent = hotelEvents.find((e) => e.payload?.action === 'cancelled');
      expect(cancelEvent).toBeTruthy();
      expect(cancelEvent?.payload?.booking?.service?.price).toBe(1200000);
      expect(cancelEvent?.payload?.booking?.service?.image).toContain('/storage/services/gap01-hotel.jpg');
      expect(cancelEvent?.payload?.booking?.provider?.avatar_url).toContain('/storage/avatars/gap-provider.jpg');
    } finally {
      await connection.collection('users').updateOne(
        { id: provUserId },
        { $set: { avatar_url: prevAvatarUrl } },
      );
    }
  });
});
