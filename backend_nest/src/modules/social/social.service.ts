import {
  BadRequestException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Long } from 'mongodb';
import { ClientSession, Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { throwLaravelValidationError } from '../../common/utils/laravel-validation.util';
import { escapeRegExp, resolveMediaUrl, toIsoTimestamp } from '../../common/utils/string.util';
import { MongoTransactionRunner } from '../../database/mongo-transaction.runner';
import { User, UserDocument } from '../auth/schemas/user.schema';
import { Location, LocationDocument } from '../catalog/schemas/location.schema';
import { CounterService } from '../counter/counter.service';
import { OutboxService } from '../outbox/outbox.service';
import { Service, ServiceDocument } from '../service/schemas/service.schema';
import {
  parseCreatePostPayload,
  parseStoreCommentPayload,
  parseSyncSocialProfilePayload,
  parseUpdateSocialProfilePayload,
} from './dto/social.dto';
import { Comment, CommentDocument } from './schemas/comment.schema';
import { Follow, FollowDocument } from './schemas/follow.schema';
import { Like, LikeDocument } from './schemas/like.schema';
import { Post, PostDocument, PostMediaEmbed } from './schemas/post.schema';
import {
  SocialNotification,
  SocialNotificationDocument,
} from './schemas/social-notification.schema';
import {
  serializeSocialProfile,
  SocialProfile,
  SocialProfileDocument,
} from './schemas/social-profile.schema';
import { serializeTag, Tag, TagDocument } from './schemas/tag.schema';
import {
  buildLaravelPaginator,
  HydratePostMaps,
  serializeHydratedComment,
  serializeHydratedNotification,
  serializeHydratedPost,
  serializeSocialUser,
} from './social-serializer.helper';

@Injectable()
export class SocialService {
  private readonly logger = new Logger(SocialService.name);
  private readonly appUrl: string;

  constructor(
    @InjectModel(SocialProfile.name)
    private readonly socialProfileModel: Model<SocialProfileDocument>,
    @InjectModel(Tag.name) private readonly tagModel: Model<TagDocument>,
    @InjectModel(Post.name) private readonly postModel: Model<PostDocument>,
    @InjectModel(Like.name) private readonly likeModel: Model<LikeDocument>,
    @InjectModel(Comment.name) private readonly commentModel: Model<CommentDocument>,
    @InjectModel(Follow.name) private readonly followModel: Model<FollowDocument>,
    @InjectModel(SocialNotification.name)
    private readonly notificationModel: Model<SocialNotificationDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Location.name) private readonly locationModel: Model<LocationDocument>,
    @InjectModel(Service.name) private readonly serviceModel: Model<ServiceDocument>,
    private readonly counterService: CounterService,
    private readonly outboxService: OutboxService,
    private readonly transactionRunner: MongoTransactionRunner,
    private readonly configService: ConfigService,
  ) {
    this.appUrl = this.configService.get<string>('APP_URL', '');
  }

  /**
   * Hook callback registered into AuthHooksService on module init so
   * GET /api/user/get/profile hydrates `social_profile` with zero circular imports.
   */
  async hydrateSocialProfile(userId: string): Promise<Record<string, any> | null> {
    const doc = await this.socialProfileModel.findOne({ user_id: userId }).lean();
    return serializeSocialProfile(doc, this.appUrl);
  }

  // ==================== PROFILE & ONBOARDING ====================

  async getSocialStatus(firebaseUid: string): Promise<Record<string, any>> {
    const user = await this.userModel.findOne({ firebase_uid: firebaseUid }).lean();
    if (!user) {
      throw new NotFoundException({
        success: false,
        message: 'Người dùng không tồn tại',
      });
    }

    const socialProfile = await this.socialProfileModel.findOne({ user_id: user.id }).lean();

    return {
      success: true,
      data: {
        social_active: Boolean(user.social_active),
        id: user.id,
        email: user.email,
        display_name: user.display_name,
        avatar_url: resolveMediaUrl(user.avatar_url ?? null, this.appUrl),
        username: socialProfile ? socialProfile.username : null,
      },
    };
  }

  async getMyProfile(firebaseUid: string): Promise<Record<string, any>> {
    const user = await this.userModel.findOne({ firebase_uid: firebaseUid }).lean();
    if (!user) {
      throw new NotFoundException({
        success: false,
        message: 'Người dùng không tồn tại',
      });
    }

    if (!user.social_active) {
      // Exact Laravel shape: no `data` wrapper when social_active is false
      return {
        success: true,
        social_active: false,
        message: 'Người dùng chưa kích hoạt mạng xã hội',
      };
    }

    const socialProfile = await this.socialProfileModel.findOne({ user_id: user.id }).lean();

    return {
      success: true,
      data: {
        id: user.id,
        display_name: user.display_name,
        avatar_url: resolveMediaUrl(user.avatar_url ?? null, this.appUrl),
        social_active: Boolean(user.social_active),
        social_profile: serializeSocialProfile(socialProfile, this.appUrl),
      },
    };
  }

  async syncSocialProfile(firebaseUid: string, body: unknown): Promise<Record<string, any>> {
    // 1. Validate FormRequest rules first (422 before user check on empty username matches SocialRequest)
    const parsed = parseSyncSocialProfilePayload(body);

    const user = await this.userModel.findOne({ firebase_uid: firebaseUid }).lean();
    if (!user) {
      throw new NotFoundException({
        success: false,
        message: 'Người dùng không tồn tại',
      });
    }

    const conflict = await this.socialProfileModel
      .findOne({ username: parsed.username, user_id: { $ne: user.id } })
      .lean();
    if (conflict) {
      throwLaravelValidationError(
        { username: ['Tên người dùng này đã tồn tại.'] },
        'Dữ liệu không hợp lệ',
      );
    }

    try {
      const { updatedUser, savedProfile } = await this.transactionRunner.runInTransaction(
        async (session) => {
          const userSet: Record<string, any> = { social_active: true };
          if (parsed.displayName) {
            userSet.display_name = parsed.displayName;
          }
          if (parsed.avatarUrl) {
            userSet.avatar_url = parsed.avatarUrl;
          }

          const nextUser = await this.userModel
            .findOneAndUpdate(
              { id: user.id },
              { $set: userSet },
              { session, returnDocument: 'after' },
            )
            .lean();

          const nextProfile = await this.socialProfileModel
            .findOneAndUpdate(
              { user_id: user.id },
              {
                $setOnInsert: { id: uuidv4() },
                $set: {
                  username: parsed.username,
                  bio: parsed.bio ?? '',
                  is_verified: false,
                  followers_count: 0,
                  following_count: 0,
                  posts_count: 0,
                  website_url: parsed.websiteUrl ?? null,
                },
              },
              { session, upsert: true, returnDocument: 'after' },
            )
            .lean();

          return { updatedUser: nextUser!, savedProfile: nextProfile! };
        },
      );

      return {
        success: true,
        message: 'Hồ sơ mạng xã hội đã được kích hoạt thành công',
        data: {
          id: updatedUser.id,
          social_active: true,
          display_name: updatedUser.display_name,
          avatar_url: resolveMediaUrl(updatedUser.avatar_url ?? null, this.appUrl),
          social_profile: serializeSocialProfile(savedProfile, this.appUrl),
        },
      };
    } catch (err) {
      if (err instanceof HttpException) {
        throw err;
      }
      const message = err instanceof Error ? err.message : 'Lỗi không xác định';
      this.logger.error(`SyncSocialProfile Error: ${message}`);
      throw new InternalServerErrorException({
        success: false,
        message: `Lỗi đồng bộ hồ sơ: ${message}`,
      });
    }
  }

  async getOtherProfile(
    currentUser: Record<string, any> | null | undefined,
    targetUserId: string,
  ): Promise<Record<string, any>> {
    const me = await this.requireSyncedUser(currentUser);
    const targetUser = await this.userModel.findOne({ id: targetUserId }).lean();
    if (!targetUser) {
      throw new NotFoundException({
        success: false,
        message: 'Không thể tìm thấy người dùng',
      });
    }

    const [targetProfile, isFollowingCount] = await Promise.all([
      this.socialProfileModel.findOne({ user_id: targetUser.id }).lean(),
      this.followModel.countDocuments({ follower_id: me.id, following_id: targetUser.id }),
    ]);

    return {
      success: true,
      data: serializeSocialUser(targetUser, targetProfile, this.appUrl, {
        isFollowing: isFollowingCount > 0,
      }),
    };
  }

  async updateProfile(
    currentUser: Record<string, any> | null | undefined,
    firebaseUid: string | undefined,
    body: unknown,
  ): Promise<Record<string, any>> {
    const user =
      (currentUser?.id ? await this.userModel.findOne({ id: String(currentUser.id) }).lean() : null) ??
      (firebaseUid ? await this.userModel.findOne({ firebase_uid: firebaseUid }).lean() : null);

    if (!user) {
      throw new NotFoundException({
        success: false,
        message: 'Người dùng không tồn tại',
      });
    }

    const parsed = parseUpdateSocialProfilePayload(body);

    if (parsed.hasUsername && parsed.username) {
      const existing = await this.socialProfileModel
        .findOne({ username: parsed.username, user_id: { $ne: user.id } })
        .lean();
      if (existing) {
        throw new UnprocessableEntityException({
          success: false,
          message: 'Tên đăng nhập đã tồn tại.',
        });
      }
    }

    try {
      const { updatedUser, updatedProfile } = await this.transactionRunner.runInTransaction(
        async (session) => {
          const userUpdate: Record<string, any> = {};
          if (parsed.hasDisplayName && parsed.display_name !== null && parsed.display_name !== undefined) {
            userUpdate.display_name = parsed.display_name;
          }
          if (parsed.hasPhone) {
            userUpdate.phone = parsed.phone ?? null;
          }
          if (parsed.hasAvatarUrl) {
            userUpdate.avatar_url = parsed.avatar_url ?? null;
          }

          let nextUser = user;
          if (Object.keys(userUpdate).length > 0) {
            const u = await this.userModel
              .findOneAndUpdate(
                { id: user.id },
                { $set: userUpdate },
                { session, returnDocument: 'after' },
              )
              .lean();
            if (u) nextUser = u;
          }

          let nextProfile = await this.socialProfileModel
            .findOne({ user_id: user.id })
            .session(session)
            .lean();

          if (parsed.hasUsername && parsed.username && nextProfile) {
            nextProfile = await this.socialProfileModel
              .findOneAndUpdate(
                { user_id: user.id },
                { $set: { username: parsed.username } },
                { session, returnDocument: 'after' },
              )
              .lean();
          }

          return { updatedUser: nextUser, updatedProfile: nextProfile };
        },
      );

      return {
        success: true,
        message: 'Cập nhật hồ sơ thành công',
        data: serializeSocialUser(updatedUser, updatedProfile, this.appUrl),
      };
    } catch (err) {
      if (err instanceof HttpException) {
        throw err;
      }
      const message = err instanceof Error ? err.message : 'Lỗi không xác định';
      this.logger.error(`UpdateProfile Error: ${message}`);
      throw new InternalServerErrorException({
        success: false,
        message: `Lỗi cập nhật hồ sơ: ${message}`,
      });
    }
  }

  // ==================== POSTS, FEED & SEARCH ====================

  async getLatestPosts(limitParam?: string): Promise<Record<string, any>> {
    const limit = Math.min(50, Math.max(1, Number.parseInt(String(limitParam ?? '3'), 10) || 3));
    const posts = await this.postModel.collection
      .find(
        { deleted_at: null, visibility: 'public' },
        { promoteLongs: false } as any,
      )
      .sort({ created_at: -1 })
      .limit(limit)
      .toArray();

    const data = await this.hydratePostList(posts, null);
    return {
      success: true,
      data,
    };
  }

  async getPostsIndex(
    currentUser: Record<string, any> | null | undefined,
    firebaseUid: string | undefined,
    query: {
      q?: string;
      tag?: string;
      location_id?: string;
      limit?: string;
      page?: string;
      mode?: string;
    },
  ): Promise<Record<string, any>> {
    const user =
      (currentUser?.id ? await this.userModel.findOne({ id: String(currentUser.id) }).lean() : null) ??
      (firebaseUid ? await this.userModel.findOne({ firebase_uid: firebaseUid }).lean() : null);

    if (!user) {
      throw new UnauthorizedException({
        success: false,
        message: 'Tài khoản chưa được đồng bộ. Vui lòng đăng nhập lại.',
      });
    }

    const hasSearchParams =
      query.q !== undefined || query.tag !== undefined || query.location_id !== undefined;

    const paginator = hasSearchParams
      ? await this.searchPosts(user, query)
      : await this.getFeed(user, query);

    return {
      success: true,
      data: paginator,
    };
  }

  async createPost(
    currentUser: Record<string, any> | null | undefined,
    body: unknown,
  ): Promise<Record<string, any>> {
    try {
      const user = await this.requireSyncedUser(currentUser);
      const parsed = parseCreatePostPayload(body);

      if (parsed.location_id !== null) {
        const loc = await this.locationModel.findOne({ id: parsed.location_id }).lean();
        if (!loc) {
          throw new Error('The selected location id is invalid.');
        }
      }
      if (parsed.service_id !== null) {
        const svc = await this.serviceModel
          .findOne({ id: parsed.service_id, deleted_at: null })
          .lean();
        if (!svc) {
          throw new Error('The selected service id is invalid.');
        }
      }

      const tagIds = await this.firstOrCreateTags(parsed.tags);
      const now = new Date();
      const postId = uuidv4();
      const media: PostMediaEmbed[] = parsed.media.map((m, idx) => ({
        id: uuidv4(),
        url: m.url,
        type: m.type,
        order: idx,
        created_at: now,
      }));

      const postDoc: Record<string, any> = {
        id: postId,
        user_id: user.id,
        content: parsed.content,
        location_id: parsed.location_id,
        service_id: parsed.service_id,
        visibility: parsed.visibility,
        likes_count: 0,
        comments_count: 0,
        media,
        tag_ids: tagIds,
        deleted_at: null,
        created_at: now,
        updated_at: now,
      };

      await this.transactionRunner.runInTransaction(async (session) => {
        await this.postModel.collection.insertOne(postDoc, { session });
        await this.socialProfileModel.updateOne(
          { user_id: user.id },
          { $inc: { posts_count: 1 } },
          { session },
        );
      });

      const [hydrated] = await this.hydratePostList([postDoc], user.id, { includeRelationFlags: false });

      return {
        success: true,
        message: 'Bài viết đã được đăng thành công',
        data: hydrated,
      };
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      const message = err instanceof Error ? err.message : 'Lỗi không xác định';
      this.logger.error(`PostController@store error: ${message}`);
      throw new InternalServerErrorException({
        success: false,
        message: `Lỗi khi đăng bài: ${message}`,
      });
    }
  }

  async createLegacyN8nPost(body: unknown): Promise<Record<string, any>> {
    const admin = await this.userModel
      .findOne({ role: 'admin' })
      .sort({ created_at: 1, id: 1 })
      .lean();

    if (!admin) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy tài khoản Admin',
      });
    }

    const rawContent =
      body && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, any>).content
        : undefined;
    const content =
      typeof rawContent === 'string' && rawContent.length > 0
        ? rawContent
        : 'Bài đăng tự động từ Social Travel Booking';

    const now = new Date();
    const postDoc: Record<string, any> = {
      id: uuidv4(),
      user_id: admin.id,
      content,
      location_id: null,
      service_id: null,
      visibility: 'public',
      likes_count: 0,
      comments_count: 0,
      media: [],
      tag_ids: [],
      deleted_at: null,
      created_at: now,
      updated_at: now,
    };

    // Preserves Laravel SocialController::createPost: does NOT increment social_profiles.posts_count
    await this.postModel.collection.insertOne(postDoc);

    return {
      success: true,
      message: 'Admin đã đăng bài tự động thành công!',
      data: {
        id: postDoc.id,
        user_id: postDoc.user_id,
        content: postDoc.content,
        visibility: postDoc.visibility,
        likes_count: 0,
        comments_count: 0,
        created_at: toIsoTimestamp(postDoc.created_at),
        updated_at: toIsoTimestamp(postDoc.updated_at),
      },
    };
  }

  async getPostDetail(
    currentUser: Record<string, any> | null | undefined,
    id: string,
  ): Promise<Record<string, any>> {
    const user = await this.requireSyncedUser(currentUser);
    const post = await this.postModel.collection.findOne(
      { id, deleted_at: null },
      { promoteLongs: false } as any,
    );
    if (!post) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy bài viết',
      });
    }

    const [hydrated] = await this.hydratePostList([post], user.id);

    return {
      success: true,
      data: hydrated,
    };
  }

  async deletePost(
    currentUser: Record<string, any> | null | undefined,
    id: string,
  ): Promise<Record<string, any>> {
    try {
      const user = await this.requireSyncedUser(currentUser);

      await this.transactionRunner.runInTransaction(async (session) => {
        const deleted = await this.postModel.collection.findOneAndUpdate(
          { id, user_id: user.id, deleted_at: null },
          { $set: { deleted_at: new Date(), updated_at: new Date() } },
          { session, returnDocument: 'after' },
        );

        if (!deleted) {
          throw new Error('Post not found or forbidden');
        }

        await this.socialProfileModel.updateOne(
          { user_id: user.id, posts_count: { $gt: 0 } },
          { $inc: { posts_count: -1 } },
          { session },
        );
      });

      return {
        success: true,
        message: 'Đã xóa bài viết',
      };
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      throw new InternalServerErrorException({
        success: false,
        message: 'Lỗi khi xóa bài viết',
      });
    }
  }

  async getUserPosts(
    currentUser: Record<string, any> | null | undefined,
    targetUserId: string,
    limitParam?: string,
    pageParam?: string,
  ): Promise<Record<string, any>> {
    const user = await this.requireSyncedUser(currentUser);
    const perPage = Math.min(50, Math.max(1, Number.parseInt(String(limitParam ?? '10'), 10) || 10));
    const page = Math.max(1, Number.parseInt(String(pageParam ?? '1'), 10) || 1);
    const skip = (page - 1) * perPage;

    const filter = { user_id: targetUserId, deleted_at: null };
    const [total, posts] = await Promise.all([
      this.postModel.collection.countDocuments(filter),
      this.postModel.collection
        .find(filter, { promoteLongs: false } as any)
        .sort({ created_at: -1 })
        .skip(skip)
        .limit(perPage)
        .toArray(),
    ]);

    const data = await this.hydratePostList(posts, user.id);

    return {
      success: true,
      data: buildLaravelPaginator(data, total, page, perPage, `/api/social/users/${targetUserId}/posts`),
    };
  }

  /**
   * Preserves P5-Q5 = A:
   * - Empty `q` returns `{ success: true, data: { posts: [], users: [], merged: [] } }`
   * - Non-empty `q` throws HTTP 500 matching Laravel missing `SocialService::searchAll` method
   */
  async searchAll(q?: string): Promise<Record<string, any>> {
    if (!q || !String(q).trim()) {
      return {
        success: true,
        data: {
          posts: [],
          users: [],
          merged: [],
        },
      };
    }

    throw new InternalServerErrorException({
      success: false,
      message: 'Lỗi khi tìm kiếm tổng hợp',
    });
  }

  // ==================== LIKES & COMMENTS ====================

  async toggleLike(
    currentUser: Record<string, any> | null | undefined,
    postId: string,
  ): Promise<Record<string, any>> {
    const user = await this.requireSyncedUser(currentUser);

    const postExists = await this.postModel.collection.findOne(
      { id: postId, deleted_at: null },
      { projection: { id: 1, user_id: 1 } },
    );
    if (!postExists) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy bài viết',
      });
    }

    const preExisting = await this.likeModel.collection.findOne(
      { user_id: user.id, post_id: postId },
      { promoteLongs: false } as any,
    );
    const preAllocatedLikeId = preExisting ? null : await this.counterService.nextBigIntId('likes');
    const eventOpId = uuidv4();
    const notificationId = uuidv4();

    const result = await this.transactionRunner.runInTransaction(async (session) => {
      const post = await this.postModel.collection.findOne(
        { id: postId, deleted_at: null },
        { session },
      );
      if (!post) {
        throw new NotFoundException({
          success: false,
          message: 'Không tìm thấy bài viết',
        });
      }

      const existingLike = await this.likeModel.collection.findOne(
        { user_id: user.id, post_id: postId },
        { session, promoteLongs: false } as any,
      );

      let liked = false;
      if (existingLike) {
        await this.likeModel.collection.deleteOne({ _id: existingLike._id }, { session });
        liked = false;
      } else {
        const likeId = preAllocatedLikeId ?? (await this.counterService.nextBigIntId('likes'));
        await this.likeModel.collection.insertOne(
          {
            id: likeId,
            user_id: user.id,
            post_id: postId,
            created_at: new Date(),
          },
          { session },
        );
        liked = true;

        await this.createNotificationInSession(session, {
          id: notificationId,
          user_id: String(post.user_id),
          sender_id: user.id,
          type: 'like',
          post_id: postId,
        });
      }

      const likesCount = await this.likeModel.collection.countDocuments(
        { post_id: postId },
        { session },
      );
      await this.postModel.collection.updateOne(
        { id: postId },
        { $set: { likes_count: likesCount, updated_at: new Date() } },
        { session },
      );

      await this.outboxService.enqueue(session, {
        idempotency_key: `social:post_liked:${postId}:${user.id}:${eventOpId}`,
        aggregate_type: 'post',
        aggregate_id: postId,
        dispatch_type: 'soketi',
        channel: 'social-interactions',
        event_name: 'post.liked',
        payload: {
          postId,
          likesCount,
          likedBy: user.id,
          liked,
        },
      });

      return {
        liked,
        likes_count: likesCount,
      };
    });

    return {
      success: true,
      data: result,
    };
  }

  async getPostComments(postId: string): Promise<Record<string, any>> {
    const comments = await this.commentModel
      .find({ post_id: postId })
      .sort({ created_at: 1 })
      .lean();

    const data = await this.hydrateCommentsList(comments, { includePost: false });
    return {
      success: true,
      data,
    };
  }

  async storeComment(
    currentUser: Record<string, any> | null | undefined,
    firebaseUid: string | undefined,
    postId: string,
    body: unknown,
  ): Promise<Record<string, any>> {
    try {
      const parsed = parseStoreCommentPayload(body);

      const user =
        (currentUser?.id
          ? await this.userModel.findOne({ id: String(currentUser.id) }).lean()
          : null) ??
        (firebaseUid ? await this.userModel.findOne({ firebase_uid: firebaseUid }).lean() : null);

      if (!user) {
        throw new UnauthorizedException({
          success: false,
          message: 'Người dùng không tồn tại hoặc chưa xác thực (User Model missing)',
        });
      }

      const commentId = uuidv4();
      const notificationId = uuidv4();

      const hydratedComment = await this.transactionRunner.runInTransaction(async (session) => {
        const post = await this.postModel.collection.findOne(
          { id: postId, deleted_at: null },
          { session },
        );
        if (!post) {
          throw new Error('Không tìm thấy bài viết');
        }

        const now = new Date();
        const commentDoc = {
          id: commentId,
          post_id: postId,
          user_id: user.id,
          content: parsed.content,
          service_id: parsed.service_id,
          created_at: now,
          updated_at: now,
        };
        await this.commentModel.create([commentDoc], { session });

        await this.postModel.collection.updateOne(
          { id: postId },
          { $inc: { comments_count: 1 }, $set: { updated_at: now } },
          { session },
        );

        const serviceDoc = parsed.service_id
          ? await this.serviceModel
              .findOne({ id: parsed.service_id, deleted_at: null })
              .session(session)
              .lean()
          : null;

        const hydrated = serializeHydratedComment(
          commentDoc,
          {
            userMap: new Map([[user.id, user]]),
            serviceMap: serviceDoc ? new Map([[serviceDoc.id, serviceDoc]]) : new Map(),
          },
          this.appUrl,
        );

        await this.createNotificationInSession(session, {
          id: notificationId,
          user_id: String(post.user_id),
          sender_id: user.id,
          type: 'comment',
          post_id: postId,
          comment_id: commentId,
        });

        await this.outboxService.enqueue(session, {
          idempotency_key: `social:comment_created:${commentId}`,
          aggregate_type: 'comment',
          aggregate_id: commentId,
          dispatch_type: 'soketi',
          channel: `post.${postId}`,
          event_name: 'comment.created',
          payload: {
            comment: hydrated,
          },
        });

        return hydrated;
      });

      return {
        success: true,
        data: hydratedComment,
      };
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      const message = err instanceof Error ? err.message : 'Lỗi không xác định';
      this.logger.error(`InteractionController@storeComment error: ${message}`);
      throw new InternalServerErrorException({
        success: false,
        message: `Lỗi khi lưu bình luận: ${message}`,
      });
    }
  }

  async getUserReplies(
    userId: string,
    limitParam?: string,
    pageParam?: string,
  ): Promise<Record<string, any>> {
    const perPage = Math.min(50, Math.max(1, Number.parseInt(String(limitParam ?? '15'), 10) || 15));
    const page = Math.max(1, Number.parseInt(String(pageParam ?? '1'), 10) || 1);
    const skip = (page - 1) * perPage;

    const filter = { user_id: userId };
    const [total, comments] = await Promise.all([
      this.commentModel.countDocuments(filter),
      this.commentModel
        .find(filter)
        .sort({ created_at: -1 })
        .skip(skip)
        .limit(perPage)
        .lean(),
    ]);

    const items = await this.hydrateCommentsList(comments, { includePost: true });

    return {
      success: true,
      data: buildLaravelPaginator(items, total, page, perPage, `/api/social/users/${userId}/replies`),
    };
  }

  // ==================== FOLLOWS, USER SEARCH & SUGGESTIONS ====================

  async toggleFollow(
    currentUser: Record<string, any> | null | undefined,
    followingId: string,
  ): Promise<Record<string, any>> {
    const follower = await this.requireSyncedUser(currentUser);
    if (follower.id === followingId) {
      throw new BadRequestException({
        success: false,
        message: 'Bạn không thể theo dõi chính mình',
      });
    }

    const targetUser = await this.userModel.findOne({ id: followingId }).lean();
    if (!targetUser) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy người dùng',
      });
    }

    const preExisting = await this.followModel.collection.findOne(
      { follower_id: follower.id, following_id: followingId },
      { promoteLongs: false } as any,
    );
    const preAllocatedFollowId = preExisting ? null : await this.counterService.nextBigIntId('follows');
    const eventOpId = uuidv4();
    const notificationId = uuidv4();

    const result = await this.transactionRunner.runInTransaction(async (session) => {
      const existing = await this.followModel.collection.findOne(
        { follower_id: follower.id, following_id: followingId },
        { session, promoteLongs: false } as any,
      );

      let status = false;
      if (existing) {
        await this.followModel.collection.deleteOne({ _id: existing._id }, { session });
        status = false;
      } else {
        const followId = preAllocatedFollowId ?? (await this.counterService.nextBigIntId('follows'));
        await this.followModel.collection.insertOne(
          {
            id: followId,
            follower_id: follower.id,
            following_id: followingId,
            created_at: new Date(),
          },
          { session },
        );
        status = true;

        await this.createNotificationInSession(session, {
          id: notificationId,
          user_id: followingId,
          sender_id: follower.id,
          type: 'follow',
        });
      }

      const [followerCount, followingCount] = await Promise.all([
        this.followModel.collection.countDocuments({ following_id: followingId }, { session }),
        this.followModel.collection.countDocuments({ follower_id: follower.id }, { session }),
      ]);

      await Promise.all([
        this.socialProfileModel.updateOne(
          { user_id: followingId },
          { $set: { followers_count: followerCount } },
          { session },
        ),
        this.socialProfileModel.updateOne(
          { user_id: follower.id },
          { $set: { following_count: followingCount } },
          { session },
        ),
      ]);

      await this.outboxService.enqueue(session, {
        idempotency_key: `social:user_followed:${follower.id}:${followingId}:${eventOpId}`,
        aggregate_type: 'follow',
        aggregate_id: `${follower.id}:${followingId}`,
        dispatch_type: 'soketi',
        channel: 'social-updates',
        event_name: 'user.followed',
        payload: {
          followerId: follower.id,
          followingId,
          status,
          followerCount,
          followingCount,
        },
      });

      return {
        following: status,
        followers_count: followerCount,
        following_count: followingCount,
      };
    });

    return {
      success: true,
      data: result,
    };
  }

  async getFollowers(
    currentUser: Record<string, any> | null | undefined,
    userId: string,
    perPageParam?: string,
    pageParam?: string,
  ): Promise<Record<string, any>> {
    const me = await this.requireSyncedUser(currentUser);
    const perPage = Math.min(100, Math.max(1, Number.parseInt(String(perPageParam ?? '20'), 10) || 20));
    const page = Math.max(1, Number.parseInt(String(pageParam ?? '1'), 10) || 1);

    const followDocs = await this.followModel.collection
      .find({ following_id: userId }, { projection: { follower_id: 1 }, promoteLongs: false } as any)
      .toArray();
    const followerIds = Array.from(new Set(followDocs.map((f) => String(f.follower_id))));

    const data = await this.paginateUsersWithFollowStatus(
      me.id,
      { id: { $in: followerIds } },
      page,
      perPage,
      `/api/social/users/${userId}/followers`,
    );

    return { success: true, data };
  }

  async getFollowing(
    currentUser: Record<string, any> | null | undefined,
    userId: string,
    perPageParam?: string,
    pageParam?: string,
  ): Promise<Record<string, any>> {
    const me = await this.requireSyncedUser(currentUser);
    const perPage = Math.min(100, Math.max(1, Number.parseInt(String(perPageParam ?? '20'), 10) || 20));
    const page = Math.max(1, Number.parseInt(String(pageParam ?? '1'), 10) || 1);

    const followDocs = await this.followModel.collection
      .find({ follower_id: userId }, { projection: { following_id: 1 }, promoteLongs: false } as any)
      .toArray();
    const followingIds = Array.from(new Set(followDocs.map((f) => String(f.following_id))));

    const data = await this.paginateUsersWithFollowStatus(
      me.id,
      { id: { $in: followingIds } },
      page,
      perPage,
      `/api/social/users/${userId}/following`,
    );

    return { success: true, data };
  }

  async getUserSuggestions(
    currentUser: Record<string, any> | null | undefined,
  ): Promise<Record<string, any>> {
    const me = await this.requireSyncedUser(currentUser);
    const followDocs = await this.followModel.collection
      .find({ follower_id: me.id }, { projection: { following_id: 1 }, promoteLongs: false } as any)
      .toArray();

    const excludedIds = Array.from(
      new Set([me.id, ...followDocs.map((f) => String(f.following_id))]),
    );

    const sampled = await this.userModel.aggregate([
      { $match: { social_active: true, id: { $nin: excludedIds } } },
      { $sample: { size: 5 } },
    ]);

    const profiles =
      sampled.length > 0
        ? await this.socialProfileModel
            .find({ user_id: { $in: sampled.map((u) => u.id) } })
            .lean()
        : [];
    const profileMap = new Map(profiles.map((p) => [p.user_id, p]));

    return {
      success: true,
      data: sampled.map((u) => serializeSocialUser(u, profileMap.get(u.id) ?? null, this.appUrl)),
    };
  }

  async searchUsers(
    currentUser: Record<string, any> | null | undefined,
    q?: string,
    limitParam?: string,
    pageParam?: string,
  ): Promise<Record<string, any>> {
    const me = await this.requireSyncedUser(currentUser);
    const search = q !== undefined ? String(q).trim() : '';
    if (!search) {
      return {
        success: true,
        data: { data: [] },
      };
    }

    const perPage = Math.min(100, Math.max(1, Number.parseInt(String(limitParam ?? '20'), 10) || 20));
    const page = Math.max(1, Number.parseInt(String(pageParam ?? '1'), 10) || 1);
    const rx = new RegExp(escapeRegExp(search), 'i');

    const matchedProfiles = await this.socialProfileModel
      .find({ username: rx }, { user_id: 1 })
      .lean();
    const matchedProfileUserIds = matchedProfiles.map((p) => p.user_id);

    const filter: Record<string, any> = {
      social_active: true,
      id: { $ne: me.id },
      $or: [
        { display_name: rx },
        ...(matchedProfileUserIds.length > 0 ? [{ id: { $in: matchedProfileUserIds } }] : []),
      ],
    };

    const data = await this.paginateUsersWithFollowStatus(
      me.id,
      filter,
      page,
      perPage,
      '/api/social/users/search',
    );

    return { success: true, data };
  }

  // ==================== TAGS & NOTIFICATIONS ====================

  async getTagSuggestions(q?: string): Promise<Record<string, any>> {
    const query = q !== undefined ? String(q).trim().toLowerCase() : '';
    const filter = query ? { name: new RegExp(escapeRegExp(query), 'i') } : {};

    const tags = await this.tagModel.collection
      .find(filter, { promoteLongs: false } as any)
      .limit(10)
      .toArray();

    return {
      success: true,
      data: tags.map((t) => serializeTag(t, (v) => this.counterService.serializeBigIntId(v))),
    };
  }

  async listNotifications(
    currentUser: Record<string, any> | null | undefined,
    typeParam?: string,
    pageParam?: string,
  ): Promise<Record<string, any>> {
    const me = await this.requireSyncedUser(currentUser);
    const perPage = 20;
    const page = Math.max(1, Number.parseInt(String(pageParam ?? '1'), 10) || 1);
    const skip = (page - 1) * perPage;

    const filter: Record<string, any> = { user_id: me.id };
    const rawType = typeParam !== undefined ? String(typeParam).trim() : '';
    if (rawType && rawType !== 'all') {
      filter.type = rawType === 'reply' ? 'comment' : rawType;
    }

    const [total, items] = await Promise.all([
      this.notificationModel.countDocuments(filter),
      this.notificationModel
        .find(filter)
        .sort({ created_at: -1 })
        .skip(skip)
        .limit(perPage)
        .lean(),
    ]);

    const senderIds = Array.from(new Set(items.map((n) => n.sender_id).filter(Boolean)));
    const postIds = Array.from(
      new Set(items.map((n) => n.post_id).filter((id): id is string => Boolean(id))),
    );

    const [senders, profiles, posts] = await Promise.all([
      senderIds.length > 0 ? this.userModel.find({ id: { $in: senderIds } }).lean() : [],
      senderIds.length > 0
        ? this.socialProfileModel.find({ user_id: { $in: senderIds } }).lean()
        : [],
      postIds.length > 0
        ? this.postModel.collection
            .find({ id: { $in: postIds }, deleted_at: null }, { promoteLongs: false } as any)
            .toArray()
        : [],
    ]);

    const userMap = new Map(senders.map((u) => [u.id, u]));
    const profileMap = new Map(profiles.map((p) => [p.user_id, p]));
    const postMap = new Map(posts.map((p) => [String(p.id), p]));

    const serialized = items.map((n) =>
      serializeHydratedNotification(n, userMap, profileMap, postMap, this.appUrl),
    );

    return {
      success: true,
      data: buildLaravelPaginator(serialized, total, page, perPage, '/api/social/notifications'),
    };
  }

  async markNotificationRead(
    currentUser: Record<string, any> | null | undefined,
    id: string,
  ): Promise<Record<string, any>> {
    const me = await this.requireSyncedUser(currentUser);
    const updated = await this.notificationModel
      .findOneAndUpdate(
        { id, user_id: me.id },
        { $set: { is_read: true } },
        { returnDocument: 'after' },
      )
      .lean();

    if (!updated) {
      throw new NotFoundException({
        success: false,
        message: 'Thông báo không tồn tại',
      });
    }

    return {
      success: true,
      message: 'Đã đánh dấu là đã đọc',
    };
  }

  async markAllNotificationsRead(
    currentUser: Record<string, any> | null | undefined,
  ): Promise<Record<string, any>> {
    const me = await this.requireSyncedUser(currentUser);
    await this.notificationModel.updateMany(
      { user_id: me.id, is_read: false },
      { $set: { is_read: true } },
    );

    return {
      success: true,
      message: 'Đã đánh dấu tất cả là đã đọc',
    };
  }

  // ==================== INTERNAL HELPERS ====================

  private async getFeed(
    user: Partial<User> & { id: string },
    query: { limit?: string; page?: string; mode?: string },
  ) {
    const perPage = Math.min(50, Math.max(1, Number.parseInt(String(query.limit ?? '10'), 10) || 10));
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const mode = query.mode ? String(query.mode).trim() : 'all';
    const skip = (page - 1) * perPage;

    const follows = await this.followModel.collection
      .find({ follower_id: user.id }, { projection: { following_id: 1 }, promoteLongs: false } as any)
      .toArray();
    const feedUserIds = Array.from(new Set([user.id, ...follows.map((f) => String(f.following_id))]));

    const primaryFilter = { deleted_at: null, user_id: { $in: feedUserIds } };
    const [primaryTotal, primaryPosts] = await Promise.all([
      this.postModel.collection.countDocuments(primaryFilter),
      this.postModel.collection
        .find(primaryFilter, { promoteLongs: false } as any)
        .sort({ created_at: -1 })
        .skip(skip)
        .limit(perPage)
        .toArray(),
    ]);

    if (primaryTotal === 0 && mode === 'all') {
      const discoveryFilter = { deleted_at: null, visibility: 'public' };
      const [discTotal, discPosts] = await Promise.all([
        this.postModel.collection.countDocuments(discoveryFilter),
        this.postModel.collection
          .find(discoveryFilter, { promoteLongs: false } as any)
          .sort({ created_at: -1 })
          .skip(skip)
          .limit(perPage)
          .toArray(),
      ]);
      const data = await this.hydratePostList(discPosts, user.id);
      return buildLaravelPaginator(data, discTotal, page, perPage, '/api/social/posts');
    }

    const data = await this.hydratePostList(primaryPosts, user.id);
    return buildLaravelPaginator(data, primaryTotal, page, perPage, '/api/social/posts');
  }

  private async searchPosts(
    user: Partial<User> & { id: string },
    query: { q?: string; tag?: string; location_id?: string; limit?: string; page?: string },
  ) {
    const perPage = Math.min(50, Math.max(1, Number.parseInt(String(query.limit ?? '15'), 10) || 15));
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const skip = (page - 1) * perPage;

    const filter: Record<string, any> = { deleted_at: null, visibility: 'public' };

    const rawTag = query.tag !== undefined ? String(query.tag).trim() : '';
    if (rawTag.length > 0) {
      const tagDoc = await this.tagModel.collection.findOne(
        { name: rawTag.toLowerCase() },
        { promoteLongs: false } as any,
      );
      if (!tagDoc) {
        return buildLaravelPaginator([], 0, page, perPage, '/api/social/posts');
      }
      filter.tag_ids = tagDoc.id;
    }

    const rawLoc = query.location_id !== undefined ? String(query.location_id).trim() : '';
    if (rawLoc.length > 0 && /^-?\d+$/.test(rawLoc)) {
      filter.location_id = Number(rawLoc);
    }

    const rawQ = query.q !== undefined ? String(query.q).trim() : '';
    if (rawQ.length > 0) {
      const rx = new RegExp(escapeRegExp(rawQ), 'i');
      const matchedUsers = await this.userModel
        .find({ display_name: rx }, { id: 1 })
        .lean();
      filter.$or = [
        { content: rx },
        ...(matchedUsers.length > 0 ? [{ user_id: { $in: matchedUsers.map((u) => u.id) } }] : []),
      ];
    }

    const [total, posts] = await Promise.all([
      this.postModel.collection.countDocuments(filter),
      this.postModel.collection
        .find(filter, { promoteLongs: false } as any)
        .sort({ created_at: -1 })
        .skip(skip)
        .limit(perPage)
        .toArray(),
    ]);

    const data = await this.hydratePostList(posts, user.id);
    return buildLaravelPaginator(data, total, page, perPage, '/api/social/posts');
  }

  /**
   * Resolves lowercase tags safely outside business transactions, allocating BSON Long IDs
   * via CounterService only when a normalized tag does not yet exist.
   */
  private async firstOrCreateTags(tagNames: string[]): Promise<Long[]> {
    const resultIds: Long[] = [];
    const seenKeys = new Set<string>();

    for (const rawName of tagNames) {
      const trimmed = String(rawName ?? '').trim();
      const lowerName = trimmed.toLowerCase();
      if (!lowerName || seenKeys.has(lowerName)) continue;

      let tagDoc = await this.tagModel.collection.findOne(
        { name: lowerName },
        { promoteLongs: false } as any,
      );

      if (!tagDoc) {
        const allocatedId = await this.counterService.nextBigIntId('tags');
        await this.tagModel.collection.updateOne(
          { name: lowerName },
          {
            $setOnInsert: {
              id: allocatedId,
              name: lowerName,
              display_name: trimmed,
              type: 'category',
              created_at: new Date(),
            },
          },
          { upsert: true },
        );
        tagDoc = await this.tagModel.collection.findOne(
          { name: lowerName },
          { promoteLongs: false } as any,
        );
      }

      if (tagDoc) {
        seenKeys.add(lowerName);
        resultIds.push(this.counterService.toBsonLong(tagDoc.id));
      }
    }

    return resultIds;
  }

  private async hydratePostList(
    posts: Record<string, any>[],
    currentUserId: string | null,
    options: { includeRelationFlags?: boolean } = {},
  ): Promise<Record<string, any>[]> {
    if (posts.length === 0) return [];
    const includeFlags = options.includeRelationFlags !== false && currentUserId !== null;

    const userIds = Array.from(new Set(posts.map((p) => String(p.user_id)).filter(Boolean)));
    const locationIds = Array.from(
      new Set(
        posts
          .map((p) => p.location_id)
          .filter((id) => id !== null && id !== undefined)
          .map((id) => Number(id)),
      ),
    );
    const serviceIds = Array.from(
      new Set(posts.map((p) => p.service_id).filter((id): id is string => Boolean(id))),
    );
    const rawTagIds: Long[] = [];
    const seenTagKeys = new Set<string>();
    for (const p of posts) {
      for (const tid of Array.isArray(p.tag_ids) ? p.tag_ids : []) {
        const key = String(tid);
        if (!seenTagKeys.has(key)) {
          seenTagKeys.add(key);
          rawTagIds.push(this.counterService.toBsonLong(tid));
        }
      }
    }
    const postIds = posts.map((p) => String(p.id));

    const [users, profiles, tags, locations, services, likes, follows] = await Promise.all([
      userIds.length > 0 ? this.userModel.find({ id: { $in: userIds } }).lean() : [],
      userIds.length > 0
        ? this.socialProfileModel.find({ user_id: { $in: userIds } }).lean()
        : [],
      rawTagIds.length > 0
        ? this.tagModel.collection
            .find({ id: { $in: rawTagIds } }, { promoteLongs: false } as any)
            .toArray()
        : [],
      locationIds.length > 0 ? this.locationModel.find({ id: { $in: locationIds } }).lean() : [],
      serviceIds.length > 0
        ? this.serviceModel.find({ id: { $in: serviceIds }, deleted_at: null }).lean()
        : [],
      includeFlags && currentUserId
        ? this.likeModel.collection
            .find(
              { user_id: currentUserId, post_id: { $in: postIds } },
              { projection: { post_id: 1 }, promoteLongs: false } as any,
            )
            .toArray()
        : [],
      includeFlags && currentUserId && userIds.length > 0
        ? this.followModel.collection
            .find(
              { follower_id: currentUserId, following_id: { $in: userIds } },
              { projection: { following_id: 1 }, promoteLongs: false } as any,
            )
            .toArray()
        : [],
    ]);

    const maps: HydratePostMaps = {
      userMap: new Map(users.map((u) => [u.id, u])),
      profileMap: new Map(profiles.map((p) => [p.user_id, p])),
      tagMap: new Map(tags.map((t) => [String(t.id), t])),
      locationMap: new Map(locations.map((l) => [Number(l.id), l])),
      serviceMap: new Map(services.map((s) => [s.id, s])),
      likedPostIds: new Set(likes.map((l) => String(l.post_id))),
      followingUserIds: new Set(follows.map((f) => String(f.following_id))),
      includeLikedAndFollowing: includeFlags,
    };

    return posts.map((post) =>
      serializeHydratedPost(post, maps, this.appUrl, (v) =>
        this.counterService.serializeBigIntId(v),
      ),
    );
  }

  private async hydrateCommentsList(
    comments: Record<string, any>[],
    options: { includePost: boolean },
  ): Promise<Record<string, any>[]> {
    if (comments.length === 0) return [];

    const postIds = options.includePost
      ? Array.from(new Set(comments.map((c) => String(c.post_id)).filter(Boolean)))
      : [];
    const posts =
      postIds.length > 0
        ? await this.postModel.collection
            .find({ id: { $in: postIds }, deleted_at: null }, { promoteLongs: false } as any)
            .toArray()
        : [];
    const postMap = options.includePost
      ? new Map(posts.map((p) => [String(p.id), p]))
      : undefined;

    const userIds = Array.from(
      new Set([
        ...comments.map((c) => String(c.user_id)).filter(Boolean),
        ...posts.map((p) => String(p.user_id)).filter(Boolean),
      ]),
    );
    const serviceIds = Array.from(
      new Set(comments.map((c) => c.service_id).filter((id): id is string => Boolean(id))),
    );

    const [users, services] = await Promise.all([
      userIds.length > 0 ? this.userModel.find({ id: { $in: userIds } }).lean() : [],
      serviceIds.length > 0
        ? this.serviceModel.find({ id: { $in: serviceIds }, deleted_at: null }).lean()
        : [],
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const serviceMap = new Map(services.map((s) => [s.id, s]));

    return comments.map((comment) =>
      serializeHydratedComment(comment, { userMap, serviceMap, postMap }, this.appUrl),
    );
  }

  private async paginateUsersWithFollowStatus(
    currentUserId: string,
    filter: Record<string, any>,
    page: number,
    perPage: number,
    path: string,
  ) {
    const skip = (page - 1) * perPage;
    const [total, users] = await Promise.all([
      this.userModel.countDocuments(filter),
      this.userModel.find(filter).skip(skip).limit(perPage).lean(),
    ]);

    const targetIds = users.map((u) => u.id);
    const [profiles, follows] = await Promise.all([
      targetIds.length > 0
        ? this.socialProfileModel.find({ user_id: { $in: targetIds } }).lean()
        : [],
      targetIds.length > 0
        ? this.followModel.collection
            .find(
              { follower_id: currentUserId, following_id: { $in: targetIds } },
              { projection: { following_id: 1 }, promoteLongs: false } as any,
            )
            .toArray()
        : [],
    ]);

    const profileMap = new Map(profiles.map((p) => [p.user_id, p]));
    const followingSet = new Set(follows.map((f) => String(f.following_id)));

    const serialized = users.map((u) =>
      serializeSocialUser(u, profileMap.get(u.id) ?? null, this.appUrl, {
        isFollowing: followingSet.has(u.id),
      }),
    );

    return buildLaravelPaginator(serialized, total, page, perPage, path);
  }

  private async createNotificationInSession(
    session: ClientSession,
    input: {
      id: string;
      user_id: string;
      sender_id: string;
      type: 'like' | 'comment' | 'follow' | 'reply' | 'mention';
      post_id?: string | null;
      comment_id?: string | null;
      data?: Record<string, any> | null;
    },
  ): Promise<void> {
    if (input.user_id === input.sender_id) {
      return;
    }

    await this.notificationModel.create(
      [
        {
          id: input.id,
          user_id: input.user_id,
          sender_id: input.sender_id,
          type: input.type,
          post_id: input.post_id ?? null,
          comment_id: input.comment_id ?? null,
          data: input.data ?? null,
          is_read: false,
        },
      ],
      { session },
    );
  }

  private async requireSyncedUser(
    currentUser: Record<string, any> | null | undefined,
  ): Promise<Partial<User> & { id: string }> {
    if (!currentUser?.id) {
      throw new UnauthorizedException({
        success: false,
        message: 'Tài khoản chưa được đồng bộ. Vui lòng đăng nhập lại.',
      });
    }
    const plain =
      typeof (currentUser as any).toObject === 'function'
        ? (currentUser as any).toObject()
        : currentUser;
    return {
      ...plain,
      id: String(currentUser.id),
    };
  }
}
