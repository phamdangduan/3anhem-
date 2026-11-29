import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Long } from 'mongodb';
import { HydratedDocument, SchemaTypes } from 'mongoose';

export type FollowDocument = HydratedDocument<Follow>;

@Schema({
  collection: 'follows',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: false },
})
export class Follow {
  // Allocated via CounterService.nextBigIntId('follows') and stored as BSON Int64 (Long)
  @Prop({ type: SchemaTypes.Mixed, required: true, unique: true })
  id!: Long;

  @Prop({ type: String, required: true })
  follower_id!: string;

  @Prop({ type: String, required: true })
  following_id!: string;

  created_at?: Date;
}

export const FollowSchema = SchemaFactory.createForClass(Follow);

FollowSchema.index({ follower_id: 1, following_id: 1 }, { unique: true });
FollowSchema.index({ following_id: 1 });
