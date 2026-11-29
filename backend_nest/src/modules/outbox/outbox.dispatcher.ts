import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Pusher from 'pusher';
import { OutboxMailService } from './outbox-mail.service';
import { QueueJobRegistryService } from './queue-job-registry.service';
import { OutboxEvent } from './schemas/outbox-event.schema';

export const OUTBOX_TRANSPORT = Symbol('OUTBOX_TRANSPORT');

export interface OutboxTransport {
  dispatch(event: OutboxEvent): Promise<void>;
  authorizeChannel(channelName: string, socketId: string): Record<string, any>;
}

@Injectable()
export class PusherOutboxTransport implements OutboxTransport {
  private readonly pusher: Pusher;
  private readonly mailService: OutboxMailService;
  private readonly queueJobRegistry: QueueJobRegistryService;

  constructor(
    private readonly configService: ConfigService,
    @Optional() outboxMailService?: OutboxMailService,
    @Optional() queueJobRegistry?: QueueJobRegistryService,
  ) {
    const scheme = this.configService.get<string>('BROADCAST_SCHEME', 'http');
    this.pusher = new Pusher({
      appId: this.configService.get<string>('BROADCAST_APP_ID', 'stb_app'),
      key: this.configService.get<string>('BROADCAST_APP_KEY', 'stb_key_dev'),
      secret: this.configService.get<string>('BROADCAST_APP_SECRET', 'stb_secret_dev'),
      host: this.configService.get<string>('BROADCAST_HOST', '127.0.0.1'),
      port: String(this.configService.get<number>('BROADCAST_PORT', 8080)),
      useTLS: scheme === 'https',
      timeout: 10000,
    });
    this.mailService = outboxMailService ?? new OutboxMailService(configService);
    this.queueJobRegistry = queueJobRegistry ?? new QueueJobRegistryService();
  }

  async dispatch(event: OutboxEvent): Promise<void> {
    if (event.dispatch_type === 'soketi') {
      if (!event.channel || !event.event_name) {
        throw new Error(`Invalid soketi outbox event ${event.id}: missing channel or event_name`);
      }
      const socketId =
        typeof event.socket_id === 'string' && /^\d+\.\d+$/.test(event.socket_id.trim())
          ? event.socket_id.trim()
          : undefined;
      if (socketId) {
        await this.pusher.trigger(event.channel, event.event_name, event.payload, {
          socket_id: socketId,
        });
      } else {
        await this.pusher.trigger(event.channel, event.event_name, event.payload);
      }
      return;
    }

    if (event.dispatch_type === 'email') {
      await this.mailService.dispatchEmail(event);
      return;
    }

    if (event.dispatch_type === 'queue_job') {
      await this.queueJobRegistry.dispatch(event);
      return;
    }

    throw new Error(`Unsupported outbox dispatch_type "${String(event.dispatch_type)}" (${event.id}).`);
  }

  authorizeChannel(channelName: string, socketId: string): Record<string, any> {
    return this.pusher.authorizeChannel(socketId, channelName) as unknown as Record<string, any>;
  }
}

export { PusherOutboxTransport as OutboxDispatcher };
