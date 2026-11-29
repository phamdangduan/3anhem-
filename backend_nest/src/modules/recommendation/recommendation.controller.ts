import { Body, Controller, Get, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { TrackBehaviorDto } from './dto/recommendation.dto';
import { RecommendationService } from './recommendation.service';

@Controller()
@UseGuards(FirebaseAuthGuard)
export class RecommendationController {
  constructor(private readonly recommendationService: RecommendationService) {}

  @Post('track-behavior')
  @HttpCode(HttpStatus.OK)
  async trackBehavior(
    @CurrentUser() auth: AuthRequestContext,
    @Body() dto: TrackBehaviorDto,
  ): Promise<Record<string, any>> {
    return this.recommendationService.trackBehavior(auth, dto);
  }

  @Get('recommendations')
  async getRecommendations(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    return this.recommendationService.getRecommendations(auth);
  }
}
