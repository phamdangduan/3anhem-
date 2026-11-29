import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  AdminCreateServiceDto,
  AdminUpdateServiceDto,
  UpdateServiceStatusDto,
} from './dto/service.dto';
import { ServiceService } from './service.service';

@Controller('admin/services')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('admin')
export class AdminServicesController {
  constructor(private readonly serviceService: ServiceService) {}

  @Get()
  async index(
    @Query('page') page?: string,
    @Query('per_page') per_page?: string,
    @Query('type') type?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ): Promise<Record<string, any>> {
    return this.serviceService.listAdminServices({ page, per_page, type, status, search });
  }

  @Get(':id')
  async show(@Param('id') id: string): Promise<Record<string, any>> {
    return this.serviceService.adminGetService(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async store(@Body() dto: AdminCreateServiceDto): Promise<Record<string, any>> {
    return this.serviceService.adminCreateService(dto);
  }

  @Put(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: AdminUpdateServiceDto,
  ): Promise<Record<string, any>> {
    return this.serviceService.adminUpdateService(id, dto);
  }

  @Delete(':id')
  async destroy(@Param('id') id: string): Promise<Record<string, any>> {
    return this.serviceService.adminDeleteService(id);
  }

  @Patch(':id/status')
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateServiceStatusDto,
  ): Promise<Record<string, any>> {
    return this.serviceService.adminUpdateStatus(id, dto);
  }
}
