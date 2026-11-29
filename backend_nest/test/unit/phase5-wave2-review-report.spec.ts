import { UnprocessableEntityException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import {
  parseResolveReportPayload,
} from '../../src/modules/report/dto/report.dto';
import {
  REPORT_STATUSES,
  REPORT_TYPES,
  serializeReport,
} from '../../src/modules/report/schemas/report.schema';
import {
  parseCreateBookingReviewPayload,
  parseCreateServiceFeedbackPayload,
  parseReplyReviewPayload,
} from '../../src/modules/review/dto/review.dto';
import { serializeReview } from '../../src/modules/review/schemas/review.schema';
import { ServiceService } from '../../src/modules/service/service.service';

function capture422Body(fn: () => unknown): Record<string, any> {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(UnprocessableEntityException);
    const ex = err as UnprocessableEntityException;
    expect(ex.getStatus()).toBe(422);
    return ex.getResponse() as Record<string, any>;
  }
  throw new Error('Expected UnprocessableEntityException (422) to be thrown');
}

describe('Phase 5 Wave 5.2 Review & Report Unit Tests', () => {
  describe('Laravel 422 Validation Error Contract', () => {
    it('validates POST /api/reviews payloads and rejects invalid fields with HTTP 422 errors map', () => {
      const valid = parseCreateBookingReviewPayload({
        booking_id: 'bk-123',
        rating: '5',
        content: '  Trải nghiệm tuyệt vời, rất đáng tiền!  ',
        images: ['  https://cdn.example.com/1.jpg ', '', '  /images/rev/2.jpg'],
      });
      expect(valid).toEqual({
        booking_id: 'bk-123',
        rating: 5,
        content: 'Trải nghiệm tuyệt vời, rất đáng tiền!',
        images: ['https://cdn.example.com/1.jpg', '/images/rev/2.jpg'],
      });

      const body1 = capture422Body(() =>
        parseCreateBookingReviewPayload({
          booking_id: '   ',
          rating: 6,
          content: 'Ngắn',
          images: 'not-an-array',
        }),
      );
      expect(body1.success).toBe(false);
      expect(Array.isArray(body1.errors?.booking_id)).toBe(true);
      expect(Array.isArray(body1.errors?.rating)).toBe(true);
      expect(Array.isArray(body1.errors?.content)).toBe(true);
      expect(Array.isArray(body1.errors?.images)).toBe(true);

      const bodyFloat = capture422Body(() =>
        parseCreateBookingReviewPayload({
          booking_id: 'bk-1',
          rating: 4.5,
          content: 'Đủ mười ký tự nha',
        }),
      );
      expect(Array.isArray(bodyFloat.errors?.rating)).toBe(true);
    });

    it('validates POST /api/services/:id/feedbacks with exact Laravel 422 message and errors object', () => {
      const ok = parseCreateServiceFeedbackPayload({
        content: 'Dịch vụ tốt',
        rating: 4,
      });
      expect(ok).toEqual({ content: 'Dịch vụ tốt', rating: 4 });

      const errBody = capture422Body(() =>
        parseCreateServiceFeedbackPayload({
          content: '   ',
          rating: 0,
        }),
      );
      expect(errBody.success).toBe(false);
      expect(errBody.message).toBe('Dữ liệu không hợp lệ');
      expect(Array.isArray(errBody.errors?.content)).toBe(true);
      expect(Array.isArray(errBody.errors?.rating)).toBe(true);

      const tooLongBody = capture422Body(() =>
        parseCreateServiceFeedbackPayload({
          content: 'x'.repeat(1001),
          rating: 5,
        }),
      );
      expect(Array.isArray(tooLongBody.errors?.content)).toBe(true);
    });

    it('validates reply payloads and PATCH /api/admin/reports/:id/resolve enums', () => {
      expect(parseReplyReviewPayload({ reply: '  Cảm ơn quý khách! ' })).toEqual({
        reply: 'Cảm ơn quý khách!',
      });

      const emptyReply = capture422Body(() => parseReplyReviewPayload({ reply: '' }));
      expect(Array.isArray(emptyReply.errors?.reply)).toBe(true);

      expect(
        parseResolveReportPayload({ status: 'resolved', resolution_note: '' }),
      ).toEqual({ status: 'resolved', resolution_note: null });

      expect(
        parseResolveReportPayload({ status: 'dismissed', resolution_note: '  Không đủ căn cứ  ' }),
      ).toEqual({ status: 'dismissed', resolution_note: 'Không đủ căn cứ' });

      const pendingReject = capture422Body(() =>
        parseResolveReportPayload({ status: 'pending', resolution_note: 'x'.repeat(1001) }),
      );
      expect(pendingReject.success).toBe(false);
      expect(Array.isArray(pendingReject.errors?.status)).toBe(true);
      expect(Array.isArray(pendingReject.errors?.resolution_note)).toBe(true);
    });
  });

  describe('Serializers & Schema Constants', () => {
    it('serializes Review and Report cleanly matching Laravel models', () => {
      const createdAt = new Date('2026-11-28T10:00:00.000Z');
      const replyAt = new Date('2026-11-28T11:00:00.000Z');
      const rev = serializeReview({
        id: 'rev-1',
        booking_id: null,
        service_id: 'svc-1',
        user_id: 'usr-1',
        rating: 5,
        content: 'Tuyệt vời',
        images: ['https://img.local/a.jpg'],
        is_verified: false,
        provider_reply: 'Cảm ơn',
        provider_reply_at: replyAt,
        created_at: createdAt,
        updated_at: createdAt,
        user: { id: 'usr-1', display_name: 'Alice', avatar_url: null },
      });

      expect(rev.booking_id).toBeNull();
      expect(rev.rating).toBe(5);
      expect(rev.images).toEqual(['https://img.local/a.jpg']);
      expect(rev.is_verified).toBe(false);
      expect(rev.provider_reply_at).toBe('2026-11-28T10:00:00.000Z'.replace('10', '11'));
      expect(rev.created_at).toBe('2026-11-28T10:00:00.000Z');
      expect(rev.user).toEqual({ id: 'usr-1', display_name: 'Alice', avatar_url: null });

      expect(REPORT_TYPES).toEqual(['spam', 'fraud', 'inappropriate', 'misleading']);
      expect(REPORT_STATUSES).toEqual(['pending', 'resolved', 'dismissed']);

      const rpt = serializeReport({
        id: 'rpt-1',
        reporter_id: 'usr-1',
        service_id: 'svc-1',
        type: 'spam',
        status: 'pending',
        description: 'Quảng cáo sai sự thật',
        created_at: createdAt,
      });
      expect(rpt).not.toHaveProperty('updated_at');
      expect(rpt.post_id).toBeNull();
      expect(rpt.reviewed_at).toBeNull();
      expect(rpt.created_at).toBe('2026-11-28T10:00:00.000Z');
    });
  });

  describe('ServiceService.readReviewsIfExists User Hydration & Architectural Guards', () => {
    it('hydrates user id, display_name, and avatar_url cleanly from users collection', async () => {
      const reviewDocs = [
        {
          id: 'rev-new',
          user_id: 'u-1',
          service_id: 'svc-1',
          rating: 5,
          content: 'Dịch vụ rất tốt!',
          images: ['https://cdn.example.com/p1.jpg'],
          created_at: new Date('2026-11-28T12:00:00.000Z'),
        },
        {
          id: 'rev-no-user',
          user_id: 'u-missing',
          service_id: 'svc-1',
          rating: 4,
          content: 'Ổn trong tầm giá',
          images: [],
          created_at: new Date('2026-11-27T12:00:00.000Z'),
        },
      ];

      const mockCursor = {
        sort: jest.fn().mockReturnThis(),
        toArray: jest.fn().mockResolvedValue(reviewDocs),
      };
      const mockCollection = {
        find: jest.fn().mockReturnValue(mockCursor),
      };
      const mockConnection = {
        db: {
          listCollections: jest.fn().mockReturnValue({
            toArray: jest.fn().mockResolvedValue([{ name: 'reviews' }]),
          }),
          collection: jest.fn().mockReturnValue(mockCollection),
        },
      };
      const mockUserModel = {
        find: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([
            {
              id: 'u-1',
              display_name: 'Nguyễn Văn B',
              avatar_url: '/images/users/avatar.png',
              email: 'secret@hidden.local',
            },
          ]),
        }),
      };

      const dummyModel = {} as any;
      const service = new ServiceService(
        dummyModel,
        dummyModel,
        dummyModel,
        dummyModel,
        dummyModel,
        dummyModel,
        mockUserModel as any,
        mockConnection as any,
        {} as any,
        {} as any,
        {} as any,
        new ConfigService({ APP_URL: 'https://api.stb.local' }),
      );

      const hydrated = await (service as any).readReviewsIfExists('svc-1');

      expect(mockUserModel.find).toHaveBeenCalledWith({
        id: { $in: ['u-1', 'u-missing'] },
      });
      expect(hydrated).toEqual([
        {
          id: 'rev-new',
          user_id: 'u-1',
          rating: 5,
          content: 'Dịch vụ rất tốt!',
          images: ['https://cdn.example.com/p1.jpg'],
          created_at: '2026-11-28T12:00:00.000Z',
          user: {
            id: 'u-1',
            display_name: 'Nguyễn Văn B',
            avatar_url: 'https://api.stb.local/images/users/avatar.png',
          },
        },
        {
          id: 'rev-no-user',
          user_id: 'u-missing',
          rating: 4,
          content: 'Ổn trong tầm giá',
          images: [],
          created_at: '2026-11-27T12:00:00.000Z',
          user: null,
        },
      ]);
      // Ensure sensitive fields like email are not leaked into ServiceDetailResource reviews[].user
      expect(hydrated[0].user).not.toHaveProperty('email');
    });

    it('enforces DAG boundaries (no forwardRef, no circular Service<->Review, no external I/O)', () => {
      const srcRoot = path.resolve(__dirname, '../../src');
      const files = (fs.readdirSync(srcRoot, { recursive: true }) as string[])
        .filter((rel) => rel.endsWith('.ts'))
        .map((rel) => ({ rel: rel.replace(/\\/g, '/'), fullPath: path.join(srcRoot, rel) }));

      for (const { rel, fullPath } of files) {
        const content = fs.readFileSync(fullPath, 'utf8');
        expect(content).not.toMatch(/\bforwardRef\s*\(/);

        if (rel.startsWith('modules/service/')) {
          expect(content).not.toMatch(/\bReviewModule\b|\bReportModule\b|modules\/review|modules\/report/);
        }
        if (rel.startsWith('modules/report/')) {
          expect(content).not.toMatch(/\bReviewModule\b|\bBookingModule\b|modules\/review|modules\/booking/);
        }
        if (rel.startsWith('modules/review/') || rel.startsWith('modules/report/')) {
          expect(content).not.toMatch(/\b(nodemailer|sendMail|fetch\(|axios|generativelanguage)\b/);
        }
      }
    });
  });
});
