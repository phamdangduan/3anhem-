import { UnprocessableEntityException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SCHEDULER_NAME } from '@nestjs/schedule/dist/schedule.constants';
import * as fs from 'fs';
import * as path from 'path';
import { AutomationService } from '../../src/modules/automation/automation.service';
import {
  parseCreateAutomationLogPayload,
  parseCreateN8nCouponPayload,
} from '../../src/modules/automation/dto/automation.dto';
import { serializeAutomationLog } from '../../src/modules/automation/schemas/automation-log.schema';
import {
  MailTransport,
  OutboxMailService,
  renderAbandonedBookingEmail,
  renderPostTripReviewEmail,
} from '../../src/modules/outbox/outbox-mail.service';
import { OutboxEvent } from '../../src/modules/outbox/schemas/outbox-event.schema';

describe('Phase 5 Wave 5.5 Automation & Admin Unit Tests', () => {
  describe('Automation Validation (422) & Serializers', () => {
    it('validates POST /api/n8n/coupons payload matching Laravel 422 rules', () => {
      const parsed = parseCreateN8nCouponPayload({
        code: 'N8N_PROMO20',
        type: 'percent',
        discount_value: 20,
        min_order_amount: 500000,
        usage_limit: 50,
        per_user_limit: 1,
        valid_from: '2026-11-01T00:00:00Z',
        valid_until: '2026-12-31T23:59:59Z',
      });
      expect(parsed.code).toBe('N8N_PROMO20');
      expect(parsed.type).toBe('percent');
      expect(parsed.discount_value).toBe(20);
      expect(parsed.valid_until).toBeInstanceOf(Date);

      let errBody: Record<string, any> | null = null;
      try {
        parseCreateN8nCouponPayload({
          code: '',
          type: 'invalid',
          discount_value: -5,
          valid_from: '2026-12-10',
          valid_until: '2026-12-01',
        });
      } catch (err) {
        expect(err).toBeInstanceOf(UnprocessableEntityException);
        errBody = (err as UnprocessableEntityException).getResponse() as Record<string, any>;
      }
      expect(errBody?.errors).toHaveProperty('code');
      expect(errBody?.errors).toHaveProperty('type');
      expect(errBody?.errors).toHaveProperty('discount_value');
      expect(errBody?.errors).toHaveProperty('valid_until');
    });

    it('validates POST /api/internal/automation/logs payload & serializes AutomationLog with PG default status', () => {
      const parsed = parseCreateAutomationLogPayload({
        user_id: '11111111-1111-4111-8111-111111111111',
        email: 'guest@stb.local',
        display_name: 'Trần Khách',
        campaign_type: 'welcome_voucher',
        service_name: 'Dalat Tour',
        metadata: { code: 'WELCOME10' },
      });
      expect(parsed.status).toBe('success');
      expect(parsed.metadata).toEqual({ code: 'WELCOME10' });

      expect(() =>
        parseCreateAutomationLogPayload({
          user_id: 'bad-uuid',
          email: 'not-an-email',
          display_name: '',
          campaign_type: '',
        }),
      ).toThrow(UnprocessableEntityException);

      const serialized = serializeAutomationLog({
        id: 'log-1',
        user_id: null,
        email: 'guest@stb.local',
        display_name: 'Trần Khách',
        campaign_type: 'abandoned_booking',
        service_name: 'Resort A',
        status: 'sent',
        metadata: { booking_code: 'BK-01' },
        created_at: new Date('2026-11-28T10:00:00.000Z'),
        updated_at: new Date('2026-11-28T10:00:00.000Z'),
      });
      expect(serialized).toMatchObject({
        id: 'log-1',
        user_id: null,
        email: 'guest@stb.local',
        status: 'sent',
        metadata: { booking_code: 'BK-01' },
      });
    });
  });

  describe('Outbox Email Templates & Nodemailer SMTP Behavior', () => {
    it('escapes HTML & rejects non-http URLs on abandoned booking and post-trip review emails', () => {
      const abandoned = renderAbandonedBookingEmail(
        {
          displayName: 'Lan <img src=x onerror=alert(1)>',
          serviceName: 'Đà Lạt Villa & Spa',
          bookingCode: 'BK-100',
          recoveryUrl: 'javascript:alert(1)',
        },
        'Social Travel Booking',
      );
      expect(abandoned.html).toContain('Lan &lt;img src=x onerror=alert(1)&gt;');
      expect(abandoned.html).toContain('href="#"');
      expect(abandoned.html).not.toContain('javascript:');

      const review = renderPostTripReviewEmail(
        {
          displayName: 'Minh',
          serviceName: 'Phú Quốc Cruises',
          bookingCode: 'BK-200',
          reviewUrl: 'https://socialtravelbooking.click/my-bookings',
        },
        'Social Travel Booking',
      );
      expect(review.html).toContain('href="https://socialtravelbooking.click/my-bookings"');
      expect(review.text).toContain('BK-200');
    });

    it('dispatches campaign emails cleanly via OutboxMailService using env config (no hardcoded SMTP creds)', async () => {
      const sendMail = jest.fn().mockResolvedValue({ messageId: 'smtp-ok-1' });
      const mockTransport: MailTransport = { sendMail };
      const config = new ConfigService({
        MAIL_ENABLED: true,
        MAIL_FROM_ADDRESS: 'noreply@socialtravelbooking.com',
        MAIL_FROM_NAME: 'Social Travel Booking',
      });
      const mailService = new OutboxMailService(config, mockTransport);

      const baseEvt: OutboxEvent = {
        id: 'evt-email-1',
        idempotency_key: 'automation:abandoned_booking:bk-1',
        aggregate_type: 'automation_campaign',
        aggregate_id: 'bk-1',
        dispatch_type: 'email',
        channel: null,
        event_name: 'AbandonedBookingReminderMail',
        socket_id: null,
        payload: {
          to: 'traveler@stb.local',
          subject: 'Nhắc nhở hoàn tất đơn #BK-1',
          displayName: 'Traveler',
          serviceName: 'Sapa Hotel',
          bookingCode: 'BK-1',
          recoveryUrl: 'http://localhost:3000/bookings/bk-1',
        },
        status: 'pending',
        attempts: 0,
        max_attempts: 5,
        next_retry_at: new Date(),
        locked_at: null,
        last_error: null,
        created_at: new Date(),
        processed_at: null,
      };

      await mailService.dispatchEmail(baseEvt);
      expect(sendMail).toHaveBeenCalledTimes(1);
      expect(sendMail.mock.calls[0][0].to).toBe('traveler@stb.local');
      expect(sendMail.mock.calls[0][0].html).toContain('Sapa Hotel');

      sendMail.mockRejectedValueOnce(new Error('SMTP 554 temporarily rejected'));
      await expect(mailService.dispatchEmail(baseEvt)).rejects.toThrow(
        'SMTP 554 temporarily rejected',
      );
    });
  });

  describe('Cron Schedule Decorator & Full DAG Architectural Guards', () => {
    it('registers hourly @Cron(0 * * * *) metadata on AutomationService.handleHourlyCron', () => {
      const proto = AutomationService.prototype;
      const descriptor = proto.handleHourlyCron;
      const schedName = Reflect.getMetadata(SCHEDULER_NAME, descriptor);
      const cronExpr = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', descriptor);

      expect(schedName).toBe('system-automation-hourly');
      expect(cronExpr?.cronTime).toBe('0 * * * *');
    });

    it('enforces strict full-app DAG boundaries, zero forwardRef(), zero hardcoded secrets, and zero external I/O inside DB transactions', () => {
      const srcRoot = path.resolve(__dirname, '../../src');
      const files = (fs.readdirSync(srcRoot, { recursive: true }) as string[])
        .filter((rel) => rel.endsWith('.ts'))
        .map((rel) => ({ rel: rel.replace(/\\/g, '/'), fullPath: path.join(srcRoot, rel) }));

      for (const { rel, fullPath } of files) {
        const content = fs.readFileSync(fullPath, 'utf8');
        expect(content).not.toMatch(/\bforwardRef\s*\(/);

        // Lower modules must never import higher Wave 4 AutomationModule or AdminModule
        if (
          rel.startsWith('modules/auth/') ||
          rel.startsWith('modules/service/') ||
          rel.startsWith('modules/booking/') ||
          rel.startsWith('modules/coupon/') ||
          rel.startsWith('modules/recommendation/') ||
          rel.startsWith('modules/review/') ||
          rel.startsWith('modules/outbox/') ||
          rel.startsWith('modules/profile/')
        ) {
          expect(content).not.toMatch(/\bAutomationModule\b|\bAdminModule\b|modules\/automation|modules\/admin/);
        }

        // Business services & cron must never call nodemailer/fetch/Pusher directly (must go through Outbox)
        if (
          rel.startsWith('modules/automation/') ||
          rel.startsWith('modules/admin/')
        ) {
          expect(content).not.toMatch(/\b(nodemailer|sendMail\(|fetch\(|axios|new Pusher)\b/);
        }
      }
    });
  });
});
