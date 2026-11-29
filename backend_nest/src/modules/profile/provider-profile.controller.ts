import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthService } from '../auth/auth.service';
import {
  SetupProviderProfileDto,
  UpdateProviderSettingsDto,
} from './dto/provider-profile.dto';
import { ProfileService } from './profile.service';

@Controller('provider')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('provider')
export class ProviderProfileController {
  constructor(
    private readonly profileService: ProfileService,
    private readonly authService: AuthService,
  ) {}

  @Post('setup-profile')
  @HttpCode(HttpStatus.OK)
  async setup(
    @CurrentUser() auth: AuthRequestContext,
    @Body() dto: SetupProviderProfileDto,
  ): Promise<Record<string, any>> {
    const user = await this.authService.findByFirebaseUid(auth.firebaseUid);
    if (!user) {
      throw new ForbiddenException({ success: false, message: 'Unauthorized' });
    }
    return this.profileService.setupProviderProfile(user, dto);
  }

  @Get('settings')
  async getSettings(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    const userId = auth.user?.id;
    if (!userId) {
      throw new ForbiddenException({ success: false, message: 'Unauthorized' });
    }
    return this.profileService.getProviderSettings(userId);
  }

  @Put('settings')
  async updateSettings(
    @CurrentUser() auth: AuthRequestContext,
    @Body() dto: UpdateProviderSettingsDto,
  ): Promise<Record<string, any>> {
    const userId = auth.user?.id;
    if (!userId) {
      throw new ForbiddenException({ success: false, message: 'Unauthorized' });
    }
    return this.profileService.updateProviderSettings(userId, dto);
  }
}
