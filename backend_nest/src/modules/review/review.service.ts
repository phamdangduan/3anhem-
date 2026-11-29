import {
  ForbiddenException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { throwLaravelValidationError } from '../../common/utils/laravel-validation.util';
import { escapeRegExp, resolveMediaUrl, toIsoTimestamp } from '../../common/utils/string.util';
import { MongoTransactionRunner } from '../../database/mongo-transaction.runner';
import { serializeUser, User, UserDocument } from '../auth/schemas/user.schema';
import { BookingService } from '../booking/booking.service';
import { Booking, BookingDocument } from '../booking/schemas/booking.schema';
import { ProviderProfile, ProviderProfileDocument } from '../profile/schemas/provider-profile.schema';
import { Service, ServiceDocument } from '../service/schemas/service.schema';
import {
  AdminReviewQuery,
  parseCreateBookingReviewPayload,
  parseCreateServiceFeedbackPayload,
  parseReplyReviewPayload,
} from './dto/review.dto';
import { Review, ReviewDocument, serializeReview } from './schemas/review.schema';

@Injectable()
export class ReviewService {
  private readonly logger = new Logger(ReviewService.name);
  private readonly appUrl: string;

  constructor(
    @InjectModel(Review.name) private readonly reviewModel: Model<ReviewDocument>,
    @InjectModel(Booking.name) private readonly bookingModel: Model<BookingDocument>,
    @InjectModel(Service.name) private readonly serviceModel: Model<ServiceDocument>,
    @InjectModel(ProviderProfile.name)
    private readonly providerProfileModel: Model<ProviderProfileDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly bookingService: BookingService,
    private readonly transactionRunner: MongoTransactionRunner,
    private readonly configService: ConfigService,
  ) {
    this.appUrl = this.configService.get<string>('APP_URL', '');
  }

  /**
   * GET /api/general/get/services/:id/feedbacks
   * Matches Laravel ServiceFeedbackController::index.
   */
  async listPublicFeedbacks(serviceId: string): Promise<Record<string, any>> {
    const reviews = await this.reviewModel
      .find({ service_id: serviceId })
      .sort({ created_at: -1 })
      .lean();

    const userMap = await this.loadUserMap(reviews.map((r) => r.user_id));

    const data = reviews.map((review) => {
      const userDoc = review.user_id ? userMap.get(review.user_id) : undefined;
      return serializeReview({
        ...review,
        user: userDoc ? this.serializePublicReviewer(userDoc) : null,
      });
    });

    return {
      success: true,
      data,
    };
  }

  /**
   * POST /api/reviews
   * Matches Laravel General\ReviewController::store + Quarantine 422 protection.
   */
  async createBookingReview(userId: string, body: unknown): Promise<Record<string, any>> {
    const parsed = parseCreateBookingReviewPayload(body);

    // Protect read-only quarantined legacy bookings cleanly with 422 LEGACY_ANOMALOUS_RECORD
    await this.bookingService.assertNotQuarantined(parsed.booking_id);

    const booking = await this.bookingModel.findOne({ id: parsed.booking_id }).lean();
    if (!booking) {
      throwLaravelValidationError(
        { booking_id: ['Đơn đặt chỗ không tồn tại hoặc không hợp lệ.'] },
        'Dữ liệu không hợp lệ',
      );
    }

    if (booking.user_id !== userId) {
      throw new ForbiddenException({
        success: false,
        message: 'Bạn không thể đánh giá đơn hàng này.',
      });
    }

    try {
      const savedReview = await this.transactionRunner.runInTransaction(async (session) => {
        const [created] = await this.reviewModel.create(
          [
            {
              id: uuidv4(),
              booking_id: booking.id,
              service_id: booking.service_id,
              user_id: userId,
              rating: parsed.rating,
              rating_cleanliness: null,
              rating_service: null,
              rating_value: null,
              content: parsed.content,
              images: parsed.images,
              is_verified: false,
              provider_reply: null,
              provider_reply_at: null,
            },
          ],
          { session },
        );

        await this.recomputeServiceRatingInSession(session, booking.service_id);
        return created.toObject();
      });

      this.logger.log(`New review submitted for service ${booking.service_id} by user ${userId}`);

      return {
        success: true,
        message: 'Cảm ơn bạn đã đánh giá!',
        data: serializeReview(savedReview),
      };
    } catch (err) {
      if (err instanceof HttpException) {
        throw err;
      }
      const message = err instanceof Error ? err.message : 'Lỗi không xác định';
      this.logger.error(`Create booking review failed: ${message}`);
      throw new InternalServerErrorException({
        success: false,
        message: `Lỗi: ${message}`,
      });
    }
  }

  /**
   * POST /api/services/:id/feedbacks
   * Matches Laravel ServiceFeedbackController::store with explicit 422 error map.
   */
  async createServiceFeedback(
    authUser: Record<string, any> | null | undefined,
    firebaseUid: string | undefined,
    serviceId: string,
    body: unknown,
  ): Promise<Record<string, any>> {
    const parsed = parseCreateServiceFeedbackPayload(body);

    const service = await this.serviceModel.findOne({ id: serviceId, deleted_at: null }).lean();
    if (!service) {
      throw new NotFoundException({
        success: false,
        message: 'Dịch vụ không tồn tại',
      });
    }

    const userDoc =
      (authUser?.id
        ? await this.userModel.findOne({ id: String(authUser.id) }).lean()
        : null) ??
      (firebaseUid ? await this.userModel.findOne({ firebase_uid: firebaseUid }).lean() : null);

    if (!userDoc) {
      throw new UnauthorizedException({
        success: false,
        message: 'Người dùng chưa đồng bộ',
      });
    }

    const savedFeedback = await this.transactionRunner.runInTransaction(async (session) => {
      const [created] = await this.reviewModel.create(
        [
          {
            id: uuidv4(),
            booking_id: null,
            service_id: service.id,
            user_id: userDoc.id,
            rating: parsed.rating,
            rating_cleanliness: null,
            rating_service: null,
            rating_value: null,
            content: parsed.content,
            images: [],
            is_verified: false,
            provider_reply: null,
            provider_reply_at: null,
          },
        ],
        { session },
      );

      await this.recomputeServiceRatingInSession(session, service.id);
      return created.toObject();
    });

    return {
      success: true,
      message: 'Đánh giá thành công',
      data: serializeReview({
        ...savedFeedback,
        user: this.serializePublicReviewer(userDoc),
      }),
    };
  }

  /**
   * GET /api/provider/reviews
   * Matches Laravel Provider\ReviewController::index.
   */
  async listProviderReviews(userId: string): Promise<Record<string, any>> {
    const provider = await this.providerProfileModel.findOne({ user_id: userId }).lean();
    if (!provider) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy hồ sơ nhà cung cấp.',
      });
    }

    const providerServices = await this.serviceModel
      .find({ provider_id: provider.id, deleted_at: null })
      .lean();
    const serviceIds = providerServices.map((s) => s.id);
    const serviceMap = new Map(providerServices.map((s) => [s.id, s]));

    if (serviceIds.length === 0) {
      return {
        success: true,
        data: [],
      };
    }

    const reviews = await this.reviewModel
      .find({ service_id: { $in: serviceIds } })
      .sort({ created_at: -1 })
      .lean();

    const userMap = await this.loadUserMap(reviews.map((r) => r.user_id));

    const data = reviews.map((review) => {
      const userDoc = review.user_id ? userMap.get(review.user_id) : undefined;
      const serviceDoc = review.service_id ? serviceMap.get(review.service_id) : undefined;
      return serializeReview({
        ...review,
        user: userDoc ? this.serializeSafeUser(userDoc) : null,
        service: serviceDoc ? this.serializeServiceSummary(serviceDoc) : null,
      });
    });

    return {
      success: true,
      data,
    };
  }

  /**
   * POST /api/provider/reviews/:id/reply
   * Matches Laravel Provider\ReviewController::reply (HTTP 200).
   */
  async replyProviderReview(
    userId: string,
    reviewId: string,
    body: unknown,
  ): Promise<Record<string, any>> {
    const provider = await this.providerProfileModel.findOne({ user_id: userId }).lean();
    const review = await this.reviewModel.findOne({ id: reviewId }).lean();
    if (!review) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đánh giá',
      });
    }

    const service = await this.serviceModel
      .findOne({ id: review.service_id, deleted_at: null })
      .lean();
    if (!provider || !service || service.provider_id !== provider.id) {
      throw new ForbiddenException({
        success: false,
        message: 'Không có quyền trả lời đánh giá này.',
      });
    }

    const parsed = parseReplyReviewPayload(body);

    const updated = await this.reviewModel
      .findOneAndUpdate(
        { id: reviewId },
        {
          $set: {
            provider_reply: parsed.reply,
            provider_reply_at: new Date(),
          },
        },
        { returnDocument: 'after' },
      )
      .lean();

    if (!updated) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đánh giá',
      });
    }

    const userDoc = updated.user_id ? await this.userModel.findOne({ id: updated.user_id }).lean() : null;

    return {
      success: true,
      message: 'Đã gửi phản hồi thành công.',
      data: serializeReview({
        ...updated,
        user: userDoc ? this.serializeSafeUser(userDoc) : null,
        service: this.serializeServiceSummary(service),
      }),
    };
  }

  /**
   * GET /api/admin/reviews
   * Matches Laravel Admin\ReviewController::index (rating, replied, search, pagination).
   */
  async listAdminReviews(query: AdminReviewQuery): Promise<Record<string, any>> {
    const filter: Record<string, any> = {};

    const rawRating = query.rating !== undefined ? String(query.rating).trim() : '';
    if (rawRating.length > 0) {
      const numericRating = Number(rawRating);
      if (Number.isInteger(numericRating)) {
        filter.rating = numericRating;
      } else {
        filter.id = '__no_matching_rating__';
      }
    }

    if (query.replied === 'true') {
      filter.provider_reply = { $ne: null };
    } else if (query.replied === 'false') {
      filter.provider_reply = null;
    }

    const search = query.search !== undefined ? String(query.search).trim() : '';
    if (search.length > 0) {
      const rx = new RegExp(escapeRegExp(search), 'i');
      const [matchingUsers, matchingServices] = await Promise.all([
        this.userModel
          .find({ $or: [{ display_name: rx }, { email: rx }] }, { id: 1 })
          .lean(),
        this.serviceModel.find({ name: rx, deleted_at: null }, { id: 1 }).lean(),
      ]);

      const orConditions: Record<string, any>[] = [{ content: rx }];
      if (matchingUsers.length > 0) {
        orConditions.push({ user_id: { $in: matchingUsers.map((u) => u.id) } });
      }
      if (matchingServices.length > 0) {
        orConditions.push({ service_id: { $in: matchingServices.map((s) => s.id) } });
      }
      filter.$or = orConditions;
    }

    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const perPage = Math.min(
      100,
      Math.max(1, Number.parseInt(String(query.per_page ?? '20'), 10) || 20),
    );
    const skip = (page - 1) * perPage;

    const [total, items] = await Promise.all([
      this.reviewModel.countDocuments(filter),
      this.reviewModel
        .find(filter)
        .sort({ created_at: -1 })
        .skip(skip)
        .limit(perPage)
        .lean(),
    ]);

    const userIds = Array.from(new Set(items.map((r) => r.user_id).filter(Boolean)));
    const serviceIds = Array.from(new Set(items.map((r) => r.service_id).filter(Boolean)));
    const bookingIds = Array.from(
      new Set(items.map((r) => r.booking_id).filter((id): id is string => Boolean(id))),
    );

    const [users, services, bookings] = await Promise.all([
      userIds.length > 0 ? this.userModel.find({ id: { $in: userIds } }).lean() : [],
      serviceIds.length > 0
        ? this.serviceModel.find({ id: { $in: serviceIds }, deleted_at: null }).lean()
        : [],
      bookingIds.length > 0 ? this.bookingModel.find({ id: { $in: bookingIds } }).lean() : [],
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const serviceMap = new Map(services.map((s) => [s.id, s]));
    const bookingMap = new Map(bookings.map((b) => [b.id, b]));

    const data = items.map((review) => {
      const userDoc = review.user_id ? userMap.get(review.user_id) : undefined;
      const serviceDoc = review.service_id ? serviceMap.get(review.service_id) : undefined;
      const bookingDoc = review.booking_id ? bookingMap.get(review.booking_id) : undefined;

      return serializeReview({
        ...review,
        user: userDoc
          ? {
              id: userDoc.id,
              display_name: userDoc.display_name,
              email: userDoc.email,
              avatar_url: resolveMediaUrl(userDoc.avatar_url ?? null, this.appUrl),
            }
          : null,
        service: serviceDoc
          ? {
              id: serviceDoc.id,
              name: serviceDoc.name,
              slug: serviceDoc.slug,
            }
          : null,
        booking: bookingDoc
          ? {
              id: bookingDoc.id,
              booking_code: bookingDoc.booking_code,
            }
          : null,
      });
    });

    return {
      success: true,
      data,
      meta: {
        current_page: page,
        last_page: Math.max(1, Math.ceil(total / perPage)),
        per_page: perPage,
        total,
      },
    };
  }

  /**
   * POST /api/admin/reviews/:id/reply
   * Matches Laravel Admin\ReviewController::reply (HTTP 200).
   */
  async replyAdminReview(reviewId: string, body: unknown): Promise<Record<string, any>> {
    const parsed = parseReplyReviewPayload(body);

    const updated = await this.reviewModel
      .findOneAndUpdate(
        { id: reviewId },
        {
          $set: {
            provider_reply: parsed.reply,
            provider_reply_at: new Date(),
          },
        },
        { returnDocument: 'after' },
      )
      .lean();

    if (!updated) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đánh giá',
      });
    }

    return {
      success: true,
      message: 'Gửi phản hồi thành công',
      data: serializeReview(updated),
    };
  }

  /**
   * DELETE /api/admin/reviews/:id
   * Matches Laravel Admin\ReviewController::destroy (preserves P5-Q5 quirk:
   * deletes review record WITHOUT recalculating service.rating_avg).
   */
  async deleteAdminReview(reviewId: string): Promise<Record<string, any>> {
    const deleted = await this.reviewModel.findOneAndDelete({ id: reviewId }).lean();
    if (!deleted) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đánh giá',
      });
    }

    return {
      success: true,
      message: 'Đã xóa đánh giá thành công',
    };
  }

  /**
   * Recomputes `service.rating_avg` atomically inside caller's MongoDB session,
   * rounded to 2 decimal places matching PostgreSQL `decimal(3,2)`.
   */
  async recomputeServiceRatingInSession(session: ClientSession, serviceId: string): Promise<number> {
    const ratings = await this.reviewModel
      .find({ service_id: serviceId }, { rating: 1 })
      .session(session)
      .lean();

    const avg =
      ratings.length > 0
        ? ratings.reduce((sum, r) => sum + Number(r.rating ?? 0), 0) / ratings.length
        : 0;
    const rounded = Math.round(avg * 100) / 100;

    await this.serviceModel.updateOne(
      { id: serviceId },
      { $set: { rating_avg: rounded } },
      { session },
    );

    return rounded;
  }

  private async loadUserMap(userIds: Array<string | undefined | null>): Promise<Map<string, Partial<User>>> {
    const distinctIds = Array.from(new Set(userIds.filter((id): id is string => Boolean(id))));
    if (distinctIds.length === 0) {
      return new Map();
    }
    const users = await this.userModel.find({ id: { $in: distinctIds } }).lean();
    return new Map(users.map((u) => [u.id, u]));
  }

  private serializePublicReviewer(user: Partial<User>): Record<string, any> {
    return {
      id: user.id,
      display_name: user.display_name,
      avatar_url: resolveMediaUrl(user.avatar_url ?? null, this.appUrl),
    };
  }

  private serializeSafeUser(user: Partial<User>): Record<string, any> {
    const serialized = serializeUser(user);
    return {
      ...serialized,
      avatar_url: resolveMediaUrl(user.avatar_url ?? null, this.appUrl),
      photoURL: resolveMediaUrl(user.avatar_url ?? null, this.appUrl),
      created_at: toIsoTimestamp(user.created_at),
      updated_at: toIsoTimestamp(user.updated_at),
    };
  }

  private serializeServiceSummary(service: Partial<Service>): Record<string, any> {
    return {
      id: service.id,
      provider_id: service.provider_id,
      name: service.name,
      slug: service.slug,
      type: service.type,
      status: service.status,
      base_price: Number(service.base_price ?? 0),
      rating_avg: Number(service.rating_avg ?? 0),
    };
  }
}
