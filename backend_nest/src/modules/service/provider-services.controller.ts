import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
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
import { Roles } from '../../common/decorators/roles.decorator';
import { validateDtoAsLaravel422 } from '../../common/utils/laravel-validation.util';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  BatchAvailabilityDto,
  CreateRoomTypeDto,
  CreateScheduleDto,
  UpdateRoomTypeDto,
  UpdateScheduleDto,
} from './dto/schedule-room-availability.dto';
import {
  ProviderCreateServiceDto,
  ProviderUpdateServiceDto,
  UpdateAmenitiesDto,
} from './dto/service.dto';
import { ServiceService } from './service.service';

@Controller('provider/services')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('provider')
export class ProviderServicesController {
  constructor(private readonly serviceService: ServiceService) {}

  @Get()
  async index(
    @CurrentUser() auth: AuthRequestContext,
    @Query('page') page?: string,
    @Query('per_page') per_page?: string,
    @Query('search') search?: string,
    @Query('type') type?: string,
  ): Promise<Record<string, any>> {
    return this.serviceService.listProviderServices(this.requireUserId(auth), {
      page,
      per_page,
      search,
      type,
    });
  }

  // Static path MUST precede `@Get(':id')` to prevent NestJS parameter swallowing
  @Get('all-with-rooms')
  async allWithRooms(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    const data = await this.serviceService.getProviderServicesWithRoomTypes(this.requireUserId(auth));
    return {
      success: true,
      data,
    };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async store(
    @CurrentUser() auth: AuthRequestContext,
    @Body() dto: ProviderCreateServiceDto,
  ): Promise<Record<string, any>> {
    return this.serviceService.providerCreateService(this.requireUserId(auth), dto);
  }

  @Get(':id')
  async show(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    return this.serviceService.providerGetService(this.requireUserId(auth), id);
  }

  @Put(':id')
  async update(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Body() dto: ProviderUpdateServiceDto,
  ): Promise<Record<string, any>> {
    return this.serviceService.providerUpdateService(this.requireUserId(auth), id, dto);
  }

  @Delete(':id')
  async destroy(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    return this.serviceService.providerDeleteService(this.requireUserId(auth), id);
  }

  // ==================== SCHEDULES ====================

  @Get(':id/schedules')
  async getSchedules(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    return this.serviceService.getSchedules(this.requireUserId(auth), id);
  }

  @Post(':id/schedules')
  @HttpCode(HttpStatus.CREATED)
  async storeSchedule(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Body() dto: CreateScheduleDto,
  ): Promise<Record<string, any>> {
    return this.serviceService.storeSchedule(this.requireUserId(auth), id, dto);
  }

  @Put(':id/schedules/:scheduleId')
  async updateSchedule(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Param('scheduleId') scheduleId: string,
    @Body() dto: UpdateScheduleDto,
  ): Promise<Record<string, any>> {
    return this.serviceService.updateSchedule(this.requireUserId(auth), id, scheduleId, dto);
  }

  @Delete(':id/schedules/:scheduleId')
  async destroySchedule(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Param('scheduleId') scheduleId: string,
  ): Promise<Record<string, any>> {
    return this.serviceService.destroySchedule(this.requireUserId(auth), id, scheduleId);
  }

  // ==================== AMENITIES ====================

  @Put(':id/amenities')
  async updateAmenities(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateAmenitiesDto,
  ): Promise<Record<string, any>> {
    return this.serviceService.updateAmenities(this.requireUserId(auth), id, dto);
  }

  // ==================== ROOM TYPES ====================

  @Get(':id/room-types')
  async getRoomTypes(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    return this.serviceService.getRoomTypes(this.requireUserId(auth), id);
  }

  @Post(':id/room-types')
  @HttpCode(HttpStatus.CREATED)
  async storeRoomType(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Body() dto: CreateRoomTypeDto,
  ): Promise<Record<string, any>> {
    return this.serviceService.storeRoomType(this.requireUserId(auth), id, dto);
  }

  @Put(':id/room-types/:roomTypeId')
  async updateRoomType(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Param('roomTypeId') roomTypeId: string,
    @Body() body: Record<string, any>,
  ): Promise<Record<string, any>> {
    const dto = await validateDtoAsLaravel422(UpdateRoomTypeDto, body);
    return this.serviceService.updateRoomType(this.requireUserId(auth), id, roomTypeId, dto);
  }

  @Delete(':id/room-types/:roomTypeId')
  async destroyRoomType(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Param('roomTypeId') roomTypeId: string,
  ): Promise<Record<string, any>> {
    return this.serviceService.destroyRoomType(this.requireUserId(auth), id, roomTypeId);
  }

  // ==================== AVAILABILITY ====================

  @Get(':id/availability')
  async getAvailability(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Query('start_date') startDate?: string,
    @Query('end_date') endDate?: string,
  ): Promise<Record<string, any>> {
    return this.serviceService.getAvailability(this.requireUserId(auth), id, startDate, endDate);
  }

  @Post(':id/availability/batch')
  @HttpCode(HttpStatus.OK)
  async updateAvailabilityBatch(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Body() dto: BatchAvailabilityDto,
  ): Promise<Record<string, any>> {
    return this.serviceService.updateAvailabilityBatch(this.requireUserId(auth), id, dto);
  }

  private requireUserId(auth: AuthRequestContext): string {
    const id = auth?.user?.id;
    if (!id) {
      throw new ForbiddenException({
        success: false,
        message: 'Người dùng chưa được đồng bộ với hệ thống.',
      });
    }
    return String(id);
  }
}
