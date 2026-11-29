import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import { validateEnv } from '../../src/config/env.validation';
import { AuthHooksService } from '../../src/modules/auth/auth-hooks.service';
import { PusherOutboxTransport } from '../../src/modules/outbox/outbox.dispatcher';
import {
  createNodemailerTransport,
  MailTransport,
  OutboxMailService,
  renderUpsellInvitationEmail,
} from '../../src/modules/outbox/outbox-mail.service';
import {
  QUEUE_JOB_EVENTS,
  QueueJobRegistryService,
  UnregisteredQueueJobHandlerError,
} from '../../src/modules/outbox/queue-job-registry.service';
import { OutboxEvent } from '../../src/modules/outbox/schemas/outbox-event.schema';

function makeOutboxEvent(overrides: Partial<OutboxEvent>): OutboxEvent {
  return {
    id: 'evt-1',
    idempotency_key: 'idem-1',
    aggregate_type: 'test',
    aggregate_id: 'agg-1',
    dispatch_type: 'email',
    channel: null,
    event_name: 'UpsellInvitationMail',
    payload: {},
    status: 'pending',
    attempts: 0,
    max_attempts: 5,
    next_retry_at: new Date(),
    locked_at: null,
    last_error: null,
    created_at: new Date(),
    processed_at: null,
    ...overrides,
  };
}

describe('Phase 5 Wave 5.1 Shared Infrastructure & Outbox Foundation Unit Tests', () => {
  describe('Environment Validation (Gemini, SMTP & FRONTEND_URL)', () => {
    const baseEnv = {
      NODE_ENV: 'development',
      ALLOW_INSECURE_DEV_JWT: 'true',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/stb_w51?directConnection=true',
      REDIS_HOST: '127.0.0.1',
      REDIS_PORT: '6379',
      INTERNAL_AUTH_MODE: 'audit',
      INTERNAL_API_SECRET: 'dev-secret',
    };

    it('boots cleanly when Gemini and SMTP are unconfigured and disabled by default', () => {
      const cfg = validateEnv(baseEnv);
      expect(cfg.GEMINI_ENABLED).toBe(false);
      expect(cfg.GEMINI_API_KEY).toBe('');
      expect(cfg.GEMINI_MODEL).toBe('gemini-flash-latest');
      expect(cfg.MAIL_ENABLED).toBe(false);
      expect(cfg.MAIL_HOST).toBe('127.0.0.1');
      expect(cfg.MAIL_PORT).toBe(2525);
      expect(cfg.MAIL_USERNAME).toBe('');
      expect(cfg.MAIL_PASSWORD).toBe('');
      expect(cfg.MAIL_FROM_ADDRESS).toBe('noreply@socialtravelbooking.com');
      expect(cfg.MAIL_FROM_NAME).toBe('Social Travel Booking');
      expect(cfg.MAIL_SECURE).toBe(false);
      expect(cfg.FRONTEND_URL).toBe('');
    });

    it('parses valid Gemini, SMTP (including Laravel "null" literals) and FRONTEND_URL cleanly', () => {
      const cfg = validateEnv({
        ...baseEnv,
        GEMINI_ENABLED: 'true',
        GEMINI_API_KEY: 'test-gemini-key-placeholder',
        GEMINI_MODEL: 'gemini-2.0-flash',
        MAIL_ENABLED: 'true',
        MAIL_HOST: 'smtp.mailtrap.local',
        MAIL_PORT: '587',
        MAIL_USERNAME: 'smtp-user',
        MAIL_PASSWORD: 'smtp-password-placeholder',
        MAIL_FROM_ADDRESS: 'alerts@socialtravelbooking.com',
        MAIL_FROM_NAME: 'STB Mailer',
        MAIL_SECURE: 'true',
        FRONTEND_URL: 'https://socialtravelbooking.click/',
      });

      expect(cfg.GEMINI_ENABLED).toBe(true);
      expect(cfg.GEMINI_API_KEY).toBe('test-gemini-key-placeholder');
      expect(cfg.GEMINI_MODEL).toBe('gemini-2.0-flash');
      expect(cfg.MAIL_ENABLED).toBe(true);
      expect(cfg.MAIL_HOST).toBe('smtp.mailtrap.local');
      expect(cfg.MAIL_PORT).toBe(587);
      expect(cfg.MAIL_USERNAME).toBe('smtp-user');
      expect(cfg.MAIL_PASSWORD).toBe('smtp-password-placeholder');
      expect(cfg.MAIL_FROM_ADDRESS).toBe('alerts@socialtravelbooking.com');
      expect(cfg.MAIL_FROM_NAME).toBe('STB Mailer');
      expect(cfg.MAIL_SECURE).toBe(true);
      expect(cfg.FRONTEND_URL).toBe('https://socialtravelbooking.click');

      const laravelNullCfg = validateEnv({
        ...baseEnv,
        MAIL_USERNAME: 'null',
        MAIL_PASSWORD: 'NULL',
      });
      expect(laravelNullCfg.MAIL_USERNAME).toBe('');
      expect(laravelNullCfg.MAIL_PASSWORD).toBe('');
    });

    it('rejects missing required fields when enabled and rejects malformed types with clear errors', () => {
      expect(() =>
        validateEnv({ ...baseEnv, GEMINI_ENABLED: 'true', GEMINI_API_KEY: '' }),
      ).toThrow(/GEMINI_API_KEY is required/);

      expect(() =>
        validateEnv({ ...baseEnv, GEMINI_MODEL: 'gemini flash invalid' }),
      ).toThrow(/GEMINI_MODEL/);

      expect(() =>
        validateEnv({ ...baseEnv, MAIL_ENABLED: 'true', MAIL_HOST: '', MAIL_FROM_ADDRESS: 'a@b.c' }),
      ).toThrow(/MAIL_HOST is required/);

      expect(() =>
        validateEnv({ ...baseEnv, MAIL_ENABLED: 'true', MAIL_HOST: '127.0.0.1', MAIL_FROM_ADDRESS: '' }),
      ).toThrow(/MAIL_FROM_ADDRESS is required/);

      expect(() =>
        validateEnv({ ...baseEnv, MAIL_PORT: 'not-a-number' }),
      ).toThrow(/Invalid integer env MAIL_PORT/);

      expect(() =>
        validateEnv({ ...baseEnv, MAIL_PORT: '70000' }),
      ).toThrow(/Invalid integer env MAIL_PORT/);

      expect(() =>
        validateEnv({ ...baseEnv, MAIL_SECURE: 'maybe' }),
      ).toThrow(/Invalid boolean env value/);

      expect(() =>
        validateEnv({ ...baseEnv, MAIL_FROM_ADDRESS: 'not-an-email' }),
      ).toThrow(/Invalid email env MAIL_FROM_ADDRESS/);

      expect(() =>
        validateEnv({ ...baseEnv, FRONTEND_URL: 'ftp://example.com' }),
      ).toThrow(/Invalid URL protocol/);

      expect(() =>
        validateEnv({ ...baseEnv, FRONTEND_URL: 'not-a-url' }),
      ).toThrow(/Invalid URL env FRONTEND_URL/);
    });
  });

  describe('AuthHooksService (SocialProfileHydrator & BroadcastingChatAuthorizer)', () => {
    it('preserves default null/false behavior when Phase 5 hooks are unregistered', async () => {
      const hooks = new AuthHooksService();
      await expect(hooks.hydrateSocialProfile('user-1')).resolves.toBeNull();
      await expect(hooks.authorizeChatChannel('conv-1', 'user-1')).resolves.toBe(false);
    });

    it('invokes registered SocialProfileHydrator and BroadcastingChatAuthorizer hooks cleanly', async () => {
      const hooks = new AuthHooksService();
      const socialHydrator = jest.fn(async (userId: string) => ({
        user_id: userId,
        username: 'traveler_vn',
      }));
      const chatAuthorizer = jest.fn(async (convId: string, userId: string) => {
        return convId === 'conv-allow' && userId === 'u-1';
      });

      hooks.registerSocialProfileHydrator(socialHydrator);
      hooks.registerBroadcastingChatAuthorizer(chatAuthorizer);

      await expect(hooks.hydrateSocialProfile('u-1')).resolves.toEqual({
        user_id: 'u-1',
        username: 'traveler_vn',
      });
      await expect(hooks.authorizeChatChannel('conv-allow', 'u-1')).resolves.toBe(true);
      await expect(hooks.authorizeChatChannel('conv-allow', 'u-2')).resolves.toBe(false);

      expect(socialHydrator).toHaveBeenCalledWith('u-1');
      expect(chatAuthorizer).toHaveBeenNthCalledWith(1, 'conv-allow', 'u-1');
      expect(chatAuthorizer).toHaveBeenNthCalledWith(2, 'conv-allow', 'u-2');
    });
  });

  describe('OutboxMailService & Email Outbox Transport', () => {
    it('renders UpsellInvitationMail matching Laravel blade structure and dispatches via injected mock transport without logging secrets', async () => {
      const secretPass = 'super-secret-smtp-pass-999';
      const config = new ConfigService({
        MAIL_ENABLED: false,
        MAIL_USERNAME: 'mailer-user',
        MAIL_PASSWORD: secretPass,
        MAIL_FROM_ADDRESS: 'noreply@socialtravelbooking.com',
        MAIL_FROM_NAME: 'Social Travel Booking',
      });
      const mockMailTransport: jest.Mocked<MailTransport> = {
        sendMail: jest.fn().mockResolvedValue({ messageId: 'mock-msg-1' }),
      };

      const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
      const errSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      try {
        const mailService = new OutboxMailService(config, mockMailTransport);
        const dispatcher = new PusherOutboxTransport(config, mailService, new QueueJobRegistryService());

        const evt = makeOutboxEvent({
          dispatch_type: 'email',
          event_name: 'UpsellInvitationMail',
          idempotency_key: 'upsell:invitation:bk-1:1',
          payload: {
            to: 'guest@stb.local',
            subject: '🎁 Cơ hội nâng cấp dịch vụ tuyệt vời cho chuyến đi của bạn!',
            userName: 'Nguyễn Văn A <script>',
            serviceName: 'Hội An Resort',
            targetRoom: 'Oceanfront Suite',
            upgradeUrl: 'https://socialtravelbooking.click/my-bookings/bk-1/upgrade',
          },
        });

        await dispatcher.dispatch(evt);

        expect(mockMailTransport.sendMail).toHaveBeenCalledTimes(1);
        const callArg = mockMailTransport.sendMail.mock.calls[0][0];
        expect(callArg.from).toBe('"Social Travel Booking" <noreply@socialtravelbooking.com>');
        expect(callArg.to).toBe('guest@stb.local');
        expect(callArg.subject).toContain('Cơ hội nâng cấp');
        expect(callArg.html).toContain('Nguyễn Văn A &lt;script&gt;');
        expect(callArg.html).toContain('Hội An Resort');
        expect(callArg.html).toContain('Oceanfront Suite');
        expect(callArg.html).toContain('https://socialtravelbooking.click/my-bookings/bk-1/upgrade');
        expect(callArg.html).toContain('Xem chi tiết &amp; Nâng cấp ngay');
        expect(callArg.html).toContain('Đội ngũ Social Travel Booking');

        const loggedText = [...logSpy.mock.calls, ...errSpy.mock.calls].flat().join(' ');
        expect(loggedText).not.toContain(secretPass);
        expect(loggedText).not.toContain('mailer-user');
        expect(loggedText).not.toContain('guest@stb.local');
      } finally {
        logSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    it('propagates SMTP transport errors instead of swallowing failures and rejects non-http upgrade URLs safely', async () => {
      const rendered = renderUpsellInvitationEmail(
        {
          userName: 'Alice',
          serviceName: 'Tour Đà Lạt',
          targetRoom: 'VIP',
          upgradeUrl: 'javascript:alert(1)',
        },
        'Social Travel Booking',
      );
      expect(rendered.html).toContain('href="#"');
      expect(rendered.html).not.toContain('javascript:');

      const config = new ConfigService({
        MAIL_ENABLED: true,
        MAIL_FROM_ADDRESS: 'noreply@socialtravelbooking.com',
        MAIL_FROM_NAME: 'Social Travel Booking',
      });
      const failingMailTransport: MailTransport = {
        sendMail: jest.fn().mockRejectedValue(new Error('SMTP 421 Service unavailable')),
      };
      const mailService = new OutboxMailService(config, failingMailTransport);

      await expect(
        mailService.dispatchEmail(
          makeOutboxEvent({
            event_name: 'UpsellInvitationMail',
            payload: {
              to: 'guest@stb.local',
              subject: 'Test Subject',
              userName: 'Alice',
              serviceName: 'Resort',
              targetRoom: 'Suite',
              upgradeUrl: 'http://localhost:3000/upgrade',
            },
          }),
        ),
      ).rejects.toThrow('SMTP 421 Service unavailable');
    });

    it('uses non-network Nodemailer jsonTransport stub when MAIL_ENABLED=false and rejects missing recipients', async () => {
      const config = new ConfigService({
        MAIL_ENABLED: false,
        MAIL_FROM_ADDRESS: 'noreply@socialtravelbooking.com',
        MAIL_FROM_NAME: 'Social Travel Booking',
      });
      const stubTransport = createNodemailerTransport(config);
      const sendSpy = jest.spyOn(stubTransport, 'sendMail');
      const mailService = new OutboxMailService(config, stubTransport);

      await mailService.dispatchEmail(
        makeOutboxEvent({
          event_name: 'UpsellInvitationMail',
          payload: {
            to: 'stub@stb.local',
            subject: 'Stub Upsell',
            userName: 'Lan',
            serviceName: 'Phú Quốc Villa',
            targetRoom: 'Presidential Suite',
            upgradeUrl: 'https://socialtravelbooking.click/upgrade',
          },
        }),
      );

      expect(sendSpy).toHaveBeenCalledTimes(1);
      const result = await sendSpy.mock.results[0].value;
      const serialized = JSON.parse(String(result.message));
      expect(serialized.to).toEqual([{ address: 'stub@stb.local', name: '' }]);
      expect(serialized.subject).toBe('Stub Upsell');

      await expect(
        mailService.dispatchEmail(
          makeOutboxEvent({
            event_name: 'UpsellInvitationMail',
            payload: { subject: 'No Recipient' },
          }),
        ),
      ).rejects.toThrow(/missing recipient or subject/);
    });
  });

  describe('QueueJobRegistryService & Dispatcher', () => {
    it('throws UnregisteredQueueJobHandlerError when queue_job handler is not registered', async () => {
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      try {
        const registry = new QueueJobRegistryService();
        const dispatcher = new PusherOutboxTransport(
          new ConfigService({}),
          undefined,
          registry,
        );

        expect(registry.hasHandler(QUEUE_JOB_EVENTS.BOOKING_CHAT_SYSTEM_MESSAGE)).toBe(false);
        expect(registry.hasHandler(QUEUE_JOB_EVENTS.PROCESS_GEMINI_CHAT)).toBe(false);

        await expect(
          dispatcher.dispatch(
            makeOutboxEvent({
              dispatch_type: 'queue_job',
              event_name: QUEUE_JOB_EVENTS.BOOKING_CHAT_SYSTEM_MESSAGE,
              payload: { booking_id: 'b-1' },
            }),
          ),
        ).rejects.toBeInstanceOf(UnregisteredQueueJobHandlerError);
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('invokes registered handlers cleanly and propagates handler errors', async () => {
      const registry = new QueueJobRegistryService();
      const dispatcher = new PusherOutboxTransport(
        new ConfigService({}),
        undefined,
        registry,
      );

      const bookingHandler = jest.fn().mockResolvedValue(undefined);
      const geminiHandler = jest.fn().mockRejectedValue(new Error('Gemini HTTP 503'));

      registry.registerHandler(QUEUE_JOB_EVENTS.BOOKING_CHAT_SYSTEM_MESSAGE, bookingHandler);
      registry.registerHandler(QUEUE_JOB_EVENTS.PROCESS_GEMINI_CHAT, geminiHandler);

      expect(registry.getRegisteredEventNames()).toEqual([
        QUEUE_JOB_EVENTS.BOOKING_CHAT_SYSTEM_MESSAGE,
        QUEUE_JOB_EVENTS.PROCESS_GEMINI_CHAT,
      ]);

      const chatEvent = makeOutboxEvent({
        dispatch_type: 'queue_job',
        event_name: QUEUE_JOB_EVENTS.BOOKING_CHAT_SYSTEM_MESSAGE,
        payload: { booking_code: 'BK-123' },
      });
      await dispatcher.dispatch(chatEvent);
      expect(bookingHandler).toHaveBeenCalledWith(chatEvent);

      await expect(
        dispatcher.dispatch(
          makeOutboxEvent({
            dispatch_type: 'queue_job',
            event_name: QUEUE_JOB_EVENTS.PROCESS_GEMINI_CHAT,
            payload: { conversation_id: 'c-1' },
          }),
        ),
      ).rejects.toThrow('Gemini HTTP 503');
    });
  });

  describe('Wave 5.1 Architectural Scope, No-Circular & Transaction Safety Guard', () => {
    it('enforces full DAG boundaries across all modules, zero forwardRef(), and zero Gemini/SMTP inside transaction runner', () => {
      const srcRoot = path.resolve(__dirname, '../../src');
      const allFiles = (fs.readdirSync(srcRoot, { recursive: true }) as string[])
        .filter((rel) => rel.endsWith('.ts'))
        .map((rel) => ({ rel, fullPath: path.join(srcRoot, rel) }));

      for (const { rel, fullPath } of allFiles) {
        const content = fs.readFileSync(fullPath, 'utf8');
        expect(content).not.toMatch(/\bforwardRef\s*\(/);

        const normalized = rel.replace(/\\/g, '/');
        if (normalized.startsWith('modules/auth/')) {
          expect(content).not.toMatch(
            /\b(SocialProfile|SocialProfileDocument|Conversation|ConversationDocument|Message|MessageDocument|GeminiService)\b/,
          );
          expect(content).not.toMatch(/modules\/(social|chat|review|report|automation|admin)/);
        }
        if (normalized.startsWith('modules/service/')) {
          expect(content).not.toMatch(/modules\/(review|report|social|chat|automation|admin)/);
        }
        if (normalized === 'database/mongo-transaction.runner.ts') {
          expect(content).not.toMatch(/\b(nodemailer|sendMail|fetch\(|axios|generativelanguage)\b/);
        }
      }
    });
  });
});
