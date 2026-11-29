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
import { MongoTransactionRunner } from '../../src/database/mongo-transaction.runner';
import {
  GEMINI_BOT_USER_ID,
  GEMINI_WELCOME_MESSAGE,
  normalizeConversationUsers,
} from '../../src/modules/chat/chat.constants';
import { ChatWorkersService } from '../../src/modules/chat/chat-workers.service';
import { GEMINI_HTTP_CLIENT, GeminiHttpClient } from '../../src/modules/chat/gemini.service';
import { OUTBOX_TRANSPORT, OutboxTransport } from '../../src/modules/outbox/outbox.dispatcher';
import { OutboxRelayService } from '../../src/modules/outbox/outbox-relay.service';
import { OutboxService } from '../../src/modules/outbox/outbox.service';
import { QUEUE_JOB_EVENTS, QueueJobRegistryService } from '../../src/modules/outbox/queue-job-registry.service';
import { RedisService } from '../../src/redis/redis.service';

function makeDevJwt(sub: string, email: string, name = 'Chat Tester'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ sub, email, email_verified: true, name }),
  ).toString('base64url');
  return `${header}.${body}.sig`;
}

describe('Phase 5 Wave 5.4 Chat, Gemini AI, Realtime & Outbox Workers Integration Tests', () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/stb_phase5_wave4_test?directConnection=true';
  let app: INestApplication;
  let connection: Connection;
  let redisService: RedisService;
  let txnRunner: MongoTransactionRunner;
  let outboxService: OutboxService;
  let outboxRelay: OutboxRelayService;
  let queueJobRegistry: QueueJobRegistryService;
  let chatWorkers: ChatWorkersService;

  const mockTransport: jest.Mocked<OutboxTransport> = {
    dispatch: jest.fn(),
    authorizeChannel: jest.fn(),
  };

  const mockGeminiHttp: jest.Mocked<GeminiHttpClient> = {
    postJson: jest.fn(),
  };

  let touristId: string;
  let providerUserId: string;
  let outsiderId: string;
  let providerProfileId: string;
  let locationId: number;
  let serviceId: string;

  let touristToken: string;
  let providerToken: string;
  let outsiderToken: string;

  const createdUids: string[] = [];

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.ALLOW_SANDBOX_WALLET_SEED = 'false';
    process.env.INTERNAL_AUTH_MODE = 'audit';
    process.env.INTERNAL_API_SECRET = 'phase5-w4-internal-secret';
    process.env.MONGODB_URI = testDbUri;
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '6379';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    process.env.APP_URL = 'http://localhost:8001';
    process.env.GEMINI_ENABLED = 'true';
    process.env.GEMINI_API_KEY = 'mocked-integration-gemini-key';
    process.env.GEMINI_MODEL = 'gemini-2.0-flash';
    process.env.MAIL_ENABLED = 'false';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(new ConfigService(validateEnv(process.env)))
      .overrideProvider(OUTBOX_TRANSPORT)
      .useValue(mockTransport)
      .overrideProvider(GEMINI_HTTP_CLIENT)
      .useValue(mockGeminiHttp)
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
    txnRunner = moduleFixture.get(MongoTransactionRunner);
    outboxService = moduleFixture.get(OutboxService);
    outboxRelay = moduleFixture.get(OutboxRelayService);
    queueJobRegistry = moduleFixture.get(QueueJobRegistryService);
    chatWorkers = moduleFixture.get(ChatWorkersService);
  });

  beforeEach(async () => {
    jest.restoreAllMocks();
    jest.clearAllMocks();

    // Ensure OUTBOX_TRANSPORT delegates queue_job events to QueueJobRegistryService during relay tests
    mockTransport.authorizeChannel.mockImplementation((channelName, socketId) => ({
      auth: `mock-key:${channelName}:${socketId}`,
    }));
    mockTransport.dispatch.mockImplementation(async (event) => {
      if (event.dispatch_type === 'queue_job') {
        await queueJobRegistry.dispatch(event);
      }
    });

    await Promise.all([
      connection.collection('users').deleteMany({}),
      connection.collection('provider_profiles').deleteMany({}),
      connection.collection('locations').deleteMany({}),
      connection.collection('categories').deleteMany({}),
      connection.collection('services').deleteMany({}),
      connection.collection('bookings').deleteMany({}),
      connection.collection('conversations').deleteMany({}),
      connection.collection('messages').deleteMany({}),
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
        avatar_url: '/images/avatar-test.jpg',
        role,
        status: 'active',
        social_active: true,
        phone: null,
        last_promo_sent_at: null,
        created_at: now,
        updated_at: now,
      });
      return { id, token: makeDevJwt(uid, email, name) };
    };

    const tourist = await makeUser('tourist', 'Khách Hàng A', 'tourist');
    const providerUser = await makeUser('provider', 'Chủ Khách Sạn B', 'provider');
    const outsider = await makeUser('tourist', 'Người Ngoài C', 'outsider');

    touristId = tourist.id;
    providerUserId = providerUser.id;
    outsiderId = outsider.id;
    touristToken = tourist.token;
    providerToken = providerUser.token;
    outsiderToken = outsider.token;

    providerProfileId = uuidv4();
    await connection.collection('provider_profiles').insertOne({
      id: providerProfileId,
      user_id: providerUserId,
      business_name: 'Đà Lạt Misty Resort',
      business_type: 'hotel',
      status: 'approved',
      created_at: now,
      updated_at: now,
    });

    locationId = 101;
    await connection.collection('locations').insertOne({
      id: locationId,
      name: 'Đà Lạt',
      slug: 'da-lat',
      parent_id: null,
      image_url: '/images/dalat.jpg',
    });

    await connection.collection('categories').insertOne({
      id: 1,
      name: 'Tour',
      slug: 'tour',
      icon: 'map',
    });

    serviceId = uuidv4();
    await connection.collection('services').insertOne({
      id: serviceId,
      provider_id: providerProfileId,
      category_id: 1,
      location_id: locationId,
      name: 'Tour Săn Mây Đà Lạt',
      slug: 'tour-san-may-da-lat',
      type: 'tour',
      status: 'active',
      description: 'Tour buổi sáng',
      base_price: 450000,
      price_unit: 'per_person',
      address: '12 Trần Phú, Đà Lạt',
      rating_avg: 4.8,
      total_bookings: 12,
      media: [],
      deleted_at: null,
      created_at: now,
      updated_at: now,
    });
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

  it('implements conversations, Gemini welcome message, P2P messaging, unread count, read-state, pagination, broadcasting auth, P5-Q5 & internal chatbot endpoints', async () => {
    // 1. First GET /api/chat/conversations creates Gemini Bot conversation + welcome message atomically
    const convs1 = await request(app.getHttpServer())
      .get('/api/chat/conversations')
      .set('Authorization', `Bearer ${touristToken}`)
      .expect(200);

    expect(convs1.body.success).toBe(true);
    expect(convs1.body.data).toHaveLength(1);
    expect(convs1.body.data[0].other_user).toMatchObject({
      id: GEMINI_BOT_USER_ID,
      display_name: 'Trợ lý ảo Gemini',
    });
    expect(convs1.body.data[0].last_message.content).toBe(GEMINI_WELCOME_MESSAGE);
    expect(convs1.body.data[0].last_message.sender_id).toBe(GEMINI_BOT_USER_ID);
    expect(convs1.body.data[0].last_message.is_read).toBe(false);

    // Repeat GET must be idempotent (no duplicate conversation/welcome message)
    const convs2 = await request(app.getHttpServer())
      .get('/api/chat/conversations')
      .set('Authorization', `Bearer ${touristToken}`)
      .expect(200);
    expect(convs2.body.data).toHaveLength(1);
    const botConvId = convs1.body.data[0].id;
    expect(await connection.collection('messages').countDocuments({ conversation_id: botConvId })).toBe(1);

    // Unread count includes unread welcome message
    const unread1 = await request(app.getHttpServer())
      .get('/api/chat/unread-count')
      .set('Authorization', `Bearer ${touristToken}`)
      .expect(200);
    expect(unread1.body.data.unread_count).toBe(1);

    // Self-message blocked (400) & invalid payload preserves P5-Q5 500
    await request(app.getHttpServer())
      .post('/api/chat/messages')
      .set('Authorization', `Bearer ${touristToken}`)
      .send({ recipient_id: touristId, content: 'Self talk' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/chat/messages')
      .set('Authorization', `Bearer ${touristToken}`)
      .send({ content: 'Missing target' })
      .expect(500);

    // 2. P2P sendMessage with X-Socket-Id -> HTTP 200, normalized user_one < user_two, Outbox MessageSent
    const sendRes = await request(app.getHttpServer())
      .post('/api/chat/messages')
      .set('Authorization', `Bearer ${touristToken}`)
      .set('X-Socket-Id', '9876.5432')
      .send({ recipient_id: providerUserId, content: 'Chào nhà cung cấp, còn phòng không ạ?' })
      .expect(200);

    expect(sendRes.body.success).toBe(true);
    const p2pConvId = sendRes.body.conversation_id;
    expect(sendRes.body.data.sender_id).toBe(touristId);
    expect(sendRes.body.data.is_read).toBe(false);

    const expectedPair = normalizeConversationUsers(touristId, providerUserId);
    const savedConv = await connection.collection('conversations').findOne({ id: p2pConvId });
    expect(savedConv).toMatchObject(expectedPair);

    const outboxMsgSent = await connection
      .collection('outbox_events')
      .findOne({ event_name: 'MessageSent', aggregate_id: sendRes.body.data.id });
    expect(outboxMsgSent?.socket_id).toBe('9876.5432');
    expect(outboxMsgSent?.channel).toEqual([`chat.${p2pConvId}`, `private-User.${providerUserId}`]);
    expect(outboxMsgSent?.payload).toEqual({
      id: sendRes.body.data.id,
      conversation_id: p2pConvId,
      sender_id: touristId,
      content: 'Chào nhà cung cấp, còn phòng không ạ?',
      is_read: false,
      created_at: sendRes.body.data.created_at,
    });

    // Provider sees unread_count = 1 and conversation with tourist details + last_message
    const provUnreadBefore = await request(app.getHttpServer())
      .get('/api/chat/unread-count')
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);
    expect(provUnreadBefore.body.data.unread_count).toBe(1);

    const provConvs = await request(app.getHttpServer())
      .get('/api/chat/conversations')
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);
    // P2P conversation should appear alongside Gemini conversation
    const p2pEntry = provConvs.body.data.find((c: any) => c.id === p2pConvId);
    expect(p2pEntry.other_user).toMatchObject({
      id: touristId,
      display_name: 'Khách Hàng A',
      avatar_url: 'http://localhost:8001/images/avatar-test.jpg',
    });
    expect(p2pEntry.last_message.content).toBe('Chào nhà cung cấp, còn phòng không ạ?');

    // Outsider cannot read messages (404)
    await request(app.getHttpServer())
      .get(`/api/chat/conversations/${p2pConvId}/messages`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .expect(404);

    // P5-Q5 parity: sendMessage with supplied conversation_id preserves Laravel's lack of membership rejection
    await request(app.getHttpServer())
      .post('/api/chat/messages')
      .set('Authorization', `Bearer ${outsiderToken}`)
      .send({ conversation_id: p2pConvId, content: 'P5-Q5 existing conversation_id send' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/chat/messages')
      .set('Authorization', `Bearer ${outsiderToken}`)
      .send({ conversation_id: uuidv4(), content: 'Non-existent' })
      .expect(404);

    // Provider reads conversation messages -> marks other-party messages read -> unread_count drops
    const msgsBeforeProvReply = await request(app.getHttpServer())
      .get(`/api/chat/conversations/${p2pConvId}/messages`)
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);
    expect(msgsBeforeProvReply.body.data.length).toBe(2);
    expect(msgsBeforeProvReply.body.meta).toEqual({ current_page: 1, last_page: 1 });

    const provUnreadAfter = await request(app.getHttpServer())
      .get('/api/chat/unread-count')
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);
    // Only the Gemini welcome message (created when provider called getConversations) stays unread
    expect(provUnreadAfter.body.data.unread_count).toBe(1);

    // 3. Pagination test (>50 messages -> 2 pages)
    const extraMessages = Array.from({ length: 53 }, (_, idx) => ({
      id: uuidv4(),
      conversation_id: p2pConvId,
      sender_id: touristId,
      content: `Paged msg ${idx + 1}`,
      is_read: false,
      created_at: new Date(Date.now() + (idx + 10) * 1000),
      updated_at: new Date(Date.now() + (idx + 10) * 1000),
    }));
    await connection.collection('messages').insertMany(extraMessages);

    const page2 = await request(app.getHttpServer())
      .get(`/api/chat/conversations/${p2pConvId}/messages?page=2`)
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);
    expect(page2.body.meta).toEqual({ current_page: 2, last_page: 2 });
    expect(page2.body.data).toHaveLength(5);

    // 4. Broadcasting Channel Auth (private-chat.* & private-User.*)
    await request(app.getHttpServer())
      .post('/api/broadcasting/auth')
      .set('Authorization', `Bearer ${touristToken}`)
      .send({ channel_name: `private-chat.${p2pConvId}`, socket_id: '1234.5678' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/broadcasting/auth')
      .set('Authorization', `Bearer ${providerToken}`)
      .send({ channel_name: `private-chat.${p2pConvId}`, socket_id: '1234.5678' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/broadcasting/auth')
      .set('Authorization', `Bearer ${outsiderToken}`)
      .send({ channel_name: `private-chat.${p2pConvId}`, socket_id: '1234.5678' })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/broadcasting/auth')
      .set('Authorization', `Bearer ${touristToken}`)
      .send({ channel_name: `private-chat.${uuidv4()}`, socket_id: '1234.5678' })
      .expect(403);

    // 5. Internal Chatbot endpoints (POST + GET bookings & GET services)
    const bookingId = uuidv4();
    await connection.collection('bookings').insertOne({
      id: bookingId,
      booking_code: 'BKG-CHAT-99',
      user_id: touristId,
      service_id: serviceId,
      provider_id: providerProfileId,
      quantity: 1,
      check_in_date: '2026-12-20',
      check_out_date: '2026-12-22',
      num_adults: 2,
      num_children: 0,
      unit_price: 450000,
      subtotal: 450000,
      discount_amount: 0,
      total_amount: 450000,
      deposit_amount: 450000,
      remaining_amount: 0,
      escrow_held: 0,
      status: 'confirmed',
      payment_status: 'paid',
      created_at: new Date(),
      updated_at: new Date(),
    });

    const postBookings = await request(app.getHttpServer())
      .post(`/api/internal/chatbot/bookings/${touristId}`)
      .set('X-Internal-Token', 'phase5-w4-internal-secret')
      .expect(200);
    expect(postBookings.body).toEqual({
      status: 'success',
      data: [
        {
          booking_code: 'BKG-CHAT-99',
          service_name: 'Tour Săn Mây Đà Lạt',
          service_type: 'tour',
          status: 'confirmed',
          payment_status: 'paid',
          total_amount: 450000,
          check_in_date: '2026-12-20',
        },
      ],
    });

    const getBookings = await request(app.getHttpServer())
      .get(`/api/internal/chatbot/bookings/${touristId}`)
      .set('X-Internal-Token', 'phase5-w4-internal-secret')
      .expect(200);
    expect(getBookings.body).toEqual(postBookings.body);

    const emptyBookings = await request(app.getHttpServer())
      .post(`/api/internal/chatbot/bookings/${outsiderId}`)
      .set('X-Internal-Token', 'phase5-w4-internal-secret')
      .expect(200);
    expect(emptyBookings.body.data).toEqual([]);
    expect(emptyBookings.body.message).toBe('Người dùng chưa có đơn đặt chỗ nào.');

    const chatbotSvcs = await request(app.getHttpServer())
      .get('/api/internal/chatbot/services?type=tour&location=' + encodeURIComponent('Đà Lạt'))
      .set('X-Internal-Token', 'phase5-w4-internal-secret')
      .expect(200);
    expect(chatbotSvcs.body).toEqual({
      status: 'success',
      data: [
        {
          id: serviceId,
          slug: 'tour-san-may-da-lat',
          name: 'Tour Săn Mây Đà Lạt',
          type: 'tour',
          location: 'Đà Lạt',
          price: 450000,
        },
      ],
    });
  });

  it('runs ProcessGeminiChat outside MongoDB transactions with 15-message history, 3-loop function calling cap, retry/idempotency, and tx rollback', async () => {
    await connection.collection('bookings').insertOne({
      id: uuidv4(),
      booking_code: 'BKG-AI-777',
      user_id: touristId,
      service_id: serviceId,
      provider_id: providerProfileId,
      quantity: 1,
      check_in_date: '2026-12-25',
      check_out_date: null,
      num_adults: 2,
      num_children: 0,
      unit_price: 450000,
      subtotal: 900000,
      discount_amount: 0,
      total_amount: 900000,
      deposit_amount: 900000,
      remaining_amount: 0,
      escrow_held: 0,
      status: 'confirmed',
      payment_status: 'paid',
      created_at: new Date(),
      updated_at: new Date(),
    });

    // Seed bot conversation with 18 historical messages (>15 limit) to test latest-15 slicing & role merging
    const pair = normalizeConversationUsers(touristId, GEMINI_BOT_USER_ID);
    const botConvId = uuidv4();
    await connection.collection('conversations').insertOne({
      id: botConvId,
      ...pair,
      last_message_at: new Date(),
      created_at: new Date(),
      updated_at: new Date(),
    });

    const baseTime = Date.now() - 100_000;
    const historyDocs = Array.from({ length: 18 }, (_, i) => ({
      id: uuidv4(),
      conversation_id: botConvId,
      sender_id: i % 3 === 0 ? GEMINI_BOT_USER_ID : touristId, // induces adjacent 'user' turns to test role merge
      content: `Hist-${i + 1}`,
      is_read: false,
      created_at: new Date(baseTime + i * 1000),
      updated_at: new Date(baseTime + i * 1000),
    }));
    await connection.collection('messages').insertMany(historyDocs);

    // Send user question to Gemini Bot -> must NOT call Gemini HTTP inside sendMessage tx
    const sendBotRes = await request(app.getHttpServer())
      .post('/api/chat/messages')
      .set('Authorization', `Bearer ${touristToken}`)
      .send({
        recipient_id: GEMINI_BOT_USER_ID,
        content: 'Kiểm tra đơn BKG-AI-777 và tìm tour Đà Lạt giúp tôi',
      })
      .expect(200);

    expect(mockGeminiHttp.postJson).not.toHaveBeenCalled();

    const triggerMsgId = sendBotRes.body.data.id;
    const geminiOutbox = await connection
      .collection('outbox_events')
      .findOne({ event_name: QUEUE_JOB_EVENTS.PROCESS_GEMINI_CHAT, aggregate_id: triggerMsgId });
    expect(geminiOutbox).not.toBeNull();

    // Track active transactions during external Gemini HTTP calls
    let activeTransactions = 0;
    let maxActiveTxDuringGeminiCall = 0;
    const origRunInTx = txnRunner.runInTransaction.bind(txnRunner);
    jest.spyOn(txnRunner, 'runInTransaction').mockImplementation(async (fn) => {
      activeTransactions++;
      try {
        return await origRunInTx(fn);
      } finally {
        activeTransactions--;
      }
    });

    mockGeminiHttp.postJson
      .mockImplementationOnce(async () => {
        maxActiveTxDuringGeminiCall = Math.max(maxActiveTxDuringGeminiCall, activeTransactions);
        return {
          ok: true,
          status: 200,
          data: {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        name: 'search_user_bookings',
                        args: { booking_code: 'BKG-AI-777', service_type: 'tour' },
                      },
                    },
                  ],
                },
              },
            ],
          },
        };
      })
      .mockImplementationOnce(async () => {
        maxActiveTxDuringGeminiCall = Math.max(maxActiveTxDuringGeminiCall, activeTransactions);
        return {
          ok: true,
          status: 200,
          data: {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        name: 'search_services',
                        args: { keyword: 'Đà Lạt', service_type: 'tour' },
                      },
                    },
                  ],
                },
              },
            ],
          },
        };
      })
      .mockImplementationOnce(async () => {
        maxActiveTxDuringGeminiCall = Math.max(maxActiveTxDuringGeminiCall, activeTransactions);
        return {
          ok: true,
          status: 200,
          data: {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: 'Đơn BKG-AI-777 đã được xác nhận, ngày check-in 25/12/2026!',
                    },
                  ],
                },
              },
            ],
          },
        };
      });

    // Simulate transient failure on final Outbox enqueue once -> verify rollback + retry
    const enqueueSpy = jest
      .spyOn(outboxService, 'enqueue')
      .mockRejectedValueOnce(new Error('Transient Outbox write glitch'));

    const batchFail = await outboxRelay.processBatchOnce();
    // MessageSent succeeds (sent: 1), ProcessGeminiChat fails on final tx -> retried: 1
    expect(batchFail).toEqual({ sent: 1, retried: 1, dlq: 0 });
    expect(maxActiveTxDuringGeminiCall).toBe(0);
    expect(
      await connection
        .collection('messages')
        .countDocuments({ conversation_id: botConvId, sender_id: GEMINI_BOT_USER_ID }),
    ).toBe(6); // only Hist-1,4,7,10,13,16 from history; NO orphan bot reply!

    enqueueSpy.mockRestore();
    await connection
      .collection('outbox_events')
      .updateOne(
        { id: geminiOutbox!.id },
        { $set: { next_retry_at: new Date(Date.now() - 1000) } },
      );

    // Re-mock 3 Gemini responses for retry pass
    mockGeminiHttp.postJson
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: 'search_user_bookings',
                      args: { booking_code: 'BKG-AI-777' },
                    },
                  },
                ],
              },
            },
          ],
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: 'search_services',
                      args: { keyword: 'Đà Lạt' },
                    },
                  },
                ],
              },
            },
          ],
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: 'Đơn BKG-AI-777 đã được xác nhận, ngày check-in 25/12/2026!',
                  },
                ],
              },
            },
          ],
        },
      });

    const batchOk = await outboxRelay.processBatchOnce();
    expect(batchOk).toEqual({ sent: 2, retried: 0, dlq: 0 });

    // Verify 15-message history window (Hist-1..4 excluded; Hist-5 included) & tool functionResponses
    const finalCallBody = mockGeminiHttp.postJson.mock.calls[mockGeminiHttp.postJson.mock.calls.length - 1][1];
    const historyTexts = JSON.stringify(finalCallBody.contents);
    expect(historyTexts).not.toContain('Hist-1\\n');
    expect(historyTexts).not.toContain('"Hist-1"');
    expect(historyTexts).not.toContain('"Hist-3"');
    expect(historyTexts).toContain('Hist-5');
    expect(historyTexts).toContain('BKG-AI-777');
    expect(historyTexts).toContain('Đã xác nhận (Chưa Check-in)');
    expect(historyTexts).toContain('25/12/2026');
    expect(historyTexts).toContain('Tour Săn Mây Đà Lạt');

    // Subsequent poll finds zero remaining pending events
    expect(await outboxRelay.processBatchOnce()).toEqual({ sent: 0, retried: 0, dlq: 0 });

    const botReplies = await connection
      .collection('messages')
      .find({
        conversation_id: botConvId,
        sender_id: GEMINI_BOT_USER_ID,
        content: /Đơn BKG-AI-777/,
      })
      .toArray();
    expect(botReplies).toHaveLength(1);

    // Idempotency replay of the exact ProcessGeminiChat event does NOT call Gemini or insert duplicate
    const callsBeforeReplay = mockGeminiHttp.postJson.mock.calls.length;
    await chatWorkers.handleProcessGeminiChat(geminiOutbox as any);
    expect(mockGeminiHttp.postJson.mock.calls.length).toBe(callsBeforeReplay);

    // Verify max 3 function-calling loops enforcement
    mockGeminiHttp.postJson.mockClear();
    mockGeminiHttp.postJson.mockResolvedValue({
      ok: true,
      status: 200,
      data: {
        candidates: [
          {
            content: {
              parts: [{ functionCall: { name: 'search_services', args: { keyword: 'Huế' } } }],
            },
          },
        ],
      },
    });
    const loopTestEvent = {
      id: uuidv4(),
      idempotency_key: `loop-cap:${uuidv4()}`,
      aggregate_type: 'gemini_chat',
      aggregate_id: uuidv4(),
      dispatch_type: 'queue_job' as const,
      channel: null,
      event_name: QUEUE_JOB_EVENTS.PROCESS_GEMINI_CHAT,
      payload: { conversation_id: botConvId, user_id: touristId },
      status: 'pending' as const,
      attempts: 0,
      max_attempts: 5,
      next_retry_at: new Date(),
      locked_at: null,
      last_error: null,
      created_at: new Date(),
      processed_at: null,
    };
    await chatWorkers.handleProcessGeminiChat(loopTestEvent);
    expect(mockGeminiHttp.postJson).toHaveBeenCalledTimes(3);
    const fallbackSaved = await connection.collection('messages').findOne({
      conversation_id: botConvId,
      content: 'Xin lỗi, tôi đang gặp chút sự cố. Bạn vui lòng thử lại sau nhé.',
    });
    expect(fallbackSaved?.sender_id).toBe(GEMINI_BOT_USER_ID);

    // Verify sendMessage rollback atomicity when outboxService.enqueue fails
    const msgCountBeforeRb = await connection.collection('messages').countDocuments({});
    const rbSpy = jest
      .spyOn(outboxService, 'enqueue')
      .mockRejectedValue(new Error('Simulated sendMessage rollback'));
    try {
      await request(app.getHttpServer())
        .post('/api/chat/messages')
        .set('Authorization', `Bearer ${touristToken}`)
        .send({ recipient_id: providerUserId, content: 'Must roll back cleanly' })
        .expect(500);
    } finally {
      rbSpy.mockRestore();
    }
    expect(await connection.collection('messages').countDocuments({})).toBe(msgCountBeforeRb);
  });

  it('consumes Phase 3 BookingChatSystemMessage events idempotently and emits #BK-DETAIL-{code} MessageSent', async () => {
    const bookingId = uuidv4();
    await connection.collection('bookings').insertOne({
      id: bookingId,
      booking_code: 'BKG-SYS-888',
      user_id: touristId,
      service_id: serviceId,
      provider_id: providerProfileId,
      quantity: 1,
      check_in_date: '2026-12-28',
      check_out_date: null,
      num_adults: 2,
      num_children: 0,
      unit_price: 450000,
      subtotal: 1500000,
      discount_amount: 0,
      total_amount: 1500000,
      deposit_amount: 1500000,
      remaining_amount: 0,
      escrow_held: 0,
      status: 'confirmed',
      payment_status: 'paid',
      created_at: new Date(),
      updated_at: new Date(),
    });

    const jobKey = `booking:chat:confirmed:${bookingId}`;
    await txnRunner.runInTransaction(async (session) => {
      await outboxService.enqueue(session, {
        idempotency_key: jobKey,
        aggregate_type: 'booking_chat',
        aggregate_id: bookingId,
        dispatch_type: 'queue_job',
        event_name: QUEUE_JOB_EVENTS.BOOKING_CHAT_SYSTEM_MESSAGE,
        payload: {
          booking_id: bookingId,
          booking_code: 'BKG-SYS-888',
          action: 'booking_confirmed',
          tourist_id: touristId,
          provider_user_id: providerUserId,
          content: 'Đơn đặt chỗ #BKG-SYS-888 đã được xác nhận.',
        },
      });
    });

    // Single relay batch executes BookingChatSystemMessage AND dispatches the resulting MessageSent event
    const firstRelay = await outboxRelay.processBatchOnce();
    expect(firstRelay).toEqual({ sent: 2, retried: 0, dlq: 0 });

    const sysMsg = await connection.collection('messages').findOne({
      sender_id: providerUserId,
      content: /#BK-DETAIL-BKG-SYS-888/,
    });
    expect(sysMsg).not.toBeNull();
    expect(sysMsg?.content).toContain('**Xác nhận thanh toán:**');
    expect(sysMsg?.content).toContain('1,500,000 VND');
    expect(sysMsg?.content).toContain('Tour Săn Mây Đà Lạt');

    expect(await outboxRelay.processBatchOnce()).toEqual({ sent: 0, retried: 0, dlq: 0 });

    const msgSentOutbox = await connection
      .collection('outbox_events')
      .findOne({ event_name: 'MessageSent', aggregate_id: sysMsg!.id });
    expect(msgSentOutbox?.status).toBe('sent');
    expect(msgSentOutbox?.channel).toEqual([
      `chat.${sysMsg!.conversation_id}`,
      `private-User.${touristId}`,
    ]);

    // Replay same BookingChatSystemMessage outbox doc -> must be idempotent (0 duplicate messages)
    const jobDoc = await connection
      .collection('outbox_events')
      .findOne({ idempotency_key: jobKey });
    await chatWorkers.handleBookingChatSystemMessage(jobDoc as any);
    expect(
      await connection
        .collection('messages')
        .countDocuments({ conversation_id: sysMsg!.conversation_id }),
    ).toBe(1);
  });
});
