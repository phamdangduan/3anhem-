import { Long } from 'mongodb';
import { resolveMediaUrl, toIsoTimestamp } from '../../common/utils/string.util';
import { serializeUser, User } from '../auth/schemas/user.schema';
import { serializeServiceMedia, Service } from '../service/schemas/service.schema';
import { serializeCommentBase } from './schemas/comment.schema';
import { PostMediaEmbed, serializePostMediaItem } from './schemas/post.schema';
import { serializeSocialNotification } from './schemas/social-notification.schema';
import { serializeSocialProfile, SocialProfile } from './schemas/social-profile.schema';
import { serializeTag } from './schemas/tag.schema';

export interface SocialPaginationMeta {
  current_page: number;
  data: Record<string, any>[];
  first_page_url: null;
  from: number | null;
  last_page: number;
  last_page_url: null;
  next_page_url: null;
  path: string;
  per_page: number;
  prev_page_url: null;
  to: number | null;
  total: number;
}

export function buildLaravelPaginator(
  items: Record<string, any>[],
  total: number,
  page: number,
  perPage: number,
  path = '',
): SocialPaginationMeta {
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const from = items.length > 0 ? (page - 1) * perPage + 1 : null;
  const to = items.length > 0 ? (page - 1) * perPage + items.length : null;

  return {
    current_page: page,
    data: items,
    first_page_url: null,
    from,
    last_page: lastPage,
    last_page_url: null,
    next_page_url: null,
    path,
    per_page: perPage,
    prev_page_url: null,
    to,
    total,
  };
}

export function serializeSocialUser(
  user: Partial<User>,
  socialProfile: Partial<SocialProfile> | null | undefined,
  appUrl: string,
  options: { isFollowing?: boolean } = {},
): Record<string, any> {
  const base = serializeUser(user);
  const resolvedAvatar = resolveMediaUrl(user.avatar_url ?? null, appUrl);
  const serializedProfile = serializeSocialProfile(socialProfile, appUrl);

  const out: Record<string, any> = {
    ...base,
    avatar_url: resolvedAvatar,
    photoURL: resolvedAvatar,
    created_at: toIsoTimestamp(user.created_at),
    updated_at: toIsoTimestamp(user.updated_at),
    social_profile: serializedProfile,
  };

  if (options.isFollowing !== undefined) {
    out.is_following = options.isFollowing;
  }

  return out;
}

export function serializeSocialServiceRef(
  service: Partial<Service> | null | undefined,
  appUrl: string,
): Record<string, any> | null {
  if (!service) return null;
  return {
    id: service.id,
    provider_id: service.provider_id,
    name: service.name,
    slug: service.slug,
    type: service.type,
    status: service.status,
    base_price: Number(service.base_price ?? 0),
    price_unit: service.price_unit,
    rating_avg: Number(service.rating_avg ?? 0),
    media: (service.media ?? []).map((m) => serializeServiceMedia(m, appUrl)),
  };
}

export function serializeSocialLocationRef(
  loc: Record<string, any> | null | undefined,
  appUrl: string,
): Record<string, any> | null {
  if (!loc) return null;
  return {
    id: Number(loc.id),
    name: loc.name,
    slug: loc.slug,
    parent_id: loc.parent_id !== null && loc.parent_id !== undefined ? Number(loc.parent_id) : null,
    image_url: resolveMediaUrl(loc.image_url ?? null, appUrl),
  };
}

export interface HydratePostMaps {
  userMap: Map<string, Partial<User>>;
  profileMap: Map<string, Partial<SocialProfile>>;
  tagMap: Map<string, Record<string, any>>;
  locationMap: Map<number, Record<string, any>>;
  serviceMap: Map<string, Partial<Service>>;
  likedPostIds: Set<string>;
  followingUserIds: Set<string>;
  includeLikedAndFollowing: boolean;
}

export function serializeHydratedPost(
  post: Record<string, any>,
  maps: HydratePostMaps,
  appUrl: string,
  serializeBigIntId: (val: Long | bigint | number | string) => number | string,
): Record<string, any> {
  const postId = String(post.id);
  const authorDoc = post.user_id ? maps.userMap.get(String(post.user_id)) : undefined;
  const authorProfile = post.user_id ? maps.profileMap.get(String(post.user_id)) : undefined;
  const isFollowing = maps.includeLikedAndFollowing
    ? maps.followingUserIds.has(String(post.user_id))
    : undefined;

  const author = authorDoc
    ? serializeSocialUser(authorDoc, authorProfile ?? null, appUrl, { isFollowing })
    : null;

  const mediaList: PostMediaEmbed[] = Array.isArray(post.media) ? [...post.media] : [];
  mediaList.sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));

  const tagKeys: string[] = Array.isArray(post.tag_ids)
    ? post.tag_ids.map((tid: any) => String(tid))
    : [];
  const tags = tagKeys
    .map((key) => maps.tagMap.get(key))
    .filter((t): t is Record<string, any> => Boolean(t))
    .map((t) => serializeTag(t, serializeBigIntId));

  const loc =
    post.location_id !== null && post.location_id !== undefined
      ? maps.locationMap.get(Number(post.location_id))
      : undefined;
  const svc = post.service_id ? maps.serviceMap.get(String(post.service_id)) : undefined;

  const out: Record<string, any> = {
    id: postId,
    user_id: post.user_id,
    content: post.content ?? null,
    location_id:
      post.location_id !== null && post.location_id !== undefined ? Number(post.location_id) : null,
    service_id: post.service_id ?? null,
    visibility: post.visibility ?? 'public',
    likes_count: Number(post.likes_count ?? 0),
    comments_count: Number(post.comments_count ?? 0),
    created_at: toIsoTimestamp(post.created_at),
    updated_at: toIsoTimestamp(post.updated_at),
    deleted_at: toIsoTimestamp(post.deleted_at),
    author,
    media: mediaList.map((m) => serializePostMediaItem(m, postId, appUrl)),
    tags,
    location: serializeSocialLocationRef(loc, appUrl),
    service: serializeSocialServiceRef(svc, appUrl),
  };

  if (maps.includeLikedAndFollowing) {
    // Laravel `withCount(['likes as is_liked'])` produces 0|1 checked via `is_liked > 0` in React
    out.is_liked = maps.likedPostIds.has(postId) ? 1 : 0;
  }

  return out;
}

export function serializeHydratedComment(
  comment: Record<string, any>,
  maps: {
    userMap: Map<string, Partial<User>>;
    profileMap?: Map<string, Partial<SocialProfile>>;
    serviceMap: Map<string, Partial<Service>>;
    postMap?: Map<string, Record<string, any>>;
  },
  appUrl: string,
): Record<string, any> {
  const authorDoc = comment.user_id ? maps.userMap.get(String(comment.user_id)) : undefined;
  const authorProfile =
    maps.profileMap && comment.user_id ? maps.profileMap.get(String(comment.user_id)) : undefined;
  const svcDoc = comment.service_id ? maps.serviceMap.get(String(comment.service_id)) : undefined;

  const payload: Record<string, any> = {
    ...comment,
    author: authorDoc ? serializeSocialUser(authorDoc, authorProfile ?? undefined, appUrl) : null,
    service: serializeSocialServiceRef(svcDoc, appUrl),
  };

  if (maps.postMap) {
    const postDoc = comment.post_id ? maps.postMap.get(String(comment.post_id)) : undefined;
    if (postDoc) {
      const postAuthorDoc = postDoc.user_id ? maps.userMap.get(String(postDoc.user_id)) : undefined;
      payload.post = {
        id: postDoc.id,
        user_id: postDoc.user_id,
        content: postDoc.content ?? null,
        visibility: postDoc.visibility ?? 'public',
        likes_count: Number(postDoc.likes_count ?? 0),
        comments_count: Number(postDoc.comments_count ?? 0),
        created_at: toIsoTimestamp(postDoc.created_at),
        author: postAuthorDoc ? serializeSocialUser(postAuthorDoc, undefined, appUrl) : null,
      };
    } else {
      payload.post = null;
    }
  }

  return serializeCommentBase(payload);
}

export function serializeHydratedNotification(
  notif: Record<string, any>,
  userMap: Map<string, Partial<User>>,
  profileMap: Map<string, Partial<SocialProfile>>,
  postMap: Map<string, Record<string, any>>,
  appUrl: string,
): Record<string, any> {
  const senderDoc = notif.sender_id ? userMap.get(String(notif.sender_id)) : undefined;
  const senderProfile = notif.sender_id ? profileMap.get(String(notif.sender_id)) : undefined;
  const postDoc = notif.post_id ? postMap.get(String(notif.post_id)) : undefined;
  const postMedia: PostMediaEmbed[] =
    postDoc && Array.isArray(postDoc.media) ? [...postDoc.media] : [];
  postMedia.sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));

  return serializeSocialNotification({
    ...notif,
    sender: senderDoc ? serializeSocialUser(senderDoc, senderProfile ?? null, appUrl) : null,
    post: postDoc
      ? {
          id: postDoc.id,
          user_id: postDoc.user_id,
          content: postDoc.content ?? null,
          created_at: toIsoTimestamp(postDoc.created_at),
          media: postMedia.map((m) => serializePostMediaItem(m, String(postDoc.id), appUrl)),
        }
      : null,
  });
}
