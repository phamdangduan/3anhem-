import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Long } from 'mongodb';
import { ClientSession, Connection, Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { UserRole } from '../../common/decorators/roles.decorator';
import { MongoTransactionRunner } from '../../database/mongo-transaction.runner';
import { User, UserDocument } from '../auth/schemas/user.schema';
import { BookingService } from '../booking/booking.service';
import { Booking, BookingDocument } from '../booking/schemas/booking.schema';
import { CounterService } from '../counter/counter.service';
import { OutboxService } from '../outbox/outbox.service';
import { ProviderProfile, ProviderProfileDocument } from '../profile/schemas/provider-profile.schema';
import {
  HotelRoomType,
  HotelRoomTypeDocument,
  serializeRoomType,
} from '../service/schemas/hotel-room-type.schema';
import { Service, ServiceDocument } from '../service/schemas/service.schema';
import { CheckAvailableUpsellsDto, UpsertUpsellDto } from './dto/upsell.dto';
import {
  serializeServiceUpsellBase,
  ServiceUpsell,
  ServiceUpsellDocument,
} from './schemas/service-upsell.schema';

@Injectable()
export class UpsellService {
  private readonly frontendUrl: string;

  constructor(
    @InjectModel(ServiceUpsell.name) private readonly upsellModel: Model<ServiceUpsellDocument>,
    @InjectModel(Booking.name) private readonly bookingModel: Model<BookingDocument>,
    @InjectModel(Service.name) private readonly serviceModel: Model<ServiceDocument>,
    @InjectModel(HotelRoomType.name) private readonly roomTypeModel: Model<HotelRoomTypeDocument>,
    @InjectModel(ProviderProfile.name)
    private readonly providerProfileModel: Model<ProviderProfileDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly bookingService: BookingService,
    private readonly counterService: CounterService,
    private readonly outboxService: OutboxService,
    private readonly transactionRunner: MongoTransactionRunner,
    private readonly configService: ConfigService,
  ) {
    this.frontendUrl = this.configService.get<string>('APP_URL', 'http://localhost:3000');
  }

  // ==================== PROVIDER / ADMIN CRUD ====================

  async getProviderUpsells(actorUserId: string, actorRole: UserRole): Promise<Record<string, any>> {
    const filter: Record<string, any> = actorRole === 'admin' ? {} : { provider_id: actorUserId };
    const docs = await this.upsellModel.collection
      .find(filter, { promoteLongs: false } as any)
      .sort({ created_at: -1 })
      .toArray();

    const data = await this.hydrateUpsells(docs);
    return { success: true, data };
  }

  async getProviderUpsellById(
    actorUserId: string,
    actorRole: UserRole,
    rawId: string,
  ): Promise<Record<string, any>> {
    const idLong = this.parseUpsellIdOrThrow404(rawId);
    const doc = await this.upsellModel.collection.findOne(
      { id: idLong },
      { promoteLongs: false } as any,
    );

    if (!doc) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy chiến dịch Upsell.',
      });
    }

    if (actorRole !== 'admin' && doc.provider_id !== actorUserId) {
      throw new ForbiddenException({
        success: false,
        message: 'Bạn không có quyền xem chiến dịch Upsell này.',
      });
    }

    const [data] = await this.hydrateUpsells([doc]);
    return { success: true, data };
  }

  async upsertUpsell(actorUserId: string, dto: UpsertUpsellDto): Promise<Record<string, any>> {
    const providerProfile = await this.providerProfileModel
      .findOne({ user_id: actorUserId })
      .lean();
    if (!providerProfile) {
      throw new ForbiddenException({
        success: false,
        message: 'Không tìm thấy hồ sơ nhà cung cấp.',
      });
    }

    const triggerServiceId = dto.trigger_service_id ?? dto.service_id ?? null;
    if (!triggerServiceId) {
      throw new BadRequestException({
        success: false,
        message: 'Vui lòng chọn dịch vụ kích hoạt Upsell.',
      });
    }

    const targetServiceId = dto.target_service_id ?? triggerServiceId;
    const triggerRoomTypeId = dto.trigger_room_type_id ?? null;
    const targetRoomTypeId = dto.target_room_type_id ?? null;
    const perkServiceId = dto.perk_service_id ?? null;

    if (
      triggerRoomTypeId &&
      targetRoomTypeId &&
      triggerServiceId === targetServiceId &&
      triggerRoomTypeId === targetRoomTypeId
    ) {
      throw new BadRequestException({
        success: false,
        message: 'Loại phòng kích hoạt và nâng cấp phải khác nhau.',
      });
    }

    // Strict ownership verification: provider MUST own trigger, target, and optional perk services
    const [triggerSvc, targetSvc, perkSvc] = await Promise.all([
      this.assertOwnedService(providerProfile.id, triggerServiceId, 'trigger_service_id'),
      this.assertOwnedService(providerProfile.id, targetServiceId, 'target_service_id'),
      perkServiceId
        ? this.assertOwnedService(providerProfile.id, perkServiceId, 'perk_service_id')
        : Promise.resolve(null),
    ]);

    if (triggerRoomTypeId) {
      await this.assertRoomTypeBelongsToService(triggerSvc.id, triggerRoomTypeId, 'trigger_room_type_id');
    }
    if (targetRoomTypeId) {
      await this.assertRoomTypeBelongsToService(targetSvc.id, targetRoomTypeId, 'target_room_type_id');
    }

    const existing = await this.upsellModel.collection.findOne(
      {
        provider_id: actorUserId,
        trigger_service_id: triggerSvc.id,
        trigger_room_type_id: triggerRoomTypeId,
      },
      { promoteLongs: false } as any,
    );

    const now = new Date();
    const updateSet: Record<string, any> = {
      // Security: always bind authenticated principal's user ID, never client input
      provider_id: actorUserId,
      trigger_service_id: triggerSvc.id,
      trigger_room_type_id: triggerRoomTypeId,
      trigger_quantity: dto.trigger_quantity ?? 1,
      target_service_id: targetSvc.id,
      target_room_type_id: targetRoomTypeId,
      upsell_price_adjustment: Math.round(Number(dto.upsell_price_adjustment ?? 0)),
      perk_service_id: perkSvc ? perkSvc.id : null,
      perk_discount_percent: dto.perk_discount_percent ?? 0,
      is_active: dto.is_active ?? true,
      description: dto.description ?? null,
      updated_at: now,
    };

    let savedDoc: Record<string, any>;
    if (existing) {
      await this.upsellModel.collection.updateOne(
        { id: existing.id },
        { $set: updateSet },
      );
      savedDoc = (await this.upsellModel.collection.findOne(
        { id: existing.id },
        { promoteLongs: false } as any,
      ))!;
    } else {
      const nextId: Long = await this.counterService.nextBigIntId('service_upsells');
      const insertDoc: Record<string, any> = {
        id: nextId,
        ...updateSet,
        created_at: now,
      };
      await this.upsellModel.collection.insertOne(insertDoc);
      savedDoc = insertDoc;
    }

    const [data] = await this.hydrateUpsells([savedDoc]);
    return { success: true, data };
  }

  async destroyUpsell(
    actorUserId: string,
    actorRole: UserRole,
    rawId: string,
  ): Promise<Record<string, any>> {
    const idLong = this.parseUpsellIdOrThrow404(rawId);

    const doc = await this.upsellModel.collection.findOne(
      { id: idLong },
      { promoteLongs: false } as any,
    );
    if (!doc) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy chiến dịch Upsell.',
      });
    }

    if (actorRole !== 'admin' && doc.provider_id !== actorUserId) {
      throw new ForbiddenException({
        success: false,
        message: 'Bạn không có quyền xóa chiến dịch Upsell này.',
      });
    }

    await this.upsellModel.collection.deleteOne({ id: idLong });
    return { success: true };
  }

  // ==================== TOURIST CHECK / PREVIEW / UPGRADE ====================

  async checkAvailableUpsells(dto: CheckAvailableUpsellsDto): Promise<Record<string, any>> {
    const matchedDocs: Record<string, any>[] = [];

    for (const item of dto.items) {
      const roomFilter = item.room_type_id
        ? { $in: [item.room_type_id, null] }
        : null;

      const candidates = await this.upsellModel.collection
        .find(
          {
            trigger_service_id: item.service_id,
            trigger_room_type_id: roomFilter,
            is_active: true,
          },
          { promoteLongs: false } as any,
        )
        .toArray();

      const preferred =
        candidates.find((c) => item.room_type_id && c.trigger_room_type_id === item.room_type_id) ??
        candidates[0];
      if (preferred) {
        matchedDocs.push(preferred);
      }
    }

    const data = await this.hydrateUpsells(matchedDocs);
    return { success: true, data };
  }

  async getUpgradePreview(userId: string, bookingId: string): Promise<Record<string, any>> {
    const booking = await this.bookingModel.findOne({ id: bookingId }).lean();
    if (!booking) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đơn hàng.',
      });
    }

    if (booking.user_id !== userId) {
      throw new ForbiddenException({
        success: false,
        message: 'Bạn không có quyền xem thông tin nâng cấp của đơn hàng này.',
      });
    }

    const upsell = await this.findMatchingUpsellForBooking(booking);
    if (!upsell) {
      throw new NotFoundException({
        success: false,
        message: 'Không có nâng cấp phù hợp.',
      });
    }

    const [hydratedUpsell, hydratedBooking] = await Promise.all([
      this.hydrateUpsells([upsell]).then((rows) => rows[0]),
      this.bookingService.hydrateSingleBooking(booking),
    ]);

    const nights = this.bookingService.calculateNights(booking.check_in_date, booking.check_out_date);
    const targetRoomBase = hydratedUpsell.target_room_type?.base_price;
    const serviceBase = hydratedBooking.service?.base_price ?? 0;
    const newBasePrice = Number(targetRoomBase ?? serviceBase ?? 0);
    const qty = Math.max(1, Number(booking.quantity ?? 1));
    const newRoomTotal = Math.round(newBasePrice * nights * qty);

    let perkData: Record<string, any> | null = null;
    let newTotal = newRoomTotal;

    if (hydratedUpsell.perk_service) {
      const perkPrice = Math.round(Number(hydratedUpsell.perk_service.base_price ?? 0));
      const discountPct = Number(upsell.perk_discount_percent ?? 0);
      const finalPerkPrice = Math.round(perkPrice * (1 - discountPct / 100));
      perkData = {
        service: hydratedUpsell.perk_service,
        original_price: perkPrice,
        final_price: finalPerkPrice,
        savings: perkPrice - finalPerkPrice,
      };
      newTotal = newRoomTotal + finalPerkPrice;
    }

    const oldPrice = Math.round(Number(booking.total_amount ?? 0));
    return {
      success: true,
      data: {
        booking: hydratedBooking,
        upsell: hydratedUpsell,
        comparison: {
          old_total: oldPrice,
          new_total: newTotal,
          difference: Math.max(0, newTotal - oldPrice),
        },
        perk: perkData,
      },
    };
  }

  async upgradeBooking(userId: string, bookingId: string): Promise<Record<string, any>> {
    await this.bookingService.assertNotQuarantined(bookingId);

    const probe = await this.bookingModel.findOne({ id: bookingId }).lean();
    if (!probe) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đơn hàng.',
      });
    }
    if (probe.user_id !== userId) {
      throw new ForbiddenException({
        success: false,
        message: 'Bạn không có quyền nâng cấp đơn hàng này.',
      });
    }
    if (!['confirmed', 'paid'].includes(probe.status)) {
      throw new BadRequestException({
        success: false,
        message: 'Trạng thái đơn hàng không hợp lệ.',
      });
    }

    const hydratedNewBooking = await this.bookingService.withBookingLock(
      probe.service_id,
      probe.check_in_date,
      async () =>
        this.transactionRunner.runInTransaction(async (session) => {
          await this.bookingService.assertNotQuarantined(bookingId, session);

          const now = new Date();
          const newBookingId = uuidv4();
          const newBookingCode = this.bookingService.generateBookingCode('UP');

          const oldBooking = await this.bookingModel.findOneAndUpdate(
            {
              id: bookingId,
              user_id: userId,
              status: { $in: ['confirmed', 'paid'] },
            },
            {
              $set: {
                status: 'cancelled',
                cancelled_at: now,
                cancel_reason: `${probe.cancel_reason ?? ''} (Upgraded to ${newBookingCode})`.trim(),
                inventory_restored: true,
              },
            },
            { session, returnDocument: 'before' },
          );

          if (!oldBooking) {
            throw new BadRequestException({
              success: false,
              message: 'Đơn hàng đã được xử lý hoặc trạng thái không hợp lệ.',
            });
          }

          const upsell = await this.findMatchingUpsellForBooking(oldBooking.toObject(), session);
          if (!upsell) {
            throw new BadRequestException({
              success: false,
              message: 'Ưu đãi không còn khả dụng.',
            });
          }

          const qty = Math.max(1, Number(oldBooking.quantity ?? 1));
          let targetBasePrice: number | null = null;

          if (upsell.target_room_type_id) {
            const decTarget = await this.roomTypeModel.findOneAndUpdate(
              {
                id: upsell.target_room_type_id,
                status: 'active',
                inventory: { $gte: qty },
              },
              { $inc: { inventory: -qty } },
              { session, returnDocument: 'after' },
            );

            if (!decTarget) {
              throw new ConflictException({
                success: false,
                code: 'OUT_OF_STOCK',
                message: 'Xin lỗi, phòng nâng cấp hiện đã hết chỗ.',
              });
            }
            targetBasePrice = Number(decTarget.base_price ?? 0);
          }

          if (oldBooking.room_type_id && !oldBooking.inventory_restored) {
            await this.roomTypeModel.findOneAndUpdate(
              { id: oldBooking.room_type_id },
              { $inc: { inventory: qty } },
              { session },
            );
          }

          const targetService = upsell.target_service_id
            ? await this.serviceModel
                .findOne({ id: upsell.target_service_id })
                .session(session)
                .lean()
            : await this.serviceModel.findOne({ id: oldBooking.service_id }).session(session).lean();

          const unitPrice = Math.round(targetBasePrice ?? Number(targetService?.base_price ?? oldBooking.unit_price));
          const nights = this.bookingService.calculateNights(
            oldBooking.check_in_date,
            oldBooking.check_out_date,
          );
          const newRoomAmount = Math.round(unitPrice * nights * qty);

          let perkAmount = 0;
          let specialRequests = oldBooking.special_requests ?? null;
          if (upsell.perk_service_id) {
            const perkSvc = await this.serviceModel
              .findOne({ id: upsell.perk_service_id })
              .session(session)
              .lean();
            if (perkSvc) {
              const discountPct = Number(upsell.perk_discount_percent ?? 0);
              perkAmount = Math.round(Number(perkSvc.base_price ?? 0) * (1 - discountPct / 100));
              specialRequests = `${specialRequests ?? ''}\n[Upgraded Perk: ${perkSvc.name}]`.trim();
            }
          }

          const newTotal = Math.max(0, Math.round(newRoomAmount + perkAmount));
          const { paymentType, depositAmount, remainingAmount } =
            this.bookingService.computeDepositAndRemaining(
              newTotal,
              oldBooking.payment_type ?? 'full_100',
            );

          const createdDoc = await new this.bookingModel({
            id: newBookingId,
            booking_code: newBookingCode,
            user_id: oldBooking.user_id,
            service_id: targetService?.id ?? oldBooking.service_id,
            provider_id: targetService?.provider_id ?? oldBooking.provider_id,
            room_type_id: upsell.target_room_type_id ?? oldBooking.room_type_id,
            quantity: qty,
            check_in_date: oldBooking.check_in_date,
            check_out_date: oldBooking.check_out_date,
            num_adults: oldBooking.num_adults,
            num_children: oldBooking.num_children,
            unit_price: unitPrice,
            subtotal: newTotal,
            discount_amount: 0,
            coupon_id: null,
            coupon_code: null,
            coupon_refunded: false,
            inventory_restored: false,
            total_amount: newTotal,
            deposit_amount: depositAmount,
            remaining_amount: remainingAmount,
            escrow_held: Number(oldBooking.escrow_held ?? 0),
            status: 'confirmed',
            payment_status: 'paid',
            payment_method: oldBooking.payment_method,
            payment_type: paymentType,
            paid_at: oldBooking.paid_at ?? now,
            deposit_paid_at: oldBooking.deposit_paid_at ?? now,
            contact_name: oldBooking.contact_name,
            contact_email: oldBooking.contact_email,
            contact_phone: oldBooking.contact_phone,
            special_requests: specialRequests,
            affiliate_post_id: oldBooking.affiliate_post_id,
            upgraded_from_booking_id: oldBooking.id,
          }).save({ session });

          const refreshedOld = await this.bookingModel
            .findOne({ id: oldBooking.id })
            .session(session)
            .lean();
          const [hydratedOld, hydratedNew] = await Promise.all([
            this.bookingService.hydrateSingleBooking(refreshedOld!, session),
            this.bookingService.hydrateSingleBooking(createdDoc.toObject(), session),
          ]);

          await this.bookingService.enqueueBookingStatusOutbox(
            session,
            refreshedOld!,
            hydratedOld,
            'upgraded_source_cancelled',
            `Đơn #${oldBooking.booking_code} đã được nâng cấp sang #${newBookingCode}.`,
            `booking:upgrade_old:${oldBooking.id}:${newBookingId}`,
          );

          await this.bookingService.enqueueBookingStatusOutbox(
            session,
            createdDoc.toObject(),
            hydratedNew,
            'upgraded',
            `Nâng cấp thành công sang đơn #${newBookingCode}!`,
            `booking:upgrade_new:${newBookingId}`,
          );

          return hydratedNew;
        }),
    );

    return { success: true, data: hydratedNewBooking };
  }

  // ==================== UPSELL INVITATION OUTBOX MAIL ====================

  /**
   * Enqueue `UpsellInvitationMail` via OutboxService inside the caller's MongoDB ACID session.
   * Deduplicates cleanly via idempotency key `upsell:invitation:{bookingId}:{upsellId}` without
   * triggering E11000 transaction aborts on already-invited pairs.
   */
  async enqueueUpsellInvitationInSession(
    session: ClientSession,
    booking: Partial<Booking>,
  ): Promise<{ enqueued: boolean; idempotencyKey?: string; reason?: string }> {
    if (!booking.id || !booking.service_id || !booking.room_type_id || !booking.contact_email) {
      return { enqueued: false, reason: 'missing_stay_or_email' };
    }

    const service = await this.serviceModel
      .findOne({ id: booking.service_id })
      .session(session)
      .lean();
    if (!service || !['hotel', 'homestay'].includes(service.type)) {
      return { enqueued: false, reason: 'non_stay_service' };
    }

    const qty = Math.max(1, Number(booking.quantity ?? 1));
    const exactMatch = await this.upsellModel.collection.findOne(
      {
        trigger_service_id: booking.service_id,
        trigger_room_type_id: booking.room_type_id,
        trigger_quantity: { $lte: qty },
        is_active: true,
      },
      { session, promoteLongs: false } as any,
    );

    const upsell =
      exactMatch ??
      (await this.upsellModel.collection.findOne(
        {
          trigger_service_id: booking.service_id,
          trigger_room_type_id: null,
          is_active: true,
        },
        { session, promoteLongs: false } as any,
      ));

    if (!upsell || !upsell.target_room_type_id || upsell.target_room_type_id === booking.room_type_id) {
      return { enqueued: false, reason: 'no_eligible_upsell' };
    }

    const upsellIdSerialized = String(this.counterService.serializeBigIntId(upsell.id));
    const idempotencyKey = `upsell:invitation:${booking.id}:${upsellIdSerialized}`;

    const alreadyQueued = await this.connection
      .collection('outbox_events')
      .findOne({ idempotency_key: idempotencyKey }, { session });
    if (alreadyQueued) {
      return { enqueued: false, idempotencyKey, reason: 'already_enqueued' };
    }

    const targetRoomType = await this.roomTypeModel
      .findOne({ id: upsell.target_room_type_id })
      .session(session)
      .lean();

    const baseFrontend = this.frontendUrl.replace(/\/+$/, '');
    const upgradeUrl = `${baseFrontend}/my-bookings/${booking.id}/upgrade`;

    await this.outboxService.enqueue(session, {
      idempotency_key: idempotencyKey,
      aggregate_type: 'upsell_invitation',
      aggregate_id: booking.id,
      dispatch_type: 'email',
      event_name: 'UpsellInvitationMail',
      payload: {
        to: booking.contact_email,
        subject: '🎁 Cơ hội nâng cấp dịch vụ tuyệt vời cho chuyến đi của bạn!',
        booking_id: booking.id,
        booking_code: booking.booking_code,
        upsell_id: this.counterService.serializeBigIntId(upsell.id),
        userName: booking.contact_name,
        serviceName: service.name,
        targetRoom: targetRoomType?.name ?? null,
        upgradeUrl,
      },
    });

    return { enqueued: true, idempotencyKey };
  }

  async triggerInvitationForBooking(
    actorUserId: string,
    actorRole: UserRole,
    bookingId: string,
  ): Promise<Record<string, any>> {
    await this.bookingService.assertNotQuarantined(bookingId);

    const booking = await this.bookingModel.findOne({ id: bookingId }).lean();
    if (!booking) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy đơn đặt chỗ.',
      });
    }

    if (actorRole !== 'admin') {
      const providerProfile = await this.providerProfileModel
        .findOne({ user_id: actorUserId })
        .lean();
      if (!providerProfile || booking.provider_id !== providerProfile.id) {
        throw new ForbiddenException({
          success: false,
          message: 'Bạn không có quyền gửi lời mời nâng cấp cho đơn đặt chỗ này.',
        });
      }
    }

    const result = await this.transactionRunner.runInTransaction(async (session) => {
      await this.bookingService.assertNotQuarantined(bookingId, session);
      return this.enqueueUpsellInvitationInSession(session, booking);
    });

    return {
      success: true,
      data: result,
    };
  }

  // ==================== INTERNAL AUTOMATION / N8N ====================

  async getInternalUpsells(): Promise<Record<string, any>> {
    const docs = await this.upsellModel.collection
      .find({ is_active: true }, { promoteLongs: false } as any)
      .sort({ created_at: -1 })
      .toArray();

    const data = await this.hydrateUpsells(docs, { includeProvider: true });
    return { success: true, data };
  }

  // ==================== PRIVATE HELPERS ====================

  private parseUpsellIdOrThrow404(rawId: string): Long {
    if (!/^\d+$/.test(String(rawId).trim())) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy chiến dịch Upsell.',
      });
    }
    try {
      return this.counterService.toBsonLong(rawId);
    } catch {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy chiến dịch Upsell.',
      });
    }
  }

  private async assertOwnedService(
    providerProfileId: string,
    serviceId: string,
    fieldName: string,
  ): Promise<Service> {
    const svc = await this.serviceModel.findOne({ id: serviceId, deleted_at: null }).lean();
    if (!svc) {
      throw new NotFoundException({
        success: false,
        message: `Không tìm thấy dịch vụ cho ${fieldName}.`,
      });
    }
    if (svc.provider_id !== providerProfileId) {
      throw new ForbiddenException({
        success: false,
        message: `Bạn không có quyền sử dụng dịch vụ của nhà cung cấp khác (${fieldName}).`,
      });
    }
    return svc;
  }

  private async assertRoomTypeBelongsToService(
    serviceId: string,
    roomTypeId: string,
    fieldName: string,
  ): Promise<void> {
    const rt = await this.roomTypeModel.findOne({ id: roomTypeId, service_id: serviceId }).lean();
    if (!rt) {
      throw new BadRequestException({
        success: false,
        message: `Loại phòng (${fieldName}) không thuộc dịch vụ đã chọn.`,
      });
    }
  }

  private async findMatchingUpsellForBooking(
    booking: Partial<Booking>,
    session?: ClientSession,
  ): Promise<Record<string, any> | null> {
    if (!booking.service_id) return null;

    const candidates = await this.upsellModel.collection
      .find(
        {
          trigger_service_id: booking.service_id,
          trigger_room_type_id: booking.room_type_id ? { $in: [booking.room_type_id, null] } : null,
          is_active: true,
        },
        { session, promoteLongs: false } as any,
      )
      .toArray();

    return (
      candidates.find((c) => booking.room_type_id && c.trigger_room_type_id === booking.room_type_id) ??
      candidates[0] ??
      null
    );
  }

  private async hydrateUpsells(
    docs: Array<Record<string, any>>,
    options: { includeProvider?: boolean } = {},
  ): Promise<Array<Record<string, any>>> {
    if (docs.length === 0) return [];

    const serviceIds = Array.from(
      new Set(
        docs.flatMap((d) => [d.trigger_service_id, d.target_service_id, d.perk_service_id].filter(Boolean)),
      ),
    ) as string[];
    const roomTypeIds = Array.from(
      new Set(docs.flatMap((d) => [d.trigger_room_type_id, d.target_room_type_id].filter(Boolean))),
    ) as string[];
    const providerUserIds = options.includeProvider
      ? (Array.from(new Set(docs.map((d) => d.provider_id).filter(Boolean))) as string[])
      : [];

    const [services, roomTypes, providers] = await Promise.all([
      serviceIds.length > 0 ? this.serviceModel.find({ id: { $in: serviceIds } }).lean() : [],
      roomTypeIds.length > 0 ? this.roomTypeModel.find({ id: { $in: roomTypeIds } }).lean() : [],
      providerUserIds.length > 0 ? this.userModel.find({ id: { $in: providerUserIds } }).lean() : [],
    ]);

    const serviceMap = new Map(services.map((s) => [s.id, s]));
    const roomMap = new Map(roomTypes.map((r) => [r.id, r]));
    const userMap = new Map(providers.map((u) => [u.id, u]));

    return docs.map((doc) => {
      const out = serializeServiceUpsellBase(doc, (idVal) =>
        this.counterService.serializeBigIntId(idVal),
      );
      const triggerSvc = doc.trigger_service_id ? serviceMap.get(doc.trigger_service_id) : null;
      const targetSvc = doc.target_service_id ? serviceMap.get(doc.target_service_id) : null;
      const perkSvc = doc.perk_service_id ? serviceMap.get(doc.perk_service_id) : null;
      const triggerRt = doc.trigger_room_type_id ? roomMap.get(doc.trigger_room_type_id) : null;
      const targetRt = doc.target_room_type_id ? roomMap.get(doc.target_room_type_id) : null;

      out.trigger_service = triggerSvc
        ? { id: triggerSvc.id, name: triggerSvc.name, type: triggerSvc.type, base_price: Number(triggerSvc.base_price ?? 0) }
        : null;
      out.target_service = targetSvc
        ? { id: targetSvc.id, name: targetSvc.name, type: targetSvc.type, base_price: Number(targetSvc.base_price ?? 0) }
        : null;
      out.perk_service = perkSvc
        ? { id: perkSvc.id, name: perkSvc.name, type: perkSvc.type, base_price: Number(perkSvc.base_price ?? 0) }
        : null;
      out.trigger_room_type = triggerRt ? serializeRoomType(triggerRt) : null;
      out.target_room_type = targetRt ? serializeRoomType(targetRt) : null;

      if (options.includeProvider) {
        const provUser = userMap.get(doc.provider_id);
        out.provider = provUser
          ? { id: provUser.id, display_name: provUser.display_name, email: provUser.email }
          : null;
      }

      return out;
    });
  }
}
