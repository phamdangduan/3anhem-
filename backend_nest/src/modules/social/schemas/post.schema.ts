import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Long } from 'mongodb';
import { HydratedDocument, SchemaTypes } from 'mongoose';
import { resolveMediaUrl, toIsoTimestamp } from '../../../common/utils/string.util';

export const POST_VISIBILITIES = ['public', 'private'] as const;
export type PostVisibility = (typeof POST_VISIBILITIES)[number];

export interface PostMediaEmbed {
  id: string;
  url: string;
  type: string;
  order: number;
  created_at: Date;
}

export type PostDocument = HydratedDocument<Post>;

@Schema({
  collection: 'posts',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class Post {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true })
  user_id!: string;

  @Prop({ type: String, default: null })
  content!: string | null;

  @Prop({ type: Number, default: null })
  location_id!: number | null;

  @Prop({ type: String, default: null })
  service_id!: string | null;

  @Prop({ type: String, enum: [...POST_VISIBILITIES], default: 'public', required: true })
  visibility!: PostVisibility;

  @Prop({ type: Number, default: 0, required: true })
  likes_count!: number;

  @Prop({ type: Number, default: 0, required: true })
  comments_count!: number;

  // Embedded media[] preserves Laravel SocialService::createPost fields (url, type, order)
  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  media!: PostMediaEmbed[];

  // Embedded BSON Long tag IDs replacing relational post_tags pivot
  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  tag_ids!: Long[];

  @Prop({ type: Date, default: null })
  deleted_at!: Date | null;

  created_at?: Date;
  updated_at?: Date;
}

export const PostSchema = SchemaFactory.createForClass(Post);

PostSchema.index({ deleted_at: 1, user_id: 1, created_at: -1 });
PostSchema.index({ deleted_at: 1, visibility: 1, created_at: -1 });
PostSchema.index({ deleted_at: 1, tag_ids: 1, created_at: -1 });
PostSchema.index({ deleted_at: 1, location_id: 1, created_at: -1 });

export function serializePostMediaItem(
  item: PostMediaEmbed,
  postId: string,
  appUrl = '',
): Record<string, any> {
  return {
    id: item.id,
    post_id: postId,
    url: resolveMediaUrl(item.url, appUrl),
    type: item.type ?? 'image',
    order: Number(item.order ?? 0),
    created_at: toIsoTimestamp(item.created_at),
  };
}
