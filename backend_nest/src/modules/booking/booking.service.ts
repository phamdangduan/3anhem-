import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import * as crypto from 'crypto';
import { ClientSession, Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { escapeRegExp, resolveMediaUrl, toIsoTimestamp } from '../../common/utils/string.util';
import { MongoTransactionRunner } from '../../database/mongo-transaction.runner';
import { RedisService } from '../../redis/redis.service';
import { User, UserDocument } from '../auth/schemas/user.schema';
import { Category, CategoryDocument } from '../catalog/schemas/category.schema';
import { Location, LocationDocument } from '../catalog/schemas/location.schema';
import { CouponService } from '../coupon/coupon.service';
import { OutboxService } from '../outbox/outbox.service';
import { ProviderProfile, ProviderProfileDocument } from '../profile/schemas/provider-profile.schema';
import {
  HotelRoomType,
  HotelRoomTypeDocument,
  serializeRoomType,
} from '../service/schemas/hotel-room-type.schema';
import {
  ServiceAvailability,
  ServiceAvailabilityDocument,
} from '../service/schemas/service-availability.schema';
import {
  extractServiceAppends,
  serializeServiceMedia,
  Service,
  ServiceDocument,
} from '../service/schemas/service.schema';
import {
  HOLIDAY_TYPE_LABELS,
  SystemHoliday,
  SystemHolidayDocument,
} from '../system-config/schemas/system-holiday.schema';
import { WalletLedgerService } from '../wallet/wallet-ledger.service';
import {
  AdminUpdateBookingStatusDto,
  CancelBookingDto,
  CreateBookingDto,
  ProviderUpdateBookingStatusDto,
} from './dto/booking.dto';
import { LEGACY_ANOMALOUS_RECORD } from './quarantine.constants';
import {
  Booking,
  BookingDocument,
  PaymentType,
  serializeBookingBase,
} from './schemas/booking.schema';
import {
  QuarantinedBooking,
  QuarantinedBookingDocument,
} from './schemas/quarantined-booking.schema';

const BOOKING_LOCK_TTL_MS = 10_000;
const BOOKING_LOCK_WAIT_MS = 8_000;

@Injectable()
export class BookingService {
  private readonly appUrl: string;

  constructor(
    @InjectModel(Booking.name) private readonly bookingModel: Model<BookingDocument>,
    @InjectModel(QuarantinedBooking.name)
    private readonly quarantinedModel: Model<QuarantinedBookingDocument>,
    @InjectModel(Service.name) private readonly serviceModel: Model<ServiceDocument>,
    @InjectModel(HotelRoomType.name) private readonly roomTypeModel: Model<HotelRoomTypeDocument>,
    @InjectModel(ServiceAvailability.name)
    private readonly availabilityModel: Model<ServiceAvailabilityDocument>,
    @InjectModel(ProviderProfile.name)
    private readonly providerProfileModel: Model<ProviderProfileDocument>,
    @InjectModel(SystemHoliday.name)
    private readonly systemHolidayModel: Model<SystemHolidayDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Category.name) private readonly categoryModel: Model<CategoryDocument>,
    @InjectModel(Location.name) private readonly locationModel: Model<LocationDocument>,
    private readonly couponService: CouponService,
    private readonly outboxService: OutboxService,
    private readonly transactionRunner: MongoTransactionRunner,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
    @Optional() private readonly walletLedgerService?: WalletLedgerService,
  ) {
    this.appUrl = this.configService.get<string>('APP_URL', '');
  }

  /**
   * Read-only guard ensuring quarantined legacy anomalous records cannot be mutated by ANY path.
   */
  async assertNotQuarantined(identifier: string, session?: ClientSession): Promise<void> {
    const quarantined = await this.quarantinedModel
      .findOne({ $or: [{ id: identifier }, { booking_code: identifier }] })
      .session(session ?? null)
      .lean();

    if (quarantined) {
      throw new UnprocessableEntityException({
        success: false,
        code: LEGACY_ANOMALOUS_RECORD,
        message:
          'Đơn đặt chỗ này thuộc danh sách dữ liệu bất thường được cách ly (read-only) và không thể thực hiện thao tác thay đổi.',
        anomaly_reason: quarantined.anomaly_reason,
      });
    }
  }

  /**
   * Compute deposit_amount & remaining_amount using integer VNĐ rounding and verify conservation:
   * deposit_amount >= 0, remaining_amount >= 0, deposit_amount + remaining_amount === total_amount.
   */
  computeDepositAndRemaining(
    totalAmount: number,
    requestedType?: PaymentType | null,
  ): { paymentType: PaymentType; depositAmount: number; remainingAmount: number } {
    const safeTotal = Math.max(0, Math.round(totalAmount));
    const paymentType: PaymentType = requestedType === 'deposit_30' ? 'deposit_30' : 'full_100';

    const depositAmount =
      paymentType === 'deposit_30' ? Math.round((safeTotal * 30) / 100) : safeTotal;
    const remainingAmount = safeTotal - depositAmount;

    if (
      !Number.isInteger(safeTotal) ||
      !Number.isInteger(depositAmount) ||
      !Number.isInteger(remainingAmount) ||
      depositAmount < 0 ||
      remainingAmount < 0 ||
      depositAmount + remainingAmount !== safeTotal
    ) {
      throw new BadRequestException({
        success: false,
        message: 'Lỗi tính toán số tiền đặt cọc/còn lại.',
      });
    }

    return { paymentType, depositAmount, remainingAmount };
  }

  /**
   * Execute work inside Redis lock `lock:booking:{serviceId}:{date}` with bounded spin-wait.
   * Database atomic `$gte` / `$expr` conditions inside MongoDB ACID transactions still remain
   * the authoritative source of truth against overbooking.
   */
  async withBookingLock<T>(serviceId: string, date: string, fn: () => Promise<T>): Promise<T> {
    const lockKey = `lock:booking:${serviceId}:${date}`;
    const deadline = Date.now() + BOOKING_LOCK_WAIT_MS;
    let token: string | null = null;

    while (!token && Date.now() < deadline) {
      token = await this.redisService.acquireLock(lockKey, BOOKING_LOCK_TTL_MS);
      if (token) break;
      const jitter = 15 + Math.floor(Math.random() * 35);
      await new Promise((resolve) => setTimeout(resolve, jitter));
    }

    if (!token) {
      throw new ConflictException({
        success: false,
        code: 'OUT_OF_STOCK',
        message: 'Hệ thống đang xử lý nhiều yêu cầu cho dịch vụ này. Vui lòng thử lại.',
      });
    }

    try {
      return await fn();
    } finally {
      await this.redisService.releaseLock(lockKey, token).catch(() => false);
    }
  }

  async createBooking(userId: string, dto: CreateBookingDto): Promise<Record<string, any>> {
    const todayVn = this.getTodayVn();
    if (dto.check_in_date < todayVn) {
      throw new BadRequestException({
        success: false,
        message: 'Ngày nhận dịch vụ không được nhỏ hơn ngày hôm nay.',
      });
    }

    if (dto.check_out_date && dto.check_out_date < dto.check_in_date) {
      throw new BadRequestException({
        success: false,
        message: 'Ngày trả dịch vụ phải lớn hơn hoặc bằng ngày nhận dịch vụ.',
      });
    }

    const blockedHoliday = await this.systemHolidayModel
      .findOne({ date: dto.check_in_date, is_block_booking: true })
      .lean();
    if (blockedHoliday) {
      const [yyyy, mm, dd] = blockedHoliday.date.split('-');
      const label = HOLIDAY_TYPE_LABELS[blockedHoliday.type] ?? blockedHoliday.type;
      throw new UnprocessableEntityException({
        success: false,
        message: `Ngày ${dd}/${mm}/${yyyy} là "${blockedHoliday.name}" (${label}). Dịch vụ tạm ngừng nhận đặt vào ngày này.`,
        holiday: {
          name: blockedHoliday.name,
          type: blockedHoliday.type,
          description: blockedHoliday.description ?? null,
        },
      });
    }

    const service = await this.serviceModel
      .findOne({ id: dto.service_id, deleted_at: null, status: 'active' })
      .lean();
    if (!service) {
      throw new NotFoundException({
        success: false,
        message: 'Dịch vụ không tồn tại hoặc chưa được kích hoạt.',
      });
    }

    const isStay = service.type === 'hotel' || service.type === 'homestay';
    const quantity = dto.quantity ?? dto.num_rooms ?? 1;
    const adultCount = dto.num_adults;
    const childCount = dto.num_children ?? 0;

    if (isStay && !dto.room_type_id) {
      throw new BadRequestException({
        success: false,
        message: 'Vui lòng chọn loại phòng.',
      });
    }

    const bookingId = uuidv4();
    const bookingCode = this.generateBookingCode('BK');

    const created = await this.withBookingLock(service.id, dto.check_in_date, async () => {
      return this.transactionRunner.runInTransaction(async (session) => {
        const freshService = await this.serviceModel
          .findOne({ id: service.id, deleted_at: null, status: 'active' })
          .session(session)
          .lean();
        if (!freshService) {
          throw new NotFoundException({
            success: false,
            message: 'Dịch vụ không tồn tại hoặc chưa được kích hoạt.',
          });
        }

        let unitPrice = Number(freshService.base_price ?? 0);

        if (isStay) {
          const roomCheck = await this.roomTypeModel
            .findOne({ id: dto.room_type_id!, service_id: freshService.id })
            .session(session)
            .lean();
          if (!roomCheck || roomCheck.status !== 'active') {
            throw new NotFoundException({
              success: false,
              message: 'Loại phòng không tồn tại hoặc tạm ngừng hoạt động.',
            });
          }

          unitPrice = Number(roomCheck.base_price ?? 0);

          const decrementedRoom = await this.roomTypeModel.findOneAndUpdate(
            {
              id: roomCheck.id,
              service_id: freshService.id,
              status: 'active',
              inventory: { $gte: quantity },
            },
            { $inc: { inventory: -quantity } },
            { session, returnDocument: 'after' },
          );

          if (!decrementedRoom) {
            throw new ConflictException({
              success: false,
              code: 'OUT_OF_STOCK',
              message: 'Xin lỗi, loại phòng này đã hết chỗ.',
            });
          }
        } else {
          const requiredSlots = adultCount + childCount;
          const fallbackSlots = Number(freshService.tour_detail?.max_guests ?? 10);

          await this.ensureAvailabilityRow(
            freshService.id,
            dto.check_in_date,
            fallbackSlots,
            session,
          );

          const currentAvail = await this.availabilityModel
            .findOne({ service_id: freshService.id, available_date: dto.check_in_date })
            .session(session)
            .lean();

          if (currentAvail?.is_blocked) {
            throw new ConflictException({
              success: false,
              code: 'OUT_OF_STOCK',
              message: `Dịch vụ đã bị chặn vào ngày ${dto.check_in_date}.`,
            });
          }

          const updatedAvail = await this.availabilityModel.findOneAndUpdate(
            {
              service_id: freshService.id,
              available_date: dto.check_in_date,
              is_blocked: false,
              $expr: {
                $lte: [{ $add: ['$booked_slots', requiredSlots] }, '$total_slots'],
              },
            },
            { $inc: { booked_slots: requiredSlots } },
            { session, returnDocument: 'after' },
          );

          if (!updatedAvail) {
            throw new ConflictException({
              success: false,
              code: 'OUT_OF_STOCK',
              message: `Xin lỗi, dịch vụ đã hết chỗ vào ngày ${dto.check_in_date}.`,
            });
          }
        }

        const nights = isStay
          ? this.calculateNights(dto.check_in_date, dto.check_out_date ?? null)
          : 1;

        const subtotal = isStay
          ? Math.round(unitPrice * nights * quantity)
          : Math.round(unitPrice * adultCount + unitPrice * 0.5 * childCount);

        let discountAmount = 0;
        let couponId: string | null = null;
        let couponCode: string | null = null;

        if (dto.coupon_code && dto.coupon_code.trim().length > 0) {
          const reserved = await this.couponService.reserveCouponInTransaction(
            session,
            userId,
            dto.coupon_code,
            subtotal,
          );
          discountAmount = reserved.discountAmount;
          couponId = reserved.couponId;
          couponCode = reserved.couponCode;
        }

        const totalAmount = Math.max(0, Math.round(subtotal - discountAmount));
        const { paymentType, depositAmount, remainingAmount } = this.computeDepositAndRemaining(
          totalAmount,
          dto.payment_type ?? 'full_100',
        );

        const doc = await new this.bookingModel({
          id: bookingId,
          booking_code: bookingCode,
          user_id: userId,
          service_id: freshService.id,
          provider_id: freshService.provider_id,
          room_type_id: isStay ? (dto.room_type_id ?? null) : null,
          quantity: isStay ? quantity : 1,
          check_in_date: dto.check_in_date,
          check_out_date: dto.check_out_date ?? null,
          num_adults: adultCount,
          num_children: childCount,
          unit_price: Math.round(unitPrice),
          subtotal,
          discount_amount: discountAmount,
          coupon_id: couponId,
          coupon_code: couponCode,
          coupon_refunded: false,
          inventory_restored: false,
          total_amount: totalAmount,
          deposit_amount: depositAmount,
          remaining_amount: remainingAmount,
          escrow_held: 0,
          status: 'pending',
          payment_status: 'pending',
          payment_method: dto.payment_method,
          payment_type: paymentType,
          contact_name: dto.contact_name,
          contact_email: dto.contact_email,
          contact_phone: dto.contact_phone,
          special_requests: dto.special_requests ?? null,
          affiliate_post_id: dto.affiliate_post_id ?? null,
        }).save({ session });

        const hydrated = await this.hydrateSingleBooking(doc.toObject(), session);
        await this.enqueueBookingStatusOutbox(
          session,
          doc.toObject(),
          hydrated,
          'created',
          'Có đơn đặt chỗ mới!',
          `booking:created:${bookingId}`,
        );

        return hydrated;
      });
    });

    return {
      success: true,
      message: 'Đặt chỗ thành công! Vui lòng hoàn tất thanh toán.',
      data: created,
    };
  }

  async myBookings(userId: string): Promise<Record<string, any>> {
    const bookings = await this.bookingModel
      .find({ user_id: userId })
      .sort({ created_at: -1 })
      .lean();
    const hydrated = await this.hydrateBookings(bookings, { includeProvider: true });

    const data = hydrated.map((bk) => ({
      id: bk.id,
      booking_code: bk.booking_code,
      service: bk.service
        ? {
            id: bk.service.id,
            name: bk.service.name,
            slug: bk.service.slug,
            type: bk.service.type,
            price: bk.service.base_price,
            image: bk.service.media?.[0]?.url ?? null,
          }
        : null,
      room_type: bk.room_type
        ? {
            id: bk.room_type.id,
            name: bk.room_type.name,
            rank: bk.room_type.rank,
          }
        : null,
      quantity: bk.quantity,
      check_in_date: bk.check_in_date,
      check_out_date: bk.check_out_date,
      num_adults: bk.num_adults,
      num_children: bk.num_children,
      total_amount: bk.total_amount,
      deposit_amount: bk.deposit_amount,
      remaining_amount: bk.remaining_amount,
      deposit_paid_at: bk.deposit_paid_at,
      remaining_paid_at: bk.remaining_paid_at,
      remaining_payment_method: bk.remaining_payment_method,
      payment_type: bk.payment_type,
      contact_name: bk.contact_name,
      contact_phone: bk.contact_phone,
      payment_method: bk.payment_method,
      payment_status: bk.payment_status,
      status: bk.status,
      tourist_check_in_at: bk.tourist_check_in_at,
      is_checked_in: bk.is_checked_in,
      checked_in_at: bk.checked_in_at,
      checked_out_at: bk.checked_out_at,
      provider: bk.provider
        ? {
            id: bk.provider.id,
            business_name: bk.provider.business_name,
            avatar_url: bk.provider.user?.avatar_url ?? null,
            user_id: bk.provider.user_id,
          }
        : null,
      created_at: bk.created_at,
    }));

    return { success: true, data };
  }

  async getBookingDetailForUser(userId: string, id: string): Promise<Record<string, any>> {
    const booking = await this.bookingModel.findOne({ id }).lean();
    if (!booking) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đơn hàng này trên hệ thống.',
      });
    }

    if (booking.user_id !== userId) {
      throw new ForbiddenException({
        success: false,
        message: 'Bạn không có quyền xem đơn hàng này.',
      });
    }

    const data = await this.hydrateSingleBooking(booking, undefined, {
      includeServiceRoomTypes: true,
    });
    return { success: true, data };
  }

  async getPublicDeepLinkBooking(id: string): Promise<Record<string, any>> {
    const booking = await this.bookingModel.findOne({ id }).lean();
    if (!booking) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đơn hàng này trên hệ thống.',
      });
    }

    const data = await this.hydrateSingleBooking(booking, undefined, {
      includeServiceRoomTypes: true,
    });
    return { success: true, data };
  }

  async getByCodeForUser(userId: string, code: string): Promise<Record<string, any>> {
    const booking = await this.bookingModel.findOne({ booking_code: code, user_id: userId }).lean();
    if (!booking) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đơn đặt chỗ này.',
      });
    }

    const data = await this.hydrateSingleBooking(booking);
    return { success: true, data };
  }

  async cancelBooking(
    userId: string,
    id: string,
    dto: CancelBookingDto,
  ): Promise<Record<string, any>> {
    await this.assertNotQuarantined(id);

    const existing = await this.bookingModel.findOne({ id, user_id: userId }).lean();
    if (!existing) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đơn đặt chỗ.',
      });
    }

    if (existing.status !== 'pending') {
      throw new BadRequestException({
        success: false,
        message: 'Chỉ có thể hủy đơn đặt chỗ đang ở trạng thái chờ xử lý.',
      });
    }

    await this.withBookingLock(existing.service_id, existing.check_in_date, async () => {
      await this.transactionRunner.runInTransaction(async (session) => {
        await this.assertNotQuarantined(id, session);

        const now = new Date();
        const reason = dto.cancel_reason || 'Người dùng yêu cầu hủy';

        const updated = await this.bookingModel.findOneAndUpdate(
          {
            id,
            user_id: userId,
            status: 'pending',
          },
          {
            $set: {
              status: 'cancelled',
              cancelled_at: now,
              cancel_reason: reason,
              inventory_restored: true,
              coupon_refunded: Boolean(existing.coupon_id),
            },
          },
          { session, returnDocument: 'before' },
        );

        if (!updated) {
          throw new BadRequestException({
            success: false,
            message: 'Chỉ có thể hủy đơn đặt chỗ đang ở trạng thái chờ xử lý.',
          });
        }

        if (!updated.inventory_restored) {
          await this.restoreInventoryInTransaction(session, updated.toObject());
        }

        if (updated.coupon_id && !updated.coupon_refunded) {
          await this.couponService.refundCouponInTransaction(
            session,
            updated.coupon_id,
            updated.user_id,
          );
        }

        const refreshed = await this.bookingModel.findOne({ id }).session(session).lean();
        if (refreshed) {
          const hydrated = await this.hydrateSingleBooking(refreshed, session);
          await this.enqueueBookingStatusOutbox(
            session,
            refreshed,
            hydrated,
            'cancelled',
            'Đơn đặt chỗ đã bị hủy.',
            `booking:cancelled:user:${id}`,
          );
        }
      });
    });

    return {
      success: true,
      message: 'Đã hủy đơn đặt chỗ thành công và hoàn trả chỗ trống.',
    };
  }

  async checkIn(userId: string, id: string): Promise<Record<string, any>> {
    await this.assertNotQuarantined(id);

    const updated = await this.transactionRunner.runInTransaction(async (session) => {
      await this.assertNotQuarantined(id, session);

      const booking = await this.bookingModel.findOne({ id, user_id: userId }).session(session);
      if (!booking) {
        throw new NotFoundException({
          success: false,
          message: 'Không tìm thấy đơn đặt chỗ.',
        });
      }

      const isFullyPaid = booking.payment_status === 'paid';
      const isDepositPaid =
        booking.payment_type === 'deposit_30' && booking.deposit_paid_at !== null;
      if (!isFullyPaid && !isDepositPaid) {
        throw new BadRequestException({
          success: false,
          message: 'Đơn hàng chưa được thanh toán, không thể check-in.',
        });
      }

      if (booking.status !== 'confirmed') {
        throw new BadRequestException({
          success: false,
          message: `Đơn hàng phải được nhà cung cấp xác nhận trước khi check-in. Trạng thái hiện tại: ${booking.status}`,
        });
      }

      const todayVn = this.getTodayVn();
      if (todayVn < booking.check_in_date) {
        const [yyyy, mm, dd] = booking.check_in_date.split('-');
        throw new BadRequestException({
          success: false,
          message: `Chưa đến ngày nhận dịch vụ. Ngày check-in là: ${dd}/${mm}/${yyyy}.`,
        });
      }

      if (booking.tourist_check_in_at) {
        throw new BadRequestException({
          success: false,
          message: 'Bạn đã gửi yêu cầu check-in rồi.',
        });
      }

      const checkInAt = new Date();
      booking.tourist_check_in_at = checkInAt;
      await booking.save({ session });

      const hydrated = await this.hydrateSingleBooking(booking.toObject(), session);
      await this.enqueueBookingStatusOutbox(
        session,
        booking.toObject(),
        hydrated,
        'checkin_requested',
        'Khách hàng vừa gửi yêu cầu Check-in!',
        `booking:checkin_requested:${id}:${checkInAt.getTime()}`,
      );
      await this.enqueueBookingChatOutbox(
        session,
        hydrated,
        'checkin_requested',
        `Khách hàng vừa gửi yêu cầu Check-in cho đơn #${booking.booking_code}.`,
        `booking:chat:checkin_requested:${id}:${checkInAt.getTime()}`,
      );

      return hydrated;
    });

    return {
      success: true,
      message: 'Đã gửi yêu cầu check-in! Vui lòng chờ nhà cung cấp xác nhận.',
      data: updated,
    };
  }

  async undoCheckIn(userId: string, id: string): Promise<Record<string, any>> {
    await this.assertNotQuarantined(id);

    const updated = await this.transactionRunner.runInTransaction(async (session) => {
      await this.assertNotQuarantined(id, session);

      const booking = await this.bookingModel.findOne({ id, user_id: userId }).session(session);
      if (!booking) {
        throw new NotFoundException({
          success: false,
          message: 'Không tìm thấy đơn đặt chỗ.',
        });
      }

      if (booking.is_checked_in) {
        throw new BadRequestException({
          success: false,
          message: 'Nhà cung cấp đã xác nhận, không thể hoàn tác.',
        });
      }

      if (!booking.tourist_check_in_at) {
        throw new BadRequestException({
          success: false,
          message: 'Bạn chưa thực hiện check-in.',
        });
      }

      booking.tourist_check_in_at = null;
      await booking.save({ session });

      const opTs = Date.now();
      const hydrated = await this.hydrateSingleBooking(booking.toObject(), session);
      await this.enqueueBookingStatusOutbox(
        session,
        booking.toObject(),
        hydrated,
        'checkin_undone',
        'Khách hàng vừa hủy yêu cầu Check-in.',
        `booking:checkin_undone:${id}:${opTs}`,
      );
      await this.enqueueBookingChatOutbox(
        session,
        hydrated,
        'checkin_undone',
        `Khách hàng vừa hoàn tác yêu cầu Check-in cho đơn #${booking.booking_code}.`,
        `booking:chat:checkin_undone:${id}:${opTs}`,
      );

      return hydrated;
    });

    return {
      success: true,
      message: 'Đã hoàn tác yêu cầu check-in.',
      data: updated,
    };
  }

  async checkOut(userId: string, id: string): Promise<Record<string, any>> {
    await this.assertNotQuarantined(id);

    const updated = await this.transactionRunner.runInTransaction(async (session) => {
      await this.assertNotQuarantined(id, session);

      const booking = await this.bookingModel.findOne({ id, user_id: userId }).session(session);
      if (!booking) {
        throw new NotFoundException({
          success: false,
          message: 'Không tìm thấy đơn đặt chỗ.',
        });
      }

      if (!booking.is_checked_in) {
        throw new BadRequestException({
          success: false,
          message: 'Bạn chưa được xác nhận check-in, không thể check-out.',
        });
      }

      if (booking.checked_out_at) {
        throw new BadRequestException({
          success: false,
          message: 'Bạn đã check-out rồi.',
        });
      }

      const service = await this.serviceModel
        .findOne({ id: booking.service_id })
        .session(session)
        .lean();

      const todayVn = this.getTodayVn();
      if (
        booking.check_out_date &&
        (service?.type === 'hotel' || service?.type === 'homestay') &&
        todayVn < booking.check_out_date
      ) {
        const [yyyy, mm, dd] = booking.check_out_date.split('-');
        throw new BadRequestException({
          success: false,
          message: `Chưa đến ngày trả phòng. Ngày check-out là: ${dd}/${mm}/${yyyy}. Nếu muốn trả sớm, vui lòng liên hệ nhà cung cấp.`,
        });
      }

      const now = new Date();
      booking.checked_out_at = now;
      booking.status = 'completed';
      await booking.save({ session });

      const hydrated = await this.hydrateSingleBooking(booking.toObject(), session);
      await this.enqueueBookingStatusOutbox(
        session,
        booking.toObject(),
        hydrated,
        'checked_out',
        'Khách hàng đã Check-out.',
        `booking:checked_out:${id}:${now.getTime()}`,
      );
      await this.enqueueBookingChatOutbox(
        session,
        hydrated,
        'checked_out',
        `Khách hàng đã Check-out đơn #${booking.booking_code}.`,
        `booking:chat:checked_out:${id}:${now.getTime()}`,
      );

      return hydrated;
    });

    return {
      success: true,
      message: 'Check-out thành công! Hy vọng bạn hài lòng với dịch vụ.',
      data: updated,
    };
  }

  // ==================== PROVIDER ====================

  async providerList(providerUserId: string, status?: string): Promise<Record<string, any>> {
    const provider = await this.requireProviderProfile(providerUserId);

    const filter: Record<string, any> = { provider_id: provider.id };
    if (status && status !== 'all') {
      if (status === 'checkin_requested') {
        filter.tourist_check_in_at = { $ne: null };
        filter.is_checked_in = false;
      } else {
        filter.status = status;
      }
    }

    const rows = await this.bookingModel.find(filter).sort({ created_at: -1 }).lean();
    const data = await this.hydrateBookings(rows, { includeUser: true, includeRoomType: true });
    return { success: true, data };
  }

  async providerShow(providerUserId: string, id: string): Promise<Record<string, any>> {
    const provider = await this.requireProviderProfile(providerUserId);
    const booking = await this.bookingModel.findOne({ id }).lean();
    if (!booking) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đơn đặt chỗ.',
      });
    }

    if (booking.provider_id !== provider.id) {
      throw new ForbiddenException({
        success: false,
        message: 'Không có quyền xem đơn này.',
      });
    }

    const data = await this.hydrateSingleBooking(booking);
    return { success: true, data };
  }

  async providerUpdateStatus(
    providerUserId: string,
    id: string,
    dto: ProviderUpdateBookingStatusDto,
  ): Promise<Record<string, any>> {
    await this.assertNotQuarantined(id);

    const provider = await this.requireProviderProfile(providerUserId);
    const existing = await this.bookingModel.findOne({ id }).lean();
    if (!existing) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đơn đặt chỗ.',
      });
    }

    if (existing.provider_id !== provider.id) {
      throw new ForbiddenException({
        success: false,
        message: 'Không có quyền cập nhật đơn này.',
      });
    }

    const currentStatus = existing.status;
    if (currentStatus === 'pending') {
      throw new UnprocessableEntityException({
        success: false,
        message: 'Đơn hàng đang chờ khách thanh toán. Bạn không thể thực hiện hành động nào lúc này.',
      });
    }

    const validTransitions: Record<string, string[]> = {
      confirmed: ['ongoing', 'cancelled'],
      ongoing: ['completed'],
    };

    const newStatus = dto.status;
    if (!validTransitions[currentStatus]?.includes(newStatus)) {
      throw new UnprocessableEntityException({
        success: false,
        message: `Không thể chuyển từ trạng thái '${currentStatus}' sang '${newStatus}'.`,
      });
    }

    if (newStatus === 'ongoing') {
      const isFullyPaid = existing.payment_status === 'paid';
      const isDepositPaid = existing.deposit_paid_at !== null;
      if (!isFullyPaid && !isDepositPaid) {
        throw new UnprocessableEntityException({
          success: false,
          message: 'Đơn hàng chưa được thanh toán, không thể xác nhận Check-in.',
        });
      }
    }

    const opNonce = uuidv4();
    const runTx = async (fn: (session: ClientSession) => Promise<Record<string, any>>) =>
      newStatus === 'ongoing' && this.walletLedgerService
        ? this.walletLedgerService.runAtomicWalletTransaction(fn)
        : this.transactionRunner.runInTransaction(fn);

    const executeTx = async () =>
      runTx(async (session) => {
        await this.assertNotQuarantined(id, session);

        const now = new Date();
        const setPayload: Record<string, any> = { status: newStatus };

        if (newStatus === 'ongoing') {
          setPayload.is_checked_in = true;
          setPayload.checked_in_at = now;
        } else if (newStatus === 'cancelled') {
          setPayload.cancel_reason = dto.cancel_reason || 'Bị hủy bởi nhà cung cấp';
          setPayload.cancelled_at = now;
          setPayload.inventory_restored = true;
          setPayload.coupon_refunded = Boolean(existing.coupon_id);
        }

        const beforeDoc = await this.bookingModel.findOneAndUpdate(
          {
            id,
            provider_id: provider.id,
            status: currentStatus,
          },
          { $set: setPayload },
          { session, returnDocument: 'before' },
        );

        if (!beforeDoc) {
          throw new UnprocessableEntityException({
            success: false,
            message: 'Trạng thái đơn đặt chỗ vừa bị thay đổi. Vui lòng thử lại.',
          });
        }

        if (newStatus === 'cancelled') {
          if (!beforeDoc.inventory_restored) {
            await this.restoreInventoryInTransaction(session, beforeDoc.toObject());
          }
          if (beforeDoc.coupon_id && !beforeDoc.coupon_refunded) {
            await this.couponService.refundCouponInTransaction(
              session,
              beforeDoc.coupon_id,
              beforeDoc.user_id,
            );
          }
        }

        const updatedDoc = await this.bookingModel.findOne({ id }).session(session).lean();
        if (newStatus === 'ongoing' && this.walletLedgerService) {
          await this.walletLedgerService.performRevenueClearingInTransaction(
            session,
            updatedDoc!,
            provider.toObject(),
            `booking:clearing:${id}:${opNonce}`,
          );
        }

        const hydrated = await this.hydrateSingleBooking(updatedDoc!, session);
        const opKey = `booking:provider_status:${id}:${newStatus}:${opNonce}`;

        await this.enqueueBookingStatusOutbox(
          session,
          updatedDoc!,
          hydrated,
          'status_updated',
          `Đơn đặt chỗ đã chuyển sang trạng thái: ${newStatus}`,
          opKey,
        );

        if (newStatus === 'ongoing' || newStatus === 'confirmed') {
          await this.enqueueBookingChatOutbox(
            session,
            hydrated,
            newStatus === 'ongoing' ? 'checkin_confirmed' : 'booking_confirmed',
            newStatus === 'ongoing'
              ? `Nhà cung cấp đã xác nhận Check-in cho đơn #${updatedDoc!.booking_code}.`
              : `Đơn đặt chỗ #${updatedDoc!.booking_code} đã được xác nhận.`,
            `booking:chat:${newStatus}:${id}:${opNonce}`,
          );
        }

        return hydrated;
      });

    const data =
      newStatus === 'cancelled'
        ? await this.withBookingLock(existing.service_id, existing.check_in_date, executeTx)
        : await executeTx();

    return {
      success: true,
      message: 'Cập nhật trạng thái đơn đặt chỗ thành công.',
      data,
    };
  }

  // ==================== ADMIN ====================

  async adminList(query: {
    page?: string;
    per_page?: string;
    status?: string;
    payment_status?: string;
    date_from?: string;
    date_to?: string;
    search?: string;
  }): Promise<Record<string, any>> {
    const page = Math.max(1, parseInt(String(query.page ?? '1'), 10) || 1);
    const perPage = Math.min(100, Math.max(1, parseInt(String(query.per_page ?? '20'), 10) || 20));
    const filter: Record<string, any> = {};

    if (query.status) {
      filter.status = query.status;
    }
    if (query.payment_status) {
      filter.payment_status = query.payment_status;
    }

    if (query.date_from || query.date_to) {
      const range: Record<string, Date> = {};
      if (query.date_from) range.$gte = new Date(query.date_from);
      if (query.date_to) range.$lte = new Date(`${query.date_to.slice(0, 10)}T23:59:59.999Z`);
      filter.created_at = range;
    }

    if (query.search && query.search.trim().length > 0) {
      const regex = { $regex: escapeRegExp(query.search.trim()), $options: 'i' };
      const [matchedUsers, matchedServices] = await Promise.all([
        this.userModel
          .find({ $or: [{ display_name: regex }, { email: regex }] })
          .select({ id: 1 })
          .lean(),
        this.serviceModel.find({ name: regex }).select({ id: 1 }).lean(),
      ]);

      filter.$or = [
        { booking_code: regex },
        { contact_name: regex },
        { contact_email: regex },
        { contact_phone: regex },
        ...(matchedUsers.length > 0
          ? [{ user_id: { $in: matchedUsers.map((u) => u.id) } }]
          : []),
        ...(matchedServices.length > 0
          ? [{ service_id: { $in: matchedServices.map((s) => s.id) } }]
          : []),
      ];
    }

    const [total, rows] = await Promise.all([
      this.bookingModel.countDocuments(filter),
      this.bookingModel
        .find(filter)
        .sort({ created_at: -1 })
        .skip((page - 1) * perPage)
        .limit(perPage)
        .lean(),
    ]);

    const data = await this.hydrateBookings(rows, {
      includeUser: true,
      includeProvider: true,
      includeRoomType: true,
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

  async adminShow(id: string): Promise<Record<string, any>> {
    const booking = await this.bookingModel.findOne({ id }).lean();
    if (!booking) {
      const quarantined = await this.quarantinedModel.findOne({ id }).lean();
      if (quarantined) {
        return {
          success: true,
          data: {
            ...quarantined,
            quarantined_at: toIsoTimestamp(quarantined.quarantined_at),
            is_quarantined: true,
          },
        };
      }

      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đơn đặt chỗ',
      });
    }

    const data = await this.hydrateSingleBooking(booking);
    return { success: true, data };
  }

  async adminListQuarantined(query: { page?: string; per_page?: string }): Promise<Record<string, any>> {
    const page = Math.max(1, parseInt(String(query.page ?? '1'), 10) || 1);
    const perPage = Math.min(100, Math.max(1, parseInt(String(query.per_page ?? '20'), 10) || 20));

    const [total, items] = await Promise.all([
      this.quarantinedModel.countDocuments({}),
      this.quarantinedModel
        .find({})
        .sort({ quarantined_at: -1 })
        .skip((page - 1) * perPage)
        .limit(perPage)
        .lean(),
    ]);

    return {
      success: true,
      data: items.map((item) => ({
        ...item,
        quarantined_at: toIsoTimestamp(item.quarantined_at),
        is_quarantined: true,
      })),
      meta: {
        current_page: page,
        last_page: Math.max(1, Math.ceil(total / perPage)),
        per_page: perPage,
        total,
      },
    };
  }

  async adminUpdateStatus(id: string, dto: AdminUpdateBookingStatusDto): Promise<Record<string, any>> {
    await this.assertNotQuarantined(id);

    const existing = await this.bookingModel.findOne({ id }).lean();
    if (!existing) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đơn đặt chỗ',
      });
    }

    if (existing.status === 'cancelled') {
      throw new BadRequestException({
        success: false,
        message: 'Đơn hàng đã ở trạng thái hủy.',
      });
    }

    const data = await this.withBookingLock(existing.service_id, existing.check_in_date, async () => {
      return this.transactionRunner.runInTransaction(async (session) => {
        await this.assertNotQuarantined(id, session);

        const now = new Date();
        const reason = `[ADMIN CAN THIỆP] ${dto.cancel_reason}`;

        const beforeDoc = await this.bookingModel.findOneAndUpdate(
          { id, status: { $ne: 'cancelled' } },
          {
            $set: {
              status: 'cancelled',
              cancel_reason: reason,
              cancelled_at: now,
              inventory_restored: true,
              coupon_refunded: Boolean(existing.coupon_id),
            },
          },
          { session, returnDocument: 'before' },
        );

        if (!beforeDoc) {
          throw new BadRequestException({
            success: false,
            message: 'Đơn hàng đã ở trạng thái hủy.',
          });
        }

        if (!beforeDoc.inventory_restored) {
          await this.restoreInventoryInTransaction(session, beforeDoc.toObject());
        }

        if (beforeDoc.coupon_id && !beforeDoc.coupon_refunded) {
          await this.couponService.refundCouponInTransaction(
            session,
            beforeDoc.coupon_id,
            beforeDoc.user_id,
          );
        }

        const updatedDoc = await this.bookingModel.findOne({ id }).session(session).lean();
        const hydrated = await this.hydrateSingleBooking(updatedDoc!, session);

        await this.enqueueBookingStatusOutbox(
          session,
          updatedDoc!,
          hydrated,
          'status_updated',
          'Đơn đặt chỗ đã bị hủy bởi Quản trị viên.',
          `booking:admin_cancelled:${id}:${now.getTime()}`,
        );

        return hydrated;
      });
    });

    return {
      success: true,
      message: 'Admin đã thực hiện hủy đơn hàng thành công.',
      data,
    };
  }

  // ==================== SHARED HELPERS (ALSO USED BY UPSELL) ====================

  calculateNights(checkInDate: string, checkOutDate?: string | null): number {
    if (!checkOutDate) return 1;
    const start = new Date(`${checkInDate}T00:00:00Z`).getTime();
    const end = new Date(`${checkOutDate}T00:00:00Z`).getTime();
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
      return 1;
    }
    return Math.max(1, Math.round((end - start) / (24 * 60 * 60 * 1000)));
  }

  generateBookingCode(prefix: 'BK' | 'UP' = 'BK'): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const bytes = crypto.randomBytes(6);
    let rand = '';
    for (let i = 0; i < 6; i++) {
      rand += chars[bytes[i] % chars.length];
    }
    const now = new Date();
    const yymmdd = `${String(now.getUTCFullYear()).slice(2)}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}`;
    return `${prefix}-${rand}-${yymmdd}`;
  }

  async hydrateSingleBooking(
    booking: Partial<Booking>,
    session?: ClientSession,
    options: {
      includeServiceRoomTypes?: boolean;
    } = {},
  ): Promise<Record<string, any>> {
    const [hydrated] = await this.hydrateBookings([booking], {
      includeUser: true,
      includeProvider: true,
      includeRoomType: true,
      includeServiceRoomTypes: options.includeServiceRoomTypes,
      session,
    });
    return hydrated;
  }

  async hydrateBookings(
    bookings: Array<Partial<Booking>>,
    options: {
      includeUser?: boolean;
      includeProvider?: boolean;
      includeRoomType?: boolean;
      includeServiceRoomTypes?: boolean;
      session?: ClientSession;
    } = {},
  ): Promise<Array<Record<string, any>>> {
    if (bookings.length === 0) return [];

    const serviceIds = Array.from(new Set(bookings.map((b) => b.service_id).filter(Boolean))) as string[];
    const roomTypeIds = Array.from(
      new Set(bookings.map((b) => b.room_type_id).filter(Boolean)),
    ) as string[];
    const userIds = Array.from(new Set(bookings.map((b) => b.user_id).filter(Boolean))) as string[];
    const providerIds = Array.from(
      new Set(bookings.map((b) => b.provider_id).filter(Boolean)),
    ) as string[];

    const sess = options.session ?? null;

    const [services, roomTypes, users, providers, allServiceRoomTypes] = await Promise.all([
      serviceIds.length > 0
        ? this.serviceModel.find({ id: { $in: serviceIds } }).session(sess).lean()
        : Promise.resolve([]),
      roomTypeIds.length > 0
        ? this.roomTypeModel.find({ id: { $in: roomTypeIds } }).session(sess).lean()
        : Promise.resolve([]),
      userIds.length > 0
        ? this.userModel.find({ id: { $in: userIds } }).session(sess).lean()
        : Promise.resolve([]),
      providerIds.length > 0
        ? this.providerProfileModel.find({ id: { $in: providerIds } }).session(sess).lean()
        : Promise.resolve([]),
      options.includeServiceRoomTypes && serviceIds.length > 0
        ? this.roomTypeModel.find({ service_id: { $in: serviceIds } }).session(sess).lean()
        : Promise.resolve([]),
    ]);

    const categoryIds = Array.from(
      new Set(services.map((s) => s.category_id).filter((v): v is number => v !== null && v !== undefined)),
    );
    const locationIds = Array.from(
      new Set(services.map((s) => s.location_id).filter((v): v is number => v !== null && v !== undefined)),
    );
    const providerUserIds = Array.from(new Set(providers.map((p) => p.user_id).filter(Boolean)));

    const [categories, locations, providerUsers] = await Promise.all([
      categoryIds.length > 0
        ? this.categoryModel.find({ id: { $in: categoryIds } }).session(sess).lean()
        : Promise.resolve([]),
      locationIds.length > 0
        ? this.locationModel.find({ id: { $in: locationIds } }).session(sess).lean()
        : Promise.resolve([]),
      providerUserIds.length > 0
        ? this.userModel.find({ id: { $in: providerUserIds } }).session(sess).lean()
        : Promise.resolve([]),
    ]);

    const serviceMap = new Map(services.map((s) => [s.id, s]));
    const roomMap = new Map(roomTypes.map((r) => [r.id, r]));
    const serviceRoomTypesMap = new Map<string, Array<Record<string, any>>>();
    for (const srt of allServiceRoomTypes) {
      const serialized = serializeRoomType(srt);
      const list = serviceRoomTypesMap.get(srt.service_id);
      if (list) {
        list.push(serialized);
      } else {
        serviceRoomTypesMap.set(srt.service_id, [serialized]);
      }
    }
    const userMap = new Map(users.map((u) => [u.id, u]));
    const providerMap = new Map(providers.map((p) => [p.id, p]));
    const providerUserMap = new Map(providerUsers.map((u) => [u.id, u]));
    const categoryMap = new Map(categories.map((c) => [Number(c.id), c]));
    const locationMap = new Map(locations.map((l) => [Number(l.id), l]));

    return bookings.map((bk) => {
      const base = serializeBookingBase(bk);
      const svc = bk.service_id ? serviceMap.get(bk.service_id) : null;
      const prov = bk.provider_id ? providerMap.get(bk.provider_id) : null;
      const provUser = prov ? providerUserMap.get(prov.user_id) : null;
      const rt = bk.room_type_id ? roomMap.get(bk.room_type_id) : null;
      const u = bk.user_id ? userMap.get(bk.user_id) : null;

      if (svc) {
        const loc = svc.location_id ? locationMap.get(Number(svc.location_id)) : null;
        const cat = svc.category_id ? categoryMap.get(Number(svc.category_id)) : null;
        const appends = extractServiceAppends(svc, rt ? [serializeRoomType(rt)] : []);
        base.service = {
          id: svc.id,
          provider_id: svc.provider_id,
          category_id: svc.category_id,
          location_id: svc.location_id,
          name: svc.name,
          slug: svc.slug,
          type: svc.type,
          status: svc.status,
          base_price: Number(svc.base_price ?? 0),
          price_unit: svc.price_unit,
          address: svc.address,
          ...appends,
          media: (svc.media ?? []).map((m) => serializeServiceMedia(m, this.appUrl)),
          ...(options.includeServiceRoomTypes
            ? { room_types: serviceRoomTypesMap.get(svc.id) ?? [] }
            : {}),
          category: cat ? { id: Number(cat.id), name: cat.name, slug: cat.slug } : null,
          location: loc
            ? {
                id: Number(loc.id),
                name: loc.name,
                slug: loc.slug,
                image_url: resolveMediaUrl(loc.image_url, this.appUrl),
              }
            : null,
          provider: prov
            ? {
                id: prov.id,
                user_id: prov.user_id,
                business_name: prov.business_name,
                user: provUser
                  ? {
                      id: provUser.id,
                      display_name: provUser.display_name,
                      email: provUser.email,
                      avatar_url: provUser.avatar_url ?? null,
                    }
                  : null,
              }
            : null,
        };
      } else {
        base.service = null;
      }

      if (options.includeRoomType !== false) {
        base.room_type = rt ? serializeRoomType(rt) : null;
      }

      if (options.includeProvider !== false) {
        base.provider = prov
          ? {
              id: prov.id,
              user_id: prov.user_id,
              business_name: prov.business_name,
              user: provUser
                ? {
                    id: provUser.id,
                    display_name: provUser.display_name,
                    email: provUser.email,
                    avatar_url: provUser.avatar_url ?? null,
                  }
                : null,
            }
          : null;
      }

      if (options.includeUser !== false) {
        base.user = u
          ? {
              id: u.id,
              display_name: u.display_name,
              email: u.email,
              avatar_url: u.avatar_url ?? null,
              phone: u.phone ?? null,
            }
          : null;
      }

      return base;
    });
  }

  /**
   * Aligns WebSocket `BookingStatusUpdated` payload with Laravel's `BookingStatusUpdated::broadcastWith`
   * while preserving hydrated booking fields expected by React views.
   */
  private formatBookingForStatusEvent(hydrated: Record<string, any>): Record<string, any> {
    const rawService = hydrated?.service;
    const service = rawService
      ? {
          ...rawService,
          price: Number(rawService.price ?? rawService.base_price ?? 0),
          image: rawService.image ?? rawService.media?.[0]?.url ?? null,
        }
      : null;

    const rawProvider = hydrated?.provider;
    const providerAvatar = rawProvider?.avatar_url ?? rawProvider?.user?.avatar_url ?? null;
    const provider = rawProvider
      ? {
          ...rawProvider,
          avatar_url: resolveMediaUrl(providerAvatar, this.appUrl),
        }
      : null;

    const rawUser = hydrated?.user;
    const user = rawUser
      ? {
          ...rawUser,
          avatar_url: resolveMediaUrl(rawUser.avatar_url ?? null, this.appUrl),
        }
      : null;

    return {
      ...hydrated,
      user,
      service,
      provider,
    };
  }

  async enqueueBookingStatusOutbox(
    session: ClientSession,
    booking: Partial<Booking>,
    hydrated: Record<string, any>,
    action: string,
    message: string,
    idempotencyKey: string,
  ): Promise<void> {
    const providerUserId = hydrated?.provider?.user_id ?? null;
    const channels = Array.from(
      new Set(
        [
          booking.user_id ? `private-User.${booking.user_id}` : null,
          providerUserId ? `private-User.${providerUserId}` : null,
        ].filter((c): c is string => Boolean(c)),
      ),
    );

    if (channels.length === 0) return;

    await this.outboxService.enqueue(session, {
      idempotency_key: idempotencyKey,
      aggregate_type: 'booking',
      aggregate_id: String(booking.id ?? ''),
      dispatch_type: 'soketi',
      channel: channels,
      event_name: 'BookingStatusUpdated',
      payload: {
        booking: this.formatBookingForStatusEvent(hydrated),
        action,
        message,
        tourist_id: booking.user_id ?? null,
        provider_user_id: providerUserId,
        time: new Date().toISOString(),
      },
    });
  }

  async enqueueBookingChatOutbox(
    session: ClientSession,
    hydrated: Record<string, any>,
    action: string,
    content: string,
    idempotencyKey: string,
  ): Promise<void> {
    const providerUserId = hydrated?.provider?.user_id ?? null;
    if (!providerUserId || !hydrated?.user_id) return;

    await this.outboxService.enqueue(session, {
      idempotency_key: idempotencyKey,
      aggregate_type: 'booking_chat',
      aggregate_id: String(hydrated.id ?? ''),
      dispatch_type: 'queue_job',
      event_name: 'BookingChatSystemMessage',
      payload: {
        booking_id: hydrated.id,
        booking_code: hydrated.booking_code,
        action,
        tourist_id: hydrated.user_id,
        provider_user_id: providerUserId,
        content,
        created_at: new Date().toISOString(),
      },
    });
  }

  // ==================== PRIVATE HELPERS ====================

  private async ensureAvailabilityRow(
    serviceId: string,
    availableDate: string,
    defaultSlots: number,
    session: ClientSession,
  ): Promise<void> {
    try {
      await this.availabilityModel.updateOne(
        { service_id: serviceId, available_date: availableDate },
        {
          $setOnInsert: {
            id: uuidv4(),
            service_id: serviceId,
            available_date: availableDate,
            total_slots: defaultSlots,
            booked_slots: 0,
            price_override: null,
            is_blocked: false,
            block_reason: null,
            block_type: null,
          },
        },
        { upsert: true, session },
      );
    } catch (err: any) {
      // Ignore harmless concurrent duplicate insert race on (service_id, available_date)
      if (err?.code !== 11000) {
        throw err;
      }
    }
  }

  private async restoreInventoryInTransaction(
    session: ClientSession,
    booking: Partial<Booking>,
  ): Promise<void> {
    const service = booking.service_id
      ? await this.serviceModel.findOne({ id: booking.service_id }).session(session).lean()
      : null;

    if (booking.room_type_id || service?.type === 'hotel' || service?.type === 'homestay') {
      if (booking.room_type_id) {
        const qty = Math.max(1, Number(booking.quantity ?? 1));
        await this.roomTypeModel.findOneAndUpdate(
          { id: booking.room_type_id },
          { $inc: { inventory: qty } },
          { session },
        );
      }
      return;
    }

    if (booking.service_id && booking.check_in_date) {
      const requiredSlots = Math.max(
        1,
        Number(booking.num_adults ?? 1) + Number(booking.num_children ?? 0),
      );
      const decResult = await this.availabilityModel.findOneAndUpdate(
        {
          service_id: booking.service_id,
          available_date: booking.check_in_date,
          booked_slots: { $gte: requiredSlots },
        },
        { $inc: { booked_slots: -requiredSlots } },
        { session },
      );

      if (!decResult) {
        await this.availabilityModel.updateOne(
          { service_id: booking.service_id, available_date: booking.check_in_date },
          { $set: { booked_slots: 0 } },
          { session },
        );
      }
    }
  }

  private async requireProviderProfile(userId: string): Promise<ProviderProfileDocument> {
    const provider = await this.providerProfileModel.findOne({ user_id: userId });
    if (!provider) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy hồ sơ nhà cung cấp.',
      });
    }
    return provider;
  }

  private getTodayVn(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }
}
