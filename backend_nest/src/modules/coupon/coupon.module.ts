import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { AdminCouponsController } from './admin-coupons.controller';
import { CouponService } from './coupon.service';
import { CouponsController } from './coupons.controller';
import { CouponUser, CouponUserSchema } from './schemas/coupon-user.schema';
import { Coupon, CouponSchema } from './schemas/coupon.schema';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    MongooseModule.forFeature([
      { name: Coupon.name, schema: CouponSchema },
      { name: CouponUser.name, schema: CouponUserSchema },
    ]),
  ],
  controllers: [CouponsController, AdminCouponsController],
  providers: [CouponService],
  exports: [CouponService, MongooseModule],
})
export class CouponModule {}
