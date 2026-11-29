import {
  Body,
  Controller,
  ForbiddenException,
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
import { BookingService } from './booking.service';
import { ProviderUpdateBookingStatusDto } from './dto/booking.dto';

@Controller('provider/bookings')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('provider')
export class ProviderBookingsController {
  constructor(private readonly bookingService: BookingService) {}

  @Get()
  async index(
    @CurrentUser() auth: AuthRequestContext,
    @Query('status') status?: string,
  ): Promise<Record<string, any>> {
    return this.bookingService.providerList(this.requireUserId(auth), status);
  }

  @Get(':id')
  async show(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    return this.bookingService.providerShow(this.requireUserId(auth), id);
  }

  @Patch(':id/status')
  async updateStatus(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Body() dto: ProviderUpdateBookingStatusDto,
  ): Promise<Record<string, any>> {
    return this.bookingService.providerUpdateStatus(this.requireUserId(auth), id, dto);
  }

  private requireUserId(auth: AuthRequestContext): string {
    const userId = auth?.user?.id;
    if (!userId) {
      throw new ForbiddenException({
        success: false,
        message: 'Không xác định được danh tính nhà cung cấp.',
      });
    }
    return userId;
  }
}
