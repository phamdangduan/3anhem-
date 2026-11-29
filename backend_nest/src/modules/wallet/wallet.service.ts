import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { serializeUser, User, UserDocument } from '../auth/schemas/user.schema';
import { ProviderProfile } from '../profile/schemas/provider-profile.schema';
import {
  AdminWithdrawalQueryDto,
  ApproveWithdrawalDto,
  CreateWithdrawalRequestDto,
  RejectWithdrawalDto,
} from './dto/wallet.dto';
import { serializeWallet, Wallet, WalletDocument } from './schemas/wallet.schema';
import { WalletTransaction, WalletTransactionDocument } from './schemas/wallet-transaction.schema';
import {
  serializeWithdrawalRequestBase,
  WithdrawalRequest,
  WithdrawalRequestDocument,
} from './schemas/withdrawal-request.schema';
import { WalletLedgerService } from './wallet-ledger.service';

@Injectable()
export class WalletService {
  constructor(
    @InjectModel(Wallet.name) private readonly walletModel: Model<WalletDocument>,
    @InjectModel(WalletTransaction.name) private readonly txModel: Model<WalletTransactionDocument>,
    @InjectModel(WithdrawalRequest.name)
    private readonly withdrawalModel: Model<WithdrawalRequestDocument>,
    @InjectModel(ProviderProfile.name)
    private readonly providerProfileModel: Model<ProviderProfile>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly walletLedgerService: WalletLedgerService,
  ) {}

  /**
   * Read-only wallet balance lookup (`GET /api/wallet/balance`).
   */
  async getWalletBalance(userId: string): Promise<Record<string, any>> {
    const wallet = await this.walletModel.findOne({ user_id: userId }).lean();
    return {
      success: true,
      data: {
        balance: Number(wallet?.balance ?? 0),
        escrow_balance: Number(wallet?.escrow_balance ?? 0),
        locked_balance: Number(wallet?.locked_balance ?? 0),
        currency: wallet?.currency ?? 'VND',
      },
    };
  }

  /**
   * Provider wallet summary (`GET /api/provider/wallet`).
   * Preserves Laravel's `type = 'booking_payment'` `total_earned` filter (`P4-Q2`).
   */
  async getProviderWallet(userId: string): Promise<Record<string, any>> {
    const provider = await this.providerProfileModel.findOne({ user_id: userId }).lean();
    if (!provider) {
      throw new NotFoundException({
        success: false,
        message: 'Không tìm thấy hồ sơ nhà cung cấp.',
      });
    }

    const wallet = await this.findOrCreateWalletNonTx(userId);
    const rawTxs = await this.txModel
      .find({ wallet_id: wallet.id })
      .sort({ created_at: -1 })
      .limit(20)
      .lean();
    const transactions = await this.walletLedgerService.hydrateWalletTransactions(rawTxs);

    const earnedAgg = await this.txModel.aggregate([
      { $match: { wallet_id: wallet.id, type: 'booking_payment' } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);
    const totalEarned = Number(earnedAgg[0]?.total ?? 0);

    return {
      success: true,
      data: {
        wallet: serializeWallet(wallet),
        transactions,
        total_earned: totalEarned,
      },
    };
  }

  /**
   * Provider monthly report (`GET /api/provider/wallet/report`).
   * Preserves Laravel's `type = 'booking_payment'` query and 6-month DESC limit (`P4-Q2`).
   */
  async getProviderWalletReport(userId: string): Promise<Record<string, any>> {
    const wallet = await this.walletModel.findOne({ user_id: userId }).lean();
    if (!wallet) {
      return { success: true, data: [] };
    }

    const report = await this.txModel.aggregate([
      { $match: { wallet_id: wallet.id, type: 'booking_payment' } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$created_at', timezone: 'UTC' } },
          total: { $sum: '$amount' },
        },
      },
      { $sort: { _id: -1 } },
      { $limit: 6 },
      { $project: { _id: 0, month: '$_id', total: 1 } },
    ]);

    return {
      success: true,
      data: report.map((r) => ({ month: String(r.month), total: Number(r.total ?? 0) })),
    };
  }

  /**
   * List withdrawal requests for current user (`GET /api/provider/withdrawal-requests`).
   */
  async getWithdrawalRequestsForUser(userId: string): Promise<Record<string, any>> {
    const [rawRequests, wallet] = await Promise.all([
      this.withdrawalModel.find({ user_id: userId }).sort({ created_at: -1 }).lean(),
      this.walletModel.findOne({ user_id: userId }).lean(),
    ]);

    return {
      success: true,
      data: {
        wallet: {
          balance: Number(wallet?.balance ?? 0),
          escrow_balance: Number(wallet?.escrow_balance ?? 0),
        },
        requests: rawRequests.map(serializeWithdrawalRequestBase),
      },
    };
  }

  /**
   * Create a pending withdrawal request WITHOUT locking or deducting `wallets.balance` (`P4-Q3`).
   */
  async createWithdrawalRequest(
    userId: string,
    dto: CreateWithdrawalRequestDto,
  ): Promise<Record<string, any>> {
    await this.walletLedgerService.runAtomicWalletTransaction(async (session) => {
      const wallet = await this.walletModel.findOne({ user_id: userId }).session(session).lean();
      const pendingAgg = await this.withdrawalModel
        .aggregate([
          { $match: { user_id: userId, status: 'pending' } },
          { $group: { _id: null, total: { $sum: '$amount' } } },
        ])
        .session(session);
      const pendingWithdrawalAmount = Number(pendingAgg[0]?.total ?? 0);
      const availableBalance = Number(wallet?.balance ?? 0) - pendingWithdrawalAmount;

      if (!wallet || availableBalance < dto.amount) {
        const formattedPending = new Intl.NumberFormat('en-US').format(pendingWithdrawalAmount);
        throw new BadRequestException({
          success: false,
          message: `Số dư khả dụng không đủ (bạn đang có ${formattedPending}đ chờ duyệt).`,
        });
      }

      await new this.withdrawalModel({
        id: uuidv4(),
        user_id: userId,
        amount: dto.amount,
        bank_name: dto.bank_name,
        bank_account_number: dto.bank_account_number,
        bank_account_name: dto.bank_account_name,
        status: 'pending',
        admin_note: null,
      }).save({ session });
    });

    return {
      success: true,
      message: 'Yêu cầu rút tiền đã được gửi! Admin sẽ xử lý trong vòng 1-3 ngày làm việc.',
    };
  }

  /**
   * Admin wallet overview (`GET /api/admin/wallet`, `P4-Q2`, `P4-Q6`).
   */
  async getAdminWallet(): Promise<Record<string, any>> {
    const primaryAdmin = await this.walletLedgerService.findPrimaryAdminUser();
    const adminWallet = primaryAdmin
      ? await this.walletModel.findOne({ user_id: primaryAdmin.id }).lean()
      : null;

    const totalEscrow = Number(adminWallet?.escrow_balance ?? 0);
    const adminBalance = Number(adminWallet?.balance ?? 0);

    const [pendingAgg, rawTxs] = await Promise.all([
      this.withdrawalModel.aggregate([
        { $match: { status: 'pending' } },
        { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } },
      ]),
      adminWallet
        ? this.txModel
            .find({ wallet_id: adminWallet.id })
            .sort({ created_at: -1 })
            .limit(30)
            .lean()
        : Promise.resolve([]),
    ]);

    const transactions = await this.walletLedgerService.hydrateWalletTransactions(rawTxs);

    return {
      success: true,
      data: {
        wallet: {
          balance: adminBalance,
          escrow_balance: totalEscrow,
        },
        pending_withdrawals_count: Number(pendingAgg[0]?.count ?? 0),
        pending_withdrawals_amount: Number(pendingAgg[0]?.amount ?? 0),
        transactions,
      },
    };
  }

  /**
   * Admin paginated withdrawal requests (`GET /api/admin/withdrawal-requests`).
   */
  async getAdminWithdrawalRequests(query: AdminWithdrawalQueryDto): Promise<Record<string, any>> {
    const status = query.status ?? 'all';
    const filter: Record<string, any> = status !== 'all' ? { status } : {};

    const perPage = 20;
    const rawPage = Number(query.page ?? 1);
    const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

    const [total, rawRequests] = await Promise.all([
      this.withdrawalModel.countDocuments(filter),
      this.withdrawalModel
        .find(filter)
        .sort({ created_at: -1 })
        .skip((page - 1) * perPage)
        .limit(perPage)
        .lean(),
    ]);

    const userIds = Array.from(new Set(rawRequests.map((r) => r.user_id).filter(Boolean)));
    const users =
      userIds.length > 0 ? await this.userModel.find({ id: { $in: userIds } }).lean() : [];
    const userMap = new Map(users.map((u) => [u.id, serializeUser(u)]));

    const items = rawRequests.map((reqDoc) => ({
      ...serializeWithdrawalRequestBase(reqDoc),
      user: userMap.get(reqDoc.user_id) ?? null,
    }));

    return {
      success: true,
      data: {
        current_page: page,
        data: items,
        per_page: perPage,
        total,
        last_page: Math.max(1, Math.ceil(total / perPage)),
      },
    };
  }

  /**
   * Admin approves a pending withdrawal request and deducts `wallets.balance` (`P4-Q3`).
   */
  async approveWithdrawal(id: string, dto: ApproveWithdrawalDto): Promise<Record<string, any>> {
    const adminNote = dto.admin_note ?? 'Đã chuyển khoản thành công.';
    const outboxKey = `wallet:withdrawal:approved:${id}`;

    await this.walletLedgerService.runAtomicWalletTransaction(async (session) => {
      const exists = await this.withdrawalModel.findOne({ id }).session(session).lean();
      if (!exists) {
        throw new NotFoundException({
          success: false,
          message: 'Không tìm thấy yêu cầu rút tiền.',
        });
      }

      const lockedReq = await this.withdrawalModel.findOneAndUpdate(
        { id, status: 'pending' },
        { $set: { status: 'approved', admin_note: adminNote } },
        { session, returnDocument: 'after' },
      );

      if (!lockedReq) {
        throw new BadRequestException({
          success: false,
          message: 'Yêu cầu này đã được xử lý rồi.',
        });
      }

      const amount = Number(lockedReq.amount ?? 0);
      const providerWallet = await this.walletModel
        .findOne({ user_id: lockedReq.user_id })
        .session(session);

      if (providerWallet && Number(providerWallet.balance ?? 0) >= amount) {
        const nextBalance = Math.max(0, Number(providerWallet.balance ?? 0) - amount);
        const updatedWallet = await this.walletModel.findOneAndUpdate(
          { id: providerWallet.id },
          { $set: { balance: nextBalance } },
          { session, returnDocument: 'after' },
        );
        const currentWallet = updatedWallet ?? providerWallet;
        const balanceAfter = Number(currentWallet.balance ?? 0);

        await this.walletLedgerService.recordTransactionInTransaction(session, {
          walletId: currentWallet.id,
          bookingId: null,
          type: 'withdrawal',
          amount: -amount,
          balanceBefore: balanceAfter + amount,
          balanceAfter,
          note: `Rút tiền về tài khoản ${lockedReq.bank_name} - ${lockedReq.bank_account_number}`,
        });

        await this.walletLedgerService.enqueueWalletUpdatedOutbox(
          session,
          lockedReq.user_id,
          currentWallet,
          outboxKey,
        );
      }
    });

    return {
      success: true,
      message: 'Đã duyệt yêu cầu rút tiền.',
    };
  }

  /**
   * Admin rejects a pending withdrawal request without modifying `wallets.balance` (`P4-Q3`).
   */
  async rejectWithdrawal(id: string, dto: RejectWithdrawalDto): Promise<Record<string, any>> {
    await this.walletLedgerService.runAtomicWalletTransaction(async (session) => {
      const exists = await this.withdrawalModel.findOne({ id }).session(session).lean();
      if (!exists) {
        throw new NotFoundException({
          success: false,
          message: 'Không tìm thấy yêu cầu rút tiền.',
        });
      }

      const lockedReq = await this.withdrawalModel.findOneAndUpdate(
        { id, status: 'pending' },
        { $set: { status: 'rejected', admin_note: dto.admin_note } },
        { session, returnDocument: 'after' },
      );

      if (!lockedReq) {
        throw new BadRequestException({
          success: false,
          message: 'Yêu cầu này đã được xử lý rồi.',
        });
      }
    });

    return {
      success: true,
      message: 'Đã từ chối yêu cầu rút tiền.',
    };
  }

  // ==================== PRIVATE HELPERS ====================

  private async findOrCreateWalletNonTx(userId: string): Promise<WalletDocument> {
    const existing = await this.walletModel.findOne({ user_id: userId });
    if (existing) return existing;

    try {
      return await new this.walletModel({
        id: uuidv4(),
        user_id: userId,
        balance: 0,
        escrow_balance: 0,
        locked_balance: 0,
        currency: 'VND',
      }).save();
    } catch (err: any) {
      if (err?.code === 11000) {
        const retryFind = await this.walletModel.findOne({ user_id: userId });
        if (retryFind) return retryFind;
      }
      throw err;
    }
  }
}
