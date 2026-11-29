import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { BookingService } from './booking.service';
import { AdminUpdateBookingStatusDto } from './dto/booking.dto';

@Controller('admin/bookings')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('admin')
export class AdminBookingsController {
  constructor(private readonly bookingService: BookingService) {}

  @Get()
  async index(
    @Query('page') page?: string,
    @Query('per_page') per_page?: string,
    @Query('status') status?: string,
    @Query('payment_status') payment_status?: string,
    @Query('date_from') date_from?: string,
    @Query('date_to') date_to?: string,
    @Query('search') search?: string,
  ): Promise<Record<string, any>> {
    return this.bookingService.adminList({
      page,
      per_page,
      status,
      payment_status,
      date_from,
      date_to,
      search,
    });
  }

  // Static route `quarantined` MUST precede `@Get(':id')`
  @Get('quarantined')
  async quarantined(
    @Query('page') page?: string,
    @Query('per_page') per_page?: string,
  ): Promise<Record<string, any>> {
    return this.bookingService.adminListQuarantined({ page, per_page });
  }

  @Get(':id')
  async show(@Param('id') id: string): Promise<Record<string, any>> {
    return this.bookingService.adminShow(id);
  }

  @Patch(':id/status')
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: AdminUpdateBookingStatusDto,
  ): Promise<Record<string, any>> {
    return this.bookingService.adminUpdateStatus(id, dto);
  }
}
