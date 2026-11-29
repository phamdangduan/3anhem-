import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { RedisModule } from '../../redis/redis.module';
import { AuthModule } from '../auth/auth.module';
import { CatalogModule } from '../catalog/catalog.module';
import { CouponModule } from '../coupon/coupon.module';
import { OutboxModule } from '../outbox/outbox.module';
import { ProfileModule } from '../profile/profile.module';
import { ServiceModule } from '../service/service.module';
import { SystemConfigModule } from '../system-config/system-config.module';
import { WalletModule } from '../wallet/wallet.module';
import { AdminBookingsController } from './admin-bookings.controller';
import { BookingService } from './booking.service';
import { ProviderBookingsController } from './provider-bookings.controller';
import { Booking, BookingSchema } from './schemas/booking.schema';
import { QuarantinedBooking, QuarantinedBookingSchema } from './schemas/quarantined-booking.schema';
import { UserBookingsController } from './user-bookings.controller';

@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    OutboxModule,
    AuthModule,
    CatalogModule,
    ProfileModule,
    SystemConfigModule,
    ServiceModule,
    CouponModule,
    WalletModule,
    MongooseModule.forFeature([
      { name: Booking.name, schema: BookingSchema },
      { name: QuarantinedBooking.name, schema: QuarantinedBookingSchema },
    ]),
  ],
  controllers: [UserBookingsController, ProviderBookingsController, AdminBookingsController],
  providers: [BookingService],
  exports: [BookingService, MongooseModule],
})
export class BookingModule {}
