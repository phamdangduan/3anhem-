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
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ReviewService } from './review.service';

@Controller()
export class GeneralReviewsController {
  constructor(private readonly reviewService: ReviewService) {}

  @Public()
  @Get('general/get/services/:id/feedbacks')
  async feedbacks(@Param('id') serviceId: string): Promise<Record<string, any>> {
    return this.reviewService.listPublicFeedbacks(serviceId);
  }

  @Post('reviews')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async store(
    @CurrentUser() auth: AuthRequestContext,
    @Body() body: Record<string, any>,
  ): Promise<Record<string, any>> {
    return this.reviewService.createBookingReview(String(auth.user!.id), body);
  }

  @Post('services/:id/feedbacks')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async storeFeedback(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') serviceId: string,
    @Body() body: Record<string, any>,
  ): Promise<Record<string, any>> {
    return this.reviewService.createServiceFeedback(
      auth.user,
      auth.firebaseUid,
      serviceId,
      body,
    );
  }
}
