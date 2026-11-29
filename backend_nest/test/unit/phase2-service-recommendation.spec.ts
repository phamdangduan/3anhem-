import { BadRequestException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import * as fs from 'fs';
import { Long } from 'mongodb';
import * as path from 'path';
import { InternalTokenGuard } from '../../src/modules/auth/guards/internal-token.guard';
import { CounterService } from '../../src/modules/counter/counter.service';
import { RecommendationService } from '../../src/modules/recommendation/recommendation.service';
import {
  CreateRoomTypeDto,
  UpdateRoomTypeDto,
} from '../../src/modules/service/dto/schedule-room-availability.dto';
import {
  ProviderCreateServiceDto,
  ServiceSearchDto,
  UpdateServiceStatusDto,
} from '../../src/modules/service/dto/service.dto';
import {
  extractServiceAppends,
  serializeServiceMedia,
} from '../../src/modules/service/schemas/service.schema';

describe('Phase 2 Unit Tests: Service DTOs, Appends, Int64 Precision & Scope', () => {
  describe('ServiceSearchDto & ProviderCreateServiceDto validation', () => {
    it('Gate A3(i): rejects non-integer location_id (broken legacy UUID) and accepts integer IDs', async () => {
      const invalidDto = plainToInstance(ServiceSearchDto, {
        location_id: '550e8400-e29b-41d4-a716-446655440000',
      });
      const invalidErrors = await validate(invalidDto);
      expect(invalidErrors.some((e) => e.property === 'location_id')).toBe(true);

      const validDto = plainToInstance(ServiceSearchDto, {
        location_id: '1',
        category_id: '2',
        keyword: '  Đà Lạt  ',
        price_min: '100000',
        price_max: '2000000',
      });
      const validErrors = await validate(validDto);
      expect(validErrors).toHaveLength(0);
      expect(validDto.location_id).toBe(1);
      expect(validDto.category_id).toBe(2);
      expect(validDto.price_min).toBe(100000);
    });

    it('transforms MyServices.jsx empty strings "" into null/undefined for numeric fields', async () => {
      const dto = plainToInstance(ProviderCreateServiceDto, {
        name: '  Khách sạn Sapa  ',
        type: 'hotel',
        base_price: '1200000',
        duration_days: '',
        duration_nights: '',
        max_guests: '',
        star_rating: '4',
        total_bedrooms: '',
        total_bathrooms: '',
        seats: '',
        inventory: '',
        latitude: '',
        longitude: '',
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.name).toBe('Khách sạn Sapa');
      expect(dto.base_price).toBe(1200000);
      expect(dto.star_rating).toBe(4);
      expect(dto.duration_days).toBeNull();
      expect(dto.seats).toBeNull();
      expect(dto.latitude).toBeNull();
    });

    it('accepts "deluxe" rank alongside "standard" on Create/UpdateRoomTypeDto (live PG parity)', async () => {
      const createDto = plainToInstance(CreateRoomTypeDto, {
        name: 'Phòng Deluxe Hướng Núi',
        rank: 'deluxe',
        base_price: '1800000',
        inventory: '5',
        capacity_adults: '2',
      });
      expect(await validate(createDto)).toHaveLength(0);

      const updateDto = plainToInstance(UpdateRoomTypeDto, {
        rank: 'deluxe',
        status: 'active',
      });
      expect(await validate(updateDto)).toHaveLength(0);
    });

    it('requires rejection_reason when admin status update is "rejected"', async () => {
      const missingReason = plainToInstance(UpdateServiceStatusDto, {
        status: 'rejected',
        rejection_reason: '   ',
      });
      const errors = await validate(missingReason);
      expect(errors.some((e) => e.property === 'rejection_reason')).toBe(true);

      const validApprove = plainToInstance(UpdateServiceStatusDto, { status: 'active' });
      expect(await validate(validApprove)).toHaveLength(0);
    });
  });

  describe('CTI extractServiceAppends & serializeServiceMedia', () => {
    it('extracts type-specific appends cleanly including homestay capacity from firstRoom', () => {
      expect(
        extractServiceAppends({
          type: 'tour',
          tour_detail: { duration_days: 3, duration_nights: 2, max_guests: 12 },
        }),
      ).toMatchObject({
        duration_days: 3,
        duration_nights: 2,
        max_guests: 12,
        star_rating: null,
        inventory: null,
      });

      expect(
        extractServiceAppends(
          {
            type: 'homestay',
            homestay_detail: { checkin_time: '14:00', checkout_time: '12:00' },
          },
          [{ capacity_adults: 8 }],
        ),
      ).toMatchObject({
        max_guests: 8,
        checkin_time: '14:00',
        checkout_time: '12:00',
        duration_days: null,
      });

      expect(
        extractServiceAppends({
          type: 'vehicle',
          vehicle_detail: {
            vehicle_type: '7 chỗ',
            seats: 7,
            transmission: 'Số tự động',
            fuel_type: 'Xăng',
            inventory: 4,
          },
        }),
      ).toMatchObject({
        vehicle_type: '7 chỗ',
        seats: 7,
        transmission: 'Số tự động',
        fuel_type: 'Xăng',
        inventory: 4,
      });
    });

    it('resolves relative media paths against APP_URL', () => {
      const serialized = serializeServiceMedia(
        {
          id: 'm1',
          url: '/storage/services/a.jpg',
          is_cover: true,
          sort_order: 0,
          type: 'image',
          created_at: new Date(),
        },
        'https://api.example.com/',
      );
      expect(serialized.url).toBe('https://api.example.com/storage/services/a.jpg');
    });
  });

  describe('UserBehavior BSON Int64 / SafeInt serialization', () => {
    it('emits JS number when <= MAX_SAFE_INTEGER and lossless string when > MAX_SAFE_INTEGER', () => {
      const mockCounterService = new CounterService({} as any, {} as any);
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

      const recService = new RecommendationService(
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        mockCounterService,
        {} as any,
        new ConfigService({ APP_URL: 'http://localhost:8001' }),
      );

      const safeSerialized = recService.serializeBehavior({
        id: Long.fromNumber(42),
        tag_id: Long.fromNumber(99),
        user_id: 'u-1',
        action_type: 'view_service',
        score: 15,
        tags: [],
        is_pending: true,
      });
      expect(safeSerialized.id).toBe(42);
      expect(typeof safeSerialized.id).toBe('number');
      expect(safeSerialized.tag_id).toBe(99);

      const bigId = '9007199254740995'; // MAX_SAFE_INTEGER + 4
      const unsafeSerialized = recService.serializeBehavior({
        id: Long.fromString(bigId),
        tag_id: Long.fromString('9007199254740999'),
        user_id: 'u-1',
        action_type: 'view_service',
        score: 30,
        tags: [],
        is_pending: false,
      });
      expect(unsafeSerialized.id).toBe(bigId);
      expect(typeof unsafeSerialized.id).toBe('string');
      expect(unsafeSerialized.tag_id).toBe('9007199254740999');
      expect(warnSpy).toHaveBeenCalled();

      warnSpy.mockRestore();
    });

    it('rejects malformed or out-of-range Int64 tag_id strings/floats cleanly with BadRequestException', async () => {
      const mockCounterService = new CounterService({} as any, {} as any);
      expect(() => mockCounterService.toBsonLong('abc')).toThrow(/Invalid Int64/i);
      expect(() => mockCounterService.toBsonLong('9223372036854775808')).toThrow(/out of signed 64-bit/i);
      expect(() => mockCounterService.toBsonLong(12.5)).toThrow(/unsafe Number/i);

      const recService = new RecommendationService(
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        mockCounterService,
        {} as any,
        new ConfigService({ APP_URL: 'http://localhost:8001' }),
      );

      await expect(
        recService.upsertBehaviorInternal({ user_id: 'u-1', tag_id: 'not-a-bigint' }),
      ).rejects.toBeInstanceOf(BadRequestException);

      await expect(
        recService.upsertBehaviorInternal({
          user_id: 'u-1',
          tag_id: (Number.MAX_SAFE_INTEGER + 1) * 2,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('InternalTokenGuard in audit mode allows n8n calls and NEVER logs secrets', () => {
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const secretVal = 'super-secret-do-not-leak';
      const guard = new InternalTokenGuard(
        new ConfigService({
          INTERNAL_AUTH_MODE: 'audit',
          INTERNAL_API_SECRET: secretVal,
        }),
      );

      const badToken = 'caller-wrong-secret-token';
      const mockReq = {
        method: 'POST',
        originalUrl: '/api/internal/services/svc-1/moderate',
        ip: '10.0.0.5',
        headers: { 'x-internal-token': badToken, 'user-agent': 'n8n-worker/1.0' },
      };
      const ctx: any = { switchToHttp: () => ({ getRequest: () => mockReq }) };

      expect(guard.canActivate(ctx)).toBe(true);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      const logged = String(warnSpy.mock.calls[0][0]);
      expect(logged).toContain('[INTERNAL_AUTH_AUDIT]');
      expect(logged).toContain('"tokenStatus":"invalid"');
      expect(logged).not.toContain(secretVal);
      expect(logged).not.toContain(badToken);

      warnSpy.mockRestore();
    });
  });

  describe('Phase 2 Architecture & Section L Constraints', () => {
    it('contains zero BehaviorRedisController, activities module, or forwardRef usage in backend_nest/src', () => {
      const srcRoot = path.resolve(__dirname, '../../src');
      const files: string[] = [];

      const walk = (dir: string): void => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(full);
          else if (entry.name.endsWith('.ts')) files.push(full);
        }
      };
      walk(srcRoot);

      for (const file of files) {
        const content = fs.readFileSync(file, 'utf8');
        expect(content).not.toMatch(/\bimport\b[^;]*BehaviorRedisController|\bclass\s+BehaviorRedisController\b/);
        expect(content).not.toMatch(/forwardRef\s*\(/);
        expect(path.basename(file).toLowerCase()).not.toContain('activity');
      }
    });
  });
});
