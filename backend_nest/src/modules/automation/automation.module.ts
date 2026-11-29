import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { RedisModule } from '../../redis/redis.module';
import { AuthModule } from '../auth/auth.module';
import { BookingModule } from '../booking/booking.module';
import { CatalogModule } from '../catalog/catalog.module';
import { CouponModule } from '../coupon/coupon.module';
import { OutboxModule } from '../outbox/outbox.module';
import { ProfileModule } from '../profile/profile.module';
import { RecommendationModule } from '../recommendation/recommendation.module';
import { ServiceModule } from '../service/service.module';
import { AdminAutomationController } from './admin-automation.controller';
import { AutomationService } from './automation.service';
import { InternalAutomationController } from './internal-automation.controller';
import { AutomationLog, AutomationLogSchema } from './schemas/automation-log.schema';

@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    OutboxModule,
    AuthModule,
    CatalogModule,
    ProfileModule,
    ServiceModule,
    BookingModule,
    CouponModule,
    RecommendationModule,
    MongooseModule.forFeature([{ name: AutomationLog.name, schema: AutomationLogSchema }]),
  ],
  controllers: [AdminAutomationController, InternalAutomationController],
  providers: [AutomationService],
  exports: [AutomationService, MongooseModule],
})
export class AutomationModule {}
