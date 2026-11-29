import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { OUTBOX_TRANSPORT, OutboxTransport } from '../outbox/outbox.dispatcher';
import { AuthHooksService } from './auth-hooks.service';
import { AuthService } from './auth.service';
import { BroadcastingAuthDto } from './dto/broadcasting-auth.dto';
import { SyncAuthDto } from './dto/sync-auth.dto';
import { FirebaseAuthGuard } from './guards/firebase-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { serializeUser } from './schemas/user.schema';

@Controller()
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly authHooks: AuthHooksService,
    @Inject(OUTBOX_TRANSPORT) private readonly outboxTransport: OutboxTransport,
  ) {}

  @Post('auth/post/sync')
  @HttpCode(HttpStatus.OK)
  @UseGuards(FirebaseAuthGuard)
  async sync(
    @CurrentUser() auth: AuthRequestContext,
    @Body() dto: SyncAuthDto,
  ): Promise<Record<string, any>> {
    if (!auth?.firebaseUid) {
      throw new BadRequestException({
        success: false,
        message: 'Không tìm thấy định danh Firebase trong yêu cầu.',
      });
    }

    const email = auth.firebaseEmail;
    if (!email) {
      throw new BadRequestException({
        success: false,
        message: 'Không tìm thấy email Firebase trong yêu cầu.',
      });
    }

    const cleanBodyName =
      typeof dto.displayName === 'string' && dto.displayName.trim().length > 0
        ? dto.displayName.trim()
        : null;
    const cleanBodyAvatar =
      typeof dto.avatarUrl === 'string' && dto.avatarUrl.trim().length > 0
        ? dto.avatarUrl.trim()
        : null;
    const claimsName =
      typeof auth.firebaseClaims?.name === 'string' && auth.firebaseClaims.name.trim().length > 0
        ? auth.firebaseClaims.name.trim()
        : null;
    const claimsPicture =
      typeof auth.firebaseClaims?.picture === 'string' &&
      auth.firebaseClaims.picture.trim().length > 0
        ? auth.firebaseClaims.picture.trim()
        : null;

    const result = await this.authService.syncFirebaseUser({
      uid: auth.firebaseUid,
      email,
      emailVerified:
        typeof auth.firebaseClaims?.email_verified === 'boolean'
          ? auth.firebaseClaims.email_verified
          : undefined,
      name: cleanBodyName ?? claimsName ?? null,
      picture: claimsPicture ?? cleanBodyAvatar ?? null,
      role: dto.role ?? 'tourist',
    });

    const user = result.user;
    return {
      success: true,
      message: result.isNewUser ? 'Đăng ký thành viên thành công' : 'Đăng nhập thành công',
      data: {
        id: user.id,
        email: user.email,
        display_name: user.display_name,
        avatar_url: user.avatar_url ?? null,
        role: user.role,
        social_active: Boolean(user.social_active),
        is_new_user: result.isNewUser,
      },
    };
  }

  @Get('user/get/profile')
  @UseGuards(FirebaseAuthGuard)
  async getProfile(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    const user = await this.authService.findByFirebaseUid(auth.firebaseUid);
    if (!user) {
      throw new NotFoundException({
        success: false,
        message: 'User not found',
      });
    }

    const userData = serializeUser(user.toObject());
    userData.social_profile = await this.authHooks.hydrateSocialProfile(user.id);
    userData.tourist_profile = await this.authHooks.hydrateTouristProfile(user.id);

    return {
      success: true,
      data: userData,
    };
  }

  @Post('broadcasting/auth')
  @HttpCode(HttpStatus.OK)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async broadcastingAuth(
    @CurrentUser() auth: AuthRequestContext,
    @Body() dto: BroadcastingAuthDto,
  ): Promise<Record<string, any>> {
    const user = auth.user;
    if (!user) {
      throw new ForbiddenException({ error: 'Unauthorized' });
    }

    // Authorize private-User.<matchingUserId> directly; delegate private-chat.<conversationId>
    // via AuthHooksService (fail-closed 403 until Wave 5.4 registers the chat authorizer hook).
    if (dto.channel_name.startsWith('private-') || dto.channel_name.startsWith('presence-')) {
      if (dto.channel_name.startsWith('private-User.')) {
        const targetUserId = dto.channel_name.slice('private-User.'.length);
        if (String(user.id) !== targetUserId) {
          throw new ForbiddenException({ error: 'Forbidden' });
        }
      } else if (dto.channel_name.startsWith('private-chat.')) {
        const conversationId = dto.channel_name.slice('private-chat.'.length).trim();
        const allowed =
          conversationId.length > 0 &&
          (await this.authHooks.authorizeChatChannel(conversationId, String(user.id)));
        if (!allowed) {
          throw new ForbiddenException({ error: 'Forbidden' });
        }
      } else {
        throw new ForbiddenException({ error: 'Forbidden' });
      }
    }

    return this.outboxTransport.authorizeChannel(dto.channel_name, dto.socket_id);
  }
}
