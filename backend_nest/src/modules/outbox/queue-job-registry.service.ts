import { Injectable, Logger } from '@nestjs/common';
import { OutboxEvent } from './schemas/outbox-event.schema';

export const QUEUE_JOB_EVENTS = {
  BOOKING_CHAT_SYSTEM_MESSAGE: 'BookingChatSystemMessage',
  PROCESS_GEMINI_CHAT: 'ProcessGeminiChat',
} as const;

export type QueueJobHandler = (event: OutboxEvent) => Promise<void>;

export class UnregisteredQueueJobHandlerError extends Error {
  constructor(public readonly eventName: string) {
    super(
      `No queue_job handler registered for event="${eventName || '<empty>'}". Keeping event in Outbox retry/deferred queue.`,
    );
    this.name = 'UnregisteredQueueJobHandlerError';
  }
}

@Injectable()
export class QueueJobRegistryService {
  private readonly logger = new Logger(QueueJobRegistryService.name);
  private readonly handlers = new Map<string, QueueJobHandler>();

  registerHandler(eventName: string, handler: QueueJobHandler): void {
    const normalized = String(eventName ?? '').trim();
    if (!normalized) {
      throw new Error('Queue job handler registration requires a non-empty eventName.');
    }
    this.handlers.set(normalized, handler);
  }

  unregisterHandler(eventName: string): void {
    this.handlers.delete(String(eventName ?? '').trim());
  }

  hasHandler(eventName: string): boolean {
    return this.handlers.has(String(eventName ?? '').trim());
  }

  getRegisteredEventNames(): string[] {
    return Array.from(this.handlers.keys());
  }

  async dispatch(event: OutboxEvent): Promise<void> {
    const eventName = String(event.event_name ?? '').trim();
    const handler = eventName ? this.handlers.get(eventName) : undefined;

    if (!handler) {
      this.logger.warn(
        `[OUTBOX_QUEUE_JOB_DEFERRED] event=${eventName || '<empty>'} key=${event.idempotency_key} waiting for handler registration`,
      );
      throw new UnregisteredQueueJobHandlerError(eventName);
    }

    await handler(event);
  }
}
