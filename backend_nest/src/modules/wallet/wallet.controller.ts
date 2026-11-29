import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  AuthRequestContext,
  CurrentUser,
  requireAuthUserId,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { WalletService } from './wallet.service';

@Controller('wallet')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('tourist', 'provider', 'admin')
export class WalletController {
  constructor(private readonly walletService: WalletService) {}

  @Get('balance')
  async balance(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    return this.walletService.getWalletBalance(requireAuthUserId(auth));
  }
}
