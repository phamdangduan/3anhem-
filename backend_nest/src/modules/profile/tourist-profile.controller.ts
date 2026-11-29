import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthService } from '../auth/auth.service';
import { UpdateTouristProfileDto } from './dto/tourist-profile.dto';
import { ProfileService } from './profile.service';

@Controller('user/tourist-profile')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('tourist', 'provider', 'admin')
export class TouristProfileController {
  constructor(
    private readonly profileService: ProfileService,
    private readonly authService: AuthService,
  ) {}

  @Get()
  async show(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    const user = await this.authService.findByFirebaseUid(auth.firebaseUid);
    if (!user) {
      throw new NotFoundException({ success: false, message: 'User not found' });
    }
    return this.profileService.getTouristProfile(user);
  }

  @Put()
  async update(
    @CurrentUser() auth: AuthRequestContext,
    @Body() dto: UpdateTouristProfileDto,
  ): Promise<Record<string, any>> {
    const user = await this.authService.findByFirebaseUid(auth.firebaseUid);
    if (!user) {
      throw new NotFoundException({ success: false, message: 'User not found' });
    }
    return this.profileService.updateTouristProfile(user, dto);
  }
}
