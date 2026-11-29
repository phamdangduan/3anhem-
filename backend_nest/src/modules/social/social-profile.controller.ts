import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { SocialService } from './social.service';

@Controller()
export class SocialProfileController {
  constructor(private readonly socialService: SocialService) {}

  @Public()
  @Get('general/get/posts/latest')
  async latest(@Query('limit') limit?: string): Promise<Record<string, any>> {
    return this.socialService.getLatestPosts(limit);
  }

  @UseGuards(FirebaseAuthGuard)
  @Put('user/update-profile')
  async updateProfile(
    @CurrentUser() auth: AuthRequestContext,
    @Body() body: Record<string, any>,
  ): Promise<Record<string, any>> {
    return this.socialService.updateProfile(auth.user, auth.firebaseUid, body);
  }

  @UseGuards(FirebaseAuthGuard)
  @Get('user/get/social-status')
  async getSocialStatus(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    return this.socialService.getSocialStatus(auth.firebaseUid);
  }

  @UseGuards(FirebaseAuthGuard)
  @Get('user/get/social-profile')
  async getMyProfile(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    return this.socialService.getMyProfile(auth.firebaseUid);
  }

  @UseGuards(FirebaseAuthGuard)
  @Post('auth/post/sync-social-profile')
  @HttpCode(HttpStatus.OK)
  async syncSocialProfile(
    @CurrentUser() auth: AuthRequestContext,
    @Body() body: Record<string, any>,
  ): Promise<Record<string, any>> {
    return this.socialService.syncSocialProfile(auth.firebaseUid, body);
  }
}
