import { Long } from 'mongodb';
import { COUNTER_REGISTRY } from '../../src/modules/counter/counter.registry';
import { CounterService } from '../../src/modules/counter/counter.service';

describe('CounterService BigInt & SafeInt Precision (TC-CNT-05)', () => {
  const service = new CounterService({} as any, {} as any);

  it('defines exact 2 Int32 and 5 BigInt counters matching PostgreSQL schema', () => {
    const int32Keys = COUNTER_REGISTRY.filter((c) => c.kind === 'int32').map((c) => c.key);
    const bigintKeys = COUNTER_REGISTRY.filter((c) => c.kind === 'bigint').map((c) => c.key);

    expect(int32Keys).toEqual(['categories', 'locations']);
    expect(bigintKeys).toEqual([
      'tags',
      'likes',
      'follows',
      'user_behaviors',
      'service_upsells',
    ]);
  });

  it('serializes safe integers as JS numbers without changing FE contract', () => {
    expect(service.serializeBigIntId(0)).toBe(0);
    expect(service.serializeBigIntId(Long.fromNumber(42))).toBe(42);
    expect(service.serializeBigIntId(Long.fromString(String(Number.MAX_SAFE_INTEGER)))).toBe(
      Number.MAX_SAFE_INTEGER,
    );
  });

  it('NEVER casts BigInt > Number.MAX_SAFE_INTEGER to JS Number (prevents precision loss)', () => {
    // 9007199254740993 becomes 9007199254740992 if blindly cast to JS Number!
    const unsafeVal = Long.fromString('9007199254740993');
    const serialized = service.serializeBigIntId(unsafeVal);
    expect(typeof serialized).toBe('string');
    expect(serialized).toBe('9007199254740993');

    const int64Max = Long.fromString('9223372036854775807');
    expect(service.serializeBigIntId(int64Max)).toBe('9223372036854775807');
  });

  it('refuses unsafe JS number inputs in toBsonLong and preserves string/bigint exactly', () => {
    const unsafeRuntimeNumber = (Number.MAX_SAFE_INTEGER + 1) * 2;
    expect(Number.isSafeInteger(unsafeRuntimeNumber)).toBe(false);
    expect(() => service.toBsonLong(unsafeRuntimeNumber)).toThrow(/unsafe Number/i);
    expect(service.toBsonLong('9007199254740993').toString()).toBe('9007199254740993');
    expect(service.toBsonLong(9007199254740993n).toString()).toBe('9007199254740993');
  });
});
