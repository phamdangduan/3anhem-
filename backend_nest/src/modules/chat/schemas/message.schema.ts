import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export type MessageDocument = HydratedDocument<Message>;

@Schema({
  collection: 'messages',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class Message {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true })
  conversation_id!: string;

  @Prop({ type: String, required: true })
  sender_id!: string;

  @Prop({ type: String, required: true })
  content!: string;

  @Prop({ type: Boolean, default: false, required: true })
  is_read!: boolean;

  created_at?: Date;
  updated_at?: Date;
}

export const MessageSchema = SchemaFactory.createForClass(Message);

MessageSchema.index({ conversation_id: 1, created_at: 1 });
MessageSchema.index({ conversation_id: 1, sender_id: 1, is_read: 1 });
MessageSchema.index({ sender_id: 1, is_read: 1 });

export function serializeMessage(msg: Partial<Message> | null | undefined): Record<string, any> | null {
  if (!msg) return null;

  return {
    id: msg.id,
    conversation_id: msg.conversation_id,
    sender_id: msg.sender_id,
    content: msg.content,
    is_read: Boolean(msg.is_read),
    created_at: toIsoTimestamp(msg.created_at),
    updated_at: toIsoTimestamp(msg.updated_at),
  };
}
