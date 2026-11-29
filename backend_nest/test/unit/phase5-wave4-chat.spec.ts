import { InternalServerErrorException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import {
  deterministicUuidFromKey,
  formatDateDdMmYyyy,
  formatVnThousandsComma,
  formatVnThousandsDot,
  GEMINI_BOT_USER_ID,
  normalizeConversationUsers,
} from '../../src/modules/chat/chat.constants';
import { parseSendMessagePayload } from '../../src/modules/chat/dto/chat.dto';
import { GeminiHttpClient, GeminiService } from '../../src/modules/chat/gemini.service';
import { serializeMessage } from '../../src/modules/chat/schemas/message.schema';
import { PusherOutboxTransport } from '../../src/modules/outbox/outbox.dispatcher';
import { OutboxMailService } from '../../src/modules/outbox/outbox-mail.service';
import { QueueJobRegistryService } from '../../src/modules/outbox/queue-job-registry.service';
import { OutboxEvent } from '../../src/modules/outbox/schemas/outbox-event.schema';

describe('Phase 5 Wave 5.4 Chat, Gemini & Realtime Unit Tests', () => {
  describe('Conversation Normalization, Validation (P5-Q5) & Serializers', () => {
    it('normalizes user_one < user_two consistently regardless of argument order', () => {
      const idA = '11111111-1111-1111-1111-111111111111';
      const idB = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

      expect(normalizeConversationUsers(idB, idA)).toEqual({
        user_one: idA,
        user_two: idB,
      });
      expect(normalizeConversationUsers(GEMINI_BOT_USER_ID, idB)).toEqual({
        user_one: GEMINI_BOT_USER_ID,
        user_two: idB,
      });
    });

    it('parses valid recipient_id / conversation_id payloads and preserves P5-Q5 500 error quirk', () => {
      const validRecip = parseSendMessagePayload({
        recipient_id: '22222222-2222-2222-2222-222222222222',
        content: '  Xin chào!  ',
      });
      expect(validRecip).toEqual({
        recipient_id: '22222222-2222-2222-2222-222222222222',
        conversation_id: null,
        content: 'Xin chào!',
      });

      const validConv = parseSendMessagePayload({
        conversation_id: '33333333-3333-3333-3333-333333333333',
        content: 'Tin nhắn trong hội thoại',
      });
      expect(validConv.conversation_id).toBe('33333333-3333-3333-3333-333333333333');

      expect(() => parseSendMessagePayload({ content: 'No target' })).toThrow(
        InternalServerErrorException,
      );
      expect(() =>
        parseSendMessagePayload({ recipient_id: 'not-a-uuid', content: 'Hi' }),
      ).toThrow(InternalServerErrorException);
      expect(() =>
        parseSendMessagePayload({
          conversation_id: '33333333-3333-3333-3333-333333333333',
          content: '   ',
        }),
      ).toThrow(InternalServerErrorException);
    });

    it('formats deterministic UUIDs, VND helpers, dates, and serialized Message payload', () => {
      const u1 = deterministicUuidFromKey('gemini_bot_msg', 'chat:process_gemini:abc');
      const u2 = deterministicUuidFromKey('gemini_bot_msg', 'chat:process_gemini:abc');
      const u3 = deterministicUuidFromKey('gemini_bot_msg', 'chat:process_gemini:def');
      expect(u1).toBe(u2);
      expect(u1).not.toBe(u3);
      expect(u1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

      expect(formatVnThousandsComma(2500000)).toBe('2,500,000');
      expect(formatVnThousandsDot(2500000)).toBe('2.500.000');
      expect(formatDateDdMmYyyy('2026-12-25')).toBe('25/12/2026');

      const serialized = serializeMessage({
        id: 'm-1',
        conversation_id: 'c-1',
        sender_id: GEMINI_BOT_USER_ID,
        content: 'Hello',
        is_read: false,
        created_at: new Date('2026-11-28T12:00:00.000Z'),
        updated_at: new Date('2026-11-28T12:00:00.000Z'),
      });
      expect(serialized).toEqual({
        id: 'm-1',
        conversation_id: 'c-1',
        sender_id: GEMINI_BOT_USER_ID,
        content: 'Hello',
        is_read: false,
        created_at: '2026-11-28T12:00:00.000Z',
        updated_at: '2026-11-28T12:00:00.000Z',
      });
    });
  });

  describe('PusherOutboxTransport X-Socket-Id (toOthers) Support', () => {
    it('passes socket_id to pusher.trigger only when valid X-Socket-Id is attached on OutboxEvent', async () => {
      const config = new ConfigService({
        BROADCAST_APP_ID: 'app1',
        BROADCAST_APP_KEY: 'key1',
        BROADCAST_APP_SECRET: 'sec1',
        BROADCAST_HOST: '127.0.0.1',
        BROADCAST_PORT: 8080,
        BROADCAST_SCHEME: 'http',
      });

      const transport = new PusherOutboxTransport(
        config,
        new OutboxMailService(config),
        new QueueJobRegistryService(),
      );
      const triggerSpy = jest
        .spyOn((transport as any).pusher, 'trigger')
        .mockResolvedValue({ status: 200 });

      const baseEvent: OutboxEvent = {
        id: 'evt-1',
        idempotency_key: 'chat:message_sent:1',
        aggregate_type: 'message',
        aggregate_id: 'msg-1',
        dispatch_type: 'soketi',
        channel: ['chat.c1', 'private-User.u2'],
        event_name: 'MessageSent',
        socket_id: '12345.67890',
        payload: { id: 'msg-1', content: 'Hi' },
        status: 'pending',
        attempts: 0,
        max_attempts: 5,
        next_retry_at: new Date(),
        locked_at: null,
        last_error: null,
        created_at: new Date(),
        processed_at: null,
      };

      await transport.dispatch(baseEvent);
      expect(triggerSpy).toHaveBeenLastCalledWith(
        ['chat.c1', 'private-User.u2'],
        'MessageSent',
        { id: 'msg-1', content: 'Hi' },
        { socket_id: '12345.67890' },
      );

      await transport.dispatch({ ...baseEvent, id: 'evt-2', socket_id: null });
      expect(triggerSpy).toHaveBeenLastCalledWith(
        ['chat.c1', 'private-User.u2'],
        'MessageSent',
        { id: 'msg-1', content: 'Hi' },
      );

      await transport.dispatch({ ...baseEvent, id: 'evt-3', socket_id: 'invalid-sock' });
      expect(triggerSpy).toHaveBeenLastCalledWith(
        ['chat.c1', 'private-User.u2'],
        'MessageSent',
        { id: 'msg-1', content: 'Hi' },
      );
    });
  });

  describe('GeminiService Unit Verification', () => {
    it('returns config error without HTTP call when GEMINI_API_KEY is missing', async () => {
      const errSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      try {
        const mockHttp: jest.Mocked<GeminiHttpClient> = { postJson: jest.fn() };
        const service = new GeminiService(
          new ConfigService({ GEMINI_API_KEY: '', GEMINI_MODEL: 'gemini-2.0-flash' }),
          mockHttp,
        );

        const res = await service.generateContent('Sys', [{ role: 'user', parts: [{ text: 'Hi' }] }]);
        expect(mockHttp.postJson).not.toHaveBeenCalled();
        expect(res).toEqual({
          error: 'Hệ thống chưa cấu hình API Key cho Gemini. Vui lòng liên hệ Admin.',
        });
      } finally {
        errSpy.mockRestore();
      }
    });

    it('skips thought parts, prefers functionCall over text, sets thinkingBudget=0 with tools, and redacts API key in logs on errors', async () => {
      const fakeKey = 'secret-gemini-api-key-test-123';
      const errSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

      try {
        const mockHttp: jest.Mocked<GeminiHttpClient> = { postJson: jest.fn() };
        const service = new GeminiService(
          new ConfigService({ GEMINI_API_KEY: fakeKey, GEMINI_MODEL: 'gemini-2.5-flash' }),
          mockHttp,
        );

        mockHttp.postJson.mockResolvedValueOnce({
          ok: true,
          status: 200,
          data: {
            candidates: [
              {
                content: {
                  parts: [
                    { thought: true, text: 'Internal thinking text...' },
                    { functionCall: { name: 'search_services', args: { keyword: 'Đà Lạt' } } },
                    { text: 'Fallback text' },
                  ],
                },
              },
            ],
          },
        });

        const tools = [{ name: 'search_services', parameters: { type: 'OBJECT', properties: {} } }];
        const res1 = await service.generateContent(
          'Be helpful',
          [{ role: 'user', parts: [{ text: 'Tìm tour Đà Lạt' }] }],
          tools,
        );

        expect(mockHttp.postJson).toHaveBeenCalledTimes(1);
        const [calledUrl, calledPayload, calledSignal] = mockHttp.postJson.mock.calls[0];
        expect(calledUrl).toBe(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${fakeKey}`,
        );
        expect(calledPayload.generationConfig).toEqual({ thinkingConfig: { thinkingBudget: 0 } });
        expect(calledPayload.tools).toEqual([{ functionDeclarations: tools }]);
        expect(calledSignal).toBeInstanceOf(AbortSignal);
        expect(res1).toEqual({
          functionCall: { name: 'search_services', args: { keyword: 'Đà Lạt' } },
        });

        // Empty candidates parts -> polite message
        mockHttp.postJson.mockResolvedValueOnce({
          ok: true,
          status: 200,
          data: { candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] },
        });
        const res2 = await service.generateContent('', [{ role: 'user', parts: [{ text: 'Hi' }] }]);
        expect(res2).toEqual({
          error: 'Tôi không thể xử lý câu hỏi này lúc này. Bạn có thể hỏi câu khác được không?',
        });

        // HTTP failure & thrown error must redact any URL query key
        mockHttp.postJson.mockRejectedValueOnce(
          new Error(`Request failed for https://example.com?key=${fakeKey}`),
        );
        const res3 = await service.generateContent('', [{ role: 'user', parts: [{ text: 'Hi' }] }]);
        expect(res3).toEqual({
          error: 'Đã xảy ra lỗi hệ thống khi xử lý câu trả lời từ AI.',
        });

        const loggedText = [...errSpy.mock.calls, ...warnSpy.mock.calls].flat().join(' ');
        expect(loggedText).not.toContain(fakeKey);
      } finally {
        errSpy.mockRestore();
        warnSpy.mockRestore();
      }
    });
  });

  describe('Wave 5.4 DAG Boundaries, No Circular Imports & Zero External I/O in Transactions', () => {
    it('enforces zero forwardRef(), zero Auth/Service/Booking -> ChatModule imports, zero external I/O inside transaction callbacks', () => {
      const srcRoot = path.resolve(__dirname, '../../src');
      const files = (fs.readdirSync(srcRoot, { recursive: true }) as string[])
        .filter((rel) => rel.endsWith('.ts'))
        .map((rel) => ({ rel: rel.replace(/\\/g, '/'), fullPath: path.join(srcRoot, rel) }));

      for (const { rel, fullPath } of files) {
        const content = fs.readFileSync(fullPath, 'utf8');
        expect(content).not.toMatch(/\bforwardRef\s*\(/);

        if (
          rel.startsWith('modules/auth/') ||
          rel.startsWith('modules/service/') ||
          rel.startsWith('modules/booking/') ||
          rel.startsWith('modules/outbox/') ||
          rel.startsWith('modules/profile/')
        ) {
          expect(content).not.toMatch(/\bChatModule\b|modules\/chat/);
        }

        // ChatService & ChatWorkersService never call fetch/HTTP directly; GeminiService never injects MongoTransactionRunner
        if (rel === 'modules/chat/chat.service.ts' || rel === 'modules/chat/chat-workers.service.ts') {
          expect(content).not.toMatch(/\bfetch\s*\(|generativelanguage|new Pusher|nodemailer/);
        }
        if (rel === 'modules/chat/gemini.service.ts') {
          expect(content).not.toMatch(/\bMongoTransactionRunner\b|runInTransaction/);
        }
      }
    });
  });
});
