import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { AdminSettingsController } from './admin-settings.controller';
import { AdminHolidaysController, PublicHolidaysController } from './holidays.controller';
import { SystemHoliday, SystemHolidaySchema } from './schemas/system-holiday.schema';
import { SystemSetting, SystemSettingSchema } from './schemas/system-setting.schema';
import { SystemConfigService } from './system-config.service';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    MongooseModule.forFeature([
      { name: SystemHoliday.name, schema: SystemHolidaySchema },
      { name: SystemSetting.name, schema: SystemSettingSchema },
    ]),
  ],
  controllers: [AdminHolidaysController, PublicHolidaysController, AdminSettingsController],
  providers: [SystemConfigService],
  exports: [SystemConfigService, MongooseModule],
})
export class SystemConfigModule {}
