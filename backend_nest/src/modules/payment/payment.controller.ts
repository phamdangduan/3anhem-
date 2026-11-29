import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  AuthRequestContext,
  CurrentUser,
  requireAuthUserId,
} from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ConfirmCashPaymentDto, InitiatePaymentDto } from './dto/payment.dto';
import { PaymentService } from './payment.service';

@Controller()
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  @Post('payment/initiate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async initiate(
    @CurrentUser() auth: AuthRequestContext,
    @Body() dto: InitiatePaymentDto,
  ): Promise<Record<string, any>> {
    return this.paymentService.initiatePayment(requireAuthUserId(auth), dto);
  }

  @Get('payment/status/:bookingId')
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('tourist', 'provider', 'admin')
  async checkStatus(
    @CurrentUser() auth: AuthRequestContext,
    @Param('bookingId') bookingId: string,
    @Query('simulate_paid') simulatePaid?: string,
    @Headers('x-simulate-paid') simulatePaidHeader?: string,
  ): Promise<Record<string, any>> {
    return this.paymentService.checkPaymentStatus(
      requireAuthUserId(auth),
      bookingId,
      simulatePaid,
      simulatePaidHeader,
    );
  }

  @Public()
  @Post('payment/sepay/webhook')
  @HttpCode(HttpStatus.OK)
  async sepayWebhook(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: Record<string, any>,
  ): Promise<Record<string, any>> {
    return this.paymentService.handleSepayWebhook(authHeader, body);
  }

  @Post('provider/bookings/:id/confirm-cash-payment')
  @HttpCode(HttpStatus.OK)
  @UseGuards(FirebaseAuthGuard, RolesGuard)
  @Roles('provider')
  async confirmCashPayment(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
    @Body() dto?: ConfirmCashPaymentDto,
  ): Promise<Record<string, any>> {
    return this.paymentService.confirmCashPayment(requireAuthUserId(auth), id, dto ?? {});
  }
}
