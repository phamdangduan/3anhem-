import {
  BadRequestException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, PipelineStage } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { escapeRegExp, toIsoTimestamp } from '../../common/utils/string.util';
import { MongoTransactionRunner } from '../../database/mongo-transaction.runner';
import { RedisService } from '../../redis/redis.service';
import { AuthHooksService } from '../auth/auth-hooks.service';
import { User, UserDocument } from '../auth/schemas/user.schema';
import {
  SetupProviderProfileDto,
  UpdateProviderSettingsDto,
  UpdateProviderStatusDto,
} from './dto/provider-profile.dto';
import { UpdateTouristProfileDto } from './dto/tourist-profile.dto';
import {
  ProviderProfile,
  ProviderProfileDocument,
  serializeProviderProfile,
} from './schemas/provider-profile.schema';
import {
  serializeTouristProfile,
  TouristProfile,
  TouristProfileDocument,
} from './schemas/tourist-profile.schema';

@Injectable()
export class ProfileService implements OnModuleInit {
  constructor(
    @InjectModel(TouristProfile.name)
    private readonly touristProfileModel: Model<TouristProfileDocument>,
    @InjectModel(ProviderProfile.name)
    private readonly providerProfileModel: Model<ProviderProfileDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly transactionRunner: MongoTransactionRunner,
    private readonly redisService: RedisService,
    private readonly authHooks: AuthHooksService,
  ) {}

  onModuleInit(): void {
    this.authHooks.registerProfileHydrator(async (userId) => {
      const profile = await this.touristProfileModel.findOne({ user_id: userId }).lean();
      return profile ? serializeTouristProfile(profile) : null;
    });

    this.authHooks.registerRoleChangedToProviderHandler(async (user) => {
      await this.ensurePendingProviderProfileForUser(user);
    });
  }

  async ensurePendingProviderProfileForUser(user: UserDocument): Promise<void> {
    const existing = await this.providerProfileModel
      .findOne({ user_id: user.id })
      .lean();
    if (existing) {
      return;
    }

    try {
      await this.providerProfileModel.create({
        id: uuidv4(),
        user_id: user.id,
        business_name: `${user.display_name || 'Nhà cung cấp'}'s Business`,
        status: 'pending',
        address: '',
      });
    } catch (err: any) {
      if (err?.code !== 11000) {
        throw err;
      }
    }
  }

  // ==================== TOURIST PROFILE ====================

  async getTouristProfile(user: UserDocument): Promise<Record<string, any>> {
    const profile = await this.touristProfileModel.findOne({ user_id: user.id }).lean();
    if (!profile) {
      return {
        success: true,
        data: {
          name: user.display_name,
          phone_number: null,
          gender: null,
          date_of_birth: null,
          nationality: null,
        },
      };
    }

    return {
      success: true,
      data: serializeTouristProfile(profile),
    };
  }

  async updateTouristProfile(
    user: UserDocument,
    dto: UpdateTouristProfileDto,
  ): Promise<Record<string, any>> {
    if (dto.date_of_birth) {
      this.assertValidCalendarDate(dto.date_of_birth);
    }

    const updated = await this.touristProfileModel.findOneAndUpdate(
      { user_id: user.id },
      {
        $set: {
          name: dto.name,
          phone_number: dto.phone_number ?? null,
          gender: dto.gender ?? null,
          date_of_birth: dto.date_of_birth ?? null,
          nationality: dto.nationality ?? null,
        },
        $setOnInsert: {
          id: uuidv4(),
          user_id: user.id,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );

    return {
      success: true,
      message: 'Cập nhật hồ sơ thành công',
      data: serializeTouristProfile(updated.toObject()),
    };
  }

  // ==================== PROVIDER PROFILE & SETTINGS ====================

  async setupProviderProfile(
    user: UserDocument,
    dto: SetupProviderProfileDto,
  ): Promise<Record<string, any>> {
    const profile = await this.providerProfileModel.findOneAndUpdate(
      { user_id: user.id },
      {
        $set: {
          business_name: dto.business_name,
          business_type: dto.business_type,
          phone: dto.phone,
          address: dto.address,
          description: dto.description ?? null,
          status: 'pending',
        },
        $setOnInsert: {
          id: uuidv4(),
          user_id: user.id,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );

    return {
      success: true,
      message: 'Hồ sơ nhà cung cấp đã được khởi tạo thành công.',
      data: serializeProviderProfile(profile.toObject()),
    };
  }

  async getProviderSettings(userId: string): Promise<Record<string, any>> {
    const profile = await this.providerProfileModel.findOne({ user_id: userId }).lean();
    if (!profile) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy hồ sơ.',
      });
    }

    return {
      success: true,
      data: serializeProviderProfile(profile),
    };
  }

  async updateProviderSettings(
    userId: string,
    dto: UpdateProviderSettingsDto,
  ): Promise<Record<string, any>> {
    const profile = await this.providerProfileModel.findOne({ user_id: userId });
    if (!profile) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy hồ sơ.',
      });
    }

    profile.business_name = dto.business_name;
    if (dto.business_type !== undefined) profile.business_type = dto.business_type;
    if (dto.address !== undefined) profile.address = dto.address;
    if (dto.phone !== undefined) profile.phone = dto.phone;
    if (dto.description !== undefined) profile.description = dto.description;

    await profile.save();

    return {
      success: true,
      message: 'Cập nhật thông tin cửa hàng thành công.',
      data: serializeProviderProfile(profile.toObject()),
    };
  }

  // ==================== ADMIN PROVIDERS ====================

  async listAdminProviders(query: {
    page?: string;
    per_page?: string;
    search?: string;
    status?: string;
  }): Promise<Record<string, any>> {
    const page = Math.max(1, Number(query.page ?? 1) || 1);
    const perPage = Math.min(100, Math.max(1, Number(query.per_page ?? 20) || 20));

    const pipeline: PipelineStage[] = [
      { $match: { role: 'provider' } },
      {
        $lookup: {
          from: 'provider_profiles',
          localField: 'id',
          foreignField: 'user_id',
          as: '_profiles',
        },
      },
      {
        $addFields: {
          _profile: { $arrayElemAt: ['$_profiles', 0] },
        },
      },
      {
        $addFields: {
          effective_status: { $ifNull: ['$_profile.status', 'not_initialized'] },
        },
      },
    ];

    if (query.status && query.status.trim()) {
      pipeline.push({ $match: { effective_status: query.status.trim() } });
    }

    if (query.search && query.search.trim()) {
      const escaped = escapeRegExp(query.search.trim());
      pipeline.push({
        $match: {
          $or: [
            { '_profile.business_name': { $regex: escaped, $options: 'i' } },
            { display_name: { $regex: escaped, $options: 'i' } },
            { email: { $regex: escaped, $options: 'i' } },
          ],
        },
      });
    }

    pipeline.push(
      { $sort: { created_at: -1 } },
      {
        $facet: {
          metadata: [{ $count: 'total' }],
          items: [{ $skip: (page - 1) * perPage }, { $limit: perPage }],
        },
      },
    );

    const [result] = await this.userModel.aggregate(pipeline);
    const total = Number(result?.metadata?.[0]?.total ?? 0);
    const rawItems: Array<Record<string, any>> = result?.items ?? [];

    const data = rawItems.map((row) => {
      const profile = row._profile ?? null;
      return {
        id: profile ? profile.id : null,
        user_id: row.id,
        business_name: profile ? profile.business_name : 'Chưa khởi tạo',
        business_type: profile ? (profile.business_type ?? null) : null,
        status: profile ? profile.status : 'not_initialized',
        address: profile ? (profile.address ?? null) : null,
        created_at: toIsoTimestamp(profile?.created_at ?? row.created_at),
        user: {
          id: row.id,
          display_name: row.display_name,
          email: row.email,
        },
      };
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

  async getAdminProviderDetail(id: string): Promise<Record<string, any>> {
    const profile = await this.providerProfileModel.findOne({ id }).lean();
    if (!profile) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy hồ sơ nhà cung cấp',
      });
    }

    const [userDoc, approverDoc, services] = await Promise.all([
      this.userModel.findOne({ id: profile.user_id }).lean(),
      profile.approved_by
        ? this.userModel
            .findOne({ id: profile.approved_by }, { id: 1, display_name: 1, _id: 0 })
            .lean()
        : null,
      this.findProviderServicesIfExists(profile.id),
    ]);

    return {
      success: true,
      data: serializeProviderProfile({
        ...profile,
        user: userDoc
          ? {
              id: userDoc.id,
              display_name: userDoc.display_name,
              email: userDoc.email,
              role: userDoc.role,
              status: userDoc.status,
              avatar_url: userDoc.avatar_url ?? null,
            }
          : null,
        approver: approverDoc
          ? { id: approverDoc.id, display_name: approverDoc.display_name }
          : null,
        services,
      }),
    };
  }

  async updateAdminProviderStatus(
    id: string,
    dto: UpdateProviderStatusDto,
    adminUserId: string | null,
  ): Promise<Record<string, any>> {
    let invalidatedFirebaseUid: string | null = null;
    let savedProfile!: ProviderProfile;
    let linkedUser: User | null = null;

    await this.transactionRunner.runInTransaction(async (session) => {
      const profile = await this.providerProfileModel.findOne({ id }).session(session);
      if (!profile) {
        throw new NotFoundException({
          success: false,
          message: 'Không tìm thấy hồ sơ nhà cung cấp',
        });
      }

      profile.status = dto.status;
      if (dto.status === 'approved') {
        profile.approved_by = adminUserId;
        profile.approved_at = new Date();
        profile.rejection_reason = null;

        const user = await this.userModel.findOne({ id: profile.user_id }).session(session);
        if (user && user.role === 'tourist') {
          user.role = 'provider';
          await user.save({ session });
        }
        if (user?.firebase_uid) {
          invalidatedFirebaseUid = user.firebase_uid;
        }
        linkedUser = user ? user.toObject() : null;
      } else if (dto.status === 'rejected') {
        profile.rejection_reason = dto.rejection_reason ?? null;
        profile.approved_by = null;
        profile.approved_at = null;
        linkedUser = await this.userModel.findOne({ id: profile.user_id }).session(session).lean();
        if (linkedUser?.firebase_uid) {
          invalidatedFirebaseUid = linkedUser.firebase_uid;
        }
      } else {
        linkedUser = await this.userModel.findOne({ id: profile.user_id }).session(session).lean();
        if (linkedUser?.firebase_uid) {
          invalidatedFirebaseUid = linkedUser.firebase_uid;
        }
      }

      await profile.save({ session });
      savedProfile = profile.toObject();
    });

    if (invalidatedFirebaseUid) {
      await this.redisService.del(`user_role_${invalidatedFirebaseUid}`);
    }

    const userSummary = linkedUser
      ? {
          id: (linkedUser as User).id,
          display_name: (linkedUser as User).display_name,
          role: (linkedUser as User).role,
        }
      : null;

    return {
      success: true,
      message: 'Cập nhật trạng thái nhà cung cấp thành công',
      data: serializeProviderProfile({
        ...savedProfile,
        user: userSummary,
      }),
    };
  }

  private async findProviderServicesIfExists(
    providerProfileId: string,
  ): Promise<Record<string, any>[]> {
    const db = this.connection.db;
    if (!db) return [];
    const cols = await db.listCollections({ name: 'services' }).toArray();
    if (cols.length === 0) return [];
    return db.collection('services').find({ provider_id: providerProfileId }).toArray();
  }

  private assertValidCalendarDate(dateStr: string): void {
    const [y, m, d] = dateStr.split('-').map(Number);
    const parsed = new Date(Date.UTC(y, m - 1, d));
    if (
      parsed.getUTCFullYear() !== y ||
      parsed.getUTCMonth() + 1 !== m ||
      parsed.getUTCDate() !== d
    ) {
      throw new BadRequestException({
        success: false,
        message: `Ngày sinh không hợp lệ: ${dateStr}.`,
      });
    }
  }
}
