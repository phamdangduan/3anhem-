import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CreateHolidayDto, UpdateHolidayDto } from './dto/holiday.dto';
import { SystemConfigService } from './system-config.service';

@Controller('admin/holidays')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('admin')
export class AdminHolidaysController {
  constructor(private readonly systemConfigService: SystemConfigService) {}

  @Get()
  async index(@Query('year') year?: string): Promise<Record<string, any>> {
    const data = await this.systemConfigService.listAdminHolidays(year);
    return {
      success: true,
      data,
    };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async store(
    @CurrentUser() auth: AuthRequestContext,
    @Body() dto: CreateHolidayDto,
  ): Promise<Record<string, any>> {
    const data = await this.systemConfigService.createHoliday(dto, auth.user?.id ?? null);
    return {
      success: true,
      message: 'Đã thêm ngày đặc biệt thành công.',
      data,
    };
  }

  @Put(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateHolidayDto,
  ): Promise<Record<string, any>> {
    const data = await this.systemConfigService.updateHoliday(id, dto);
    return {
      success: true,
      message: 'Đã cập nhật ngày đặc biệt thành công.',
      data,
    };
  }

  @Delete(':id')
  async destroy(@Param('id') id: string): Promise<Record<string, any>> {
    await this.systemConfigService.deleteHoliday(id);
    return {
      success: true,
      message: 'Đã xóa ngày đặc biệt.',
    };
  }
}

@Controller('holidays')
export class PublicHolidaysController {
  constructor(private readonly systemConfigService: SystemConfigService) {}

  @Public()
  @Get()
  async publicIndex(
    @Query('start_date') startDate?: string,
    @Query('end_date') endDate?: string,
  ): Promise<Record<string, any>> {
    const data = await this.systemConfigService.listPublicHolidays(startDate, endDate);
    return {
      success: true,
      data,
    };
  }
}
