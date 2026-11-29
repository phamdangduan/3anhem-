import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export const COUPON_TYPES = ['percent', 'fixed'] as const;
export type CouponType = (typeof COUPON_TYPES)[number];

export type CouponDocument = HydratedDocument<Coupon>;

@Schema({
  collection: 'coupons',
  versionKey: false,
})
export class Coupon {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true, unique: true })
  code!: string;

  @Prop({ type: String, enum: ['percent', 'fixed'], required: true })
  type!: CouponType;

  @Prop({ type: Number, required: true })
  discount_value!: number;

  @Prop({ type: Number, default: 0, required: true })
  min_order_amount!: number;

  @Prop({ type: Number, default: null })
  max_discount!: number | null;

  @Prop({ type: Number, default: null })
  usage_limit!: number | null;

  @Prop({ type: Number, default: 0, required: true })
  used_count!: number;

  @Prop({ type: Number, default: null })
  per_user_limit!: number | null;

  @Prop({ type: Date, default: null })
  valid_from!: Date | null;

  @Prop({ type: Date, default: null })
  valid_until!: Date | null;

  @Prop({ type: Boolean, default: true, required: true })
  is_public!: boolean;

  @Prop({ type: String, default: null })
  created_by!: string | null;

  @Prop({ type: Date, default: () => new Date(), required: true })
  created_at!: Date;
}

export const CouponSchema = SchemaFactory.createForClass(Coupon);
CouponSchema.index({ is_public: 1, valid_until: 1, created_at: -1 });

export function serializeCoupon(
  doc: Partial<Coupon> & { users?: Array<Record<string, any>> },
): Record<string, any> {
  const result: Record<string, any> = {
    id: doc.id,
    code: doc.code,
    type: doc.type,
    discount_value: Number(doc.discount_value ?? 0),
    min_order_amount: Number(doc.min_order_amount ?? 0),
    max_discount:
      doc.max_discount !== null && doc.max_discount !== undefined ? Number(doc.max_discount) : null,
    usage_limit:
      doc.usage_limit !== null && doc.usage_limit !== undefined ? Number(doc.usage_limit) : null,
    used_count: Number(doc.used_count ?? 0),
    per_user_limit:
      doc.per_user_limit !== null && doc.per_user_limit !== undefined
        ? Number(doc.per_user_limit)
        : null,
    valid_from: toIsoTimestamp(doc.valid_from),
    valid_until: toIsoTimestamp(doc.valid_until),
    is_public: Boolean(doc.is_public ?? true),
    created_by: doc.created_by ?? null,
    created_at: toIsoTimestamp(doc.created_at),
  };

  if (doc.users !== undefined) {
    result.users = doc.users;
  }

  return result;
}
