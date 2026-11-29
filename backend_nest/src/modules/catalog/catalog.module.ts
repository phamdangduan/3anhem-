import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { CounterModule } from '../counter/counter.module';
import { CatalogService } from './catalog.service';
import { CategoriesController } from './categories.controller';
import { LocationsController } from './locations.controller';
import { Category, CategorySchema } from './schemas/category.schema';
import { Location, LocationSchema } from './schemas/location.schema';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    CounterModule,
    MongooseModule.forFeature([
      { name: Category.name, schema: CategorySchema },
      { name: Location.name, schema: LocationSchema },
    ]),
  ],
  controllers: [CategoriesController, LocationsController],
  providers: [CatalogService],
  exports: [CatalogService, MongooseModule],
})
export class CatalogModule {}
