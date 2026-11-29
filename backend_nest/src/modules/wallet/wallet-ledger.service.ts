import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { MongoTransactionRunner } from '../../database/mongo-transaction.runner';
import { User, UserDocument } from '../auth/schemas/user.schema';
import { Booking } from '../booking/schemas/booking.schema';
import { OutboxService } from '../outbox/outbox.service';
import { ProviderProfile } from '../profile/schemas/provider-profile.schema';
import { Service, ServiceDocument } from '../service/schemas/service.schema';
import { serializeWallet, Wallet, WalletDocument } from './schemas/wallet.schema';
import {
  serializeWalletTransactionBase,
  WalletTransaction,
  WalletTransactionDocument,
  WalletTransactionType,
} from './schemas/wallet-transaction.schema';

const MAX_COLD_WALLET_RETRY = 3;

@Injectable()
export class WalletLedgerService {
  constructor(
    @InjectModel(Wallet.name) private readonly walletModel: Model<WalletDocument>,
    @InjectModel(WalletTransaction.name) private readonly txModel: Model<WalletTransactionDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(ProviderProfile.name)
    private readonly providerProfileModel: Model<ProviderProfile>,
    @InjectModel(Service.name) private readonly serviceModel: Model<ServiceDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly outboxService: OutboxService,
    private readonly transactionRunner: MongoTransactionRunner,
  ) {}

  /**
   * Run a MongoDB multi-document transaction with bounded retry if concurrent requests
   * race on creating the same cold `wallets` document (`E11000` on `user_id`).
   * Ensures zero partial wallet docs remain if a transaction aborts.
   */
  async runAtomicWalletTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < MAX_COLD_WALLET_RETRY; attempt++) {
      try {
        return await this.transactionRunner.runInTransaction(fn);
      } catch (err: any) {
        const isWalletDup = err?.code === 11000 && err?.keyPattern?.user_id !== undefined;
        if (isWalletDup && attempt + 1 < MAX_COLD_WALLET_RETRY) {
          lastError = err;
          const jitterMs = 10 + Math.floor(Math.random() * 25);
          await new Promise((resolve) => setTimeout(resolve, jitterMs));
          continue;
        }
        throw err;
      }
    }
    throw lastError;
  }

  /**
   * Fetch existing wallet or create a zero-balance wallet inside the active session
   * (matching Laravel `Wallet::firstOrCreate(['user_id' => ...], ['balance' => 0, 'locked_balance' => 0, 'currency' => 'VND'])`).
   */
  async findOrCreateWalletInTransaction(
    session: ClientSession,
    userId: string,
  ): Promise<WalletDocument> {
    const existing = await this.walletModel.findOne({ user_id: userId }).session(session);
    if (existing) {
      return existing;
    }

    return new this.walletModel({
      id: uuidv4(),
      user_id: userId,
      balance: 0,
      escrow_balance: 0,
      locked_balance: 0,
      currency: 'VND',
    }).save({ session });
  }

  /**
   * Select the primary Admin account matching Laravel `User::where('role', 'admin')->first()`
   * without excluding any admin user (`P4-Q6`).
   */
  async findPrimaryAdminUser(session?: ClientSession): Promise<User | null> {
    return this.userModel
      .findOne({ role: 'admin' })
      .sort({ created_at: 1, id: 1 })
      .session(session ?? null)
      .lean();
  }

  /**
   * Atomically debit a user's `balance` in a transaction and record a negative `booking_payment`
   * ledger entry + `WalletUpdated` Outbox event (matching Laravel `processWalletPayment` & `processRemainingWalletPayment`).
   */
  async debitBookingPaymentInTransaction(
    session: ClientSession,
    userId: string,
    amount: number,
    booking: Partial<Booking>,
    note: string,
    insufficientMessage: string,
    outboxIdempotencyKey: string,
  ): Promise<WalletDocument> {
    const wallet = await this.walletModel.findOneAndUpdate(
      { user_id: userId, balance: { $gte: amount } },
      { $inc: { balance: -amount } },
      { session, returnDocument: 'after' },
    );

    if (!wallet) {
      throw new BadRequestException({
        success: false,
        message: insufficientMessage,
      });
    }

    const balanceAfter = Number(wallet.balance ?? 0);
    const balanceBefore = balanceAfter + amount;

    await this.recordTransactionInTransaction(session, {
      walletId: wallet.id,
      bookingId: booking.id ?? null,
      type: 'booking_payment',
      amount: -amount,
      balanceBefore,
      balanceAfter,
      note,
    });

    await this.enqueueWalletUpdatedOutbox(session, userId, wallet, outboxIdempotencyKey);
    return wallet;
  }

  /**
   * Credit escrow balance to BOTH Provider wallet and Admin wallet inside a transaction
   * (matching Laravel `PaymentController::addToEscrow`, `P4-Q2`).
   */
  async addToEscrowInTransaction(
    session: ClientSession,
    providerProfileId: string,
    amount: number,
    booking: Partial<Booking>,
    outboxKeyPrefix: string,
  ): Promise<void> {
    const providerProfile = await this.providerProfileModel
      .findOne({ id: providerProfileId })
      .session(session)
      .lean();
    if (!providerProfile) return;

    await this.creditEscrowSingleWallet(
      session,
      providerProfile.user_id,
      amount,
      booking,
      `${outboxKeyPrefix}:provider:${providerProfile.user_id}`,
    );

    const adminUser = await this.findPrimaryAdminUser(session);
    if (adminUser) {
      await this.creditEscrowSingleWallet(
        session,
        adminUser.id,
        amount,
        booking,
        `${outboxKeyPrefix}:admin:${adminUser.id}`,
      );
    }
  }

  /**
   * Execute revenue clearing on `confirmed -> ongoing` transition inside transaction
   * (matching Laravel `Provider/BookingController::performRevenueClearing`, `P4-Q2`, `P4-Q4`, `P4-Q6`).
   */
  async performRevenueClearingInTransaction(
    session: ClientSession,
    booking: Partial<Booking>,
    provider: Partial<ProviderProfile>,
    outboxKeyPrefix: string,
  ): Promise<void> {
    const totalAmount = Number(booking.total_amount ?? 0);
    const platformFee = Math.round(totalAmount * 5) / 100;
    const providerRevenue = totalAmount - platformFee;

    const isCashRemaining =
      booking.payment_type === 'deposit_30' && booking.remaining_payment_method === 'cash';

    const depositAmount = Number(booking.deposit_amount ?? 0);
    const escrowToRelease = isCashRemaining ? depositAmount : totalAmount;
    const providerFromEscrow = isCashRemaining ? depositAmount - platformFee : providerRevenue;

    const formattedFee = new Intl.NumberFormat('en-US').format(platformFee);

    if (provider.user_id) {
      await this.releaseEscrowToBalance(
        session,
        provider.user_id,
        escrowToRelease,
        providerFromEscrow,
        booking,
        'revenue_allocation',
        `Doanh thu 95% từ booking #${booking.booking_code} (Phí sàn 5%: ${formattedFee}đ)`,
        `${outboxKeyPrefix}:provider:${provider.user_id}`,
      );
    }

    const adminUser = await this.findPrimaryAdminUser(session);
    if (adminUser) {
      await this.releaseEscrowToBalance(
        session,
        adminUser.id,
        escrowToRelease,
        platformFee,
        booking,
        'platform_fee',
        `Phí sàn 5% từ booking #${booking.booking_code}`,
        `${outboxKeyPrefix}:admin:${adminUser.id}`,
      );
    }
  }

  /**
   * Enqueue a Soketi `WalletUpdated` event matching `App\Events\WalletUpdated` verbatim.
   */
  async enqueueWalletUpdatedOutbox(
    session: ClientSession,
    userId: string,
    wallet: Partial<Wallet>,
    idempotencyKey: string,
  ): Promise<void> {
    const serialized = serializeWallet(wallet);
    await this.outboxService.enqueue(session, {
      idempotency_key: idempotencyKey,
      aggregate_type: 'wallet',
      aggregate_id: String(wallet.id ?? userId),
      dispatch_type: 'soketi',
      channel: [`private-User.${userId}`],
      event_name: 'WalletUpdated',
      payload: {
        wallet: {
          balance: serialized.balance,
          escrow_balance: serialized.escrow_balance,
          locked_balance: serialized.locked_balance,
          currency: serialized.currency,
        },
        message: 'Số dư ví đã được cập nhật.',
      },
    });
  }

  /**
   * Record an entry in `wallet_transactions` inside the active MongoDB session.
   */
  async recordTransactionInTransaction(
    session: ClientSession,
    input: {
      walletId: string;
      bookingId: string | null;
      type: WalletTransactionType;
      amount: number;
      balanceBefore: number;
      balanceAfter: number;
      note: string | null;
    },
  ): Promise<WalletTransactionDocument> {
    return new this.txModel({
      id: uuidv4(),
      wallet_id: input.walletId,
      booking_id: input.bookingId,
      type: input.type,
      amount: input.amount,
      balance_before: input.balanceBefore,
      balance_after: input.balanceAfter,
      note: input.note,
      momo_trans_id: null,
      momo_result_code: null,
      created_at: new Date(),
    }).save({ session });
  }

  /**
   * Hydrate `booking.service` on wallet transactions matching Laravel `with('booking.service')`.
   */
  async hydrateWalletTransactions(
    transactions: Array<Partial<WalletTransaction>>,
  ): Promise<Array<Record<string, any>>> {
    if (transactions.length === 0) return [];

    const bookingIds = Array.from(
      new Set(transactions.map((t) => t.booking_id).filter((id): id is string => Boolean(id))),
    );

    const bookings =
      bookingIds.length > 0
        ? await this.connection
            .collection('bookings')
            .find({ id: { $in: bookingIds } })
            .toArray()
        : [];
    const bookingMap = new Map(bookings.map((b) => [String(b.id), b]));

    const serviceIds = Array.from(
      new Set(bookings.map((b) => b.service_id).filter((id): id is string => Boolean(id))),
    );
    const services =
      serviceIds.length > 0
        ? await this.serviceModel.find({ id: { $in: serviceIds } }).lean()
        : [];
    const serviceMap = new Map(services.map((s) => [s.id, s]));

    return transactions.map((tx) => {
      const base = serializeWalletTransactionBase(tx);
      const bk = tx.booking_id ? bookingMap.get(tx.booking_id) : null;
      const svc = bk?.service_id ? serviceMap.get(String(bk.service_id)) : null;

      base.booking = bk
        ? {
            id: bk.id,
            booking_code: bk.booking_code,
            service_id: bk.service_id,
            service: svc
              ? {
                  id: svc.id,
                  name: svc.name,
                  slug: svc.slug,
                  type: svc.type,
                }
              : null,
          }
        : null;

      return base;
    });
  }

  // ==================== PRIVATE SHARED HELPERS ====================

  private async creditEscrowSingleWallet(
    session: ClientSession,
    userId: string,
    amount: number,
    booking: Partial<Booking>,
    outboxKey: string,
  ): Promise<void> {
    const wallet = await this.findOrCreateWalletInTransaction(session, userId);
    const updatedWallet = await this.walletModel.findOneAndUpdate(
      { id: wallet.id },
      { $inc: { escrow_balance: amount } },
      { session, returnDocument: 'after' },
    );
    const currentWallet = updatedWallet ?? wallet;
    const walletBalance = Number(currentWallet.balance ?? 0);

    await this.recordTransactionInTransaction(session, {
      walletId: currentWallet.id,
      bookingId: booking.id ?? null,
      type: 'deposit',
      amount,
      balanceBefore: walletBalance,
      balanceAfter: walletBalance,
      note: `Tiền giữ trung gian từ booking #${booking.booking_code}`,
    });

    await this.enqueueWalletUpdatedOutbox(session, userId, currentWallet, outboxKey);
  }

  private async releaseEscrowToBalance(
    session: ClientSession,
    userId: string,
    escrowToRelease: number,
    balanceDelta: number,
    booking: Partial<Booking>,
    txType: 'revenue_allocation' | 'platform_fee',
    note: string,
    outboxKey: string,
  ): Promise<void> {
    const wallet = await this.findOrCreateWalletInTransaction(session, userId);
    const nextEscrow = Math.max(0, Number(wallet.escrow_balance ?? 0) - escrowToRelease);

    const updatedWallet = await this.walletModel.findOneAndUpdate(
      { id: wallet.id },
      {
        $set: { escrow_balance: nextEscrow },
        $inc: { balance: balanceDelta },
      },
      { session, returnDocument: 'after' },
    );
    const currentWallet = updatedWallet ?? wallet;
    const balanceAfter = Number(currentWallet.balance ?? 0);
    const balanceBefore = balanceAfter - balanceDelta;

    await this.recordTransactionInTransaction(session, {
      walletId: currentWallet.id,
      bookingId: booking.id ?? null,
      type: txType,
      amount: balanceDelta,
      balanceBefore,
      balanceAfter,
      note,
    });

    await this.enqueueWalletUpdatedOutbox(session, userId, currentWallet, outboxKey);
  }
}
