import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ReviewService } from './review.service';

@Controller('admin/reviews')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('admin')
export class AdminReviewsController {
  constructor(private readonly reviewService: ReviewService) {}

  @Get()
  async index(
    @Query('rating') rating?: string,
    @Query('replied') replied?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('per_page') per_page?: string,
  ): Promise<Record<string, any>> {
    return this.reviewService.listAdminReviews({
      rating,
      replied,
      search,
      page,
      per_page,
    });
  }

  @Post(':id/reply')
  @HttpCode(HttpStatus.OK)
  async reply(
    @Param('id') id: string,
    @Body() body: Record<string, any>,
  ): Promise<Record<string, any>> {
    return this.reviewService.replyAdminReview(id, body);
  }

  @Delete(':id')
  async destroy(@Param('id') id: string): Promise<Record<string, any>> {
    return this.reviewService.deleteAdminReview(id);
  }
}
