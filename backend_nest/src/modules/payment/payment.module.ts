import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { BookingModule } from '../booking/booking.module';
import { OutboxModule } from '../outbox/outbox.module';
import { ProfileModule } from '../profile/profile.module';
import { UpsellModule } from '../upsell/upsell.module';
import { WalletModule } from '../wallet/wallet.module';
import { PaymentController } from './payment.controller';
import { PaymentService } from './payment.service';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    OutboxModule,
    ProfileModule,
    WalletModule,
    BookingModule,
    UpsellModule,
  ],
  controllers: [PaymentController],
  providers: [PaymentService],
  exports: [PaymentService],
})
export class PaymentModule {}
