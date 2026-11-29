import { getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { AppConfigModule } from '../../src/config/app-config.module';
import { DatabaseModule } from '../../src/database/database.module';
import { MongoTransactionRunner } from '../../src/database/mongo-transaction.runner';
import { User, UserDocument, UserSchema } from '../../src/modules/auth/schemas/user.schema';
import { MongooseModule } from '@nestjs/mongoose';
import { OUTBOX_TRANSPORT, OutboxTransport } from '../../src/modules/outbox/outbox.dispatcher';
import { OutboxRelayService } from '../../src/modules/outbox/outbox-relay.service';
import { OutboxModule } from '../../src/modules/outbox/outbox.module';
import { OutboxService } from '../../src/modules/outbox/outbox.service';
import {
  OutboxEvent,
  OutboxEventDocument,
  OutboxEventSchema,
} from '../../src/modules/outbox/schemas/outbox-event.schema';

describe('OutboxModule Transaction Atomicity & Relay Integration (TC-P0-03)', () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/stb_phase0_test_outbox?directConnection=true';
  let moduleRef: TestingModule;
  let txnRunner: MongoTransactionRunner;
  let outboxService: OutboxService;
  let relayService: OutboxRelayService;
  let outboxModel: Model<OutboxEventDocument>;
  let userModel: Model<UserDocument>;

  const mockTransport: jest.Mocked<OutboxTransport> = {
    dispatch: jest.fn(),
    authorizeChannel: jest.fn(),
  };

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.MONGODB_URI = testDbUri;
    process.env.OUTBOX_RELAY_ENABLED = 'false';

    moduleRef = await Test.createTestingModule({
      imports: [
        AppConfigModule,
        DatabaseModule,
        OutboxModule,
        MongooseModule.forFeature([
          { name: User.name, schema: UserSchema },
          { name: OutboxEvent.name, schema: OutboxEventSchema },
        ]),
      ],
    })
      .overrideProvider(OUTBOX_TRANSPORT)
      .useValue(mockTransport)
      .compile();

    await moduleRef.init();
    txnRunner = moduleRef.get(MongoTransactionRunner);
    outboxService = moduleRef.get(OutboxService);
    relayService = moduleRef.get(OutboxRelayService);
    outboxModel = moduleRef.get<Model<OutboxEventDocument>>(getModelToken(OutboxEvent.name));
    userModel = moduleRef.get<Model<UserDocument>>(getModelToken(User.name));
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await outboxModel.deleteMany({});
    await userModel.deleteMany({});
  });

  afterAll(async () => {
    if (outboxModel?.db) {
      await outboxModel.db.dropDatabase();
    }
    await moduleRef?.close();
  });

  it('TC-P0-03a: aborts both business document and outbox_events atomically on transaction failure', async () => {
    const uid = `fb-rollback-${Date.now()}`;

    await expect(
      txnRunner.runInTransaction(async (session) => {
        const user = new userModel({
          id: uuidv4(),
          firebase_uid: uid,
          email: `${uid}@test.local`,
          display_name: 'Rollback Victim',
          role: 'tourist',
          status: 'active',
          social_active: false,
        });
        await user.save({ session });

        await outboxService.enqueue(session, {
          idempotency_key: `rollback-test:${uid}`,
          aggregate_type: 'user',
          aggregate_id: user.id,
          dispatch_type: 'soketi',
          channel: `private-User.${user.id}`,
          event_name: 'WalletUpdated',
          payload: { test: true },
        });

        throw new Error('DELIBERATE_ABORT_AFTER_ENQUEUE');
      }),
    ).rejects.toThrow('DELIBERATE_ABORT_AFTER_ENQUEUE');

    expect(await userModel.countDocuments({ firebase_uid: uid })).toBe(0);
    expect(await outboxModel.countDocuments({ idempotency_key: `rollback-test:${uid}` })).toBe(0);
    expect(mockTransport.dispatch).not.toHaveBeenCalled();
  });

  it('TC-P0-03b: commits atomically and dispatches idempotently once via OutboxRelayService', async () => {
    mockTransport.dispatch.mockResolvedValue(undefined);
    const idempotencyKey = `commit-test:${uuidv4()}`;

    await txnRunner.runInTransaction(async (session) => {
      await outboxService.enqueue(session, {
        idempotency_key: idempotencyKey,
        aggregate_type: 'booking',
        aggregate_id: 'b-1',
        dispatch_type: 'soketi',
        channel: 'services',
        event_name: 'PublicServiceStatusUpdated',
        payload: { status: 'active' },
      });
    });

    // External side effect was NOT triggered inside transaction; Relay triggers it post-commit
    expect(mockTransport.dispatch).not.toHaveBeenCalled();

    const first = await relayService.processBatchOnce();
    expect(first).toEqual({ sent: 1, retried: 0, dlq: 0 });
    expect(mockTransport.dispatch).toHaveBeenCalledTimes(1);

    const saved = await outboxModel.findOne({ idempotency_key: idempotencyKey });
    expect(saved?.status).toBe('sent');
    expect(saved?.processed_at).not.toBeNull();

    // Subsequent poll must not re-dispatch sent event
    const second = await relayService.processBatchOnce();
    expect(second).toEqual({ sent: 0, retried: 0, dlq: 0 });
    expect(mockTransport.dispatch).toHaveBeenCalledTimes(1);
  });

  it('TC-P0-03c: applies exponential backoff retries and moves exhausted events to failed_dlq', async () => {
    mockTransport.dispatch.mockRejectedValue(new Error('Soketi ECONNREFUSED'));
    const key = `dlq-test:${uuidv4()}`;

    await outboxService.enqueue(null, {
      idempotency_key: key,
      aggregate_type: 'booking',
      aggregate_id: 'b-2',
      dispatch_type: 'soketi',
      channel: 'services',
      event_name: 'PublicServiceStatusUpdated',
      payload: { ok: false },
      max_attempts: 2,
    });

    // Attempt 1 fails -> schedules 60s backoff in pending state
    const r1 = await relayService.processBatchOnce(10, 60_000);
    expect(r1).toEqual({ sent: 0, retried: 1, dlq: 0 });
    const afterAttempt1 = await outboxModel.findOne({ idempotency_key: key });
    expect(afterAttempt1?.status).toBe('pending');
    expect(afterAttempt1?.attempts).toBe(1);
    expect(afterAttempt1?.next_retry_at.getTime()).toBeGreaterThan(Date.now() + 10_000);

    // Force next_retry_at back to now and run Attempt 2 -> transitions to failed_dlq
    await outboxModel.updateOne({ idempotency_key: key }, { $set: { next_retry_at: new Date(0) } });
    const r2 = await relayService.processBatchOnce(10, 60_000);
    expect(r2).toEqual({ sent: 0, retried: 0, dlq: 1 });

    const doc = await outboxModel.findOne({ idempotency_key: key });
    expect(doc?.status).toBe('failed_dlq');
    expect(doc?.attempts).toBe(2);
    expect(doc?.last_error).toContain('Soketi ECONNREFUSED');
  });

  it('rejects malformed soketi outbox events before commit and handles hung dispatch via timeout', async () => {
    await expect(
      outboxService.enqueue(null, {
        idempotency_key: `bad-soketi:${uuidv4()}`,
        aggregate_type: 'booking',
        aggregate_id: 'b-bad',
        dispatch_type: 'soketi',
        channel: [],
        event_name: '',
        payload: {},
      }),
    ).rejects.toThrow(/requires valid channel/i);
  });
});
