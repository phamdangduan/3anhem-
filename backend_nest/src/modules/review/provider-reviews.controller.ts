import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ReviewService } from './review.service';

@Controller('provider/reviews')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('provider')
export class ProviderReviewsController {
  constructor(private readonly reviewService: ReviewService) {}

  @Get()
  async index(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    return this.reviewService.listProviderReviews(String(auth.user!.id));
  }

  @Post(':id/reply')
  @HttpCode(HttpStatus.OK)
  async reply(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Body() body: Record<string, any>,
  ): Promise<Record<string, any>> {
    return this.reviewService.replyProviderReview(String(auth.user!.id), id, body);
  }
}
