import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { RedisModule } from '../../redis/redis.module';
import { AuthModule } from '../auth/auth.module';
import { CatalogModule } from '../catalog/catalog.module';
import { CounterModule } from '../counter/counter.module';
import { ServiceModule } from '../service/service.module';
import { InternalRecommendationController } from './internal-recommendation.controller';
import { RecommendationController } from './recommendation.controller';
import { RecommendationService } from './recommendation.service';
import { UserBehavior, UserBehaviorSchema } from './schemas/user-behavior.schema';
import { UserRecommendation, UserRecommendationSchema } from './schemas/user-recommendation.schema';

@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    CounterModule,
    AuthModule,
    CatalogModule,
    ServiceModule,
    MongooseModule.forFeature([
      { name: UserBehavior.name, schema: UserBehaviorSchema },
      { name: UserRecommendation.name, schema: UserRecommendationSchema },
    ]),
  ],
  controllers: [RecommendationController, InternalRecommendationController],
  providers: [RecommendationService],
  exports: [RecommendationService, MongooseModule],
})
export class RecommendationModule {}
