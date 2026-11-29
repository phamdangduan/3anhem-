export type CounterKind = 'int32' | 'bigint';

export const COUNTER_KEYS = [
  'categories',
  'locations',
  'tags',
  'likes',
  'follows',
  'user_behaviors',
  'service_upsells',
] as const;

export type CounterKey = (typeof COUNTER_KEYS)[number];

export interface CounterDefinition {
  key: CounterKey;
  kind: CounterKind;
}

export const COUNTER_REGISTRY: readonly CounterDefinition[] = [
  { key: 'categories', kind: 'int32' },
  { key: 'locations', kind: 'int32' },
  { key: 'tags', kind: 'bigint' },
  { key: 'likes', kind: 'bigint' },
  { key: 'follows', kind: 'bigint' },
  { key: 'user_behaviors', kind: 'bigint' },
  { key: 'service_upsells', kind: 'bigint' },
] as const;

export const COUNTER_KIND_MAP: Record<CounterKey, CounterKind> = COUNTER_REGISTRY.reduce(
  (acc, item) => {
    acc[item.key] = item.kind;
    return acc;
  },
  {} as Record<CounterKey, CounterKind>,
);
