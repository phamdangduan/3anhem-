import { timingSafeEqual } from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import {
  escapeRegExp,
  parseQueryBoolean,
  toIsoTimestamp,
} from '../../common/utils/string.util';
import { BookingService } from '../booking/booking.service';
import { Booking, BookingDocument } from '../booking/schemas/booking.schema';
import { QuarantinedBooking, QuarantinedBookingDocument } from '../booking/schemas/quarantined-booking.schema';
import { ProviderProfile, ProviderProfileDocument } from '../profile/schemas/provider-profile.schema';
import { UpsellService } from '../upsell/upsell.service';
import { WalletLedgerService } from '../wallet/wallet-ledger.service';
import { ConfirmCashPaymentDto, InitiatePaymentDto } from './dto/payment.dto';

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);

  constructor(
    @InjectModel(Booking.name) private readonly bookingModel: Model<BookingDocument>,
    @InjectModel(QuarantinedBooking.name)
    private readonly quarantinedModel: Model<QuarantinedBookingDocument>,
    @InjectModel(ProviderProfile.name)
    private readonly providerProfileModel: Model<ProviderProfileDocument>,
    private readonly bookingService: BookingService,
    private readonly walletLedgerService: WalletLedgerService,
    private readonly upsellService: UpsellService,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Initiate payment (full 100%, deposit 30%, or remaining 70%) via SePay QR or SocialTravel Wallet
   * (`POST /api/payment/initiate`).
   */
  async initiatePayment(userId: string, dto: InitiatePaymentDto): Promise<Record<string, any>> {
    await this.bookingService.assertNotQuarantined(dto.booking_id);

    const booking = await this.bookingModel
      .findOne({ id: dto.booking_id, user_id: userId })
      .lean();
    if (!booking) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đơn đặt chỗ.',
      });
    }

    const paymentMethod = dto.payment_method;
    const paymentType = dto.payment_type ?? 'full_100';

    // Check if paying the remaining 70% (already has deposit paid)
    if (booking.deposit_paid_at && !booking.remaining_paid_at) {
      if (paymentMethod === 'wallet') {
        return this.processRemainingWalletPayment(booking, userId);
      }
      return this.buildSepayQrResponse(booking, 'remaining_70');
    }

    if (booking.payment_status !== 'pending') {
      throw new BadRequestException({
        success: false,
        message: 'Đơn đặt chỗ đã được thanh toán rồi.',
      });
    }

    const totalAmount = Number(booking.total_amount ?? 0);
    const depositAmount = Math.round(totalAmount * 0.3);
    const remainingAmount = totalAmount - depositAmount;

    if (paymentMethod === 'wallet') {
      return this.processWalletPayment(
        booking,
        userId,
        paymentType,
        depositAmount,
        remainingAmount,
      );
    }

    await this.walletLedgerService.runAtomicWalletTransaction(async (session) => {
      await this.bookingModel
        .updateOne(
          { id: booking.id, payment_status: 'pending' },
          {
            $set: {
              payment_method: paymentMethod,
              payment_type: paymentType,
              deposit_amount: depositAmount,
              remaining_amount: remainingAmount,
            },
          },
        )
        .session(session);
    });

    return this.buildSepayQrResponse(
      {
        ...booking,
        payment_method: paymentMethod,
        payment_type: paymentType,
        deposit_amount: depositAmount,
        remaining_amount: remainingAmount,
      },
      paymentType,
    );
  }

  /**
   * Provider confirms collecting the remaining 70% in physical cash
   * (`POST /api/provider/bookings/:id/confirm-cash-payment`).
   */
  async confirmCashPayment(
    providerUserId: string,
    routeBookingId: string,
    dto: ConfirmCashPaymentDto,
  ): Promise<Record<string, any>> {
    const bookingId = routeBookingId || dto.booking_id || '';
    if (!bookingId) {
      throw new BadRequestException({
        success: false,
        message: 'Mã đơn đặt chỗ không hợp lệ.',
      });
    }

    await this.bookingService.assertNotQuarantined(bookingId);

    const booking = await this.bookingModel
      .findOne({
        id: bookingId,
        payment_type: 'deposit_30',
        deposit_paid_at: { $ne: null },
        remaining_paid_at: null,
      })
      .lean();

    if (!booking) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đơn hàng hoặc đơn không ở trạng thái cần thanh toán còn lại.',
      });
    }

    const provider = await this.providerProfileModel
      .findOne({ user_id: providerUserId })
      .lean();
    if (!provider || booking.provider_id !== provider.id) {
      throw new ForbiddenException({
        success: false,
        message: 'Không có quyền thực hiện.',
      });
    }

    const opNonce = uuidv4();
    const hydrated = await this.walletLedgerService.runAtomicWalletTransaction(async (session) => {
      await this.bookingService.assertNotQuarantined(bookingId, session);

      const now = new Date();
      const updated = await this.bookingModel.findOneAndUpdate(
        {
          id: bookingId,
          provider_id: provider.id,
          payment_type: 'deposit_30',
          deposit_paid_at: { $ne: null },
          remaining_paid_at: null,
        },
        {
          $set: {
            remaining_paid_at: now,
            remaining_payment_method: 'cash',
          },
        },
        { session, returnDocument: 'after' },
      );

      if (!updated) {
        throw new NotFoundException({
          success: false,
          message: 'Không tìm thấy đơn hàng hoặc đơn không ở trạng thái cần thanh toán còn lại.',
        });
      }

      await this.walletLedgerService.addToEscrowInTransaction(
        session,
        updated.provider_id,
        Number(updated.remaining_amount ?? 0),
        updated.toObject(),
        `payment:cash:${bookingId}:${opNonce}`,
      );

      const hydratedDoc = await this.bookingService.hydrateSingleBooking(
        updated.toObject(),
        session,
      );
      await this.bookingService.enqueueBookingStatusOutbox(
        session,
        updated.toObject(),
        hydratedDoc,
        'remaining_cash_paid',
        'Đã xác nhận nhận tiền mặt 70% còn lại.',
        `booking:remaining_cash_paid:${bookingId}:${opNonce}`,
      );

      return hydratedDoc;
    });

    return {
      success: true,
      message: 'Đã xác nhận thanh toán 70% bằng tiền mặt.',
      data: hydrated,
    };
  }

  /**
   * Process incoming SePay webhook (`POST /api/payment/sepay/webhook`).
   * Supports API Key auth (timing-safe), incoming-only filter, bank space/hyphen normalization,
   * BK-/UP- booking codes, 1,000đ tolerance, and HTTP 200 responses (`P4-Q5`).
   */
  async handleSepayWebhook(
    authHeader: string | undefined,
    rawBody: Record<string, any>,
  ): Promise<Record<string, any>> {
    this.logger.log(
      `SePay webhook received: type=${rawBody?.transferType ?? 'n/a'} amount=${rawBody?.transferAmount ?? rawBody?.amount ?? 0} content=${String(rawBody?.transferContent ?? rawBody?.content ?? '').slice(0, 120)}`,
    );

    const webhookToken = this.configService.get<string>('SEPAY_WEBHOOK_TOKEN', '').trim();
    if (webhookToken) {
      const provided = String(authHeader ?? '')
        .trim()
        .replace(/^(Apikey|Bearer)\s+/i, '')
        .trim();
      const expectedBuf = Buffer.from(webhookToken, 'utf8');
      const providedBuf = Buffer.from(provided, 'utf8');
      const tokenMatches =
        provided.length > 0 &&
        expectedBuf.length === providedBuf.length &&
        timingSafeEqual(expectedBuf, providedBuf);

      if (!authHeader || !tokenMatches) {
        this.logger.warn('SePay webhook: Unauthorized - Invalid token or header');
        throw new UnauthorizedException({
          success: false,
          message: 'Unauthorized',
        });
      }
    }

    // Ignore outgoing transactions (only process incoming money)
    if (
      rawBody?.transferType !== undefined &&
      String(rawBody.transferType).trim().toLowerCase() !== 'in'
    ) {
      this.logger.log(`SePay webhook: Ignored non-incoming transaction (${rawBody.transferType})`);
      return { success: true, message: 'Bỏ qua giao dịch tiền ra' };
    }

    const content = String(rawBody?.transferContent ?? rawBody?.content ?? '');
    const amount = Number(rawBody?.transferAmount ?? rawBody?.amount ?? 0) || 0;

    const hasFullPrefix = /THANHTOAN/i.test(content);
    let isDeposit = /TOCCOC/i.test(content);
    let isRemaining = /TOCNON/i.test(content);

    // Match BK-/UP- booking codes even when banks replace '-' with spaces or strip separators
    const match =
      content.match(/(?:BK|UP)[\s-]*[A-Z0-9]{6}[\s-]*\d{6}/i) ??
      content.match(/\b(?:BK|UP)[\s-]*[A-Z0-9]{3,10}[\s-]*\d{2,8}\b/i);
    const rawBookingCode = match ? match[0] : null;
    if (!rawBookingCode) {
      this.logger.log(`SePay webhook: No booking code found in content: ${content}`);
      return { success: true, message: 'Không tìm thấy mã đặt chỗ' };
    }

    const booking = await this.findBookingByCode(rawBookingCode);
    if (!booking) {
      this.logger.log(`SePay webhook: Booking not found for raw code: ${rawBookingCode}`);
      return { success: true, message: 'Không tìm thấy đơn hàng' };
    }

    const isQuarantined = await this.quarantinedModel
      .findOne({ $or: [{ id: booking.id }, { booking_code: booking.booking_code }] })
      .lean();
    if (isQuarantined) {
      return { success: true, message: 'Đơn đặt chỗ đang cách ly (read-only)' };
    }

    // Fallback payment type inference if customer forgot TOCCOC/TOCNON prefix
    if (!isDeposit && !isRemaining && !hasFullPrefix && booking.payment_type === 'deposit_30') {
      if (booking.deposit_paid_at && !booking.remaining_paid_at) {
        isRemaining = true;
      } else if (!booking.deposit_paid_at) {
        isDeposit = true;
      }
    }

    if (isRemaining) {
      return this.handleRemainingWebhook(booking, amount);
    }

    return this.handleInitialWebhook(booking, amount, isDeposit);
  }

  /**
   * Polling endpoint for payment status (`GET /api/payment/status/:bookingId`).
   * Preserves `?simulate_paid=true` and `X-Simulate-Paid: true` (`P4-Q5`).
   */
  async checkPaymentStatus(
    userId: string,
    bookingId: string,
    simulateQuery?: string,
    simulateHeader?: string,
  ): Promise<Record<string, any>> {
    await this.bookingService.assertNotQuarantined(bookingId);

    let booking = await this.bookingModel
      .findOne({ id: bookingId, user_id: userId })
      .lean();
    if (!booking) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đơn',
      });
    }

    const isProd = this.configService.get<string>('NODE_ENV', 'development') === 'production';
    const wantsSimulate =
      !isProd && (parseQueryBoolean(simulateQuery) === true || simulateHeader === 'true');

    if (wantsSimulate) {
      if (
        booking.payment_type === 'deposit_30' &&
        booking.deposit_paid_at &&
        !booking.remaining_paid_at
      ) {
        await this.handleRemainingWebhook(booking, Number(booking.remaining_amount ?? 0));
        booking =
          (await this.bookingModel.findOne({ id: bookingId, user_id: userId }).lean()) ?? booking;
      } else if (booking.payment_status !== 'paid') {
        const isDeposit = booking.payment_type === 'deposit_30';
        const simAmount = isDeposit
          ? Number(booking.deposit_amount ?? 0)
          : Number(booking.total_amount ?? 0);
        await this.handleInitialWebhook(booking, simAmount, isDeposit);
        booking =
          (await this.bookingModel.findOne({ id: bookingId, user_id: userId }).lean()) ?? booking;
      }
    }

    return {
      success: true,
      data: {
        booking_id: booking.id,
        booking_code: booking.booking_code,
        payment_status: booking.payment_status,
        status: booking.status,
        paid_at: toIsoTimestamp(booking.paid_at),
        total_amount: Number(booking.total_amount ?? 0),
        payment_type: booking.payment_type ?? null,
        deposit_amount:
          booking.deposit_amount !== null && booking.deposit_amount !== undefined
            ? Number(booking.deposit_amount)
            : null,
        remaining_amount:
          booking.remaining_amount !== null && booking.remaining_amount !== undefined
            ? Number(booking.remaining_amount)
            : null,
        deposit_paid_at: toIsoTimestamp(booking.deposit_paid_at),
        remaining_paid_at: toIsoTimestamp(booking.remaining_paid_at),
        remaining_payment_method: booking.remaining_payment_method ?? null,
        needs_remaining_payment:
          booking.payment_type === 'deposit_30' &&
          booking.deposit_paid_at !== null &&
          booking.remaining_paid_at === null,
      },
    };
  }

  // ==================== PRIVATE PAYMENT FLOWS ====================

  private async processWalletPayment(
    booking: Partial<Booking>,
    userId: string,
    paymentType: 'full_100' | 'deposit_30',
    depositAmount: number,
    remainingAmount: number,
  ): Promise<Record<string, any>> {
    const amountToPay =
      paymentType === 'deposit_30' ? depositAmount : Number(booking.total_amount ?? 0);
    const opNonce = uuidv4();

    const hydrated = await this.walletLedgerService.runAtomicWalletTransaction(async (session) => {
      await this.bookingService.assertNotQuarantined(booking.id!, session);

      const now = new Date();
      const updatedBooking = await this.bookingModel.findOneAndUpdate(
        { id: booking.id, user_id: userId, payment_status: 'pending' },
        {
          $set: {
            payment_method: 'wallet',
            payment_type: paymentType,
            deposit_amount: depositAmount,
            remaining_amount: remainingAmount,
            payment_status: 'paid',
            status: 'confirmed',
            ...(paymentType === 'deposit_30' ? { deposit_paid_at: now } : { paid_at: now }),
          },
        },
        { session, returnDocument: 'after' },
      );

      if (!updatedBooking) {
        throw new BadRequestException({
          success: false,
          message: 'Đơn đặt chỗ đã được thanh toán rồi.',
        });
      }

      await this.walletLedgerService.debitBookingPaymentInTransaction(
        session,
        userId,
        amountToPay,
        updatedBooking.toObject(),
        `Thanh toán bằng ví SocialTravel cho đơn #${updatedBooking.booking_code}`,
        'Số dư ví SocialTravel không đủ để thực hiện thanh toán.',
        `payment:wallet:user:${updatedBooking.id}:${opNonce}`,
      );

      await this.walletLedgerService.addToEscrowInTransaction(
        session,
        updatedBooking.provider_id,
        amountToPay,
        updatedBooking.toObject(),
        `payment:wallet:escrow:${updatedBooking.id}:${opNonce}`,
      );

      const hydratedDoc = await this.bookingService.hydrateSingleBooking(
        updatedBooking.toObject(),
        session,
      );
      await this.bookingService.enqueueBookingStatusOutbox(
        session,
        updatedBooking.toObject(),
        hydratedDoc,
        'paid',
        'Thanh toán ví thành công.',
        `booking:wallet_paid:${updatedBooking.id}:${opNonce}`,
      );

      return hydratedDoc;
    });

    return {
      success: true,
      message: 'Thanh toán bằng Ví SocialTravel thành công!',
      data: hydrated,
    };
  }

  private async processRemainingWalletPayment(
    booking: Partial<Booking>,
    userId: string,
  ): Promise<Record<string, any>> {
    const amountToPay = Number(booking.remaining_amount ?? 0);
    const opNonce = uuidv4();

    const hydrated = await this.walletLedgerService.runAtomicWalletTransaction(async (session) => {
      await this.bookingService.assertNotQuarantined(booking.id!, session);

      const now = new Date();
      const updatedBooking = await this.bookingModel.findOneAndUpdate(
        {
          id: booking.id,
          user_id: userId,
          deposit_paid_at: { $ne: null },
          remaining_paid_at: null,
        },
        {
          $set: {
            remaining_paid_at: now,
            paid_at: now,
          },
        },
        { session, returnDocument: 'after' },
      );

      if (!updatedBooking) {
        throw new BadRequestException({
          success: false,
          message: 'Đơn đặt chỗ đã được thanh toán phần còn lại rồi.',
        });
      }

      await this.walletLedgerService.debitBookingPaymentInTransaction(
        session,
        userId,
        amountToPay,
        updatedBooking.toObject(),
        `Thanh toán 70% còn lại qua ví SocialTravel cho đơn #${updatedBooking.booking_code}`,
        'Số dư ví SocialTravel không đủ để thanh toán phần còn lại.',
        `payment:remaining_wallet:user:${updatedBooking.id}:${opNonce}`,
      );

      await this.walletLedgerService.addToEscrowInTransaction(
        session,
        updatedBooking.provider_id,
        amountToPay,
        updatedBooking.toObject(),
        `payment:remaining_wallet:escrow:${updatedBooking.id}:${opNonce}`,
      );

      const hydratedDoc = await this.bookingService.hydrateSingleBooking(
        updatedBooking.toObject(),
        session,
      );
      await this.bookingService.enqueueBookingStatusOutbox(
        session,
        updatedBooking.toObject(),
        hydratedDoc,
        'paid',
        'Thanh toán 70% còn lại thành công.',
        `booking:remaining_wallet_paid:${updatedBooking.id}:${opNonce}`,
      );

      return hydratedDoc;
    });

    return {
      success: true,
      message: 'Thanh toán 70% còn lại thành công!',
      data: hydrated,
    };
  }

  private buildSepayQrResponse(
    booking: Partial<Booking>,
    mode: 'full_100' | 'deposit_30' | 'remaining_70',
  ): Record<string, any> {
    const bankAccount = this.configService.get<string>('SEPAY_ACCOUNT_NUMBER', '0777862705');
    const bankCode = this.configService.get<string>('SEPAY_BANK_CODE', 'MB');
    const accountName = this.configService.get<string>('SEPAY_ACCOUNT_NAME', 'PHAM DANG DUAN');

    const configMap = {
      deposit_30: {
        amount: Math.trunc(Number(booking.deposit_amount ?? 0)),
        prefix: 'TOCCOC',
        label: 'Đặt cọc 30%',
        ttlMinutes: 15,
        message: 'Vui lòng quét mã QR để hoàn tất thanh toán.',
      },
      full_100: {
        amount: Math.trunc(Number(booking.total_amount ?? 0)),
        prefix: 'THANHTOAN',
        label: 'Thanh toán 100%',
        ttlMinutes: 15,
        message: 'Vui lòng quét mã QR để hoàn tất thanh toán.',
      },
      remaining_70: {
        amount: Math.trunc(Number(booking.remaining_amount ?? 0)),
        prefix: 'TOCNON',
        label: 'Thanh toán 70% còn lại',
        ttlMinutes: 30,
        message: 'Quét mã QR để thanh toán phần còn lại.',
      },
    } as const;

    const cfg = configMap[mode];
    const transferContent = `${cfg.prefix} ${booking.booking_code}`;
    const query = new URLSearchParams({
      acc: bankAccount,
      bank: bankCode,
      amount: String(cfg.amount),
      des: transferContent,
      template: 'compact2',
      download: 'false',
    });
    const qrUrl = `https://qr.sepay.vn/img?${query.toString()}`;
    const expiresAt = new Date(Date.now() + cfg.ttlMinutes * 60 * 1000).toISOString();

    return {
      success: true,
      message: cfg.message,
      data: {
        booking_id: booking.id,
        booking_code: booking.booking_code,
        payment_type: mode,
        label: cfg.label,
        amount: cfg.amount,
        total_amount: Number(booking.total_amount ?? 0),
        payment_method: 'sepay',
        account_name: accountName,
        bank_account: bankAccount,
        bank_code: bankCode,
        transfer_content: transferContent,
        qr_url: qrUrl,
        fallback_qr_url: '/images/user_qr.png',
        expires_at: expiresAt,
      },
    };
  }

  private async handleInitialWebhook(
    booking: Partial<Booking>,
    amount: number,
    isDeposit: boolean,
  ): Promise<Record<string, any>> {
    if (booking.payment_status === 'paid' && !isDeposit) {
      return { success: true, message: 'Đã xử lý' };
    }

    if (booking.deposit_paid_at && isDeposit) {
      return { success: true, message: 'Cọc đã được thanh toán' };
    }

    const expectedAmount = isDeposit
      ? Number(booking.deposit_amount ?? 0)
      : Number(booking.total_amount ?? 0);

    if (
      expectedAmount > 0 &&
      Math.abs(amount - expectedAmount) > 1000 &&
      amount < expectedAmount - 1000
    ) {
      return { success: true, message: 'Số tiền không khớp' };
    }

    const opNonce = uuidv4();
    const result = await this.walletLedgerService.runAtomicWalletTransaction(async (session) => {
      const now = new Date();
      const filter = isDeposit
        ? { id: booking.id, deposit_paid_at: null }
        : { id: booking.id, payment_status: { $ne: 'paid' } };

      const updateFields = isDeposit
        ? {
            payment_method: 'sepay',
            deposit_paid_at: now,
            payment_status: 'paid',
            status: 'confirmed',
          }
        : {
            payment_method: 'sepay',
            payment_status: 'paid',
            paid_at: now,
            status: 'confirmed',
          };

      const updated = await this.bookingModel.findOneAndUpdate(
        filter,
        { $set: updateFields },
        { session, returnDocument: 'after' },
      );

      if (!updated) {
        return {
          alreadyProcessed: true,
          message: isDeposit ? 'Cọc đã được thanh toán' : 'Đã xử lý',
        };
      }

      const escrowAmount = isDeposit
        ? Number(updated.deposit_amount ?? 0)
        : Number(updated.total_amount ?? 0);

      await this.walletLedgerService.addToEscrowInTransaction(
        session,
        updated.provider_id,
        escrowAmount,
        updated.toObject(),
        `sepay:initial:escrow:${updated.id}:${opNonce}`,
      );

      await this.upsellService.enqueueUpsellInvitationInSession(session, updated.toObject());

      const hydratedDoc = await this.bookingService.hydrateSingleBooking(
        updated.toObject(),
        session,
      );
      await this.bookingService.enqueueBookingStatusOutbox(
        session,
        updated.toObject(),
        hydratedDoc,
        'paid',
        'Đơn đặt chỗ đã được thanh toán thành công!',
        `booking:sepay_paid:${updated.id}:${opNonce}`,
      );

      return { alreadyProcessed: false, message: 'Xác nhận thanh toán thành công' };
    });

    return { success: true, message: result.message };
  }

  private async handleRemainingWebhook(
    booking: Partial<Booking>,
    amount: number,
  ): Promise<Record<string, any>> {
    if (booking.remaining_paid_at) {
      return { success: true, message: 'Đã xử lý' };
    }

    if (!booking.deposit_paid_at) {
      return { success: true, message: 'Lỗi logic' };
    }

    const expectedAmount = Number(booking.remaining_amount ?? 0);
    if (
      expectedAmount > 0 &&
      Math.abs(amount - expectedAmount) > 1000 &&
      amount < expectedAmount - 1000
    ) {
      return { success: true, message: 'Số tiền không khớp' };
    }

    const opNonce = uuidv4();
    const result = await this.walletLedgerService.runAtomicWalletTransaction(async (session) => {
      const now = new Date();
      const updated = await this.bookingModel.findOneAndUpdate(
        {
          id: booking.id,
          deposit_paid_at: { $ne: null },
          remaining_paid_at: null,
        },
        {
          $set: {
            remaining_paid_at: now,
            remaining_payment_method: 'sepay',
            payment_status: 'paid',
            paid_at: now,
          },
        },
        { session, returnDocument: 'after' },
      );

      if (!updated) {
        return { message: 'Đã xử lý' };
      }

      await this.walletLedgerService.addToEscrowInTransaction(
        session,
        updated.provider_id,
        Number(updated.remaining_amount ?? 0),
        updated.toObject(),
        `sepay:remaining:escrow:${updated.id}:${opNonce}`,
      );

      const hydratedDoc = await this.bookingService.hydrateSingleBooking(
        updated.toObject(),
        session,
      );
      await this.bookingService.enqueueBookingStatusOutbox(
        session,
        updated.toObject(),
        hydratedDoc,
        'remaining_paid',
        'Thanh toán 70% còn lại thành công!',
        `booking:sepay_remaining_paid:${updated.id}:${opNonce}`,
      );

      return { message: 'Xác nhận thanh toán 70% thành công' };
    });

    return { success: true, message: result.message };
  }

  private async findBookingByCode(rawCode: string): Promise<Partial<Booking> | null> {
    const trimmed = rawCode.trim().toUpperCase();
    const exact = await this.bookingModel.findOne({ booking_code: trimmed }).lean();
    if (exact) return exact;

    const stripped = trimmed.replace(/[\s-]+/g, '');
    if (!stripped) return null;

    const pattern = `^${stripped
      .split('')
      .map((ch) => escapeRegExp(ch))
      .join('[\\s-]*')}$`;

    return this.bookingModel
      .findOne({ booking_code: { $regex: pattern, $options: 'i' } })
      .lean();
  }
}
