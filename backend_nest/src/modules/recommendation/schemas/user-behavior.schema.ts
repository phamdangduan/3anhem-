import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Long } from 'mongodb';
import { HydratedDocument, SchemaTypes } from 'mongoose';

export type BehaviorServiceType = 'tour' | 'hotel';
export type UserBehaviorDocument = HydratedDocument<UserBehavior>;

@Schema({
  collection: 'user_behaviors',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class UserBehavior {
  // Allocated via CounterService.nextBigIntId('user_behaviors') and persisted as BSON Int64 (Long)
  @Prop({ type: SchemaTypes.Mixed, required: true, unique: true })
  id!: Long;

  @Prop({ type: String, required: true })
  user_id!: string;

  @Prop({ type: String, required: true })
  action_type!: string;

  @Prop({ type: String, default: null })
  post_id!: string | null;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  tag_id!: Long | null;

  @Prop({ type: Number, default: null })
  location_id!: number | null;

  @Prop({ type: String, default: null })
  service_id!: string | null;

  @Prop({ type: String, default: null })
  service_type!: BehaviorServiceType | null;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  metadata!: Record<string, any> | null;

  @Prop({ type: Number, default: 0, required: true })
  score!: number;

  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  tags!: any[];

  @Prop({ type: Boolean, default: false, required: true })
  is_pending!: boolean;

  created_at?: Date;
  updated_at?: Date;
}

export const UserBehaviorSchema = SchemaFactory.createForClass(UserBehavior);
UserBehaviorSchema.index({ user_id: 1, action_type: 1, location_id: 1, service_type: 1 });
UserBehaviorSchema.index({ user_id: 1, is_pending: 1, score: -1 });
UserBehaviorSchema.index({ is_pending: 1, updated_at: -1 });
UserBehaviorSchema.index({ updated_at: 1 });
