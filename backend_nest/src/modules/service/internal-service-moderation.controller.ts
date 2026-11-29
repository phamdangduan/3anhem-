import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from '@nestjs/common';
import { InternalTokenGuard } from '../auth/guards/internal-token.guard';
import { ModerateServiceDto } from './dto/service.dto';
import { ServiceService } from './service.service';

/**
 * Machine moderation and n8n service lookup endpoints protected by InternalTokenGuard
 * (`INTERNAL_AUTH_MODE=audit` emits `[INTERNAL_AUTH_AUDIT]` telemetry; `enforce` rejects invalid/missing token).
 */
@Controller()
@UseGuards(InternalTokenGuard)
export class InternalServiceModerationController {
  constructor(private readonly serviceService: ServiceService) {}

  @Post('internal/services/:id/moderate')
  @HttpCode(HttpStatus.OK)
  async moderate(
    @Param('id') id: string,
    @Body() dto: ModerateServiceDto,
  ): Promise<Record<string, any>> {
    return this.serviceService.moderateServiceInternal(id, dto);
  }

  @Get('n8n/hotels')
  async getHotels(@Query('location_id') locationId?: string): Promise<Record<string, any>> {
    const data = await this.serviceService.getN8nHotels(locationId);
    return {
      success: true,
      data,
    };
  }

  @Get('n8n/services')
  async getServices(): Promise<Record<string, any>> {
    const data = await this.serviceService.getN8nServices();
    return {
      success: true,
      data,
    };
  }
}
