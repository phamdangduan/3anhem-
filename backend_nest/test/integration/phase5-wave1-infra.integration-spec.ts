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
import { MongoTransactionRunner } from '../../src/database/mongo-transaction.runner';
import { AuthHooksService } from '../../src/modules/auth/auth-hooks.service';
import {
  MAIL_TRANSPORT,
  MailTransport,
} from '../../src/modules/outbox/outbox-mail.service';
import { OutboxRelayService } from '../../src/modules/outbox/outbox-relay.service';
import { OutboxService } from '../../src/modules/outbox/outbox.service';
import {
  QUEUE_JOB_EVENTS,
  QueueJobRegistryService,
} from '../../src/modules/outbox/queue-job-registry.service';
import { RedisService } from '../../src/redis/redis.service';

function makeDevJwt(sub: string, email: string, name = 'Tester'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ sub, email, email_verified: true, name }),
  ).toString('base64url');
  return `${header}.${body}.sig`;
}

describe('Phase 5 Wave 5.1 Shared Infrastructure, AuthHooks, Outbox Email/Queue & Scheduler Integration', () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/stb_phase5_wave1_test?directConnection=true';
  let app: INestApplication;
  let connection: Connection;
  let redisService: RedisService;
  let txnRunner: MongoTransactionRunner;
  let outboxService: OutboxService;
  let outboxRelay: OutboxRelayService;
  let queueJobRegistry: QueueJobRegistryService;
  let authHooks: AuthHooksService;
  let schedulerRegistry: SchedulerRegistry;

  const mockMailTransport: jest.Mocked<MailTransport> = {
    sendMail: jest.fn(),
  };

  const createdUids: string[] = [];

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.ALLOW_SANDBOX_WALLET_SEED = 'false';
    process.env.INTERNAL_AUTH_MODE = 'audit';
    process.env.INTERNAL_API_SECRET = 'phase5-w1-internal-secret';
    process.env.MONGODB_URI = testDbUri;
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '6379';
    process.env.OUTBOX_RELAY_ENABLED = 'false';
    process.env.GEMINI_ENABLED = 'false';
    process.env.MAIL_ENABLED = 'false';
    process.env.MAIL_FROM_ADDRESS = 'noreply@socialtravelbooking.com';
    process.env.MAIL_FROM_NAME = 'Social Travel Booking';
    process.env.FRONTEND_URL = 'http://localhost:3000';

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
    redisService = moduleFixture.get(RedisService);
    txnRunner = moduleFixture.get(MongoTransactionRunner);
    outboxService = moduleFixture.get(OutboxService);
    outboxRelay = moduleFixture.get(OutboxRelayService);
    queueJobRegistry = moduleFixture.get(QueueJobRegistryService);
    authHooks = moduleFixture.get(AuthHooksService);
    schedulerRegistry = moduleFixture.get(SchedulerRegistry);
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    mockMailTransport.sendMail.mockResolvedValue({ messageId: 'stub-id' });
    authHooks.registerSocialProfileHydrator(async () => null);
    authHooks.registerBroadcastingChatAuthorizer(async () => false);
    queueJobRegistry.unregisterHandler(QUEUE_JOB_EVENTS.BOOKING_CHAT_SYSTEM_MESSAGE);
    queueJobRegistry.unregisterHandler(QUEUE_JOB_EVENTS.PROCESS_GEMINI_CHAT);

    await Promise.all([
      connection.collection('users').deleteMany({}),
      connection.collection('outbox_events').deleteMany({}),
    ]);

    for (const uid of createdUids.splice(0, createdUids.length)) {
      await redisService.del(`user_role_${uid}`);
    }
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

  it('registers ScheduleModule cleanly with Wave 5.5 hourly system-automation cron and zero stray intervals/timeouts', () => {
    expect(schedulerRegistry).toBeDefined();
    expect(schedulerRegistry.getCronJobs().has('system-automation-hourly')).toBe(true);
    expect(schedulerRegistry.getIntervals()).toHaveLength(0);
    expect(schedulerRegistry.getTimeouts()).toHaveLength(0);
  });

  it('wires SocialProfileHydrator and BroadcastingChatAuthorizer hooks through AuthController without circular imports', async () => {
    const uid = `fb-w51-${Date.now()}`;
    const email = `w51-${Date.now()}@stb.local`;
    const jwt = makeDevJwt(uid, email, 'Hook Tester');
    createdUids.push(uid);

    const syncRes = await request(app.getHttpServer())
      .post('/api/auth/post/sync')
      .set('Authorization', `Bearer ${jwt}`)
      .send({})
      .expect(200);
    const userId = syncRes.body.data.id;

    // 1. Default unregistered behavior -> social_profile null, private-chat.* 403, private-User.<self> 200
    const profileUnreg = await request(app.getHttpServer())
      .get('/api/user/get/profile')
      .set('Authorization', `Bearer ${jwt}`)
      .expect(200);
    expect(profileUnreg.body.data.social_profile).toBeNull();

    await request(app.getHttpServer())
      .post('/api/broadcasting/auth')
      .set('Authorization', `Bearer ${jwt}`)
      .send({ channel_name: 'private-chat.conv-allowed', socket_id: '1234.5678' })
      .expect(403);

    const selfUserAuth = await request(app.getHttpServer())
      .post('/api/broadcasting/auth')
      .set('Authorization', `Bearer ${jwt}`)
      .send({ channel_name: `private-User.${userId}`, socket_id: '1234.5678' })
      .expect(200);
    expect(typeof selfUserAuth.body.auth).toBe('string');

    // 2. Registered hooks -> social_profile hydrated, private-chat.conv-allowed 200, private-chat.conv-denied 403
    authHooks.registerSocialProfileHydrator(async (id) => ({
      id: 'sp-1',
      user_id: id,
      username: 'hooked_user',
    }));
    authHooks.registerBroadcastingChatAuthorizer(
      async (convId, reqUserId) => convId === 'conv-allowed' && reqUserId === userId,
    );

    const profileHooked = await request(app.getHttpServer())
      .get('/api/user/get/profile')
      .set('Authorization', `Bearer ${jwt}`)
      .expect(200);
    expect(profileHooked.body.data.social_profile).toEqual({
      id: 'sp-1',
      user_id: userId,
      username: 'hooked_user',
    });

    const chatAllowed = await request(app.getHttpServer())
      .post('/api/broadcasting/auth')
      .set('Authorization', `Bearer ${jwt}`)
      .send({ channel_name: 'private-chat.conv-allowed', socket_id: '1234.5678' })
      .expect(200);
    expect(typeof chatAllowed.body.auth).toBe('string');

    await request(app.getHttpServer())
      .post('/api/broadcasting/auth')
      .set('Authorization', `Bearer ${jwt}`)
      .send({ channel_name: 'private-chat.conv-denied', socket_id: '1234.5678' })
      .expect(403);
  });

  it('delivers UpsellInvitationMail atomically via mocked Outbox mail transport and retries cleanly on SMTP error', async () => {
    const emailKey = `email:upsell:${uuidv4()}`;

    await txnRunner.runInTransaction(async (session) => {
      await outboxService.enqueue(session, {
        idempotency_key: emailKey,
        aggregate_type: 'upsell_invitation',
        aggregate_id: uuidv4(),
        dispatch_type: 'email',
        event_name: 'UpsellInvitationMail',
        payload: {
          to: 'traveler@stb.local',
          subject: '🎁 Cơ hội nâng cấp dịch vụ tuyệt vời cho chuyến đi của bạn!',
          userName: 'Trần Văn Test',
          serviceName: 'Dalat Retreat',
          targetRoom: 'Panorama Villa',
          upgradeUrl: 'http://localhost:3000/my-bookings/bk-10/upgrade',
        },
      });
    });

    // External SMTP transport is NOT invoked during commit
    expect(mockMailTransport.sendMail).not.toHaveBeenCalled();

    // First relay cycle fails with transient SMTP error -> kept pending for retry
    mockMailTransport.sendMail.mockRejectedValueOnce(new Error('SMTP connection timeout'));
    const r1 = await outboxRelay.processBatchOnce();
    expect(r1).toEqual({ sent: 0, retried: 1, dlq: 0 });

    const afterFail = await connection.collection('outbox_events').findOne({ idempotency_key: emailKey });
    expect(afterFail?.status).toBe('pending');
    expect(afterFail?.attempts).toBe(1);
    expect(afterFail?.processed_at).toBeNull();
    expect(afterFail?.last_error).toContain('SMTP connection timeout');

    // Advance next_retry_at -> second relay cycle succeeds and marks sent once
    await connection
      .collection('outbox_events')
      .updateOne({ idempotency_key: emailKey }, { $set: { next_retry_at: new Date(Date.now() - 1000) } });

    const r2 = await outboxRelay.processBatchOnce();
    expect(r2).toEqual({ sent: 1, retried: 0, dlq: 0 });
    expect(mockMailTransport.sendMail).toHaveBeenCalledTimes(2);

    const afterSuccess = await connection
      .collection('outbox_events')
      .findOne({ idempotency_key: emailKey });
    expect(afterSuccess?.status).toBe('sent');
    expect(afterSuccess?.processed_at).toBeTruthy();

    // Re-running relay does NOT duplicate delivery
    const r3 = await outboxRelay.processBatchOnce();
    expect(r3).toEqual({ sent: 0, retried: 0, dlq: 0 });
    expect(mockMailTransport.sendMail).toHaveBeenCalledTimes(2);
  });

  it('defers unregistered queue_job events without false sent, executes registered handlers post-commit, and rolls back Outbox on abort', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      // 1. Aborted transaction rolls back queued email & queue_job events cleanly
      const rollbackUid = `fb-rb-${Date.now()}`;
      await expect(
        txnRunner.runInTransaction(async (session) => {
          await connection.collection('users').insertOne(
            {
              id: uuidv4(),
              firebase_uid: rollbackUid,
              email: `${rollbackUid}@stb.local`,
              display_name: 'Rollback User',
              role: 'tourist',
              status: 'active',
              social_active: false,
            },
            { session },
          );
          await outboxService.enqueue(session, {
            idempotency_key: `rb-job:${rollbackUid}`,
            aggregate_type: 'booking_chat',
            aggregate_id: uuidv4(),
            dispatch_type: 'queue_job',
            event_name: QUEUE_JOB_EVENTS.BOOKING_CHAT_SYSTEM_MESSAGE,
            payload: { action: 'confirmed' },
          });
          throw new Error('DELIBERATE_ROLLBACK');
        }),
      ).rejects.toThrow('DELIBERATE_ROLLBACK');

      expect(await connection.collection('users').countDocuments({ firebase_uid: rollbackUid })).toBe(0);
      expect(await connection.collection('outbox_events').countDocuments({ idempotency_key: `rb-job:${rollbackUid}` })).toBe(0);

      // 2. Unregistered queue_job handler stays pending with retry backoff (never marked sent)
      const qKey = `qjob:${uuidv4()}`;
      await outboxService.enqueue(null, {
        idempotency_key: qKey,
        aggregate_type: 'gemini_chat',
        aggregate_id: uuidv4(),
        dispatch_type: 'queue_job',
        event_name: QUEUE_JOB_EVENTS.PROCESS_GEMINI_CHAT,
        payload: { conversation_id: 'conv-1', user_id: 'u-1' },
      });

      const unregRes = await outboxRelay.processBatchOnce();
      expect(unregRes).toEqual({ sent: 0, retried: 1, dlq: 0 });
      const pendingDoc = await connection.collection('outbox_events').findOne({ idempotency_key: qKey });
      expect(pendingDoc?.status).toBe('pending');
      expect(pendingDoc?.attempts).toBe(1);
      expect(pendingDoc?.processed_at).toBeNull();
      expect(pendingDoc?.last_error).toContain('No queue_job handler registered');

      // 3. Register handler -> advance retry timestamp -> executes cleanly once and marks sent
      const processedEvents: string[] = [];
      queueJobRegistry.registerHandler(QUEUE_JOB_EVENTS.PROCESS_GEMINI_CHAT, async (event) => {
        processedEvents.push(event.idempotency_key);
      });

      await connection
        .collection('outbox_events')
        .updateOne({ idempotency_key: qKey }, { $set: { next_retry_at: new Date(Date.now() - 1000) } });

      const regRes = await outboxRelay.processBatchOnce();
      expect(regRes).toEqual({ sent: 1, retried: 0, dlq: 0 });
      expect(processedEvents).toEqual([qKey]);

      const sentDoc = await connection.collection('outbox_events').findOne({ idempotency_key: qKey });
      expect(sentDoc?.status).toBe('sent');
      expect(sentDoc?.processed_at).toBeTruthy();
    } finally {
      warnSpy.mockRestore();
    }
  });
});
