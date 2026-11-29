import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { BookingModule } from '../booking/booking.module';
import { ProfileModule } from '../profile/profile.module';
import { ServiceModule } from '../service/service.module';
import { AdminReviewsController } from './admin-reviews.controller';
import { GeneralReviewsController } from './general-reviews.controller';
import { ProviderReviewsController } from './provider-reviews.controller';
import { ReviewService } from './review.service';
import { Review, ReviewSchema } from './schemas/review.schema';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    ProfileModule,
    ServiceModule,
    BookingModule,
    MongooseModule.forFeature([{ name: Review.name, schema: ReviewSchema }]),
  ],
  controllers: [
    GeneralReviewsController,
    ProviderReviewsController,
    AdminReviewsController,
  ],
  providers: [ReviewService],
  exports: [ReviewService, MongooseModule],
})
export class ReviewModule {}
