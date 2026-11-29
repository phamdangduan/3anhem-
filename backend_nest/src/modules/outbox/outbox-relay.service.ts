import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { OUTBOX_TRANSPORT, OutboxTransport } from './outbox.dispatcher';
import { OutboxEvent, OutboxEventDocument } from './schemas/outbox-event.schema';

@Injectable()
export class OutboxRelayService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelayService.name);
  private timer: NodeJS.Timeout | null = null;
  private isPolling = false;

  constructor(
    @InjectModel(OutboxEvent.name) private readonly outboxModel: Model<OutboxEventDocument>,
    @Inject(OUTBOX_TRANSPORT) private readonly transport: OutboxTransport,
    private readonly configService: ConfigService,
  ) {}

  onModuleInit(): void {
    const enabled = this.configService.get<boolean>('OUTBOX_RELAY_ENABLED', true);
    if (!enabled) return;

    const intervalMs = this.configService.get<number>('OUTBOX_POLL_INTERVAL_MS', 1000);
    this.timer = setInterval(() => {
      if (this.isPolling) return;
      this.isPolling = true;
      void this.processBatchOnce()
        .catch((err) => this.logger.error(`Outbox poll cycle failed: ${(err as Error).message}`))
        .finally(() => {
          this.isPolling = false;
        });
    }, intervalMs);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async recoverStaleLocks(staleMs = 60_000): Promise<number> {
    const cutoff = new Date(Date.now() - staleMs);
    const res = await this.outboxModel.updateMany(
      {
        status: 'processing',
        locked_at: { $lt: cutoff },
      },
      {
        $set: {
          status: 'pending',
          locked_at: null,
          next_retry_at: new Date(),
        },
      },
    );
    return res.modifiedCount;
  }

  async processBatchOnce(limit = 20, baseBackoffMs = 5000): Promise<{
    sent: number;
    retried: number;
    dlq: number;
  }> {
    await this.recoverStaleLocks();

    let sent = 0;
    let retried = 0;
    let dlq = 0;

    for (let i = 0; i < limit; i++) {
      const now = new Date();
      const claimed = await this.outboxModel.findOneAndUpdate(
        {
          status: 'pending',
          next_retry_at: { $lte: now },
        },
        {
          $set: {
            status: 'processing',
            locked_at: now,
          },
        },
        {
          sort: { next_retry_at: 1, created_at: 1 },
          returnDocument: 'after',
        },
      );

      if (!claimed) {
        break;
      }

      try {
        await this.dispatchWithTimeout(claimed, 15_000);
        await this.outboxModel.updateOne(
          { _id: claimed._id, status: 'processing' },
          {
            $set: {
              status: 'sent',
              processed_at: new Date(),
              locked_at: null,
              last_error: null,
            },
          },
        );
        sent++;
      } catch (err) {
        const nextAttempts = claimed.attempts + 1;
        const errorMsg = err instanceof Error ? err.message : String(err);

        if (nextAttempts >= claimed.max_attempts) {
          await this.outboxModel.updateOne(
            { _id: claimed._id },
            {
              $set: {
                status: 'failed_dlq',
                attempts: nextAttempts,
                locked_at: null,
                last_error: errorMsg,
              },
            },
          );
          dlq++;
        } else {
          const delayMs = Math.min(1800_000, baseBackoffMs * Math.pow(2, nextAttempts - 1));
          await this.outboxModel.updateOne(
            { _id: claimed._id },
            {
              $set: {
                status: 'pending',
                attempts: nextAttempts,
                next_retry_at: new Date(Date.now() + delayMs),
                locked_at: null,
                last_error: errorMsg,
              },
            },
          );
          retried++;
        }
      }
    }

    return { sent, retried, dlq };
  }

  private async dispatchWithTimeout(event: OutboxEvent, timeoutMs: number): Promise<void> {
    let timerHandle: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.transport.dispatch(event),
        new Promise<never>((_, reject) => {
          timerHandle = setTimeout(
            () => reject(new Error(`Outbox dispatch timed out after ${timeoutMs}ms`)),
            timeoutMs,
          );
        }),
      ]);
    } finally {
      if (timerHandle) {
        clearTimeout(timerHandle);
      }
    }
  }
}
