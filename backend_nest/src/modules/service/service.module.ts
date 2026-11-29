import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { CatalogModule } from '../catalog/catalog.module';
import { OutboxModule } from '../outbox/outbox.module';
import { ProfileModule } from '../profile/profile.module';
import { SystemConfigModule } from '../system-config/system-config.module';
import { AdminServicesController } from './admin-services.controller';
import { GeneralServicesController } from './general-services.controller';
import { InternalServiceModerationController } from './internal-service-moderation.controller';
import { ProviderServicesController } from './provider-services.controller';
import { HotelRoomType, HotelRoomTypeSchema } from './schemas/hotel-room-type.schema';
import {
  ServiceAvailability,
  ServiceAvailabilitySchema,
} from './schemas/service-availability.schema';
import { Service, ServiceSchema } from './schemas/service.schema';
import { ServiceService } from './service.service';

@Module({
  imports: [
    DatabaseModule,
    OutboxModule,
    AuthModule,
    CatalogModule,
    ProfileModule,
    SystemConfigModule,
    MongooseModule.forFeature([
      { name: Service.name, schema: ServiceSchema },
      { name: HotelRoomType.name, schema: HotelRoomTypeSchema },
      { name: ServiceAvailability.name, schema: ServiceAvailabilitySchema },
    ]),
  ],
  controllers: [
    GeneralServicesController,
    ProviderServicesController,
    AdminServicesController,
    InternalServiceModerationController,
  ],
  providers: [ServiceService],
  exports: [ServiceService, MongooseModule],
})
export class ServiceModule {}
