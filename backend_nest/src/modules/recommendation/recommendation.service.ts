import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Long } from 'mongodb';
import { Model } from 'mongoose';
import { AuthRequestContext } from '../../common/decorators/current-user.decorator';
import { resolveMediaUrl, toIsoTimestamp } from '../../common/utils/string.util';
import { RedisService } from '../../redis/redis.service';
import { User, UserDocument } from '../auth/schemas/user.schema';
import { Location, LocationDocument } from '../catalog/schemas/location.schema';
import { CounterService } from '../counter/counter.service';
import { Service, ServiceDocument } from '../service/schemas/service.schema';
import { ServiceService } from '../service/service.service';
import {
  InternalSaveRecommendationsDto,
  InternalUpsertBehaviorDto,
  TrackBehaviorDto,
} from './dto/recommendation.dto';
import {
  BehaviorServiceType,
  UserBehavior,
  UserBehaviorDocument,
} from './schemas/user-behavior.schema';
import {
  UserRecommendation,
  UserRecommendationDocument,
} from './schemas/user-recommendation.schema';

const HOTEL_TYPE_SYNONYMS = new Set([
  'hotel',
  'khách sạn',
  'homestay',
  'resort',
  'villa',
  'studio',
  'apartment',
  'căn hộ',
  'chỗ ở',
]);

const ACTION_SCORE_WEIGHTS: Record<string, number> = {
  view_service: 15,
  like_post: 8,
  comment_post: 10,
  view_post: 5,
};

@Injectable()
export class RecommendationService {
  private readonly appUrl: string;

  constructor(
    @InjectModel(UserBehavior.name)
    private readonly userBehaviorModel: Model<UserBehaviorDocument>,
    @InjectModel(UserRecommendation.name)
    private readonly userRecommendationModel: Model<UserRecommendationDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Service.name) private readonly serviceModel: Model<ServiceDocument>,
    @InjectModel(Location.name) private readonly locationModel: Model<LocationDocument>,
    private readonly serviceService: ServiceService,
    private readonly counterService: CounterService,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
  ) {
    this.appUrl = this.configService.get<string>('APP_URL', '');
  }

  async trackBehavior(auth: AuthRequestContext, dto: TrackBehaviorDto): Promise<Record<string, any>> {
    const authUser = await this.resolveAuthUser(auth);
    if (!authUser) {
      throw new ForbiddenException({
        success: false,
        message: 'Người dùng chưa được đồng bộ với hệ thống.',
      });
    }

    if (dto.user_id !== authUser.id) {
      throw new ForbiddenException({
        success: false,
        message: 'Bạn không có quyền ghi nhận hành vi cho người dùng khác.',
      });
    }

    let locationId: number | null = dto.location_id ?? null;
    let rawServiceType: string | null = dto.service_type ?? null;

    if (dto.service_id && (locationId === null || !rawServiceType)) {
      const svc = await this.serviceModel
        .findOne({ id: dto.service_id, deleted_at: null })
        .select('location_id type')
        .lean();
      if (svc) {
        if (locationId === null && svc.location_id !== null && svc.location_id !== undefined) {
          locationId = Number(svc.location_id);
        }
        if (!rawServiceType && svc.type) {
          rawServiceType = svc.type;
        }
      }
    }

    const normalizedType = this.normalizeServiceType(rawServiceType);
    const baseWeight = ACTION_SCORE_WEIGHTS[dto.action_type] ?? 1;
    const dwellBoost = dto.dwell_time !== undefined ? Number(dto.dwell_time) / 5 : 0;
    const scoreDelta = Number((baseWeight + dwellBoost).toFixed(2));
    const normalizedTags = this.normalizeTags(dto.tags);

    const metadata: Record<string, any> = {};
    if (dto.comment_text !== undefined) metadata.comment_text = dto.comment_text;
    if (dto.dwell_time !== undefined) metadata.dwell_time = Number(dto.dwell_time);
    if (dto.service_id) metadata.service_id = dto.service_id;
    if (dto.post_id) metadata.post_id = dto.post_id;

    await this.upsertBehaviorDoc({
      user_id: dto.user_id,
      action_type: dto.action_type,
      location_id: locationId,
      service_type: normalizedType,
      service_id: dto.service_id ?? null,
      post_id: dto.post_id ?? null,
      tag_id: null,
      scoreDelta,
      tags: normalizedTags,
      metadata: Object.keys(metadata).length > 0 ? metadata : null,
    });

    if (locationId !== null) {
      await this.processBulkRecommendations();
    }

    return { success: true };
  }

  async getRecommendations(auth: AuthRequestContext): Promise<Record<string, any>> {
    const authUser = await this.resolveAuthUser(auth);
    if (!authUser) {
      throw new NotFoundException({
        success: false,
        message: 'User not found',
      });
    }

    const recommendation = await this.userRecommendationModel
      .findOne({ user_id: authUser.id })
      .sort({ updated_at: -1 })
      .lean();

    if (!recommendation) {
      return {
        success: true,
        data: null,
        message: 'No recommendations yet',
      };
    }

    const suggested = Array.isArray(recommendation.suggested_services)
      ? recommendation.suggested_services
      : [];

    const processedServices = suggested.map((rawItem) => {
      const item = { ...(rawItem ?? {}) } as Record<string, any>;
      const media = Array.isArray(item.media) ? item.media : [];
      const coverEntry =
        media.find((m: any) => m?.is_cover === true || m?.is_cover === 1) ?? media[0] ?? null;

      const resolvedCover = coverEntry?.url
        ? resolveMediaUrl(coverEntry.url, this.appUrl)
        : item.cover_image
          ? resolveMediaUrl(item.cover_image, this.appUrl)
          : null;

      return {
        ...item,
        cover_image: resolvedCover,
      };
    });

    const location =
      recommendation.location_id !== null && recommendation.location_id !== undefined
        ? await this.locationModel.findOne({ id: Number(recommendation.location_id) }).lean()
        : null;

    return {
      success: true,
      data: {
        location_name: location?.name ?? 'địa điểm bạn vừa xem',
        suggested_services: processedServices,
        updated_at: toIsoTimestamp(recommendation.updated_at),
      },
    };
  }

  // ==================== INTERNAL / N8N BULK ENGINE ====================

  async processBulkRecommendations(): Promise<Record<string, any>> {
    const pendingUserIds: string[] = await this.userBehaviorModel
      .distinct('user_id', { is_pending: true })
      .exec();

    if (pendingUserIds.length === 0) {
      return {
        success: true,
        message: 'No pending behaviors',
        processed_users: 0,
      };
    }

    let processedUsers = 0;

    for (const userId of pendingUserIds) {
      const bestInterest = await this.userBehaviorModel.collection.findOne(
        {
          user_id: userId,
          location_id: { $ne: null },
        },
        {
          sort: { score: -1, updated_at: -1 },
          promoteLongs: false,
        } as any,
      );

      if (!bestInterest || Number(bestInterest.score ?? 0) < 30) {
        await this.userBehaviorModel.updateMany(
          { user_id: userId, is_pending: true },
          { $set: { is_pending: false, updated_at: new Date() } },
        );
        continue;
      }

      const locationId = Number(bestInterest.location_id);
      const serviceType = (bestInterest.service_type as string | null) ?? null;

      const currentRec = await this.userRecommendationModel.findOne({ user_id: userId }).lean();
      if (
        currentRec &&
        Number(currentRec.location_id) === locationId &&
        Array.isArray(currentRec.suggested_services) &&
        currentRec.suggested_services.length > 0
      ) {
        await this.userBehaviorModel.updateMany(
          { user_id: userId, is_pending: true },
          { $set: { is_pending: false, updated_at: new Date() } },
        );
        continue;
      }

      const isTourAnchor = serviceType === 'tour';
      const crossTypes = isTourAnchor ? ['hotel', 'homestay'] : ['tour'];
      const sameTypes = isTourAnchor ? ['tour'] : ['hotel', 'homestay'];

      const [crossDocs, sameDocs] = await Promise.all([
        this.serviceModel
          .find({
            location_id: locationId,
            type: { $in: crossTypes },
            status: 'active',
            deleted_at: null,
          })
          .sort({ rating_avg: -1, total_bookings: -1 })
          .limit(3)
          .lean(),
        this.serviceModel
          .find({
            location_id: locationId,
            type: { $in: sameTypes },
            status: 'active',
            deleted_at: null,
          })
          .sort({ rating_avg: -1, total_bookings: -1 })
          .limit(1)
          .lean(),
      ]);

      const mergedDocs = [...crossDocs, ...sameDocs];
      if (mergedDocs.length > 0) {
        const hydrated = await this.serviceService.hydrateServicesList(mergedDocs as any, {
          coverMediaOnly: true,
          includeLocation: true,
        });

        const suggestedServices = hydrated.map((item) => {
          const media = Array.isArray(item.media) ? item.media : [];
          const coverUrl = media[0]?.url ?? null;
          return {
            ...item,
            cover_image: coverUrl,
          };
        });

        await this.userRecommendationModel.updateOne(
          { user_id: userId },
          {
            $set: {
              location_id: locationId,
              suggested_services: suggestedServices,
              last_anchor_type: serviceType,
              updated_at: new Date(),
            },
          },
          { upsert: true },
        );
        processedUsers += 1;
      }

      await this.userBehaviorModel.updateMany(
        { user_id: userId, is_pending: true },
        { $set: { is_pending: false, updated_at: new Date() } },
      );
    }

    return {
      success: true,
      processed_users: processedUsers,
    };
  }

  async upsertBehaviorInternal(dto: InternalUpsertBehaviorDto): Promise<Record<string, any>> {
    const userId = typeof dto.user_id === 'string' ? dto.user_id.trim() : '';
    if (!userId) {
      throw new BadRequestException({
        success: false,
        message: 'Missing User ID',
      });
    }

    const locationId =
      dto.location_id !== undefined && dto.location_id !== null ? Number(dto.location_id) : null;
    const actionType = dto.action_type?.trim() || 'view_post';
    const normalizedType = this.normalizeServiceType(dto.service_type);
    const normalizedTags = this.normalizeTags(dto.tags);
    const scoreDelta =
      dto.score !== undefined && !Number.isNaN(Number(dto.score)) ? Number(dto.score) : 1;
    const tagIdLong = this.parseOptionalBsonLong(dto.tag_id, 'tag_id');

    const saved = await this.upsertBehaviorDoc({
      user_id: userId,
      action_type: actionType,
      location_id: locationId,
      service_type: normalizedType,
      service_id: dto.service_id ?? null,
      post_id: dto.post_id ?? null,
      tag_id: tagIdLong,
      scoreDelta,
      tags: normalizedTags,
      metadata: dto.metadata ?? null,
    });

    return {
      success: true,
      data: this.serializeBehavior(saved),
    };
  }

  async getPendingUsersInternal(): Promise<Array<{ user_id: string }>> {
    const userIds: string[] = await this.userBehaviorModel
      .distinct('user_id', { is_pending: true })
      .exec();
    return userIds.map((user_id) => ({ user_id }));
  }

  async getBestInterestInternal(userId?: string): Promise<Record<string, any> | null> {
    if (!userId || !userId.trim()) {
      return null;
    }

    const best = await this.userBehaviorModel.collection.findOne(
      { user_id: userId.trim() },
      {
        sort: { score: -1, updated_at: -1 },
        promoteLongs: false,
      } as any,
    );

    if (!best) {
      return null;
    }

    let lastType: string | null = null;
    if (best.location_id !== null && best.location_id !== undefined) {
      const svc = await this.serviceModel
        .findOne({ location_id: Number(best.location_id), deleted_at: null })
        .select('type')
        .lean();
      lastType = svc?.type ?? null;
    }

    return {
      ...this.serializeBehavior(best),
      last_type: lastType,
    };
  }

  async saveRecommendationsInternal(
    dto: InternalSaveRecommendationsDto,
  ): Promise<Record<string, any>> {
    const suggested = dto.suggested_services ?? dto.recommendations ?? [];
    const setFields: Record<string, any> = {
      suggested_services: suggested,
      updated_at: new Date(),
    };
    if (dto.location_id !== undefined) {
      setFields.location_id = dto.location_id;
    }
    if (dto.last_anchor_type !== undefined) {
      setFields.last_anchor_type = dto.last_anchor_type;
    }

    await this.userRecommendationModel.updateOne(
      { user_id: dto.user_id },
      { $set: setFields },
      { upsert: true },
    );

    await this.userBehaviorModel.updateMany(
      { user_id: dto.user_id },
      { $set: { is_pending: false, updated_at: new Date() } },
    );

    return { success: true };
  }

  async cleanupInternal(): Promise<Record<string, any>> {
    const cutoff = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const result = await this.userBehaviorModel.deleteMany({
      updated_at: { $lt: cutoff },
    });

    return {
      success: true,
      deleted_count: result.deletedCount ?? 0,
    };
  }

  serializeBehavior(doc: Record<string, any>): Record<string, any> {
    const rawId = doc.id;
    const rawTagId = doc.tag_id;

    return {
      id: rawId !== null && rawId !== undefined ? this.counterService.serializeBigIntId(rawId) : null,
      user_id: doc.user_id,
      action_type: doc.action_type,
      post_id: doc.post_id ?? null,
      tag_id:
        rawTagId !== null && rawTagId !== undefined
          ? this.counterService.serializeBigIntId(rawTagId)
          : null,
      location_id:
        doc.location_id !== null && doc.location_id !== undefined ? Number(doc.location_id) : null,
      service_id: doc.service_id ?? null,
      service_type: doc.service_type ?? null,
      metadata: doc.metadata ?? null,
      score: Number(doc.score ?? 0),
      tags: Array.isArray(doc.tags) ? doc.tags : [],
      is_pending: Boolean(doc.is_pending),
      created_at: toIsoTimestamp(doc.created_at),
      updated_at: toIsoTimestamp(doc.updated_at),
    };
  }

  // ==================== HELPERS ====================

  private async upsertBehaviorDoc(params: {
    user_id: string;
    action_type: string;
    location_id: number | null;
    service_type: BehaviorServiceType | null;
    service_id: string | null;
    post_id: string | null;
    tag_id: Long | null;
    scoreDelta: number;
    tags: any[];
    metadata: Record<string, any> | null;
  }): Promise<Record<string, any>> {
    // Match Laravel BehaviorTrackingController/BehaviorDatabaseController:
    // accumulate score on (user_id, location_id, service_type) and update action_type cleanly.
    const filter = {
      user_id: params.user_id,
      location_id: params.location_id,
      service_type: params.service_type,
    };

    const lockKey = `lock:behavior:${params.user_id}:${String(params.location_id)}:${String(params.service_type)}`;
    const lockToken = await this.acquireBehaviorLock(lockKey);

    try {
      const now = new Date();
      const setOnUpdate: Record<string, any> = {
        action_type: params.action_type,
        is_pending: true,
        updated_at: now,
      };
      if (params.service_id !== null) setOnUpdate.service_id = params.service_id;
      if (params.post_id !== null) setOnUpdate.post_id = params.post_id;
      if (params.tag_id !== null) setOnUpdate.tag_id = params.tag_id;
      if (params.tags.length > 0) setOnUpdate.tags = params.tags;
      if (params.metadata !== null) setOnUpdate.metadata = params.metadata;

      const updated = await this.userBehaviorModel.collection.findOneAndUpdate(
        filter,
        {
          $inc: { score: params.scoreDelta },
          $set: setOnUpdate,
        },
        {
          returnDocument: 'after',
          promoteLongs: false,
        } as any,
      );

      if (updated) {
        return updated as unknown as Record<string, any>;
      }

      const idLong: Long = await this.counterService.nextBigIntId('user_behaviors');
      const newDoc: Record<string, any> = {
        id: idLong,
        user_id: params.user_id,
        action_type: params.action_type,
        post_id: params.post_id,
        tag_id: params.tag_id,
        location_id: params.location_id,
        service_id: params.service_id,
        service_type: params.service_type,
        metadata: params.metadata,
        score: params.scoreDelta,
        tags: params.tags,
        is_pending: true,
        created_at: now,
        updated_at: now,
      };

      await this.userBehaviorModel.collection.insertOne(newDoc);
      return newDoc;
    } finally {
      if (lockToken) {
        await this.redisService.releaseLock(lockKey, lockToken).catch(() => undefined);
      }
    }
  }

  private normalizeServiceType(raw?: string | null): BehaviorServiceType {
    if (!raw || typeof raw !== 'string' || !raw.trim()) {
      return 'tour';
    }
    const lower = raw.trim().toLowerCase();
    for (const hType of HOTEL_TYPE_SYNONYMS) {
      if (lower.includes(hType)) {
        return 'hotel';
      }
    }
    return 'tour';
  }

  private parseOptionalBsonLong(
    raw: number | bigint | string | Long | null | undefined,
    fieldName: string,
  ): Long | null {
    if (raw === undefined || raw === null) {
      return null;
    }
    if (typeof raw === 'string' && raw.trim() === '') {
      return null;
    }
    try {
      return this.counterService.toBsonLong(raw);
    } catch (err) {
      throw new BadRequestException({
        success: false,
        message: `Invalid ${fieldName} Int64 value: ${(err as Error).message}`,
      });
    }
  }

  private normalizeTags(raw: unknown): any[] {
    if (Array.isArray(raw)) {
      return raw;
    }
    return [];
  }

  private async acquireBehaviorLock(lockKey: string): Promise<string | null> {
    for (let attempt = 0; attempt < 20; attempt++) {
      try {
        const token = await this.redisService.acquireLock(lockKey, 3000);
        if (token) return token;
      } catch {
        // Fallback gracefully if Redis lock service is temporarily degraded
        return null;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return null;
  }

  private async resolveAuthUser(auth: AuthRequestContext | null): Promise<{ id: string } | null> {
    if (auth?.user?.id) {
      return { id: String(auth.user.id) };
    }
    if (!auth?.firebaseUid) {
      return null;
    }
    const user = await this.userModel.findOne({ firebase_uid: auth.firebaseUid }).select('id').lean();
    return user ? { id: String(user.id) } : null;
  }
}
