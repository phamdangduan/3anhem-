import { Connection, Schema } from 'mongoose';
import { UserSchema } from '../modules/auth/schemas/user.schema';
import { AutomationLogSchema } from '../modules/automation/schemas/automation-log.schema';
import { BookingSchema } from '../modules/booking/schemas/booking.schema';
import { QuarantinedBookingSchema } from '../modules/booking/schemas/quarantined-booking.schema';
import { CategorySchema } from '../modules/catalog/schemas/category.schema';
import { LocationSchema } from '../modules/catalog/schemas/location.schema';
import { ConversationSchema } from '../modules/chat/schemas/conversation.schema';
import { MessageSchema } from '../modules/chat/schemas/message.schema';
import { CounterSchema } from '../modules/counter/schemas/counter.schema';
import { CouponUserSchema } from '../modules/coupon/schemas/coupon-user.schema';
import { CouponSchema } from '../modules/coupon/schemas/coupon.schema';
import { OutboxEventSchema } from '../modules/outbox/schemas/outbox-event.schema';
import { ProviderProfileSchema } from '../modules/profile/schemas/provider-profile.schema';
import { TouristProfileSchema } from '../modules/profile/schemas/tourist-profile.schema';
import { UserBehaviorSchema } from '../modules/recommendation/schemas/user-behavior.schema';
import { UserRecommendationSchema } from '../modules/recommendation/schemas/user-recommendation.schema';
import { ReportSchema } from '../modules/report/schemas/report.schema';
import { ReviewSchema } from '../modules/review/schemas/review.schema';
import { HotelRoomTypeSchema } from '../modules/service/schemas/hotel-room-type.schema';
import { ServiceAvailabilitySchema } from '../modules/service/schemas/service-availability.schema';
import { ServiceSchema } from '../modules/service/schemas/service.schema';
import { CommentSchema } from '../modules/social/schemas/comment.schema';
import { FollowSchema } from '../modules/social/schemas/follow.schema';
import { LikeSchema } from '../modules/social/schemas/like.schema';
import { PostSchema } from '../modules/social/schemas/post.schema';
import { SocialNotificationSchema } from '../modules/social/schemas/social-notification.schema';
import { SocialProfileSchema } from '../modules/social/schemas/social-profile.schema';
import { TagSchema } from '../modules/social/schemas/tag.schema';
import { SystemHolidaySchema } from '../modules/system-config/schemas/system-holiday.schema';
import { SystemSettingSchema } from '../modules/system-config/schemas/system-setting.schema';
import { ServiceUpsellSchema } from '../modules/upsell/schemas/service-upsell.schema';
import { WalletTransactionSchema } from '../modules/wallet/schemas/wallet-transaction.schema';
import { WalletSchema } from '../modules/wallet/schemas/wallet.schema';
import { WithdrawalRequestSchema } from '../modules/wallet/schemas/withdrawal-request.schema';

export interface SchemaEntry {
  collection: string;
  modelName: string;
  schema: Schema;
}

/**
 * Authoritative registry of all 34 MongoDB collections defined in NESTJS schemas.
 */
export const SCHEMA_REGISTRY: readonly SchemaEntry[] = [
  { collection: 'users', modelName: 'User', schema: UserSchema },
  { collection: 'provider_profiles', modelName: 'ProviderProfile', schema: ProviderProfileSchema },
  { collection: 'tourist_profiles', modelName: 'TouristProfile', schema: TouristProfileSchema },
  { collection: 'locations', modelName: 'Location', schema: LocationSchema },
  { collection: 'categories', modelName: 'Category', schema: CategorySchema },
  { collection: 'system_holidays', modelName: 'SystemHoliday', schema: SystemHolidaySchema },
  { collection: 'system_settings', modelName: 'SystemSetting', schema: SystemSettingSchema },
  { collection: 'services', modelName: 'Service', schema: ServiceSchema },
  { collection: 'hotel_room_types', modelName: 'HotelRoomType', schema: HotelRoomTypeSchema },
  {
    collection: 'service_availabilities',
    modelName: 'ServiceAvailability',
    schema: ServiceAvailabilitySchema,
  },
  { collection: 'service_upsells', modelName: 'ServiceUpsell', schema: ServiceUpsellSchema },
  { collection: 'coupons', modelName: 'Coupon', schema: CouponSchema },
  { collection: 'coupon_users', modelName: 'CouponUser', schema: CouponUserSchema },
  { collection: 'wallets', modelName: 'Wallet', schema: WalletSchema },
  {
    collection: 'wallet_transactions',
    modelName: 'WalletTransaction',
    schema: WalletTransactionSchema,
  },
  {
    collection: 'withdrawal_requests',
    modelName: 'WithdrawalRequest',
    schema: WithdrawalRequestSchema,
  },
  { collection: 'bookings', modelName: 'Booking', schema: BookingSchema },
  {
    collection: 'quarantined_bookings',
    modelName: 'QuarantinedBooking',
    schema: QuarantinedBookingSchema,
  },
  { collection: 'reviews', modelName: 'Review', schema: ReviewSchema },
  { collection: 'reports', modelName: 'Report', schema: ReportSchema },
  { collection: 'posts', modelName: 'Post', schema: PostSchema },
  { collection: 'comments', modelName: 'Comment', schema: CommentSchema },
  { collection: 'likes', modelName: 'Like', schema: LikeSchema },
  { collection: 'follows', modelName: 'Follow', schema: FollowSchema },
  { collection: 'tags', modelName: 'Tag', schema: TagSchema },
  { collection: 'social_profiles', modelName: 'SocialProfile', schema: SocialProfileSchema },
  {
    collection: 'social_notifications',
    modelName: 'SocialNotification',
    schema: SocialNotificationSchema,
  },
  { collection: 'conversations', modelName: 'Conversation', schema: ConversationSchema },
  { collection: 'messages', modelName: 'Message', schema: MessageSchema },
  { collection: 'user_behaviors', modelName: 'UserBehavior', schema: UserBehaviorSchema },
  {
    collection: 'user_recommendations',
    modelName: 'UserRecommendation',
    schema: UserRecommendationSchema,
  },
  { collection: 'automation_logs', modelName: 'AutomationLog', schema: AutomationLogSchema },
  { collection: 'counters', modelName: 'Counter', schema: CounterSchema },
  { collection: 'outbox_events', modelName: 'OutboxEvent', schema: OutboxEventSchema },
] as const;

export interface IndexSyncSummary {
  collectionsEnsured: number;
  indexesSynced: Record<string, string[]>;
}

/**
 * Ensures all 34 MongoDB collections exist and synchronizes Mongoose schema indexes
 * before transactional batches insert documents.
 */
export async function ensureAllCollectionsAndIndexes(conn: Connection): Promise<IndexSyncSummary> {
  const db = conn.db;
  if (!db) {
    throw new Error('MongoDB native Db handle is unavailable on Mongoose connection.');
  }

  const existingInfos = await db.listCollections({}, { nameOnly: true }).toArray();
  const existingNames = new Set(existingInfos.map((c) => c.name));
  const indexesSynced: Record<string, string[]> = {};

  for (const entry of SCHEMA_REGISTRY) {
    if (!existingNames.has(entry.collection)) {
      await db.createCollection(entry.collection);
    }

    const model = conn.models[entry.modelName] || conn.model(entry.modelName, entry.schema);
    await model.syncIndexes();

    const indexDocs = await db.collection(entry.collection).indexes();
    indexesSynced[entry.collection] = indexDocs.map((idx) => idx.name ?? 'unnamed');
  }

  return {
    collectionsEnsured: SCHEMA_REGISTRY.length,
    indexesSynced,
  };
}
