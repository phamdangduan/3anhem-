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
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CatalogService } from './catalog.service';
import { LocationDto } from './dto/location.dto';

@Controller()
export class LocationsController {
  constructor(private readonly catalogService: CatalogService) {}

  @Public()
  @Get(['locations', 'general/get/locations'])
  async index(
    @Query('page') page?: string,
    @Query('per_page') per_page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('is_popular') is_popular?: string,
    @Query('root_only') root_only?: string,
    @Query('all') all?: string,
  ): Promise<Record<string, any>> {
    return this.catalogService.listLocations({
      page,
      per_page,
      limit,
      search,
      is_popular,
      root_only,
      all,
    });
  }

  @Public()
  @Get(['locations/:id', 'general/get/locations/:id'])
  async show(@Param('id') id: string): Promise<Record<string, any>> {
    return this.catalogService.getLocationById(id);
  }

  @Post('admin/locations')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('admin')
  async store(@Body() dto: LocationDto): Promise<Record<string, any>> {
    return this.catalogService.createLocation(dto);
  }

  @Put('admin/locations/:id')
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('admin')
  async update(
    @Param('id') id: string,
    @Body() dto: LocationDto,
  ): Promise<Record<string, any>> {
    return this.catalogService.updateLocation(id, dto);
  }

  @Delete('admin/locations/:id')
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('admin')
  async destroy(@Param('id') id: string): Promise<Record<string, any>> {
    return this.catalogService.deleteLocation(id);
  }
}
