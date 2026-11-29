import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type CouponUserDocument = HydratedDocument<CouponUser>;

@Schema({
  collection: 'coupon_users',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class CouponUser {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true })
  coupon_id!: string;

  @Prop({ type: String, required: true })
  user_id!: string;

  @Prop({ type: Boolean, default: false, required: true })
  is_used!: boolean;

  @Prop({ type: Number, default: 0, required: true })
  usage_count!: number;

  @Prop({ type: Date, default: null })
  used_at!: Date | null;

  created_at?: Date;
  updated_at?: Date;
}

export const CouponUserSchema = SchemaFactory.createForClass(CouponUser);
CouponUserSchema.index({ coupon_id: 1, user_id: 1 }, { unique: true });
CouponUserSchema.index({ user_id: 1, is_used: 1 });
