import { getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { Int32, Long } from 'mongodb';
import { Model } from 'mongoose';
import { AppConfigModule } from '../../src/config/app-config.module';
import { DatabaseModule } from '../../src/database/database.module';
import { COUNTER_REGISTRY } from '../../src/modules/counter/counter.registry';
import { CounterModule } from '../../src/modules/counter/counter.module';
import { CounterService } from '../../src/modules/counter/counter.service';
import { Counter, CounterDocument } from '../../src/modules/counter/schemas/counter.schema';
import { RedisModule } from '../../src/redis/redis.module';
import { RedisService } from '../../src/redis/redis.service';

describe('CounterModule Integration Tests (TC-CNT-01..05)', () => {
  const testDbUri = 'mongodb://127.0.0.1:27017/stb_phase0_test_counter?directConnection=true';
  let moduleRef: TestingModule;
  let counterService: CounterService;
  let counterModel: Model<CounterDocument>;
  let redisService: RedisService;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_INSECURE_DEV_JWT = 'true';
    process.env.MONGODB_URI = testDbUri;
    process.env.REDIS_HOST = '127.0.0.1';
    process.env.REDIS_PORT = '6379';

    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, DatabaseModule, RedisModule, CounterModule],
    }).compile();

    await moduleRef.init();
    counterService = moduleRef.get(CounterService);
    counterModel = moduleRef.get<Model<CounterDocument>>(getModelToken(Counter.name));
    redisService = moduleRef.get(RedisService);
  });

  afterAll(async () => {
    if (counterModel?.db) {
      await counterModel.db.dropDatabase();
    }
    await moduleRef?.close();
  });

  it('TC-CNT-04: multi-instance concurrent onModuleInit pre-seed does not fail with E11000 or reset existing seq', async () => {
    await counterModel.collection.deleteMany({});

    // Simulate 5 NestJS pods calling ensureSeeded() at the exact same tick
    const instances = Array.from(
      { length: 5 },
      () => new CounterService(counterModel, redisService),
    );
    await expect(Promise.all(instances.map((i) => i.ensureSeeded()))).resolves.toBeDefined();

    const docs = await counterModel.collection
      .find({}, { promoteLongs: false } as any)
      .toArray();
    expect(docs).toHaveLength(COUNTER_REGISTRY.length);

    // Raise locations sequence and re-run ensureSeeded() -> seq MUST stay preserved
    await counterService.syncMaxSeq('locations', 8);
    await Promise.all(instances.map((i) => i.ensureSeeded()));

    const locAfter = await counterService.getCurrentCounter('locations');
    expect(locAfter?.seq).toBe(8);
  });

  it('TC-CNT-01: 50 concurrent cold-start nextId calls allocate 50 distinct Long IDs with 0 E11000 errors', async () => {
    await counterModel.collection.deleteOne({ _id: 'user_behaviors' as any });

    const allocated = await Promise.all(
      Array.from({ length: 50 }, () => counterService.nextBigIntId('user_behaviors')),
    );

    expect(allocated.every((id) => id instanceof Long)).toBe(true);
    const asStrings = allocated.map((id) => id.toString());
    expect(new Set(asStrings).size).toBe(50);

    const nums = asStrings.map(Number).sort((a, b) => a - b);
    expect(nums[0]).toBe(1);
    expect(nums[49]).toBe(50);
  });

  it('TC-CNT-02: warm burst preserves distinct sequences and exact BSON Int32 vs Int64 types', async () => {
    await counterModel.collection.deleteMany({});
    await counterService.ensureSeeded();

    const catIds = await Promise.all(
      Array.from({ length: 30 }, () => counterService.nextInt32Id('categories')),
    );
    const likeIds = await Promise.all(
      Array.from({ length: 30 }, () => counterService.nextBigIntId('likes')),
    );

    expect(new Set(catIds).size).toBe(30);
    expect(new Set(likeIds.map((l) => l.toString())).size).toBe(30);

    const rawCat = await counterModel.collection.findOne(
      { _id: 'categories' as any },
      { promoteLongs: false } as any,
    );
    const rawLike = await counterModel.collection.findOne(
      { _id: 'likes' as any },
      { promoteLongs: false } as any,
    );

    expect(rawCat?.seq instanceof Int32 || typeof rawCat?.seq === 'number').toBe(true);
    expect(rawLike?.seq).toBeInstanceOf(Long);
  });

  it('TC-CNT-03 & TC-CNT-05: syncMaxSeq preserves PG IDs monotonically and keeps BigInt > MAX_SAFE_INTEGER exact in MongoDB', async () => {
    await counterService.syncMaxSeq('locations', 8);
    // Attempt lower sync must NOT decrease current counter
    await counterService.syncMaxSeq('locations', 3);
    const nextLoc = await counterService.nextInt32Id('locations');
    expect(nextLoc).toBe(9);

    // BigInt > Number.MAX_SAFE_INTEGER stored in MongoDB and retrieved losslessly
    await counterService.syncMaxSeq('tags', '9007199254740993');
    const nextTag = await counterService.nextBigIntId('tags');
    expect(nextTag.toString()).toBe('9007199254740994');
    expect(counterService.serializeBigIntId(nextTag)).toBe('9007199254740994');
  });
});
