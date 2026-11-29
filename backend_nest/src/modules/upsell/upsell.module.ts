import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { BookingModule } from '../booking/booking.module';
import { CounterModule } from '../counter/counter.module';
import { OutboxModule } from '../outbox/outbox.module';
import { ProfileModule } from '../profile/profile.module';
import { ServiceModule } from '../service/service.module';
import { ServiceUpsell, ServiceUpsellSchema } from './schemas/service-upsell.schema';
import { UpsellService } from './upsell.service';
import { UpsellsController } from './upsells.controller';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    CounterModule,
    OutboxModule,
    ProfileModule,
    ServiceModule,
    BookingModule,
    MongooseModule.forFeature([{ name: ServiceUpsell.name, schema: ServiceUpsellSchema }]),
  ],
  controllers: [UpsellsController],
  providers: [UpsellService],
  exports: [UpsellService, MongooseModule],
})
export class UpsellModule {}
