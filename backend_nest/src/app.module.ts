import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller';
import { AppConfigModule } from './config/app-config.module';
import { DatabaseModule } from './database/database.module';
import { AdminModule } from './modules/admin/admin.module';
import { AuthModule } from './modules/auth/auth.module';
import { AutomationModule } from './modules/automation/automation.module';
import { BookingModule } from './modules/booking/booking.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { ChatModule } from './modules/chat/chat.module';
import { CounterModule } from './modules/counter/counter.module';
import { CouponModule } from './modules/coupon/coupon.module';
import { MediaModule } from './modules/media/media.module';
import { OutboxModule } from './modules/outbox/outbox.module';
import { PaymentModule } from './modules/payment/payment.module';
import { ProfileModule } from './modules/profile/profile.module';
import { RecommendationModule } from './modules/recommendation/recommendation.module';
import { ReportModule } from './modules/report/report.module';
import { ReviewModule } from './modules/review/review.module';
import { ServiceModule } from './modules/service/service.module';
import { SocialModule } from './modules/social/social.module';
import { SystemConfigModule } from './modules/system-config/system-config.module';
import { UpsellModule } from './modules/upsell/upsell.module';
import { WalletModule } from './modules/wallet/wallet.module';
import { RedisModule } from './redis/redis.module';

@Module({
  imports: [
    AppConfigModule,
    ScheduleModule.forRoot(),
    DatabaseModule,
    RedisModule,
    CounterModule,
    OutboxModule,
    AuthModule,
    MediaModule,
    SystemConfigModule,
    CatalogModule,
    ProfileModule,
    ServiceModule,
    RecommendationModule,
    WalletModule,
    CouponModule,
    BookingModule,
    UpsellModule,
    PaymentModule,
    ReviewModule,
    ReportModule,
    SocialModule,
    ChatModule,
    AutomationModule,
    AdminModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
