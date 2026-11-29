import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import * as fs from 'fs';
import * as path from 'path';
import {
  ConfirmCashPaymentDto,
  InitiatePaymentDto,
} from '../../src/modules/payment/dto/payment.dto';
import { PaymentService } from '../../src/modules/payment/payment.service';
import {
  AdminWithdrawalQueryDto,
  ApproveWithdrawalDto,
  CreateWithdrawalRequestDto,
  RejectWithdrawalDto,
} from '../../src/modules/wallet/dto/wallet.dto';
import { WalletLedgerService } from '../../src/modules/wallet/wallet-ledger.service';

describe('Phase 4 Unit Tests: DTOs, SePay Parity, Clearing & Scope', () => {
  describe('Phase 4 DTO validation', () => {
    it('validates InitiatePaymentDto and ConfirmCashPaymentDto (empty body backward compatibility)', async () => {
      const validInit = plainToInstance(InitiatePaymentDto, {
        booking_id: '550e8400-e29b-41d4-a716-446655440000',
        payment_method: 'sepay',
        payment_type: '',
      });
      expect(await validate(validInit)).toHaveLength(0);
      expect(validInit.payment_type).toBeNull();

      const invalidInit = plainToInstance(InitiatePaymentDto, {
        booking_id: 'not-a-uuid',
        payment_method: 'momo',
      });
      const initErrs = await validate(invalidInit);
      expect(initErrs.some((e) => e.property === 'booking_id')).toBe(true);
      expect(initErrs.some((e) => e.property === 'payment_method')).toBe(true);

      const emptyCash = plainToInstance(ConfirmCashPaymentDto, {});
      expect(await validate(emptyCash)).toHaveLength(0);
    });

    it('validates CreateWithdrawalRequestDto, ApproveWithdrawalDto, RejectWithdrawalDto, AdminWithdrawalQueryDto', async () => {
      const tooSmall = plainToInstance(CreateWithdrawalRequestDto, {
        amount: 9999,
        bank_name: 'MB Bank',
        bank_account_number: '0123456789',
        bank_account_name: 'NGUYEN VAN A',
      });
      expect((await validate(tooSmall)).some((e) => e.property === 'amount')).toBe(true);

      const validWithdraw = plainToInstance(CreateWithdrawalRequestDto, {
        amount: '10000',
        bank_name: '  MB Bank  ',
        bank_account_number: '  0123456789  ',
        bank_account_name: '  NGUYEN VAN A  ',
      });
      expect(await validate(validWithdraw)).toHaveLength(0);
      expect(validWithdraw.bank_name).toBe('MB Bank');

      const emptyReject = plainToInstance(RejectWithdrawalDto, { admin_note: '   ' });
      expect((await validate(emptyReject)).some((e) => e.property === 'admin_note')).toBe(true);

      const emptyApprove = plainToInstance(ApproveWithdrawalDto, { admin_note: '' });
      expect(await validate(emptyApprove)).toHaveLength(0);
      expect(emptyApprove.admin_note).toBeNull();

      const validQuery = plainToInstance(AdminWithdrawalQueryDto, { status: 'pending', page: '2' });
      expect(await validate(validQuery)).toHaveLength(0);
    });
  });

  describe('SePay QR Builder & Revenue Clearing Formulas (Laravel Parity)', () => {
    const config = new ConfigService({
      SEPAY_ACCOUNT_NUMBER: '0777862705',
      SEPAY_BANK_CODE: 'MB',
      SEPAY_ACCOUNT_NAME: 'PHAM DANG DUAN',
      SEPAY_WEBHOOK_TOKEN: '',
    });

    it('generates exact Laravel SePay QR URL, prefixes (THANHTOAN/TOCCOC/TOCNON) and 15m/30m expiry', async () => {
      const bookingUpdateOne = jest.fn().mockReturnValue({ session: jest.fn().mockResolvedValue({}) });
      const mockBookingModel: any = {
        findOne: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue({
            id: 'bk-1',
            booking_code: 'BK-ABC123-261128',
            user_id: 'u-1',
            provider_id: 'p-1',
            total_amount: 1000000,
            payment_status: 'pending',
            deposit_paid_at: null,
            remaining_paid_at: null,
          }),
        }),
        updateOne: bookingUpdateOne,
      };
      const mockWalletLedger: any = {
        runAtomicWalletTransaction: jest.fn(async (fn) => fn({})),
      };

      const svc = new PaymentService(
        mockBookingModel,
        {} as any,
        {} as any,
        { assertNotQuarantined: jest.fn() } as any,
        mockWalletLedger,
        {} as any,
        config,
      );

      const fullRes = await svc.initiatePayment('u-1', {
        booking_id: 'bk-1',
        payment_method: 'sepay',
        payment_type: 'full_100',
      });
      expect(fullRes.data.payment_type).toBe('full_100');
      expect(fullRes.data.amount).toBe(1000000);
      expect(fullRes.data.total_amount).toBe(1000000);
      expect(fullRes.data.transfer_content).toBe('THANHTOAN BK-ABC123-261128');
      expect(fullRes.data.qr_url).toBe(
        'https://qr.sepay.vn/img?acc=0777862705&bank=MB&amount=1000000&des=THANHTOAN+BK-ABC123-261128&template=compact2&download=false',
      );
      expect(fullRes.data.fallback_qr_url).toBe('/images/user_qr.png');
      const fullTtlMs = new Date(fullRes.data.expires_at).getTime() - Date.now();
      expect(fullTtlMs).toBeGreaterThan(14 * 60 * 1000);
      expect(fullTtlMs).toBeLessThanOrEqual(15 * 60 * 1000 + 2000);

      const depRes = await svc.initiatePayment('u-1', {
        booking_id: 'bk-1',
        payment_method: 'sepay',
        payment_type: 'deposit_30',
      });
      expect(depRes.data.payment_type).toBe('deposit_30');
      expect(depRes.data.amount).toBe(300000);
      expect(depRes.data.total_amount).toBe(1000000);
      expect(depRes.data.transfer_content).toBe('TOCCOC BK-ABC123-261128');

      mockBookingModel.findOne.mockReturnValueOnce({
        lean: jest.fn().mockResolvedValue({
          id: 'bk-1',
          booking_code: 'BK-ABC123-261128',
          user_id: 'u-1',
          provider_id: 'p-1',
          total_amount: 1000000,
          deposit_amount: 300000,
          remaining_amount: 700000,
          payment_status: 'paid',
          deposit_paid_at: new Date(),
          remaining_paid_at: null,
        }),
      });
      const remRes = await svc.initiatePayment('u-1', {
        booking_id: 'bk-1',
        payment_method: 'sepay',
      });
      expect(remRes.data.payment_type).toBe('remaining_70');
      expect(remRes.data.amount).toBe(700000);
      expect(remRes.data.transfer_content).toBe('TOCNON BK-ABC123-261128');
      const remTtlMs = new Date(remRes.data.expires_at).getTime() - Date.now();
      expect(remTtlMs).toBeGreaterThan(29 * 60 * 1000);
    });

    it('performRevenueClearingInTransaction mirrors Laravel 95%/5% (full) and 25%/5% (deposit_30 + cash) math & 2x escrow release', async () => {
      const provWallet = { id: 'w-prov', user_id: 'u-prov', balance: 0, escrow_balance: 2000000, locked_balance: 0, currency: 'VND' };
      const adminWallet = { id: 'w-admin', user_id: 'u-admin', balance: 0, escrow_balance: 2000000, locked_balance: 0, currency: 'VND' };
      const wallets = new Map<string, any>([
        ['u-prov', provWallet],
        ['u-admin', adminWallet],
      ]);
      const txs: any[] = [];
      const outboxes: any[] = [];

      const walletModel: any = {
        findOne: jest.fn(({ user_id }) => ({ session: () => wallets.get(user_id) })),
        findOneAndUpdate: jest.fn(({ id }, update) => {
          const target = id === 'w-prov' ? provWallet : adminWallet;
          if (update.$set?.escrow_balance !== undefined) target.escrow_balance = update.$set.escrow_balance;
          if (update.$inc?.balance !== undefined) target.balance += update.$inc.balance;
          return target;
        }),
      };
      const txModel: any = function (doc: any) {
        return { save: jest.fn(async () => { txs.push(doc); return doc; }) };
      };
      const userModel: any = {
        findOne: jest.fn(() => ({
          sort: () => ({ session: () => ({ lean: async () => ({ id: 'u-admin', role: 'admin' }) }) }),
        })),
      };
      const ledger = new WalletLedgerService(
        walletModel,
        txModel,
        userModel,
        {} as any,
        {} as any,
        {} as any,
        { enqueue: jest.fn(async (_s, ev) => { outboxes.push(ev); }) } as any,
        {} as any,
      );

      await ledger.performRevenueClearingInTransaction(
        {} as any,
        { id: 'bk-full', booking_code: 'BK-FULL-1', total_amount: 2000000, payment_type: 'full_100' },
        { user_id: 'u-prov' },
        'clr-1',
      );
      expect(provWallet.escrow_balance).toBe(0);
      expect(adminWallet.escrow_balance).toBe(0);
      expect(provWallet.balance).toBe(1900000);
      expect(adminWallet.balance).toBe(100000);
      expect(txs.map((t) => [t.type, t.amount])).toEqual([
        ['revenue_allocation', 1900000],
        ['platform_fee', 100000],
      ]);
      expect(outboxes).toHaveLength(2);

      // Cash clearing case: 1,000,000 total, 300k deposit in escrow, cash remaining -> release 300k, prov +250k, admin +50k
      provWallet.balance = 0;
      provWallet.escrow_balance = 300000;
      adminWallet.balance = 0;
      adminWallet.escrow_balance = 300000;
      txs.length = 0;

      await ledger.performRevenueClearingInTransaction(
        {} as any,
        {
          id: 'bk-cash',
          booking_code: 'BK-CASH-1',
          total_amount: 1000000,
          deposit_amount: 300000,
          payment_type: 'deposit_30',
          remaining_payment_method: 'cash',
        },
        { user_id: 'u-prov' },
        'clr-2',
      );
      expect(provWallet.escrow_balance).toBe(0);
      expect(adminWallet.escrow_balance).toBe(0);
      expect(provWallet.balance).toBe(250000);
      expect(adminWallet.balance).toBe(50000);

      // Deposit_30 with remaining_payment_method = null (P4-Q4: isCashRemaining = false -> releases totalAmount, clamps escrow to 0, 95%/5%)
      provWallet.balance = 0;
      provWallet.escrow_balance = 600000;
      adminWallet.balance = 0;
      adminWallet.escrow_balance = 600000;
      txs.length = 0;
      outboxes.length = 0;

      await ledger.performRevenueClearingInTransaction(
        {} as any,
        {
          id: 'bk-dep-null',
          booking_code: 'BK-DEP-NULL-1',
          total_amount: 2000000,
          deposit_amount: 600000,
          payment_type: 'deposit_30',
          remaining_payment_method: null,
        },
        { user_id: 'u-prov' },
        'clr-3',
      );
      expect(provWallet.escrow_balance).toBe(0);
      expect(adminWallet.escrow_balance).toBe(0);
      expect(provWallet.balance).toBe(1900000);
      expect(adminWallet.balance).toBe(100000);
      expect(txs.map((t) => [t.type, t.amount])).toEqual([
        ['revenue_allocation', 1900000],
        ['platform_fee', 100000],
      ]);
      expect(outboxes).toHaveLength(2);
    });
  });

  describe('Phase 4 Strict Scope & Non-External-IO Guard', () => {
    it('contains zero Phase 5-8 Social/Review/Chat imports, zero forwardRef(), and zero HTTP/axios/fetch calls to SePay', () => {
      const scanDirs = [
        path.resolve(__dirname, '../../src/modules/wallet'),
        path.resolve(__dirname, '../../src/modules/payment'),
      ];

      for (const dir of scanDirs) {
        const entries = fs.readdirSync(dir, { recursive: true }) as string[];
        for (const rel of entries) {
          if (!rel.endsWith('.ts')) continue;
          const content = fs.readFileSync(path.join(dir, rel), 'utf8');
          expect(content).not.toMatch(/SocialModule|ReviewModule|ChatModule|forwardRef\s*\(/);
          expect(content).not.toMatch(/\b(axios|fetch\(|http\.request|https\.request)\b/);
        }
      }
    });
  });
});
