import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { RedisModule } from '../../redis/redis.module';
import { AuthModule } from '../auth/auth.module';
import { AdminProvidersController } from './admin-providers.controller';
import { ProfileService } from './profile.service';
import { ProviderProfileController } from './provider-profile.controller';
import { ProviderProfile, ProviderProfileSchema } from './schemas/provider-profile.schema';
import { TouristProfile, TouristProfileSchema } from './schemas/tourist-profile.schema';
import { TouristProfileController } from './tourist-profile.controller';

@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    AuthModule,
    MongooseModule.forFeature([
      { name: TouristProfile.name, schema: TouristProfileSchema },
      { name: ProviderProfile.name, schema: ProviderProfileSchema },
    ]),
  ],
  controllers: [
    TouristProfileController,
    ProviderProfileController,
    AdminProvidersController,
  ],
  providers: [ProfileService],
  exports: [ProfileService, MongooseModule],
})
export class ProfileModule {}
