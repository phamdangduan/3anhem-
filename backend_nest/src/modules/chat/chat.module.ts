import { Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { AuthHooksService } from '../auth/auth-hooks.service';
import { AuthModule } from '../auth/auth.module';
import { BookingModule } from '../booking/booking.module';
import { CatalogModule } from '../catalog/catalog.module';
import { OutboxModule } from '../outbox/outbox.module';
import { QUEUE_JOB_EVENTS, QueueJobRegistryService } from '../outbox/queue-job-registry.service';
import { ProfileModule } from '../profile/profile.module';
import { ServiceModule } from '../service/service.module';
import { ChatWorkersService } from './chat-workers.service';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { ChatbotController } from './chatbot.controller';
import { FetchGeminiHttpClient, GEMINI_HTTP_CLIENT, GeminiService } from './gemini.service';
import { Conversation, ConversationSchema } from './schemas/conversation.schema';
import { Message, MessageSchema } from './schemas/message.schema';

@Module({
  imports: [
    DatabaseModule,
    OutboxModule,
    AuthModule,
    ProfileModule,
    CatalogModule,
    ServiceModule,
    BookingModule,
    MongooseModule.forFeature([
      { name: Conversation.name, schema: ConversationSchema },
      { name: Message.name, schema: MessageSchema },
    ]),
  ],
  controllers: [ChatController, ChatbotController],
  providers: [
    {
      provide: GEMINI_HTTP_CLIENT,
      useClass: FetchGeminiHttpClient,
    },
    GeminiService,
    ChatService,
    ChatWorkersService,
  ],
  exports: [ChatService, ChatWorkersService, GeminiService, MongooseModule],
})
export class ChatModule implements OnModuleInit {
  constructor(
    private readonly authHooks: AuthHooksService,
    private readonly queueJobRegistry: QueueJobRegistryService,
    private readonly chatService: ChatService,
    private readonly chatWorkers: ChatWorkersService,
  ) {}

  onModuleInit(): void {
    this.authHooks.registerBroadcastingChatAuthorizer((conversationId, userId) =>
      this.chatService.authorizePrivateChatChannel(conversationId, userId),
    );
    this.queueJobRegistry.registerHandler(QUEUE_JOB_EVENTS.BOOKING_CHAT_SYSTEM_MESSAGE, (event) =>
      this.chatWorkers.handleBookingChatSystemMessage(event),
    );
    this.queueJobRegistry.registerHandler(QUEUE_JOB_EVENTS.PROCESS_GEMINI_CHAT, (event) =>
      this.chatWorkers.handleProcessGeminiChat(event),
    );
  }
}
