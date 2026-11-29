import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { BookingModule } from '../booking/booking.module';
import { ProfileModule } from '../profile/profile.module';
import { ReviewModule } from '../review/review.module';
import { ServiceModule } from '../service/service.module';
import { AdminDashboardController } from './admin-dashboard.controller';
import { AdminDashboardService } from './admin-dashboard.service';
import { ProviderDashboardController } from './provider-dashboard.controller';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    ProfileModule,
    ServiceModule,
    BookingModule,
    ReviewModule,
  ],
  controllers: [AdminDashboardController, ProviderDashboardController],
  providers: [AdminDashboardService],
  exports: [AdminDashboardService],
})
export class AdminModule {}
