import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, UseGuards } from '@nestjs/common';
import { InternalTokenGuard } from '../auth/guards/internal-token.guard';
import {
  InternalSaveRecommendationsDto,
  InternalUpsertBehaviorDto,
} from './dto/recommendation.dto';
import { RecommendationService } from './recommendation.service';

/**
 * Internal n8n & bulk behavior endpoints protected by InternalTokenGuard
 * (no BehaviorRedisController per MASTER_MIGRATION_PLAN_V3_3 Section L.2).
 */
@Controller()
@UseGuards(InternalTokenGuard)
export class InternalRecommendationController {
  constructor(private readonly recommendationService: RecommendationService) {}

  @Get('internal/behavior/process-bulk')
  async processBulkGet(): Promise<Record<string, any>> {
    return this.recommendationService.processBulkRecommendations();
  }

  @Get('n8n/behavior/process-bulk')
  async n8nProcessBulkGet(): Promise<Record<string, any>> {
    return this.recommendationService.processBulkRecommendations();
  }

  @Post('internal/db/process-bulk')
  @HttpCode(HttpStatus.OK)
  async processBulkPost(): Promise<Record<string, any>> {
    return this.recommendationService.processBulkRecommendations();
  }

  @Post('internal/db/upsert-behavior')
  @HttpCode(HttpStatus.OK)
  async upsertBehavior(@Body() dto: InternalUpsertBehaviorDto): Promise<Record<string, any>> {
    return this.recommendationService.upsertBehaviorInternal(dto);
  }

  @Get('internal/db/get-pending')
  async getPending(): Promise<Array<{ user_id: string }>> {
    return this.recommendationService.getPendingUsersInternal();
  }

  @Get('internal/db/get-best-interest')
  async getBestInterest(@Query('user_id') userId?: string): Promise<Record<string, any> | null> {
    return this.recommendationService.getBestInterestInternal(userId);
  }

  @Post('internal/db/save-recommendations')
  @HttpCode(HttpStatus.OK)
  async saveRecommendations(
    @Body() dto: InternalSaveRecommendationsDto,
  ): Promise<Record<string, any>> {
    return this.recommendationService.saveRecommendationsInternal(dto);
  }

  @Post('internal/db/cleanup')
  @HttpCode(HttpStatus.OK)
  async cleanup(): Promise<Record<string, any>> {
    return this.recommendationService.cleanupInternal();
  }
}
