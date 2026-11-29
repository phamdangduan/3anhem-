import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { BookingService } from './booking.service';
import { CancelBookingDto, CreateBookingDto } from './dto/booking.dto';

@Controller()
export class UserBookingsController {
  constructor(private readonly bookingService: BookingService) {}

  @Post('bookings')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async store(
    @CurrentUser() auth: AuthRequestContext,
    @Body() dto: CreateBookingDto,
  ): Promise<Record<string, any>> {
    return this.bookingService.createBooking(this.requireUserId(auth), dto);
  }

  /**
   * Public email recovery deep-link exception locked by MASTER_MIGRATION_PLAN_V3_3 Section G.2.
   */
  @Public()
  @Get('bookings/:id')
  async publicDeepLinkShow(@Param('id') id: string): Promise<Record<string, any>> {
    return this.bookingService.getPublicDeepLinkBooking(id);
  }

  @Get('user/bookings')
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async myBookings(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    return this.bookingService.myBookings(this.requireUserId(auth));
  }

  // Static route prefix MUST precede `@Get('user/bookings/:id')`
  @Get('user/bookings/by-code/:code')
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async getByCode(
    @CurrentUser() auth: AuthRequestContext,
    @Param('code') code: string,
  ): Promise<Record<string, any>> {
    return this.bookingService.getByCodeForUser(this.requireUserId(auth), code);
  }

  @Get('user/booking-details/:id')
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async bookingDetails(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    return this.bookingService.getBookingDetailForUser(this.requireUserId(auth), id);
  }

  @Get('user/bookings/:id')
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async show(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    return this.bookingService.getBookingDetailForUser(this.requireUserId(auth), id);
  }

  @Post('user/bookings/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async cancel(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Body() dto?: CancelBookingDto,
  ): Promise<Record<string, any>> {
    return this.bookingService.cancelBooking(this.requireUserId(auth), id, dto ?? {});
  }

  @Post('user/bookings/:id/check-in')
  @HttpCode(HttpStatus.OK)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async checkIn(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    return this.bookingService.checkIn(this.requireUserId(auth), id);
  }

  @Post('user/bookings/:id/undo-check-in')
  @HttpCode(HttpStatus.OK)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async undoCheckIn(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    return this.bookingService.undoCheckIn(this.requireUserId(auth), id);
  }

  @Post('user/bookings/:id/check-out')
  @HttpCode(HttpStatus.OK)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async checkOut(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    return this.bookingService.checkOut(this.requireUserId(auth), id);
  }

  private requireUserId(auth: AuthRequestContext): string {
    const userId = auth?.user?.id;
    if (!userId) {
      throw new ForbiddenException({
        success: false,
        message: 'Không xác định được danh tính người dùng.',
      });
    }
    return userId;
  }
}
