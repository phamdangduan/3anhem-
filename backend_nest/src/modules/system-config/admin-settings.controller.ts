import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UpdateSettingsBatchDto } from './dto/update-settings-batch.dto';
import { SystemConfigService } from './system-config.service';

@Controller('admin/settings')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('admin')
export class AdminSettingsController {
  constructor(private readonly systemConfigService: SystemConfigService) {}

  @Get()
  async index(): Promise<Record<string, any>> {
    const data = await this.systemConfigService.listSettings();
    return {
      success: true,
      data,
    };
  }

  @Post('batch')
  @HttpCode(HttpStatus.OK)
  async updateBatch(
    @CurrentUser() auth: AuthRequestContext,
    @Body() dto: UpdateSettingsBatchDto,
  ): Promise<Record<string, any>> {
    await this.systemConfigService.updateSettingsBatch(dto, auth.user?.id ?? null);
    return {
      success: true,
      message: 'Cập nhật cấu hình hệ thống thành công',
    };
  }
}
