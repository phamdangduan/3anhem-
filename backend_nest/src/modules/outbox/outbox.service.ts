import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { ClientSession, Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import {
  OutboxDispatchType,
  OutboxEvent,
  OutboxEventDocument,
} from './schemas/outbox-event.schema';

export interface EnqueueOutboxInput {
  idempotency_key: string;
  aggregate_type: string;
  aggregate_id: string;
  dispatch_type: OutboxDispatchType;
  channel?: string | string[] | null;
  event_name?: string | null;
  socket_id?: string | null;
  payload: Record<string, any>;
  max_attempts?: number;
}

@Injectable()
export class OutboxService {
  constructor(
    @InjectModel(OutboxEvent.name) private readonly outboxModel: Model<OutboxEventDocument>,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Append an outbox event strictly within the active MongoDB ACID transaction session.
   * Guarantees zero orphan notifications/emails if the business transaction rolls back.
   */
  async enqueue(
    session: ClientSession | null,
    input: EnqueueOutboxInput,
  ): Promise<OutboxEventDocument> {
    if (input.dispatch_type === 'soketi') {
      const hasChannel = Array.isArray(input.channel)
        ? input.channel.length > 0 && input.channel.length <= 100
        : typeof input.channel === 'string' && input.channel.trim().length > 0;
      if (!hasChannel || !input.event_name?.trim()) {
        throw new Error('Soketi outbox event requires valid channel(s) and non-empty event_name.');
      }
    }

    const normalizedSocketId =
      typeof input.socket_id === 'string' && /^\d+\.\d+$/.test(input.socket_id.trim())
        ? input.socket_id.trim()
        : null;

    const defaultMaxAttempts = this.configService.get<number>('OUTBOX_MAX_ATTEMPTS', 5);
    const now = new Date();
    const doc = new this.outboxModel({
      id: uuidv4(),
      idempotency_key: input.idempotency_key,
      aggregate_type: input.aggregate_type,
      aggregate_id: input.aggregate_id,
      dispatch_type: input.dispatch_type,
      channel: input.channel ?? null,
      event_name: input.event_name ?? null,
      socket_id: normalizedSocketId,
      payload: input.payload,
      status: 'pending',
      attempts: 0,
      max_attempts: input.max_attempts ?? defaultMaxAttempts,
      next_retry_at: now,
      locked_at: null,
      last_error: null,
      created_at: now,
      processed_at: null,
    });

    await doc.save({ session: session ?? undefined });
    return doc;
  }
}
