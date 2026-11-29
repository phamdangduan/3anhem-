import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { InternalTokenGuard } from '../auth/guards/internal-token.guard';
import { AutomationService } from './automation.service';

@Controller()
@UseGuards(InternalTokenGuard)
export class InternalAutomationController {
  constructor(private readonly automationService: AutomationService) {}

  @Get('internal/automation/users')
  async getInternalUsers(): Promise<Record<string, any>> {
    return this.automationService.getInternalUsers();
  }

  @Post('internal/automation/logs')
  @HttpCode(HttpStatus.CREATED)
  async createLog(@Body() body: Record<string, any>): Promise<Record<string, any>> {
    return this.automationService.createInternalLog(body);
  }

  @Get('internal/automation/bookings/abandoned')
  async getAbandonedBookings(): Promise<Record<string, any>> {
    return this.automationService.getAbandonedBookings();
  }

  @Get('internal/automation/bookings/completed')
  async getCompletedBookings(): Promise<Record<string, any>> {
    return this.automationService.getCompletedBookings();
  }

  @Get('n8n/user-history/:id')
  async getUserHistory(@Param('id') id: string): Promise<Record<string, any>> {
    return this.automationService.getUserHistory(id);
  }

  // Static route MUST precede parameterized `n8n/users/:id/mark-emailed`
  @Get('n8n/users/reset-testing')
  async resetTesting(): Promise<Record<string, any>> {
    return this.automationService.resetTestingFlags();
  }

  @Get('n8n/users/:id/mark-emailed')
  async markEmailedGet(@Param('id') id: string): Promise<Record<string, any>> {
    return this.automationService.markUserEmailed(id);
  }

  @Post('n8n/users/:id/mark-emailed')
  @HttpCode(HttpStatus.OK)
  async markEmailedPost(@Param('id') id: string): Promise<Record<string, any>> {
    return this.automationService.markUserEmailed(id);
  }

  @Get('n8n/coupons/random')
  async getRandomCoupon(): Promise<Record<string, any>> {
    return this.automationService.getRandomCoupon();
  }

  @Post('n8n/coupons')
  @HttpCode(HttpStatus.CREATED)
  async createOrGetCoupon(@Body() body: Record<string, any>): Promise<Record<string, any>> {
    return this.automationService.createOrGetN8nCoupon(body);
  }

  @Post('n8n/bookings/:id/mark-reminded')
  @HttpCode(HttpStatus.OK)
  async markReminded(@Param('id') id: string): Promise<Record<string, any>> {
    return this.automationService.markBookingReminded(id);
  }

  @Post('n8n/bookings/:id/mark-abandoned-emailed')
  @HttpCode(HttpStatus.OK)
  async markAbandonedEmailed(@Param('id') id: string): Promise<Record<string, any>> {
    return this.automationService.markBookingReminded(id);
  }

  @Post('n8n/bookings/:id/mark-review-requested')
  @HttpCode(HttpStatus.OK)
  async markReviewRequested(@Param('id') id: string): Promise<Record<string, any>> {
    return this.automationService.markBookingReviewRequested(id);
  }
}
