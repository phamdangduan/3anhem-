import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Long } from 'mongodb';
import { HydratedDocument, SchemaTypes } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export type TagDocument = HydratedDocument<Tag>;

@Schema({
  collection: 'tags',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: false },
})
export class Tag {
  // Allocated via CounterService.nextBigIntId('tags') and stored as BSON Int64 (Long)
  @Prop({ type: SchemaTypes.Mixed, required: true, unique: true })
  id!: Long;

  @Prop({ type: String, required: true, unique: true, maxlength: 100 })
  name!: string;

  @Prop({ type: String, required: true, maxlength: 100 })
  display_name!: string;

  @Prop({ type: String, default: 'category', required: true, maxlength: 20 })
  type!: string;

  created_at?: Date;
}

export const TagSchema = SchemaFactory.createForClass(Tag);

export function serializeTag(
  tag: Record<string, any>,
  serializeBigIntId: (val: Long | bigint | number | string) => number | string,
): Record<string, any> {
  return {
    id: serializeBigIntId(tag.id),
    name: tag.name,
    display_name: tag.display_name,
    type: tag.type ?? 'category',
    created_at: toIsoTimestamp(tag.created_at),
  };
}
