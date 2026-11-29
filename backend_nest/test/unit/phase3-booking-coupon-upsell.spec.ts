import { Logger, UnprocessableEntityException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import * as fs from 'fs';
import { Long } from 'mongodb';
import * as path from 'path';
import { LEGACY_ANOMALOUS_RECORD, APPROVED_QUARANTINE_CODES } from '../../src/modules/booking/quarantine.constants';
import { CreateBookingDto } from '../../src/modules/booking/dto/booking.dto';
import { BookingService } from '../../src/modules/booking/booking.service';
import { CounterService } from '../../src/modules/counter/counter.service';
import { ApplyCouponDto, CreateCouponDto } from '../../src/modules/coupon/dto/coupon.dto';
import { UpsertUpsellDto } from '../../src/modules/upsell/dto/upsell.dto';
import { serializeServiceUpsellBase } from '../../src/modules/upsell/schemas/service-upsell.schema';

describe('Phase 3 Unit Tests: Booking, Coupon, Upsell DTOs, Arithmetic, SafeInt & Quarantine', () => {
  describe('DTO Validation Parity', () => {
    it('CreateBookingDto transforms React Checkout.jsx empty strings and validates ISO dates', async () => {
      const dto = plainToInstance(CreateBookingDto, {
        service_id: '550e8400-e29b-41d4-a716-446655440000',
        check_in_date: '2026-12-20',
        check_out_date: '',
        num_adults: '2',
        num_children: '',
        quantity: '',
        num_rooms: '',
        contact_name: '  Nguyen Van A  ',
        contact_email: '  guest@example.com  ',
        contact_phone: '  0909123456 ',
        special_requests: '',
        coupon_code: '',
        payment_method: 'sepay',
        payment_type: 'deposit_30',
        room_type_id: '660e8400-e29b-41d4-a716-446655440001',
        affiliate_post_id: '',
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.check_out_date).toBeNull();
      expect(dto.num_adults).toBe(2);
      expect(dto.num_children).toBe(0);
      expect(dto.quantity).toBeUndefined();
      expect(dto.contact_name).toBe('Nguyen Van A');
      expect(dto.contact_email).toBe('guest@example.com');
      expect(dto.coupon_code).toBeNull();
      expect(dto.affiliate_post_id).toBeNull();
    });

    it('CreateBookingDto rejects invalid payment_type and non-ISO dates', async () => {
      const dto = plainToInstance(CreateBookingDto, {
        service_id: 'not-a-uuid',
        check_in_date: '20/12/2026',
        num_adults: 0,
        contact_name: '',
        contact_email: 'bad-email',
        contact_phone: '',
        payment_method: 'crypto',
        payment_type: 'installment_50',
      });

      const errors = await validate(dto);
      const props = errors.map((e) => e.property);
      expect(props).toEqual(
        expect.arrayContaining([
          'service_id',
          'check_in_date',
          'num_adults',
          'contact_name',
          'contact_email',
          'contact_phone',
          'payment_method',
          'payment_type',
        ]),
      );
    });

    it('CreateCouponDto and ApplyCouponDto normalize codes and enforce constraints', async () => {
      const createDto = plainToInstance(CreateCouponDto, {
        code: '  winter2026 ',
        type: 'percent',
        discount_value: '15',
        max_discount: '',
        min_order_amount: '',
        usage_limit: '100',
        per_user_limit: '',
        is_public: 'false',
        assigned_users: ['550e8400-e29b-41d4-a716-446655440000'],
      });
      const createErrors = await validate(createDto);
      expect(createErrors).toHaveLength(0);
      expect(createDto.code).toBe('WINTER2026');
      expect(createDto.is_public).toBe(false);
      expect(createDto.max_discount).toBeNull();
      expect(createDto.min_order_amount).toBeNull();

      const applyDto = plainToInstance(ApplyCouponDto, {
        code: ' hellovn ',
        order_amount: '2500000',
      });
      const applyErrors = await validate(applyDto);
      expect(applyErrors).toHaveLength(0);
      expect(applyDto.code).toBe('hellovn');
      expect(applyDto.order_amount).toBe(2500000);
    });

    it('UpsertUpsellDto handles UpsellManager.jsx empty strings and omits spoofable provider_id', async () => {
      const dto = plainToInstance(UpsertUpsellDto, {
        service_id: '550e8400-e29b-41d4-a716-446655440000',
        trigger_service_id: '550e8400-e29b-41d4-a716-446655440000',
        trigger_room_type_id: '660e8400-e29b-41d4-a716-446655440001',
        trigger_quantity: '2',
        target_service_id: '550e8400-e29b-41d4-a716-446655440000',
        target_room_type_id: '770e8400-e29b-41d4-a716-446655440002',
        perk_service_id: '',
        perk_discount_percent: '50',
        is_active: 'true',
        description: '',
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.perk_service_id).toBeNull();
      expect(dto.description).toBeNull();
      expect(dto.is_active).toBe(true);
      expect((dto as any).provider_id).toBeUndefined();
    });
  });

  describe('Integer VND Deposit/Remaining Conservation Arithmetic', () => {
    const config = new ConfigService({ APP_URL: 'http://localhost:8001' });
    const bookingSvc = new BookingService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      config,
    );

    it.each([0, 1, 333, 1_000_003, 999_999, 1_500_001, 50_000_000])(
      'preserves deposit + remaining === total as non-negative integers for total=%i (deposit_30)',
      (total) => {
        const res = bookingSvc.computeDepositAndRemaining(total, 'deposit_30');
        expect(res.paymentType).toBe('deposit_30');
        expect(Number.isInteger(res.depositAmount)).toBe(true);
        expect(Number.isInteger(res.remainingAmount)).toBe(true);
        expect(res.depositAmount).toBeGreaterThanOrEqual(0);
        expect(res.remainingAmount).toBeGreaterThanOrEqual(0);
        expect(res.depositAmount + res.remainingAmount).toBe(total);
        expect(res.depositAmount).toBe(Math.round((total * 30) / 100));
      },
    );

    it('sets remainingAmount = 0 and depositAmount = total for full_100', () => {
      const res = bookingSvc.computeDepositAndRemaining(2_750_000, 'full_100');
      expect(res).toEqual({
        paymentType: 'full_100',
        depositAmount: 2_750_000,
        remainingAmount: 0,
      });
    });
  });

  describe('ServiceUpsell Int64 / SafeInt Serialization & Quarantine Metadata', () => {
    it('serializes safe Long as number and >MAX_SAFE_INTEGER Long as exact string with warning', () => {
      const counterService = new CounterService({} as any, {} as any);
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

      try {
        const safeSerialized = serializeServiceUpsellBase(
          {
            id: Long.fromNumber(42),
            provider_id: 'p1',
            trigger_service_id: 's1',
            upsell_price_adjustment: 150000,
          },
          (v) => counterService.serializeBigIntId(v),
        );
        expect(safeSerialized.id).toBe(42);
        expect(typeof safeSerialized.id).toBe('number');

        const overflowId = Long.fromString('9007199254740993');
        const overflowSerialized = serializeServiceUpsellBase(
          {
            id: overflowId,
            provider_id: 'p1',
            trigger_service_id: 's1',
            upsell_price_adjustment: 0,
          },
          (v) => counterService.serializeBigIntId(v),
        );
        expect(overflowSerialized.id).toBe('9007199254740993');
        expect(typeof overflowSerialized.id).toBe('string');
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[BIGINT_PRECISION_GUARD]'));
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('matches locked MASTER_MIGRATION_PLAN_V3_3 quarantine error contract', () => {
      expect(LEGACY_ANOMALOUS_RECORD).toBe('LEGACY_ANOMALOUS_RECORD');
      expect(APPROVED_QUARANTINE_CODES).toContain('BK-PRBSKY-261031');

      const ex = new UnprocessableEntityException({
        success: false,
        code: LEGACY_ANOMALOUS_RECORD,
        message: 'Read-only quarantined booking',
      });
      expect(ex.getStatus()).toBe(422);
      expect((ex.getResponse() as Record<string, any>).code).toBe('LEGACY_ANOMALOUS_RECORD');
    });
  });

  describe('Phase 3/4 Strict Scope Guard', () => {
    it('maintains 1-way DAG (booking may use WalletModule for Clearing; 0 Phase 5-8 SocialModule imports and 0 forwardRef())', () => {
      const scanTargets: Array<{ dir: string; forbiddenPattern: RegExp }> = [
        {
          dir: path.resolve(__dirname, '../../src/modules/coupon'),
          forbiddenPattern: /WalletModule|PaymentModule|WithdrawalController|SocialModule/,
        },
        {
          dir: path.resolve(__dirname, '../../src/modules/booking'),
          forbiddenPattern: /PaymentModule|WithdrawalController|SocialModule/,
        },
        {
          dir: path.resolve(__dirname, '../../src/modules/upsell'),
          forbiddenPattern: /WalletModule|PaymentModule|WithdrawalController|SocialModule/,
        },
      ];

      for (const { dir, forbiddenPattern } of scanTargets) {
        const entries = fs.readdirSync(dir, { recursive: true }) as string[];
        for (const rel of entries) {
          if (!rel.endsWith('.ts')) continue;
          const content = fs.readFileSync(path.join(dir, rel), 'utf8');
          expect(content).not.toMatch(forbiddenPattern);
          expect(content).not.toMatch(/\bforwardRef\s*\(/);
        }
      }
    });
  });

  describe('Functional Parity Fixes (GAP-01, GAP-02, GAP-03)', () => {
    const config = new ConfigService({ APP_URL: 'http://localhost:8001' });

    it('GAP-02: calculateNights returns 1 when check_out_date === check_in_date, and createBooking allows equal dates while rejecting check_out_date < check_in_date', async () => {
      const bookingSvc = new BookingService(
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        config,
      );

      expect(bookingSvc.calculateNights('2099-05-10', '2099-05-10')).toBe(1);
      expect(bookingSvc.calculateNights('2099-05-10', null)).toBe(1);

      await expect(
        bookingSvc.createBooking('user-1', {
          service_id: 'svc-1',
          check_in_date: '2099-05-10',
          check_out_date: '2099-05-09',
          num_adults: 1,
          contact_name: 'Guest',
          contact_email: 'guest@stb.local',
          contact_phone: '0901234567',
          payment_method: 'sepay',
        } as any),
      ).rejects.toThrow('Ngày trả dịch vụ phải lớn hơn hoặc bằng ngày nhận dịch vụ.');

      // Equal dates must pass the date validation guard (reaching downstream DB lookup on mocked `{}`)
      await expect(
        bookingSvc.createBooking('user-1', {
          service_id: 'svc-1',
          check_in_date: '2099-05-10',
          check_out_date: '2099-05-10',
          num_adults: 1,
          contact_name: 'Guest',
          contact_email: 'guest@stb.local',
          contact_phone: '0901234567',
          payment_method: 'sepay',
        } as any),
      ).rejects.not.toThrow('Ngày trả dịch vụ');
    });

    it('GAP-01: enqueueBookingStatusOutbox maps service.price, service.image, and provider.avatar_url', async () => {
      const enqueueMock = jest.fn().mockResolvedValue(undefined);
      const mockDep = { enqueue: enqueueMock } as any;
      const bookingSvc = new BookingService(
        mockDep,
        mockDep,
        mockDep,
        mockDep,
        mockDep,
        mockDep,
        mockDep,
        mockDep,
        mockDep,
        mockDep,
        mockDep,
        mockDep,
        mockDep,
        mockDep,
        config,
      );

      await bookingSvc.enqueueBookingStatusOutbox(
        {} as any,
        { id: 'bk-1', user_id: 'tourist-1' },
        {
          id: 'bk-1',
          user_id: 'tourist-1',
          payment_type: 'full_100',
          user: { id: 'tourist-1', display_name: 'Alice', avatar_url: '/storage/avatars/u.jpg' },
          service: {
            id: 'svc-1',
            name: 'Beach Hotel',
            slug: 'beach-hotel',
            type: 'hotel',
            base_price: 1200000,
            media: [{ url: 'http://localhost:8001/storage/services/hotel.jpg' }],
          },
          provider: {
            id: 'prov-1',
            user_id: 'prov-user-1',
            business_name: 'Sunrise Co',
            user: { id: 'prov-user-1', display_name: 'Owner', avatar_url: '/storage/avatars/p.jpg' },
          },
        },
        'created',
        'Đơn hàng mới',
        'idem-1',
      );

      expect(enqueueMock).toHaveBeenCalledTimes(1);
      const eventInput = enqueueMock.mock.calls[0][1];
      expect(eventInput.event_name).toBe('BookingStatusUpdated');
      expect(eventInput.payload.booking.service.price).toBe(1200000);
      expect(eventInput.payload.booking.service.image).toBe('http://localhost:8001/storage/services/hotel.jpg');
      expect(eventInput.payload.booking.provider.avatar_url).toBe('http://localhost:8001/storage/avatars/p.jpg');
      expect(eventInput.payload.booking.user.avatar_url).toBe('http://localhost:8001/storage/avatars/u.jpg');
      expect(eventInput.payload.booking.payment_type).toBe('full_100');

      // Also verify empty media & missing avatar map cleanly to null
      await bookingSvc.enqueueBookingStatusOutbox(
        {} as any,
        { id: 'bk-2', user_id: 'tourist-1' },
        {
          id: 'bk-2',
          user_id: 'tourist-1',
          user: { id: 'tourist-1', display_name: 'Alice', avatar_url: null },
          service: {
            id: 'svc-2',
            name: 'Day Tour',
            slug: 'day-tour',
            type: 'tour',
            base_price: 500000,
            media: [],
          },
          provider: {
            id: 'prov-2',
            user_id: 'prov-user-2',
            business_name: 'Tour Co',
            user: null,
          },
        },
        'cancelled',
        'Đã hủy',
        'idem-2',
      );

      const secondInput = enqueueMock.mock.calls[1][1];
      expect(secondInput.payload.booking.service.price).toBe(500000);
      expect(secondInput.payload.booking.service.image).toBeNull();
      expect(secondInput.payload.booking.provider.avatar_url).toBeNull();
    });
  });
});
