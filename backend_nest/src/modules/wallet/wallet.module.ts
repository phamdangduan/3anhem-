import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { OutboxModule } from '../outbox/outbox.module';
import { ProfileModule } from '../profile/profile.module';
import { ServiceModule } from '../service/service.module';
import { AdminWalletController } from './admin-wallet.controller';
import { ProviderWalletController } from './provider-wallet.controller';
import { Wallet, WalletSchema } from './schemas/wallet.schema';
import {
  WalletTransaction,
  WalletTransactionSchema,
} from './schemas/wallet-transaction.schema';
import {
  WithdrawalRequest,
  WithdrawalRequestSchema,
} from './schemas/withdrawal-request.schema';
import { WalletLedgerService } from './wallet-ledger.service';
import { WalletController } from './wallet.controller';
import { WalletService } from './wallet.service';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    OutboxModule,
    ProfileModule,
    ServiceModule,
    MongooseModule.forFeature([
      { name: Wallet.name, schema: WalletSchema },
      { name: WalletTransaction.name, schema: WalletTransactionSchema },
      { name: WithdrawalRequest.name, schema: WithdrawalRequestSchema },
    ]),
  ],
  controllers: [WalletController, ProviderWalletController, AdminWalletController],
  providers: [WalletLedgerService, WalletService],
  exports: [WalletLedgerService, WalletService, MongooseModule],
})
export class WalletModule {}
