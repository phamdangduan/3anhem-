import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export type ConversationDocument = HydratedDocument<Conversation>;

@Schema({
  collection: 'conversations',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class Conversation {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  // Normalized lexicographical order: user_one <= user_two
  @Prop({ type: String, required: true })
  user_one!: string;

  @Prop({ type: String, required: true })
  user_two!: string;

  @Prop({ type: Date, default: null })
  last_message_at!: Date | null;

  created_at?: Date;
  updated_at?: Date;
}

export const ConversationSchema = SchemaFactory.createForClass(Conversation);

ConversationSchema.index({ user_one: 1, user_two: 1 }, { unique: true });
ConversationSchema.index({ user_one: 1, last_message_at: -1 });
ConversationSchema.index({ user_two: 1, last_message_at: -1 });

export function serializeConversationBase(conv: Partial<Conversation>): Record<string, any> {
  return {
    id: conv.id,
    user_one: conv.user_one,
    user_two: conv.user_two,
    last_message_at: toIsoTimestamp(conv.last_message_at),
    created_at: toIsoTimestamp(conv.created_at),
    updated_at: toIsoTimestamp(conv.updated_at),
  };
}
