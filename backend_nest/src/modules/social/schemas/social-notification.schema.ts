import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export const SOCIAL_NOTIFICATION_TYPES = ['like', 'comment', 'follow', 'reply', 'mention'] as const;
export type SocialNotificationType = (typeof SOCIAL_NOTIFICATION_TYPES)[number];

export type SocialNotificationDocument = HydratedDocument<SocialNotification>;

@Schema({
  collection: 'social_notifications',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class SocialNotification {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true })
  user_id!: string;

  @Prop({ type: String, required: true })
  sender_id!: string;

  @Prop({ type: String, enum: [...SOCIAL_NOTIFICATION_TYPES], required: true })
  type!: SocialNotificationType;

  @Prop({ type: String, default: null })
  post_id!: string | null;

  @Prop({ type: String, default: null })
  comment_id!: string | null;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  data!: Record<string, any> | null;

  @Prop({ type: Boolean, default: false, required: true })
  is_read!: boolean;

  created_at?: Date;
  updated_at?: Date;
}

export const SocialNotificationSchema = SchemaFactory.createForClass(SocialNotification);

SocialNotificationSchema.index({ user_id: 1, created_at: -1 });
SocialNotificationSchema.index({ user_id: 1, is_read: 1 });

export function serializeSocialNotification(
  notification: Partial<SocialNotification> & {
    sender?: Record<string, any> | null;
    post?: Record<string, any> | null;
  },
): Record<string, any> {
  const out: Record<string, any> = {
    id: notification.id,
    user_id: notification.user_id,
    sender_id: notification.sender_id,
    type: notification.type,
    post_id: notification.post_id ?? null,
    comment_id: notification.comment_id ?? null,
    data: notification.data ?? null,
    is_read: Boolean(notification.is_read),
    created_at: toIsoTimestamp(notification.created_at),
    updated_at: toIsoTimestamp(notification.updated_at),
  };

  if ('sender' in notification) {
    out.sender = notification.sender ?? null;
  }
  if ('post' in notification) {
    out.post = notification.post ?? null;
  }

  return out;
}
