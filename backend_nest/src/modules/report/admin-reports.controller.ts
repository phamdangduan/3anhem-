import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ReportService } from './report.service';

@Controller('admin/reports')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('admin')
export class AdminReportsController {
  constructor(private readonly reportService: ReportService) {}

  @Get()
  async index(
    @Query('status') status?: string,
    @Query('type') type?: string,
    @Query('page') page?: string,
    @Query('per_page') per_page?: string,
  ): Promise<Record<string, any>> {
    return this.reportService.adminList({
      status,
      type,
      page,
      per_page,
    });
  }

  @Get(':id')
  async show(@Param('id') id: string): Promise<Record<string, any>> {
    return this.reportService.adminShow(id);
  }

  @Patch(':id/resolve')
  async resolve(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Body() body: Record<string, any>,
  ): Promise<Record<string, any>> {
    return this.reportService.adminResolve(
      id,
      auth.user?.id ? String(auth.user.id) : null,
      body,
    );
  }
}
