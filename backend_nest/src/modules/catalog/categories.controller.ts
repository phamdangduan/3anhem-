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
import { CategoryDto } from './dto/category.dto';

@Controller()
export class CategoriesController {
  constructor(private readonly catalogService: CatalogService) {}

  @Public()
  @Get('general/get/categories')
  async index(
    @Query('page') page?: string,
    @Query('per_page') per_page?: string,
    @Query('search') search?: string,
    @Query('all') all?: string,
  ): Promise<Record<string, any>> {
    return this.catalogService.listCategories({ page, per_page, search, all });
  }

  @Public()
  @Get('general/get/categories/:slug')
  async show(
    @Param('slug') slug: string,
    @Query('is_popular') is_popular?: string,
    @Query('min_rating') min_rating?: string,
  ): Promise<Record<string, any>> {
    return this.catalogService.getCategoryBySlug(slug, { is_popular, min_rating });
  }

  @Post('admin/categories')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('admin')
  async store(@Body() dto: CategoryDto): Promise<Record<string, any>> {
    return this.catalogService.createCategory(dto);
  }

  @Put('admin/categories/:id')
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('admin')
  async update(
    @Param('id') id: string,
    @Body() dto: CategoryDto,
  ): Promise<Record<string, any>> {
    return this.catalogService.updateCategory(id, dto);
  }

  @Delete('admin/categories/:id')
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('admin')
  async destroy(@Param('id') id: string): Promise<Record<string, any>> {
    return this.catalogService.deleteCategory(id);
  }
}
