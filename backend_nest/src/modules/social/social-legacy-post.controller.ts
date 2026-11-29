import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { InternalOrFirebaseGuard } from '../auth/guards/internal-or-firebase.guard';
import { SocialService } from './social.service';

@Controller('social')
export class SocialLegacyPostController {
  constructor(private readonly socialService: SocialService) {}

  /**
   * Legacy n8n POST /api/social/post protected by InternalOrFirebaseGuard (audit -> enforce).
   * Preserves Laravel SocialController::createPost without incrementing social_profiles.posts_count.
   */
  @Post('post')
  @HttpCode(HttpStatus.OK)
  @UseGuards(InternalOrFirebaseGuard)
  async createLegacyPost(@Body() body: Record<string, any>): Promise<Record<string, any>> {
    return this.socialService.createLegacyN8nPost(body);
  }
}
