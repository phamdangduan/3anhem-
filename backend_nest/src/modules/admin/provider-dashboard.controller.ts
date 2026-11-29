import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AdminDashboardService } from './admin-dashboard.service';

@Controller('provider/dashboard')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('provider')
export class ProviderDashboardController {
  constructor(private readonly dashboardService: AdminDashboardService) {}

  @Get('stats')
  async stats(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    return this.dashboardService.getProviderDashboardStats(String(auth.user.id));
  }
}
