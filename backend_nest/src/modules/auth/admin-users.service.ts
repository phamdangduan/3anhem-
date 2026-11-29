import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { UserRole } from '../../common/decorators/roles.decorator';
import { escapeRegExp } from '../../common/utils/string.util';
import { RedisService } from '../../redis/redis.service';
import { AuthHooksService } from './auth-hooks.service';
import { serializeUser, User, UserDocument, UserStatus } from './schemas/user.schema';

@Injectable()
export class AdminUsersService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly redisService: RedisService,
    private readonly authHooks: AuthHooksService,
  ) {}

  async listUsers(query: {
    page?: string;
    per_page?: string;
    search?: string;
    role?: string;
  }): Promise<Record<string, any>> {
    const page = Math.max(1, Number(query.page ?? 1) || 1);
    const perPage = Math.min(100, Math.max(1, Number(query.per_page ?? 8) || 8));

    const filter: Record<string, any> = {};
    if (query.search && query.search.trim()) {
      const escaped = escapeRegExp(query.search.trim());
      filter.$or = [
        { display_name: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
      ];
    }

    if (query.role && ['tourist', 'provider', 'admin'].includes(query.role)) {
      filter.role = query.role;
    }

    const [total, items] = await Promise.all([
      this.userModel.countDocuments(filter),
      this.userModel
        .find(filter)
        .sort({ created_at: -1 })
        .skip((page - 1) * perPage)
        .limit(perPage)
        .lean(),
    ]);

    return {
      success: true,
      data: items.map(serializeUser),
      meta: {
        current_page: page,
        last_page: Math.max(1, Math.ceil(total / perPage)),
        per_page: perPage,
        total,
      },
    };
  }

  async updateRole(
    id: string,
    nextRole: UserRole,
    currentAdminFirebaseUid: string,
  ): Promise<Record<string, any>> {
    const user = await this.userModel.findOne({ id });
    if (!user) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy người dùng.',
      });
    }

    if (user.firebase_uid && user.firebase_uid === currentAdminFirebaseUid && nextRole !== 'admin') {
      throw new ForbiddenException({
        success: false,
        message: 'Bạn không thể tự hạ quyền quản trị của chính mình.',
      });
    }

    user.role = nextRole;
    await user.save();

    if (user.firebase_uid) {
      await this.redisService.del(`user_role_${user.firebase_uid}`);
    }

    if (nextRole === 'provider') {
      await this.authHooks.notifyRoleChangedToProvider(user);
    }

    return {
      success: true,
      message: `Đã cập nhật vai trò của ${user.display_name} thành ${nextRole}.`,
      data: serializeUser(user.toObject()),
    };
  }

  async updateStatus(id: string, nextStatus: UserStatus): Promise<Record<string, any>> {
    const user = await this.userModel.findOne({ id });
    if (!user) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy người dùng.',
      });
    }

    user.status = nextStatus;
    await user.save();

    if (user.firebase_uid) {
      await this.redisService.del(`user_role_${user.firebase_uid}`);
    }

    return {
      success: true,
      message: `Đã cập nhật trạng thái người dùng thành ${nextStatus}.`,
      data: serializeUser(user.toObject()),
    };
  }
}
