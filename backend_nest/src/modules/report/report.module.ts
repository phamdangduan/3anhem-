import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { ProfileModule } from '../profile/profile.module';
import { ServiceModule } from '../service/service.module';
import { AdminReportsController } from './admin-reports.controller';
import { ReportService } from './report.service';
import { Report, ReportSchema } from './schemas/report.schema';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    ProfileModule,
    ServiceModule,
    MongooseModule.forFeature([{ name: Report.name, schema: ReportSchema }]),
  ],
  controllers: [AdminReportsController],
  providers: [ReportService],
  exports: [ReportService, MongooseModule],
})
export class ReportModule {}
