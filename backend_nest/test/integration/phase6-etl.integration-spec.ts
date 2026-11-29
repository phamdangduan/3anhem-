import * as fs from 'fs';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import mongoose, { Connection } from 'mongoose';
import { Long } from 'mongodb';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { validateEnv } from '../../src/config/env.validation';
import { resolveCheckpointPath } from '../../src/etl/etl-config';
import { runPreflightChecks } from '../../src/etl/etl-preflight.service';
import { runFullEtl } from '../../src/etl/etl-runner.service';
import { EtlAbortError } from '../../src/etl/etl-transform';
import { verifyEtlMigration, verifyFinancialLedger } from '../../src/etl/etl-verify.service';
import {
  APPROVED_QUARANTINE_BOOKING_IDS,
  APPROVED_QUARANTINE_CODES,
} from '../../src/modules/booking/quarantine.constants';
import { CounterService } from '../../src/modules/counter/counter.service';
import { MAIL_TRANSPORT, MailTransport } from '../../src/modules/outbox/outbox-mail.service';
import { RedisService } from '../../src/redis/redis.service';

function makeDevJwt(sub: string, email: string, name = 'Phase6Tester'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ sub, email, email_verified: true, name }),
  ).toString('base64url');
  return `${header}.${body}.sig`;
}

async function dropDatabaseIfExists(uri: string): Promise<void> {
  const conn = await mongoose.createConnection(uri).asPromise();
  try {
    await conn.dropDatabase();
  } finally {
    await conn.close().catch(() => undefined);
  }
}

describe('Phase 6 PostgreSQL -> MongoDB ETL Integration Tests', () => {
  const testDbName = 'stb_phase6_etl_test';
  const testDbUri = `mongodb://127.0.0.1:27017/${testDbName}?directConnection=true`;
  const abortTestDbName = 'stb_phase6_etl_abort_test';
  const abortTestDbUri = `mongodb://127.0.0.1:27017/${abortTestDbName}?directConnection=true`;

  const mainCheckpoint = resolveCheckpointPath(testDbName);
  const abortCheckpoint = resolveCheckpointPath(abortTestDbName);
  const touchedRedisUids: string[] = [];

  const mockMailTransport: jest.Mocked<MailTransport> = {
    sendMail: jest.fn(),
  };

  let app: INestApplication | null = null;
  let connection: Connection | null = null;
  let redisService: RedisService | null = null;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.ALLOW_SANDBOX_WALLET_SEED = 'false';
    process.env.MAIL_ENABLED = 'false';
    process.env.GEMINI_ENABLED = 'false';
    process.env.OUTBOX_RELAY_ENABLED = 'false';

    await Promise.all([
      dropDatabaseIfExists(testDbUri),
      dropDatabaseIfExists(abortTestDbUri),
    ]);
    for (const file of [mainCheckpoint, abortCheckpoint]) {
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
      }
    }
  }, 30000);

  afterAll(async () => {
    if (redisService && touchedRedisUids.length > 0) {
      await Promise.all(touchedRedisUids.map((uid) => redisService!.del(`user_role_${uid}`)));
    }
    if (app) {
      await app.close();
    }
    await Promise.all([
      dropDatabaseIfExists(testDbUri),
      dropDatabaseIfExists(abortTestDbUri),
    ]);
    for (const file of [mainCheckpoint, abortCheckpoint]) {
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
      }
    }
  }, 30000);

  it('passes preflight checks against real read-only PG + Mongo RS + Redis', async () => {
    const preflight = await runPreflightChecks({
      mongoUri: testDbUri,
      requireMongoBackup: false,
    });
    expect(preflight.ok).toBe(true);
    expect(preflight.pgTotalTables).toBe(48);
    expect(preflight.pgBusinessTables).toBe(39);
    expect(preflight.pgInfraTables).toBe(9);
    expect(preflight.pgRowCounts.wallets).toBe(4);
    expect(preflight.pgRowCounts.bookings).toBe(6);
  }, 30000);

  it('recovers cleanly from mid-ETL failure via checkpoint --resume and stays idempotent on 2x full re-run', async () => {
    // 1. Simulated interruption right before batch_06_bookings_quarantine
    await expect(
      runFullEtl({
        mongoUri: testDbUri,
        checkpointPath: mainCheckpoint,
        failAtBatch: 'batch_06_bookings_quarantine',
      }),
    ).rejects.toThrow('Simulated ETL interruption');

    expect(fs.existsSync(mainCheckpoint)).toBe(true);
    const partialConn = await mongoose.createConnection(testDbUri).asPromise();
    try {
      const bookingsBeforeResume = await partialConn.db!.collection('bookings').countDocuments();
      const usersBeforeResume = await partialConn.db!.collection('users').countDocuments();
      expect(bookingsBeforeResume).toBe(0);
      expect(usersBeforeResume).toBe(4);
    } finally {
      await partialConn.close();
    }

    // 2. Resume cleanly from checkpoint
    const resumed = await runFullEtl({
      mongoUri: testDbUri,
      checkpointPath: mainCheckpoint,
      resume: true,
    });
    expect(resumed.resumed).toBe(true);
    expect(resumed.skippedBatches).toContain('batch_00_setup');
    expect(resumed.skippedBatches).toContain('batch_05_wallets');
    expect(resumed.executedBatches).toContain('batch_06_bookings_quarantine');
    expect(resumed.executedBatches).toContain('batch_11_sync_counters');
    expect(resumed.collectionsCount).toBe(34);
    expect(resumed.quarantinedCodes.sort()).toEqual([...APPROVED_QUARANTINE_CODES].sort());

    // 3. Re-run complete ETL a second time to verify idempotency (zero duplicates/drift)
    const secondRun = await runFullEtl({
      mongoUri: testDbUri,
      checkpointPath: mainCheckpoint,
      resume: false,
    });
    expect(secondRun.collectionsCount).toBe(34);
    expect(secondRun.writtenCounts.wallets).toBe(4);
    expect(secondRun.writtenCounts.bookings).toBe(3);
    expect(secondRun.writtenCounts.quarantined_bookings).toBe(3);
    expect(secondRun.writtenCounts.service_availabilities).toBe(720);

    // 4. Run full data & financial ledger verifications
    const dataReport = await verifyEtlMigration({ mongoUri: testDbUri });
    expect(dataReport.ok).toBe(true);
    expect(dataReport.collectionCount).toBe(34);
    expect(dataReport.mongoCounts.users).toBe(4);
    expect(dataReport.mongoCounts.services).toBe(8);
    expect(dataReport.mongoCounts.hotel_room_types).toBe(8);
    expect(dataReport.mongoCounts.service_availabilities).toBe(720);
    expect(dataReport.mongoCounts.bookings).toBe(3);
    expect(dataReport.mongoCounts.quarantined_bookings).toBe(3);
    expect(dataReport.mongoCounts.wallets).toBe(4);
    expect(dataReport.counterStates.locations.seq).toBe(8);
    expect(dataReport.counterStates.locations.bsonTypeOk).toBe(true);
    expect(dataReport.counterStates.categories.seq).toBe(4);
    expect(dataReport.counterStates.categories.bsonTypeOk).toBe(true);
    expect(dataReport.counterStates.user_behaviors.seq).toBe('2');
    expect(dataReport.counterStates.user_behaviors.bsonTypeOk).toBe(true);

    const ledgerReport = await verifyFinancialLedger({ mongoUri: testDbUri });
    expect(ledgerReport.ok).toBe(true);
    expect(ledgerReport.walletsCount).toBe(4);
    expect(ledgerReport.totalBalanceVnd).toBe(200_000_000);
    expect(ledgerReport.totalEscrowVnd).toBe(0);
    expect(ledgerReport.totalLockedVnd).toBe(0);
  }, 30000);

  it('aborts with ABORT_ETL before touching MongoDB on structural duplicate provider_profiles.user_id', async () => {
    await expect(
      runFullEtl({
        mongoUri: abortTestDbUri,
        checkpointPath: abortCheckpoint,
        transformSnapshotHook: (snapshot) => {
          if (snapshot.provider_profiles.length > 0) {
            const first = snapshot.provider_profiles[0];
            snapshot.provider_profiles.push({
              ...first,
              id: '00000000-0000-4000-8000-000000009999',
            });
          }
        },
      }),
    ).rejects.toBeInstanceOf(EtlAbortError);

    const abortConn = await mongoose.createConnection(abortTestDbUri).asPromise();
    try {
      const cols = await abortConn.db!.listCollections({}, { nameOnly: true }).toArray();
      expect(cols.length).toBe(0);
    } finally {
      await abortConn.close();
    }
  }, 20000);

  it('works end-to-end with NestJS runtime: counter continuation, 50M historical wallet vs 0 VND new user, and 422 quarantine blocking', async () => {
    process.env.MONGODB_URI = testDbUri;
    process.env.INTERNAL_AUTH_MODE = 'audit';
    process.env.INTERNAL_API_SECRET = 'phase6-internal-secret';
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
    const counterService = moduleFixture.get(CounterService);
    redisService = moduleFixture.get(RedisService);

    // 1. Verify counters continue seamlessly after PG max values
    await expect(counterService.nextInt32Id('locations')).resolves.toBe(9);
    await expect(counterService.nextInt32Id('categories')).resolves.toBe(5);
    const nextBehaviorId = await counterService.nextBigIntId('user_behaviors');
    expect(nextBehaviorId).toBeInstanceOf(Long);
    expect(nextBehaviorId.toString()).toBe('3');
    const nextTagId = await counterService.nextBigIntId('tags');
    expect(nextTagId).toBeInstanceOf(Long);
    expect(nextTagId.toString()).toBe('1');

    // 2. Verify historical PG tourist wallet preserved at 50,000,000 VND via HTTP API
    const historicalTourist = await connection
      .collection('users')
      .findOne({ email: 'tranhoangviet@gmail.com' });
    expect(historicalTourist).toBeDefined();
    expect(historicalTourist!.firebase_uid).toBeTruthy();
    touchedRedisUids.push(String(historicalTourist!.firebase_uid));

    const touristToken = makeDevJwt(
      String(historicalTourist!.firebase_uid),
      String(historicalTourist!.email),
      String(historicalTourist!.display_name),
    );
    const histWalletRes = await request(app.getHttpServer())
      .get('/api/wallet/balance')
      .set('Authorization', `Bearer ${touristToken}`)
      .expect(200);
    expect(histWalletRes.body.success).toBe(true);
    expect(histWalletRes.body.data.balance).toBe(50_000_000);
    expect(histWalletRes.body.data.escrow_balance).toBe(0);
    expect(histWalletRes.body.data.locked_balance).toBe(0);

    // 3. Verify all 3 Gate C approved quarantine bookings reject mutations with HTTP 422
    for (const qId of APPROVED_QUARANTINE_BOOKING_IDS) {
      const cancelRes = await request(app.getHttpServer())
        .post(`/api/user/bookings/${qId}/cancel`)
        .set('Authorization', `Bearer ${touristToken}`)
        .send({ reason: 'attempt quarantine mutation' })
        .expect(422);
      expect(cancelRes.body.success).toBe(false);
    }

    // 4. Verify brand-new user gets 0 VND wallet while 4 historical wallets keep 50,000,000 VND
    const newUid = `fb-phase6-newbie-${Date.now()}`;
    const newEmail = `newbie-${Date.now()}@stb.local`;
    touchedRedisUids.push(newUid);
    const newbieToken = makeDevJwt(newUid, newEmail, 'Phase6 Newbie');

    await request(app.getHttpServer())
      .post('/api/auth/post/sync')
      .set('Authorization', `Bearer ${newbieToken}`)
      .send({ displayName: 'Phase6 Newbie', role: 'tourist' })
      .expect(200);

    const newbieWalletRes = await request(app.getHttpServer())
      .get('/api/wallet/balance')
      .set('Authorization', `Bearer ${newbieToken}`)
      .expect(200);
    expect(newbieWalletRes.body.success).toBe(true);
    expect(newbieWalletRes.body.data.balance).toBe(0);
  }, 30000);
});
