import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { OUTBOX_TRANSPORT, PusherOutboxTransport } from './outbox.dispatcher';
import {
  createNodemailerTransport,
  MAIL_TRANSPORT,
  OutboxMailService,
} from './outbox-mail.service';
import { OutboxRelayService } from './outbox-relay.service';
import { OutboxService } from './outbox.service';
import { QueueJobRegistryService } from './queue-job-registry.service';
import { OutboxEvent, OutboxEventSchema } from './schemas/outbox-event.schema';

@Module({
  imports: [
    DatabaseModule,
    MongooseModule.forFeature([{ name: OutboxEvent.name, schema: OutboxEventSchema }]),
  ],
  providers: [
    OutboxService,
    OutboxRelayService,
    {
      provide: MAIL_TRANSPORT,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => createNodemailerTransport(configService),
    },
    OutboxMailService,
    QueueJobRegistryService,
    {
      provide: OUTBOX_TRANSPORT,
      useClass: PusherOutboxTransport,
    },
  ],
  exports: [
    OutboxService,
    OutboxRelayService,
    OutboxMailService,
    QueueJobRegistryService,
    OUTBOX_TRANSPORT,
    MAIL_TRANSPORT,
  ],
})
export class OutboxModule {}
