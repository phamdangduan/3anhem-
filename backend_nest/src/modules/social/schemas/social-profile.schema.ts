import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { resolveMediaUrl, toIsoTimestamp } from '../../../common/utils/string.util';

export type SocialProfileDocument = HydratedDocument<SocialProfile>;

@Schema({
  collection: 'social_profiles',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class SocialProfile {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true, unique: true })
  user_id!: string;

  @Prop({ type: String, required: true, unique: true, maxlength: 30 })
  username!: string;

  @Prop({ type: String, default: null })
  bio!: string | null;

  @Prop({ type: String, default: null })
  cover_photo_url!: string | null;

  @Prop({ type: String, default: null })
  website_url!: string | null;

  @Prop({ type: Boolean, default: false, required: true })
  is_verified!: boolean;

  @Prop({ type: Number, default: 0, required: true })
  followers_count!: number;

  @Prop({ type: Number, default: 0, required: true })
  following_count!: number;

  @Prop({ type: Number, default: 0, required: true })
  posts_count!: number;

  created_at?: Date;
  updated_at?: Date;
}

export const SocialProfileSchema = SchemaFactory.createForClass(SocialProfile);

export function serializeSocialProfile(
  profile: Partial<SocialProfile> | null | undefined,
  appUrl = '',
): Record<string, any> | null {
  if (!profile) return null;

  return {
    id: profile.id,
    user_id: profile.user_id,
    username: profile.username,
    bio: profile.bio ?? null,
    cover_photo_url: resolveMediaUrl(profile.cover_photo_url ?? null, appUrl),
    website_url: profile.website_url ?? null,
    is_verified: Boolean(profile.is_verified),
    followers_count: Number(profile.followers_count ?? 0),
    following_count: Number(profile.following_count ?? 0),
    posts_count: Number(profile.posts_count ?? 0),
    created_at: toIsoTimestamp(profile.created_at),
    updated_at: toIsoTimestamp(profile.updated_at),
  };
}
