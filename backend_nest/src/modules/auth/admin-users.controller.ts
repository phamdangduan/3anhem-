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
import { AdminUsersService } from './admin-users.service';
import { UpdateUserRoleDto, UpdateUserStatusDto } from './dto/admin-user.dto';
import { FirebaseAuthGuard } from './guards/firebase-auth.guard';
import { RolesGuard } from './guards/roles.guard';

@Controller('admin/users')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('admin')
export class AdminUsersController {
  constructor(private readonly adminUsersService: AdminUsersService) {}

  @Get()
  async index(
    @Query('page') page?: string,
    @Query('per_page') per_page?: string,
    @Query('search') search?: string,
    @Query('role') role?: string,
  ): Promise<Record<string, any>> {
    return this.adminUsersService.listUsers({ page, per_page, search, role });
  }

  @Patch(':id/role')
  async updateRole(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Body() dto: UpdateUserRoleDto,
  ): Promise<Record<string, any>> {
    return this.adminUsersService.updateRole(id, dto.role, auth.firebaseUid);
  }

  @Patch(':id/status')
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateUserStatusDto,
  ): Promise<Record<string, any>> {
    return this.adminUsersService.updateStatus(id, dto.status);
  }
}
