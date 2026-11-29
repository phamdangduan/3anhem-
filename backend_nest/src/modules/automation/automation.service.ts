import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { MongoTransactionRunner } from '../../database/mongo-transaction.runner';
import { RedisService } from '../../redis/redis.service';
import { serializeUser, User, UserDocument } from '../auth/schemas/user.schema';
import { Booking, BookingDocument, serializeBookingBase } from '../booking/schemas/booking.schema';
import { Coupon, CouponDocument, serializeCoupon } from '../coupon/schemas/coupon.schema';
import { OutboxService } from '../outbox/outbox.service';
import { RecommendationService } from '../recommendation/recommendation.service';
import { Service, ServiceDocument } from '../service/schemas/service.schema';
import {
  parseCreateAutomationLogPayload,
  parseCreateN8nCouponPayload,
} from './dto/automation.dto';
import {
  AutomationLog,
  AutomationLogDocument,
  serializeAutomationLog,
} from './schemas/automation-log.schema';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CRON_LOCK_KEY = 'lock:automation:hourly';
const CRON_LOCK_TTL_MS = 55_000;

@Injectable()
export class AutomationService {
  private readonly logger = new Logger(AutomationService.name);
  private readonly frontendUrl: string;

  constructor(
    @InjectModel(AutomationLog.name)
    private readonly automationLogModel: Model<AutomationLogDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Booking.name) private readonly bookingModel: Model<BookingDocument>,
    @InjectModel(Service.name) private readonly serviceModel: Model<ServiceDocument>,
    @InjectModel(Coupon.name) private readonly couponModel: Model<CouponDocument>,
    private readonly recommendationService: RecommendationService,
    private readonly outboxService: OutboxService,
    private readonly transactionRunner: MongoTransactionRunner,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
  ) {
    this.frontendUrl = this.configService.get<string>('FRONTEND_URL', 'http://localhost:3000');
  }

  /**
   * Matches Laravel `routes/console.php`: Schedule::command('automation:process')->hourly() (`0 * * * *`).
   * Protected by Redis distributed lock + atomic conditional MongoDB updates to eliminate duplicate runs across replicas.
   */
  @Cron('0 * * * *', { name: 'system-automation-hourly' })
  async handleHourlyCron(): Promise<string | null> {
    const token = await this.redisService.acquireLock(CRON_LOCK_KEY, CRON_LOCK_TTL_MS);
    if (!token) {
      this.logger.debug('Skipping hourly automation scan: another worker holds lock.');
      return null;
    }

    try {
      return await this.processAutomationScan();
    } finally {
      await this.redisService.releaseLock(CRON_LOCK_KEY, token);
    }
  }

  /**
   * Executes system automation scan cleanly (atomic per-booking claim + AutomationLog + Outbox Email).
   * Zero SMTP / external I/O occurs inside any MongoDB ClientSession transaction.
   */
  async processAutomationScan(): Promise<string> {
    const outputLines: string[] = ['Đang chạy quy trình tự động hóa...'];
    const baseFrontend = (this.frontendUrl || 'http://localhost:3000').replace(/\/+$/, '');

    // 1. Recover abandoned pending bookings (> 1 hour old, not yet reminded)
    const abandonedThreshold = new Date(Date.now() - 60 * 60 * 1000);
    const abandonedBookings = await this.bookingModel
      .find({
        payment_status: 'pending',
        created_at: { $lte: abandonedThreshold },
        last_reminded_at: null,
      })
      .sort({ created_at: 1 })
      .limit(50)
      .lean();

    let recoveredCount = 0;
    if (abandonedBookings.length > 0) {
      const userIds = Array.from(new Set(abandonedBookings.map((b) => b.user_id).filter(Boolean)));
      const serviceIds = Array.from(
        new Set(abandonedBookings.map((b) => b.service_id).filter(Boolean)),
      );
      const [users, services] = await Promise.all([
        userIds.length > 0 ? this.userModel.find({ id: { $in: userIds } }).lean() : [],
        serviceIds.length > 0 ? this.serviceModel.find({ id: { $in: serviceIds } }).lean() : [],
      ]);
      const userMap = new Map(users.map((u) => [u.id, u]));
      const serviceMap = new Map(services.map((s) => [s.id, s]));

      for (const booking of abandonedBookings) {
        const user = userMap.get(booking.user_id);
        const service = serviceMap.get(booking.service_id);
        const email = booking.contact_email || user?.email || 'customer@example.com';
        const displayName = booking.contact_name || user?.display_name || 'Khách hàng';
        const serviceName = service?.name || 'Dịch vụ';
        const idempotencyKey = `automation:abandoned_booking:${booking.id}`;

        const claimed = await this.transactionRunner.runInTransaction(async (session) => {
          const now = new Date();
          const updatedBooking = await this.bookingModel
            .findOneAndUpdate(
              { id: booking.id, last_reminded_at: null },
              { $set: { last_reminded_at: now } },
              { session, returnDocument: 'before' },
            )
            .lean();
          if (!updatedBooking) {
            return false;
          }

          await this.automationLogModel.create(
            [
              {
                id: uuidv4(),
                user_id: booking.user_id ?? null,
                email,
                display_name: displayName,
                campaign_type: 'abandoned_booking',
                service_name: serviceName,
                status: 'sent',
                metadata: {
                  booking_id: booking.id,
                  booking_code: booking.booking_code,
                  total_amount: booking.total_amount,
                },
              },
            ],
            { session },
          );

          await this.outboxService.enqueue(session, {
            idempotency_key: idempotencyKey,
            aggregate_type: 'automation_campaign',
            aggregate_id: booking.id,
            dispatch_type: 'email',
            event_name: 'AbandonedBookingReminderMail',
            payload: {
              to: email,
              subject: `Hoàn tất đơn đặt ${serviceName} (#${booking.booking_code})`,
              displayName,
              serviceName,
              bookingCode: booking.booking_code,
              bookingId: booking.id,
              totalAmount: booking.total_amount,
              recoveryUrl: `${baseFrontend}/bookings/${booking.id}`,
            },
          });

          return true;
        });

        if (claimed) {
          recoveredCount++;
        }
      }
    }
    outputLines.push(`Đã xử lý ${recoveredCount} đơn đặt phòng bỏ dở.`);

    // 2. Post-trip review reminders (completed bookings not yet requested)
    const completedBookings = await this.bookingModel
      .find({
        status: 'completed',
        review_requested_at: null,
      })
      .sort({ created_at: 1 })
      .limit(50)
      .lean();

    let reviewRequestsCount = 0;
    if (completedBookings.length > 0) {
      const userIds = Array.from(new Set(completedBookings.map((b) => b.user_id).filter(Boolean)));
      const serviceIds = Array.from(
        new Set(completedBookings.map((b) => b.service_id).filter(Boolean)),
      );
      const [users, services] = await Promise.all([
        userIds.length > 0 ? this.userModel.find({ id: { $in: userIds } }).lean() : [],
        serviceIds.length > 0 ? this.serviceModel.find({ id: { $in: serviceIds } }).lean() : [],
      ]);
      const userMap = new Map(users.map((u) => [u.id, u]));
      const serviceMap = new Map(services.map((s) => [s.id, s]));

      for (const booking of completedBookings) {
        const user = userMap.get(booking.user_id);
        const service = serviceMap.get(booking.service_id);
        const email = booking.contact_email || user?.email || 'customer@example.com';
        const displayName = booking.contact_name || user?.display_name || 'Khách hàng';
        const serviceName = service?.name || 'Dịch vụ';
        const idempotencyKey = `automation:post_trip_review:${booking.id}`;

        const claimed = await this.transactionRunner.runInTransaction(async (session) => {
          const now = new Date();
          const updatedBooking = await this.bookingModel
            .findOneAndUpdate(
              { id: booking.id, review_requested_at: null },
              { $set: { review_requested_at: now } },
              { session, returnDocument: 'before' },
            )
            .lean();
          if (!updatedBooking) {
            return false;
          }

          await this.automationLogModel.create(
            [
              {
                id: uuidv4(),
                user_id: booking.user_id ?? null,
                email,
                display_name: displayName,
                campaign_type: 'post_trip_review',
                service_name: serviceName,
                status: 'sent',
                metadata: {
                  booking_id: booking.id,
                  booking_code: booking.booking_code,
                },
              },
            ],
            { session },
          );

          await this.outboxService.enqueue(session, {
            idempotency_key: idempotencyKey,
            aggregate_type: 'automation_campaign',
            aggregate_id: booking.id,
            dispatch_type: 'email',
            event_name: 'PostTripReviewRequestMail',
            payload: {
              to: email,
              subject: `Chia sẻ trải nghiệm ${serviceName} (#${booking.booking_code})`,
              displayName,
              serviceName,
              bookingCode: booking.booking_code,
              bookingId: booking.id,
              reviewUrl: `${baseFrontend}/my-bookings`,
            },
          });

          return true;
        });

        if (claimed) {
          reviewRequestsCount++;
        }
      }
    }
    outputLines.push(`Đã xử lý ${reviewRequestsCount} yêu cầu đánh giá sau chuyến đi.`);

    // 3. Process bulk recommendations safely
    try {
      await this.recommendationService.processBulkRecommendations();
      outputLines.push('Đã cập nhật hệ thống gợi ý hành vi.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Automation recommendations process failed: ${msg}`);
    }

    outputLines.push('Hoàn tất quy trình tự động hóa thành công!');
    return outputLines.join('\n');
  }

  // ==================== ADMIN AUTOMATION ENDPOINTS ====================

  async getWorkflows(): Promise<Record<string, any>> {
    const [totalLogs, abandonedCount, reviewCount] = await Promise.all([
      this.automationLogModel.countDocuments({}),
      this.automationLogModel.countDocuments({ campaign_type: 'abandoned_booking' }),
      this.automationLogModel.countDocuments({ campaign_type: 'post_trip_review' }),
    ]);

    return {
      success: true,
      data: [
        {
          id: 'wf-abandoned',
          name: 'Phục hồi đơn bỏ dở (Abandoned Recovery)',
          desc: 'Tự động gửi email kích hoạt và voucher khi khách chưa hoàn tất thanh toán.',
          status: 'active',
          lastRun: 'Hệ thống định kỳ',
          successRate: '98%',
          processedCount: abandonedCount,
          webhook: 'Internal Engine',
        },
        {
          id: 'wf-review',
          name: 'Khảo sát & Đánh giá (Post-Trip Review)',
          desc: 'Gửi yêu cầu đánh giá dịch vụ sau khi chuyến đi hoặc kỳ nghỉ hoàn thành.',
          status: 'active',
          lastRun: 'Hệ thống định kỳ',
          successRate: '96%',
          processedCount: reviewCount,
          webhook: 'Internal Engine',
        },
        {
          id: 'wf-recommendation',
          name: 'Gợi ý thông minh (Behavior & Cross-sell)',
          desc: 'Phân tích hành vi xem trang và tự động đề xuất khách sạn/tour phù hợp.',
          status: 'active',
          lastRun: 'Thời gian thực (Realtime)',
          successRate: '100%',
          processedCount: totalLogs,
          webhook: 'Internal Engine',
        },
      ],
      connection: {
        status: 'online',
        url: 'Internal Laravel Engine',
        version: 'v2.0',
      },
    };
  }

  async runAutomationManual(): Promise<Record<string, any>> {
    try {
      const output = await this.processAutomationScan();
      return {
        success: true,
        message: 'Đã kích hoạt quét tự động hóa thành công!',
        output: output.trim(),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new InternalServerErrorException({
        success: false,
        message: `Lỗi khi kích hoạt tự động hóa: ${msg}`,
      });
    }
  }

  /**
   * P5-Q1 = A: Mock no-op returning HTTP 200 without modifying system_settings.
   */
  toggleWorkflowNoOp(_id: string): Record<string, any> {
    return {
      success: true,
      message: 'Cập nhật trạng thái workflow thành công',
    };
  }

  async getAutomationLogs(): Promise<Record<string, any>> {
    const logs = await this.automationLogModel
      .find({})
      .sort({ created_at: -1, _id: -1 })
      .lean();

    return {
      success: true,
      data: logs.map((l) => serializeAutomationLog(l)),
    };
  }

  // ==================== INTERNAL / N8N AUTOMATION ENDPOINTS ====================

  async getInternalUsers(): Promise<Record<string, any>> {
    const tourists = await this.userModel
      .find({
        role: 'tourist',
        status: { $in: ['active', 'banned'] },
      })
      .lean();

    if (tourists.length === 0) {
      return { success: true, data: [] };
    }

    const userIds = tourists.map((u) => u.id);
    const paidBookings = await this.bookingModel
      .find(
        { user_id: { $in: userIds }, payment_status: 'paid' },
        { user_id: 1, created_at: 1 },
      )
      .lean();

    const paidCountByUser = new Map<string, number>();
    const latestPaidAtByUser = new Map<string, Date>();

    for (const b of paidBookings) {
      paidCountByUser.set(b.user_id, (paidCountByUser.get(b.user_id) ?? 0) + 1);
      if (b.created_at) {
        const prev = latestPaidAtByUser.get(b.user_id);
        if (!prev || b.created_at.getTime() > prev.getTime()) {
          latestPaidAtByUser.set(b.user_id, b.created_at);
        }
      }
    }

    const eligible = tourists.filter((u) => {
      if (!u.last_promo_sent_at) return true;
      const latestPaid = latestPaidAtByUser.get(u.id);
      return Boolean(latestPaid && latestPaid.getTime() > u.last_promo_sent_at.getTime());
    });

    return {
      success: true,
      data: eligible.map((u) => ({
        ...serializeUser(u),
        bookings_count: paidCountByUser.get(u.id) ?? 0,
      })),
    };
  }

  async getUserHistory(id: string): Promise<Record<string, any>> {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException({
        success: false,
        message: 'Invalid UUID',
      });
    }

    const [paidCount, totalCount, bookings] = await Promise.all([
      this.bookingModel.countDocuments({ user_id: id, payment_status: 'paid' }),
      this.bookingModel.countDocuments({ user_id: id }),
      this.bookingModel
        .find({ user_id: id })
        .sort({ created_at: -1, _id: -1 })
        .limit(5)
        .lean(),
    ]);

    const serviceIds = Array.from(new Set(bookings.map((b) => b.service_id).filter(Boolean)));
    const services =
      serviceIds.length > 0
        ? await this.serviceModel
            .find({ id: { $in: serviceIds } }, { id: 1, type: 1, name: 1, media: 1 })
            .lean()
        : [];
    const serviceMap = new Map(services.map((s) => [s.id, s]));

    return {
      success: true,
      paid_bookings_count: paidCount,
      total_bookings_count: totalCount,
      data: bookings.map((b) => {
        const svc = serviceMap.get(b.service_id);
        return {
          ...serializeBookingBase(b),
          service: svc
            ? {
                id: svc.id,
                type: svc.type,
                name: svc.name,
                media: svc.media ?? [],
              }
            : null,
        };
      }),
    };
  }

  async markUserEmailed(id: string): Promise<Record<string, any>> {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException({
        success: false,
        message: 'Invalid UUID',
      });
    }

    const updated = await this.userModel
      .findOneAndUpdate(
        { id },
        {
          $set: {
            last_promo_sent_at: new Date(),
            status: 'active',
          },
        },
        { returnDocument: 'after' },
      )
      .lean();

    if (!updated) {
      throw new NotFoundException({
        success: false,
        message: 'User not found',
      });
    }

    return {
      success: true,
      message: 'Đã đánh dấu gửi email và mở khóa người dùng thành công.',
    };
  }

  async getRandomCoupon(): Promise<Record<string, any>> {
    const sampled = await this.couponModel.aggregate([
      { $match: { valid_until: { $gt: new Date() } } },
      { $sample: { size: 1 } },
    ]);

    if (sampled.length === 0) {
      throw new NotFoundException({
        success: false,
        message: 'Không còn mã giảm giá nào hiệu lực',
      });
    }

    return {
      success: true,
      data: serializeCoupon(sampled[0]),
    };
  }

  /**
   * P5-Q2 = B: Blocked in production (`NODE_ENV === 'production'`),
   * resets dev/test flags identically to Laravel otherwise.
   */
  async resetTestingFlags(): Promise<Record<string, any>> {
    const nodeEnv = this.configService.get<string>('NODE_ENV', 'development');
    if (nodeEnv === 'production') {
      throw new ForbiddenException({
        success: false,
        message: 'Endpoint reset-testing bị khóa trong môi trường production.',
      });
    }

    await Promise.all([
      this.userModel.updateMany(
        {},
        {
          $set: {
            last_promo_sent_at: null,
            status: 'active',
          },
        },
      ),
      this.bookingModel.updateMany(
        {},
        {
          $set: {
            last_reminded_at: null,
            review_requested_at: null,
          },
        },
      ),
    ]);

    return {
      success: true,
      message: 'Đã "cởi trói" toàn bộ người dùng và đơn hàng. Sẵn sàng test lại từ đầu!',
    };
  }

  async createOrGetN8nCoupon(body: unknown): Promise<Record<string, any>> {
    const parsed = parseCreateN8nCouponPayload(body);

    try {
      const coupon = await this.couponModel
        .findOneAndUpdate(
          { code: parsed.code },
          {
            $setOnInsert: {
              id: uuidv4(),
              code: parsed.code,
              type: parsed.type,
              discount_value: parsed.discount_value,
              min_order_amount: parsed.min_order_amount,
              max_discount: null,
              usage_limit: parsed.usage_limit,
              used_count: 0,
              per_user_limit: parsed.per_user_limit,
              valid_from: parsed.valid_from,
              valid_until: parsed.valid_until,
              is_public: true,
              created_by: null,
              created_at: new Date(),
            },
          },
          { upsert: true, returnDocument: 'after' },
        )
        .lean();

      return {
        success: true,
        message: 'Lấy/Tạo mã giảm giá từ n8n thành công',
        data: serializeCoupon(coupon!),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new InternalServerErrorException({
        success: false,
        message: `Lỗi khi tạo mã giảm giá: ${msg}`,
      });
    }
  }

  async createInternalLog(body: unknown): Promise<Record<string, any>> {
    const parsed = parseCreateAutomationLogPayload(body);
    const created = await this.automationLogModel.create({
      id: uuidv4(),
      user_id: parsed.user_id,
      email: parsed.email,
      display_name: parsed.display_name,
      campaign_type: parsed.campaign_type,
      service_name: parsed.service_name,
      status: parsed.status,
      metadata: parsed.metadata,
    });

    return {
      success: true,
      data: serializeAutomationLog(created.toObject()),
    };
  }

  async getAbandonedBookings(): Promise<Record<string, any>> {
    // n8n endpoint uses 1-minute threshold (differs intentionally from 1-hour cron)
    const threshold = new Date(Date.now() - 60 * 1000);
    const bookings = await this.bookingModel
      .find({
        payment_status: 'pending',
        created_at: { $lte: threshold },
        last_reminded_at: null,
      })
      .sort({ created_at: 1 })
      .lean();

    const data = await this.hydrateBookingsForAutomation(bookings);
    return {
      success: true,
      data,
    };
  }

  async getCompletedBookings(): Promise<Record<string, any>> {
    const bookings = await this.bookingModel
      .find({
        status: 'completed',
        review_requested_at: null,
      })
      .sort({ created_at: 1 })
      .lean();

    const data = await this.hydrateBookingsForAutomation(bookings);
    return {
      success: true,
      data,
    };
  }

  async markBookingReminded(id: string): Promise<Record<string, any>> {
    const updated = await this.bookingModel
      .findOneAndUpdate({ id }, { $set: { last_reminded_at: new Date() } }, { returnDocument: 'after' })
      .lean();

    if (!updated) {
      throw new NotFoundException({
        success: false,
        message: 'Booking not found',
      });
    }

    return { success: true };
  }

  async markBookingReviewRequested(id: string): Promise<Record<string, any>> {
    const updated = await this.bookingModel
      .findOneAndUpdate(
        { id },
        { $set: { review_requested_at: new Date() } },
        { returnDocument: 'after' },
      )
      .lean();

    if (!updated) {
      throw new NotFoundException({
        success: false,
        message: 'Booking not found',
      });
    }

    return { success: true };
  }

  private async hydrateBookingsForAutomation(
    bookings: Booking[],
  ): Promise<Array<Record<string, any>>> {
    if (bookings.length === 0) return [];

    const userIds = Array.from(new Set(bookings.map((b) => b.user_id).filter(Boolean)));
    const serviceIds = Array.from(new Set(bookings.map((b) => b.service_id).filter(Boolean)));

    const [users, services] = await Promise.all([
      userIds.length > 0 ? this.userModel.find({ id: { $in: userIds } }).lean() : [],
      serviceIds.length > 0 ? this.serviceModel.find({ id: { $in: serviceIds } }).lean() : [],
    ]);
    const userMap = new Map(users.map((u) => [u.id, u]));
    const serviceMap = new Map(services.map((s) => [s.id, s]));

    return bookings.map((b) => {
      const user = userMap.get(b.user_id) ?? null;
      const service = serviceMap.get(b.service_id) ?? null;
      return {
        ...serializeBookingBase(b),
        user: user ? serializeUser(user) : null,
        service: service
          ? {
              id: service.id,
              provider_id: service.provider_id,
              name: service.name,
              slug: service.slug,
              type: service.type,
              status: service.status,
              base_price: Number(service.base_price ?? 0),
            }
          : null,
      };
    });
  }
}
