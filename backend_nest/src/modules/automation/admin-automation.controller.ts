import { Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AutomationService } from './automation.service';

@Controller('admin')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('admin')
export class AdminAutomationController {
  constructor(private readonly automationService: AutomationService) {}

  @Get('automation/workflows')
  async index(): Promise<Record<string, any>> {
    return this.automationService.getWorkflows();
  }

  @Post('automation/run')
  @HttpCode(HttpStatus.OK)
  async run(): Promise<Record<string, any>> {
    return this.automationService.runAutomationManual();
  }

  @Patch('automation/workflows/:id/toggle')
  async toggle(@Param('id') id: string): Promise<Record<string, any>> {
    return this.automationService.toggleWorkflowNoOp(id);
  }

  /**
   * P5-Q2 = B: Protected with RolesGuard('admin') in addition to FirebaseAuthGuard.
   */
  @Get('automation-logs')
  async logs(): Promise<Record<string, any>> {
    return this.automationService.getAutomationLogs();
  }
}
