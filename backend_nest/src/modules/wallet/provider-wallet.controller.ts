import { Body, Controller, Get, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import {
  AuthRequestContext,
  CurrentUser,
  requireAuthUserId,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CreateWithdrawalRequestDto } from './dto/wallet.dto';
import { WalletService } from './wallet.service';

@Controller('provider')
@UseGuards(FirebaseAuthGuard, RolesGuard)
export class ProviderWalletController {
  constructor(private readonly walletService: WalletService) {}

  @Get('wallet')
  @Roles('provider')
  async index(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    return this.walletService.getProviderWallet(requireAuthUserId(auth));
  }

  @Get('wallet/report')
  @Roles('provider')
  async report(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    return this.walletService.getProviderWalletReport(requireAuthUserId(auth));
  }

  // Laravel routes/api.php:183 places withdrawal-requests under role:tourist,provider,admin
  @Get('withdrawal-requests')
  @Roles('tourist', 'provider', 'admin')
  async withdrawalRequests(
    @CurrentUser() auth: AuthRequestContext,
  ): Promise<Record<string, any>> {
    return this.walletService.getWithdrawalRequestsForUser(requireAuthUserId(auth));
  }

  @Post('withdrawal-requests')
  @HttpCode(HttpStatus.OK)
  @Roles('tourist', 'provider', 'admin')
  async storeWithdrawalRequest(
    @CurrentUser() auth: AuthRequestContext,
    @Body() dto: CreateWithdrawalRequestDto,
  ): Promise<Record<string, any>> {
    return this.walletService.createWithdrawalRequest(requireAuthUserId(auth), dto);
  }
}
