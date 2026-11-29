import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UpdateProviderStatusDto } from './dto/provider-profile.dto';
import { ProfileService } from './profile.service';

@Controller('admin/providers')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('admin')
export class AdminProvidersController {
  constructor(private readonly profileService: ProfileService) {}

  @Get()
  async index(
    @Query('page') page?: string,
    @Query('per_page') per_page?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
  ): Promise<Record<string, any>> {
    return this.profileService.listAdminProviders({ page, per_page, search, status });
  }

  @Get(':id')
  async show(@Param('id') id: string): Promise<Record<string, any>> {
    return this.profileService.getAdminProviderDetail(id);
  }

  @Patch(':id/status')
  async updateStatus(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateProviderStatusDto,
  ): Promise<Record<string, any>> {
    return this.profileService.updateAdminProviderStatus(id, dto, auth.user?.id ?? null);
  }
}
