import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Int32, Long } from 'mongodb';
import { Model } from 'mongoose';
import { RedisService } from '../../redis/redis.service';
import { COUNTER_KIND_MAP, COUNTER_REGISTRY, CounterKey, CounterKind } from './counter.registry';
import { Counter, CounterDocument } from './schemas/counter.schema';

interface RawCounterDoc {
  _id: string;
  seq: Int32 | Long | number;
  kind: CounterKind;
  updatedAt: Date;
}

const MAX_SAFE_BI = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BI = BigInt(Number.MIN_SAFE_INTEGER);
const INT64_MAX_BI = 9223372036854775807n;
const INT64_MIN_BI = -9223372036854775808n;

@Injectable()
export class CounterService implements OnModuleInit {
  private readonly logger = new Logger(CounterService.name);

  constructor(
    @InjectModel(Counter.name) private readonly counterModel: Model<CounterDocument>,
    private readonly redisService: RedisService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.ensureSeeded();
  }

  /**
   * Idempotent multi-instance pre-seed for all 7 Integer/BigInt counters.
   * Uses $setOnInsert so live sequence numbers are NEVER overwritten on scale-out/restart,
   * and treats concurrent E11000 during cold-start as a verified race win by a peer pod.
   */
  async ensureSeeded(): Promise<void> {
    const lockKey = 'lock:counters:preseed';
    const lockToken = await this.redisService.acquireLock(lockKey, 5000).catch(() => null);

    try {
      const col = this.counterModel.collection;
      for (const cfg of COUNTER_REGISTRY) {
        const initialSeq = cfg.kind === 'bigint' ? Long.ZERO : new Int32(0);
        try {
          await col.updateOne(
            { _id: cfg.key as any },
            {
              $setOnInsert: {
                seq: initialSeq,
                kind: cfg.kind,
                updatedAt: new Date(),
              },
            },
            { upsert: true },
          );
        } catch (err: any) {
          if (err?.code === 11000) {
            const existing = await col.findOne({ _id: cfg.key as any }, { promoteLongs: false });
            if (existing) {
              continue;
            }
          }
          throw err;
        }
      }
    } finally {
      if (lockToken) {
        await this.redisService.releaseLock(lockKey, lockToken).catch(() => false);
      }
    }
  }

  /**
   * Atomically allocate the next sequence value outside business transactions.
   * Returns `number` for int32 counters and `mongodb.Long` (BSON Int64) for bigint counters.
   */
  async nextId(key: CounterKey): Promise<number | Long> {
    const kind = this.assertValidKey(key);
    const col = this.counterModel.collection;
    const incVal = kind === 'bigint' ? Long.ONE : new Int32(1);
    const MAX_RETRIES = 5;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        const doc = (await col.findOneAndUpdate(
          { _id: key as any },
          {
            $inc: { seq: incVal },
            $set: { updatedAt: new Date() },
            $setOnInsert: { kind },
          },
          {
            upsert: true,
            returnDocument: 'after',
            promoteLongs: false,
          } as any,
        )) as unknown as RawCounterDoc | null;

        if (!doc) {
          throw new Error(`Counter findOneAndUpdate returned null for key=${key}`);
        }

        return this.normalizeReturnedSeq(doc.seq, kind);
      } catch (err: any) {
        if (err?.code === 11000 && attempt < MAX_RETRIES) {
          const jitterMs = 5 * attempt + Math.floor(Math.random() * 10);
          await new Promise((resolve) => setTimeout(resolve, jitterMs));
          continue;
        }
        throw err;
      }
    }

    throw new Error(`Counter exhausted retries (${MAX_RETRIES}) for key=${key}`);
  }

  async nextInt32Id(key: 'categories' | 'locations'): Promise<number> {
    const val = await this.nextId(key);
    return typeof val === 'number' ? val : Number(val.toString());
  }

  async nextBigIntId(
    key: 'tags' | 'likes' | 'follows' | 'user_behaviors' | 'service_upsells',
  ): Promise<Long> {
    const val = await this.nextId(key);
    if (val instanceof Long) {
      return val;
    }
    return Long.fromString(String(val));
  }

  /**
   * Raise sequence counter monotonically to at least `maxExistingId` (ETL sync).
   * Never lowers an already-higher sequence.
   */
  async syncMaxSeq(key: CounterKey, maxExistingId: number | bigint | string | Long): Promise<void> {
    const kind = this.assertValidKey(key);
    const col = this.counterModel.collection;
    const targetSeq =
      kind === 'bigint' ? this.toBsonLong(maxExistingId) : this.toBsonInt32(maxExistingId);

    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        await col.updateOne(
          { _id: key as any },
          {
            $max: { seq: targetSeq },
            $set: { kind, updatedAt: new Date() },
          },
          { upsert: true },
        );
        return;
      } catch (err: any) {
        if (err?.code === 11000 && attempt < 5) {
          await new Promise((resolve) => setTimeout(resolve, 5 * attempt));
          continue;
        }
        throw err;
      }
    }
  }

  async getCurrentCounter(key: CounterKey): Promise<{ kind: CounterKind; seq: number | Long } | null> {
    const kind = this.assertValidKey(key);
    const doc = (await this.counterModel.collection.findOne(
      { _id: key as any },
      { promoteLongs: false } as any,
    )) as unknown as RawCounterDoc | null;

    if (!doc) return null;
    return {
      kind,
      seq: this.normalizeReturnedSeq(doc.seq, kind),
    };
  }

  /**
   * Convert 64-bit ID safely for JSON API responses:
   * - Emits JS `number` when within [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER].
   * - Never truncates to `number` if exceeding MAX_SAFE_INTEGER; emits `string` and logs warning.
   */
  serializeBigIntId(val: Int32 | Long | bigint | number | string): number | string {
    const bi =
      typeof val === 'bigint'
        ? val
        : val instanceof Long
          ? BigInt(val.toString())
          : val instanceof Int32
            ? BigInt(val.valueOf())
            : BigInt(String(val));

    if (bi >= MIN_SAFE_BI && bi <= MAX_SAFE_BI) {
      return Number(bi);
    }

    this.logger.warn(
      `[BIGINT_PRECISION_GUARD] ID exceeded Number.MAX_SAFE_INTEGER (${bi.toString()}); serializing as string to prevent precision loss.`,
    );
    return bi.toString();
  }

  toBsonLong(raw: number | bigint | string | Long): Long {
    if (raw instanceof Long) return raw;

    let bi: bigint;
    if (typeof raw === 'bigint') {
      bi = raw;
    } else if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!/^-?\d+$/.test(trimmed)) {
        throw new Error(`Invalid Int64 string value: "${raw}".`);
      }
      bi = BigInt(trimmed);
    } else if (typeof raw === 'number') {
      if (!Number.isSafeInteger(raw)) {
        throw new Error(
          `Refusing unsafe Number -> Long conversion (${raw}). Pass string or bigint instead.`,
        );
      }
      return Long.fromNumber(raw);
    } else {
      throw new Error(`Unsupported value type for Int64 conversion: ${typeof raw}`);
    }

    if (bi < INT64_MIN_BI || bi > INT64_MAX_BI) {
      throw new Error(`Value out of signed 64-bit Int64 range: ${bi.toString()}`);
    }
    return Long.fromString(bi.toString());
  }

  private toBsonInt32(raw: number | bigint | string | Long): Int32 {
    const num = Number(raw instanceof Long ? raw.toString() : raw);
    if (!Number.isInteger(num) || num < -2147483648 || num > 2147483647) {
      throw new Error(`Value out of 32-bit integer range: ${String(raw)}`);
    }
    return new Int32(num);
  }

  private normalizeReturnedSeq(seq: Int32 | Long | number, kind: CounterKind): number | Long {
    if (kind === 'bigint') {
      if (seq instanceof Long) return seq;
      if (seq instanceof Int32) return Long.fromNumber(seq.valueOf());
      return Long.fromString(String(seq));
    }

    if (seq instanceof Int32) return seq.valueOf();
    if (seq instanceof Long) return Number(seq.toString());
    return Number(seq);
  }

  private assertValidKey(key: CounterKey): CounterKind {
    const kind = COUNTER_KIND_MAP[key];
    if (!kind) {
      throw new Error(`Unsupported counter key: "${String(key)}"`);
    }
    return kind;
  }
}
