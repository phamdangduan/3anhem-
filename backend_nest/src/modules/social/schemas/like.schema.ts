import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Long } from 'mongodb';
import { HydratedDocument, SchemaTypes } from 'mongoose';

export type LikeDocument = HydratedDocument<Like>;

@Schema({
  collection: 'likes',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: false },
})
export class Like {
  // Allocated via CounterService.nextBigIntId('likes') and stored as BSON Int64 (Long)
  @Prop({ type: SchemaTypes.Mixed, required: true, unique: true })
  id!: Long;

  @Prop({ type: String, required: true })
  user_id!: string;

  @Prop({ type: String, required: true })
  post_id!: string;

  created_at?: Date;
}

export const LikeSchema = SchemaFactory.createForClass(Like);

LikeSchema.index({ user_id: 1, post_id: 1 }, { unique: true });
LikeSchema.index({ post_id: 1 });
