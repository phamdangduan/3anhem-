import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  AdminWithdrawalQueryDto,
  ApproveWithdrawalDto,
  RejectWithdrawalDto,
} from './dto/wallet.dto';
import { WalletService } from './wallet.service';

@Controller('admin')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('admin')
export class AdminWalletController {
  constructor(private readonly walletService: WalletService) {}

  @Get('wallet')
  async index(): Promise<Record<string, any>> {
    return this.walletService.getAdminWallet();
  }

  @Get('withdrawal-requests')
  async withdrawalRequests(
    @Query() query: AdminWithdrawalQueryDto,
  ): Promise<Record<string, any>> {
    return this.walletService.getAdminWithdrawalRequests(query);
  }

  @Patch('withdrawal-requests/:id/approve')
  async approve(
    @Param('id') id: string,
    @Body() dto: ApproveWithdrawalDto,
  ): Promise<Record<string, any>> {
    return this.walletService.approveWithdrawal(id, dto);
  }

  @Patch('withdrawal-requests/:id/reject')
  async reject(
    @Param('id') id: string,
    @Body() dto: RejectWithdrawalDto,
  ): Promise<Record<string, any>> {
    return this.walletService.rejectWithdrawal(id, dto);
  }
}
