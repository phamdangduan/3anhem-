import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { escapeRegExp, toIsoTimestamp } from '../../common/utils/string.util';
import { MongoTransactionRunner } from '../../database/mongo-transaction.runner';
import { User, UserDocument } from '../auth/schemas/user.schema';
import { ApplyCouponDto, CreateCouponDto, UpdateCouponDto } from './dto/coupon.dto';
import { CouponUser, CouponUserDocument } from './schemas/coupon-user.schema';
import { Coupon, CouponDocument, serializeCoupon } from './schemas/coupon.schema';

export interface ReservedCouponResult {
  couponId: string;
  couponCode: string;
  discountAmount: number;
}

@Injectable()
export class CouponService {
  constructor(
    @InjectModel(Coupon.name) private readonly couponModel: Model<CouponDocument>,
    @InjectModel(CouponUser.name) private readonly couponUserModel: Model<CouponUserDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly transactionRunner: MongoTransactionRunner,
  ) {}

  // ==================== PUBLIC & TOURIST ====================

  async listPublicActive(): Promise<Record<string, any>> {
    const now = new Date();
    const coupons = await this.couponModel
      .find({
        is_public: true,
        $or: [{ valid_until: null }, { valid_until: { $gt: now } }],
      })
      .sort({ created_at: -1 })
      .limit(6)
      .lean();

    return {
      success: true,
      data: coupons.map((c) => serializeCoupon(c)),
    };
  }

  async myCoupons(userId?: string | null): Promise<Record<string, any>> {
    const now = new Date();
    const publicCoupons = await this.couponModel
      .find({ is_public: true })
      .sort({ created_at: -1 })
      .lean();

    const userPivotRows = userId
      ? await this.couponUserModel.find({ user_id: userId }).lean()
      : [];
    const pivotByCouponId = new Map(userPivotRows.map((p) => [p.coupon_id, p]));

    const personalIds = userPivotRows.map((p) => p.coupon_id);
    const personalCoupons =
      personalIds.length > 0
        ? await this.couponModel.find({ id: { $in: personalIds } }).lean()
        : [];

    const uniqueMap = new Map<string, Coupon>();
    for (const c of [...publicCoupons, ...personalCoupons]) {
      if (!uniqueMap.has(c.id)) {
        uniqueMap.set(c.id, c);
      }
    }

    const formatted = Array.from(uniqueMap.values()).map((c) => {
      const pivot = pivotByCouponId.get(c.id);
      let isAvailable = true;
      let unavailabilityReason: string | null = null;

      if (c.valid_until && new Date(c.valid_until) < now) {
        isAvailable = false;
        unavailabilityReason = 'Mã đã hết hạn';
      } else if (c.valid_from && new Date(c.valid_from) > now) {
        isAvailable = false;
        unavailabilityReason = 'Mã chưa đến thời gian sử dụng';
      } else if (c.usage_limit !== null && c.usage_limit !== undefined && c.used_count >= c.usage_limit) {
        isAvailable = false;
        unavailabilityReason = 'Mã đã hết lượt sử dụng';
      } else if (!c.is_public) {
        const effectivePerUser = c.per_user_limit ?? 1;
        const userUsed = pivot ? Number(pivot.usage_count ?? (pivot.is_used ? 1 : 0)) : 0;
        if (!pivot || pivot.is_used || userUsed >= effectivePerUser) {
          isAvailable = false;
          unavailabilityReason = 'Bạn đã sử dụng mã này rồi';
        }
      } else if (c.per_user_limit !== null && c.per_user_limit !== undefined && pivot) {
        const userUsed = Number(pivot.usage_count ?? (pivot.is_used ? 1 : 0));
        if (userUsed >= c.per_user_limit) {
          isAvailable = false;
          unavailabilityReason = 'Bạn đã hết lượt sử dụng mã này';
        }
      }

      return {
        id: c.id,
        code: c.code,
        type: c.type,
        discount_value: Number(c.discount_value),
        max_discount: c.max_discount !== null ? Number(c.max_discount) : null,
        min_order_amount: Number(c.min_order_amount ?? 0),
        valid_from: toIsoTimestamp(c.valid_from),
        valid_until: toIsoTimestamp(c.valid_until),
        is_public: Boolean(c.is_public),
        is_available: isAvailable,
        unavailability_reason: unavailabilityReason,
      };
    });

    return {
      success: true,
      data: formatted,
    };
  }

  async applyPreview(userId: string | null, dto: ApplyCouponDto): Promise<Record<string, any>> {
    const coupon = await this.findCouponByCodeInsensitive(dto.code);
    if (!coupon) {
      throw new NotFoundException({
        success: false,
        message: 'Mã giảm giá không tồn tại.',
      });
    }

    const now = new Date();
    this.assertCouponBasicValidity(coupon, dto.order_amount, now);

    if (!coupon.is_public) {
      if (!userId) {
        throw new ForbiddenException({
          success: false,
          message: 'Bạn cần đăng nhập để sử dụng mã này.',
        });
      }
      const pivot = await this.couponUserModel
        .findOne({ coupon_id: coupon.id, user_id: userId })
        .lean();
      if (!pivot) {
        throw new ForbiddenException({
          success: false,
          message: 'Bạn không có quyền sử dụng mã giảm giá này.',
        });
      }
      const effectivePerUser = coupon.per_user_limit ?? 1;
      const usedCount = Number(pivot.usage_count ?? (pivot.is_used ? 1 : 0));
      if (pivot.is_used || usedCount >= effectivePerUser) {
        throw new BadRequestException({
          success: false,
          message: 'Bạn đã sử dụng mã giảm giá này rồi.',
        });
      }
    } else if (coupon.per_user_limit !== null && coupon.per_user_limit !== undefined && userId) {
      const pivot = await this.couponUserModel
        .findOne({ coupon_id: coupon.id, user_id: userId })
        .lean();
      const usedCount = pivot ? Number(pivot.usage_count ?? (pivot.is_used ? 1 : 0)) : 0;
      if (usedCount >= coupon.per_user_limit) {
        throw new BadRequestException({
          success: false,
          message: 'Bạn đã hết lượt sử dụng mã giảm giá này.',
        });
      }
    }

    const discountAmount = this.computeDiscountAmount(coupon, dto.order_amount);
    return {
      success: true,
      data: {
        code: coupon.code,
        discount_type: coupon.type,
        discount_value: Number(coupon.discount_value),
        discount_amount: discountAmount,
        total_amount: Math.max(0, Math.round(dto.order_amount) - discountAmount),
      },
    };
  }

  // ==================== TRANSACTIONAL QUOTA & REFUND ENGINE ====================

  /**
   * Atomically verify and consume global & per-user coupon quota inside an open ACID session.
   * Uses conditional `$expr: { $lt: ['$used_count', '$usage_limit'] }` and conditional `usage_count < limit`
   * so concurrent booking transactions NEVER oversubscribe coupon quotas.
   */
  async reserveCouponInTransaction(
    session: ClientSession,
    userId: string,
    rawCode: string,
    subtotal: number,
  ): Promise<ReservedCouponResult> {
    const coupon = await this.findCouponByCodeInsensitive(rawCode, session);
    if (!coupon) {
      throw new NotFoundException({
        success: false,
        message: 'Mã giảm giá không tồn tại.',
      });
    }

    const now = new Date();
    this.assertCouponBasicValidity(coupon, subtotal, now);

    if (!coupon.is_public) {
      const existingPivot = await this.couponUserModel
        .findOne({ coupon_id: coupon.id, user_id: userId })
        .session(session)
        .lean();
      if (!existingPivot) {
        throw new ForbiddenException({
          success: false,
          message: 'Bạn không có quyền sử dụng mã giảm giá này.',
        });
      }

      const effectivePerUser = coupon.per_user_limit ?? 1;
      const updatedPivot = await this.couponUserModel.findOneAndUpdate(
        {
          coupon_id: coupon.id,
          user_id: userId,
          is_used: false,
          usage_count: { $lt: effectivePerUser },
        },
        {
          $inc: { usage_count: 1 },
          $set: { used_at: now },
        },
        { session, returnDocument: 'after' },
      );

      if (!updatedPivot) {
        throw new BadRequestException({
          success: false,
          message: 'Bạn đã sử dụng mã giảm giá này rồi.',
        });
      }

      if (updatedPivot.usage_count >= effectivePerUser) {
        await this.couponUserModel.updateOne(
          { _id: updatedPivot._id },
          { $set: { is_used: true } },
          { session },
        );
      }
    } else if (coupon.per_user_limit !== null && coupon.per_user_limit !== undefined) {
      await this.couponUserModel.updateOne(
        { coupon_id: coupon.id, user_id: userId },
        {
          $setOnInsert: {
            id: uuidv4(),
            coupon_id: coupon.id,
            user_id: userId,
            is_used: false,
            usage_count: 0,
            used_at: null,
          },
        },
        { upsert: true, session },
      );

      const updatedPivot = await this.couponUserModel.findOneAndUpdate(
        {
          coupon_id: coupon.id,
          user_id: userId,
          usage_count: { $lt: coupon.per_user_limit },
        },
        {
          $inc: { usage_count: 1 },
          $set: { used_at: now },
        },
        { session, returnDocument: 'after' },
      );

      if (!updatedPivot) {
        throw new BadRequestException({
          success: false,
          message: 'Bạn đã đạt giới hạn sử dụng mã giảm giá này.',
        });
      }

      if (updatedPivot.usage_count >= coupon.per_user_limit) {
        await this.couponUserModel.updateOne(
          { _id: updatedPivot._id },
          { $set: { is_used: true } },
          { session },
        );
      }
    }

    const incrementedCoupon = await this.couponModel.findOneAndUpdate(
      {
        id: coupon.id,
        $or: [
          { usage_limit: null },
          { $expr: { $lt: ['$used_count', '$usage_limit'] } },
        ],
      },
      { $inc: { used_count: 1 } },
      { session, returnDocument: 'after' },
    );

    if (!incrementedCoupon) {
      throw new BadRequestException({
        success: false,
        message: 'Mã giảm giá đã hết lượt sử dụng.',
      });
    }

    const discountAmount = this.computeDiscountAmount(incrementedCoupon, subtotal);
    return {
      couponId: incrementedCoupon.id,
      couponCode: incrementedCoupon.code,
      discountAmount,
    };
  }

  /**
   * Release 1 unit of coupon usage + reset user quota cleanly inside the booking cancel transaction.
   * Callers MUST guard idempotency via `booking.coupon_refunded === false -> true` beforehand.
   */
  async refundCouponInTransaction(
    session: ClientSession,
    couponId: string,
    userId: string,
  ): Promise<void> {
    await this.couponModel.findOneAndUpdate(
      { id: couponId, used_count: { $gt: 0 } },
      { $inc: { used_count: -1 } },
      { session },
    );

    const updatedPivot = await this.couponUserModel.findOneAndUpdate(
      { coupon_id: couponId, user_id: userId, usage_count: { $gt: 0 } },
      { $inc: { usage_count: -1 }, $set: { is_used: false } },
      { session, returnDocument: 'after' },
    );

    if (updatedPivot && updatedPivot.usage_count <= 0) {
      await this.couponUserModel.updateOne(
        { _id: updatedPivot._id },
        { $set: { usage_count: 0, is_used: false, used_at: null } },
        { session },
      );
    }
  }

  // ==================== ADMIN CRUD ====================

  async listAdminCoupons(search?: string): Promise<Record<string, any>> {
    const filter: Record<string, any> = {};
    if (search && search.trim()) {
      filter.code = { $regex: escapeRegExp(search.trim()), $options: 'i' };
    }

    const coupons = await this.couponModel.find(filter).sort({ created_at: -1 }).lean();
    const data = await this.hydrateCouponsWithUsers(coupons);
    return { success: true, data };
  }

  async adminCreateCoupon(adminId: string | null, dto: CreateCouponDto): Promise<Record<string, any>> {
    this.assertValidDateRange(dto.valid_from, dto.valid_until);

    const couponId = uuidv4();
    const isPublic = dto.is_public ?? true;
    const assignedUsers = Array.from(new Set(dto.assigned_users ?? []));

    await this.transactionRunner.runInTransaction(async (session) => {
      const dup = await this.findCouponByCodeInsensitive(dto.code, session);
      if (dup) {
        throw new UnprocessableEntityException({
          success: false,
          message: 'The code has already been taken.',
          errors: { code: ['The code has already been taken.'] },
        });
      }

      if (!isPublic && assignedUsers.length > 0) {
        await this.assertUsersExist(assignedUsers, session);
      }

      await new this.couponModel({
        id: couponId,
        code: dto.code.trim().toUpperCase(),
        type: dto.type,
        discount_value: dto.discount_value,
        min_order_amount: dto.min_order_amount ?? 0,
        max_discount: dto.max_discount ?? null,
        usage_limit: dto.usage_limit ?? null,
        used_count: 0,
        per_user_limit: dto.per_user_limit ?? null,
        valid_from: dto.valid_from ? new Date(dto.valid_from) : null,
        valid_until: dto.valid_until ? new Date(dto.valid_until) : null,
        is_public: isPublic,
        created_by: adminId,
        created_at: new Date(),
      }).save({ session });

      if (!isPublic && assignedUsers.length > 0) {
        await this.syncCouponUsersInSession(session, couponId, assignedUsers);
      }
    });

    const created = await this.couponModel.findOne({ id: couponId }).lean();
    const [data] = await this.hydrateCouponsWithUsers([created!]);
    return {
      success: true,
      message: 'Tạo mã giảm giá thành công',
      data,
    };
  }

  async adminUpdateCoupon(id: string, dto: UpdateCouponDto): Promise<Record<string, any>> {
    await this.transactionRunner.runInTransaction(async (session) => {
      const coupon = await this.couponModel.findOne({ id }).session(session);
      if (!coupon) {
        throw new NotFoundException({
          success: false,
          message: 'Không tìm thấy mã giảm giá',
        });
      }

      if (dto.code !== undefined) {
        const normalized = dto.code.trim().toUpperCase();
        if (normalized !== coupon.code) {
          const dup = await this.findCouponByCodeInsensitive(normalized, session);
          if (dup && dup.id !== coupon.id) {
            throw new UnprocessableEntityException({
              success: false,
              message: 'The code has already been taken.',
              errors: { code: ['The code has already been taken.'] },
            });
          }
          coupon.code = normalized;
        }
      }

      const nextFrom =
        dto.valid_from !== undefined
          ? dto.valid_from
            ? new Date(dto.valid_from)
            : null
          : coupon.valid_from;
      const nextUntil =
        dto.valid_until !== undefined
          ? dto.valid_until
            ? new Date(dto.valid_until)
            : null
          : coupon.valid_until;
      if (nextFrom && nextUntil && nextUntil < nextFrom) {
        throw new UnprocessableEntityException({
          success: false,
          message: 'Ngày hết hạn phải lớn hơn hoặc bằng ngày bắt đầu.',
          errors: { valid_until: ['Ngày hết hạn phải lớn hơn hoặc bằng ngày bắt đầu.'] },
        });
      }

      if (dto.type !== undefined) coupon.type = dto.type;
      if (dto.discount_value !== undefined) coupon.discount_value = dto.discount_value;
      if (dto.min_order_amount !== undefined) coupon.min_order_amount = dto.min_order_amount ?? 0;
      if (dto.max_discount !== undefined) coupon.max_discount = dto.max_discount;
      if (dto.usage_limit !== undefined) coupon.usage_limit = dto.usage_limit;
      if (dto.per_user_limit !== undefined) coupon.per_user_limit = dto.per_user_limit;
      if (dto.valid_from !== undefined) coupon.valid_from = nextFrom;
      if (dto.valid_until !== undefined) coupon.valid_until = nextUntil;

      const isPublic = dto.is_public !== undefined ? dto.is_public : coupon.is_public;
      coupon.is_public = isPublic;
      await coupon.save({ session });

      if (dto.assigned_users !== undefined) {
        const assignedUsers = Array.from(new Set(dto.assigned_users));
        if (!isPublic && assignedUsers.length > 0) {
          await this.assertUsersExist(assignedUsers, session);
          await this.syncCouponUsersInSession(session, id, assignedUsers);
        } else {
          await this.couponUserModel.deleteMany({ coupon_id: id }).session(session);
        }
      }
    });

    const updated = await this.couponModel.findOne({ id }).lean();
    const [data] = await this.hydrateCouponsWithUsers([updated!]);
    return {
      success: true,
      message: 'Cập nhật mã giảm giá thành công',
      data,
    };
  }

  async adminDeleteCoupon(id: string): Promise<Record<string, any>> {
    await this.transactionRunner.runInTransaction(async (session) => {
      const res = await this.couponModel.deleteOne({ id }).session(session);
      if (res.deletedCount === 0) {
        throw new NotFoundException({
          success: false,
          message: 'Không tìm thấy mã giảm giá',
        });
      }
      await this.couponUserModel.deleteMany({ coupon_id: id }).session(session);
    });

    return {
      success: true,
      message: 'Xóa mã giảm giá thành công',
    };
  }

  // ==================== HELPERS ====================

  private async findCouponByCodeInsensitive(
    rawCode: string,
    session?: ClientSession,
  ): Promise<Coupon | null> {
    const trimmed = rawCode.trim();
    if (!trimmed) return null;
    const escaped = escapeRegExp(trimmed);
    return this.couponModel
      .findOne({ code: { $regex: `^${escaped}$`, $options: 'i' } })
      .session(session ?? null)
      .lean();
  }

  private assertCouponBasicValidity(coupon: Coupon, orderAmount: number, now: Date): void {
    if (coupon.valid_until && new Date(coupon.valid_until) < now) {
      throw new BadRequestException({
        success: false,
        message: 'Mã giảm giá đã hết hạn.',
      });
    }
    if (coupon.valid_from && new Date(coupon.valid_from) > now) {
      throw new BadRequestException({
        success: false,
        message: 'Mã giảm giá chưa đến thời gian sử dụng.',
      });
    }
    if (
      coupon.usage_limit !== null &&
      coupon.usage_limit !== undefined &&
      coupon.used_count >= coupon.usage_limit
    ) {
      throw new BadRequestException({
        success: false,
        message: 'Mã giảm giá đã hết lượt sử dụng.',
      });
    }
    const minOrder = Number(coupon.min_order_amount ?? 0);
    if (orderAmount < minOrder) {
      const formatted = new Intl.NumberFormat('vi-VN').format(minOrder);
      throw new BadRequestException({
        success: false,
        message: `Đơn hàng chưa đạt giá trị tối thiểu (${formatted}đ) để sử dụng mã này.`,
      });
    }
  }

  private computeDiscountAmount(coupon: Coupon, subtotal: number): number {
    if (coupon.type === 'percent') {
      let discount = Math.floor((subtotal * Number(coupon.discount_value)) / 100);
      if (
        coupon.max_discount !== null &&
        coupon.max_discount !== undefined &&
        discount > Number(coupon.max_discount)
      ) {
        discount = Math.floor(Number(coupon.max_discount));
      }
      return Math.max(0, Math.min(subtotal, discount));
    }
    return Math.max(0, Math.min(subtotal, Math.floor(Number(coupon.discount_value))));
  }

  private assertValidDateRange(from?: string | null, until?: string | null): void {
    if (from && until && new Date(until) < new Date(from)) {
      throw new UnprocessableEntityException({
        success: false,
        message: 'Ngày hết hạn phải lớn hơn hoặc bằng ngày bắt đầu.',
        errors: { valid_until: ['Ngày hết hạn phải lớn hơn hoặc bằng ngày bắt đầu.'] },
      });
    }
  }

  private async assertUsersExist(userIds: string[], session: ClientSession): Promise<void> {
    const count = await this.userModel.countDocuments({ id: { $in: userIds } }).session(session);
    if (count !== userIds.length) {
      throw new UnprocessableEntityException({
        success: false,
        message: 'Một hoặc nhiều người dùng được gán không tồn tại.',
        errors: { assigned_users: ['Một hoặc nhiều người dùng được gán không tồn tại.'] },
      });
    }
  }

  private async syncCouponUsersInSession(
    session: ClientSession,
    couponId: string,
    assignedUsers: string[],
  ): Promise<void> {
    await this.couponUserModel
      .deleteMany({ coupon_id: couponId, user_id: { $nin: assignedUsers } })
      .session(session);

    for (const userId of assignedUsers) {
      await this.couponUserModel.updateOne(
        { coupon_id: couponId, user_id: userId },
        {
          $setOnInsert: {
            id: uuidv4(),
            coupon_id: couponId,
            user_id: userId,
            is_used: false,
            usage_count: 0,
            used_at: null,
          },
        },
        { upsert: true, session },
      );
    }
  }

  private async hydrateCouponsWithUsers(coupons: Coupon[]): Promise<Record<string, any>[]> {
    if (coupons.length === 0) return [];
    const couponIds = coupons.map((c) => c.id);
    const pivots = await this.couponUserModel.find({ coupon_id: { $in: couponIds } }).lean();
    const userIds = Array.from(new Set(pivots.map((p) => p.user_id)));
    const users =
      userIds.length > 0
        ? await this.userModel
            .find({ id: { $in: userIds } })
            .select('id display_name email')
            .lean()
        : [];
    const userMap = new Map(users.map((u) => [u.id, u]));

    const couponUsersMap = new Map<string, Record<string, any>[]>();
    for (const p of pivots) {
      const u = userMap.get(p.user_id);
      if (!u) continue;
      const list = couponUsersMap.get(p.coupon_id) ?? [];
      list.push({
        id: u.id,
        display_name: u.display_name,
        email: u.email,
        pivot: {
          id: p.id,
          is_used: Boolean(p.is_used),
          usage_count: Number(p.usage_count ?? 0),
          used_at: toIsoTimestamp(p.used_at),
        },
      });
      couponUsersMap.set(p.coupon_id, list);
    }

    return coupons.map((c) =>
      serializeCoupon({
        ...c,
        users: couponUsersMap.get(c.id) ?? [],
      }),
    );
  }
}
