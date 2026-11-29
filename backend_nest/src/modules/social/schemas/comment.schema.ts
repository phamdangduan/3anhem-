import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export type CommentDocument = HydratedDocument<Comment>;

@Schema({
  collection: 'comments',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class Comment {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true })
  post_id!: string;

  @Prop({ type: String, required: true })
  user_id!: string;

  @Prop({ type: String, required: true })
  content!: string;

  @Prop({ type: String, default: null })
  service_id!: string | null;

  created_at?: Date;
  updated_at?: Date;
}

export const CommentSchema = SchemaFactory.createForClass(Comment);

CommentSchema.index({ post_id: 1, created_at: 1 });
CommentSchema.index({ user_id: 1, created_at: -1 });

export function serializeCommentBase(
  comment: Partial<Comment> & {
    author?: Record<string, any> | null;
    post?: Record<string, any> | null;
    service?: Record<string, any> | null;
  },
): Record<string, any> {
  const out: Record<string, any> = {
    id: comment.id,
    post_id: comment.post_id,
    user_id: comment.user_id,
    content: comment.content,
    service_id: comment.service_id ?? null,
    created_at: toIsoTimestamp(comment.created_at),
    updated_at: toIsoTimestamp(comment.updated_at),
  };

  if ('author' in comment) {
    out.author = comment.author ?? null;
  }
  if ('post' in comment) {
    out.post = comment.post ?? null;
  }
  if ('service' in comment) {
    out.service = comment.service ?? null;
  }

  return out;
}
