import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ROLES_KEY, UserRole } from '../../../common/decorators/roles.decorator';
import { RedisService } from '../../../redis/redis.service';
import { serializeUser, User, UserDocument } from '../schemas/user.schema';

@Injectable()
export class RolesGuard implements CanActivate {
  private static readonly CACHE_TTL_SECONDS = 3600;

  constructor(
    private readonly reflector: Reflector,
    private readonly redisService: RedisService,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const allowedRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!allowedRoles || allowedRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const firebaseUid: string | undefined = request.authContext?.firebaseUid;

    if (!firebaseUid) {
      throw new UnauthorizedException({
        success: false,
        message: 'Lỗi xác thực: Không tìm thấy Firebase UID.',
      });
    }

    const cacheKey = `user_role_${firebaseUid}`;
    let cachedUser = await this.redisService.getJson<Record<string, any>>(cacheKey);

    if (!cachedUser) {
      const dbUser = await this.userModel.findOne({ firebase_uid: firebaseUid }).lean();
      if (!dbUser) {
        await this.redisService.del(cacheKey);
        throw new NotFoundException({
          success: false,
          message: 'Người dùng chưa được đồng bộ với hệ thống.',
        });
      }
      cachedUser = serializeUser(dbUser);
      await this.redisService.setJson(cacheKey, cachedUser, RolesGuard.CACHE_TTL_SECONDS);
    }

    if (!allowedRoles.includes(cachedUser.role as UserRole)) {
      throw new ForbiddenException({
        success: false,
        message: 'Bạn không có quyền thực hiện hành động này.',
      });
    }

    request.authContext.user = cachedUser;
    request.user = cachedUser;
    return true;
  }
}
