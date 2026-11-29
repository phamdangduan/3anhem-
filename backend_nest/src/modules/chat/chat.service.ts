import {
  BadRequestException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { escapeRegExp, resolveMediaUrl, toIsoTimestamp } from '../../common/utils/string.util';
import { MongoTransactionRunner } from '../../database/mongo-transaction.runner';
import { User, UserDocument } from '../auth/schemas/user.schema';
import { Booking, BookingDocument } from '../booking/schemas/booking.schema';
import { Location, LocationDocument } from '../catalog/schemas/location.schema';
import { OutboxService } from '../outbox/outbox.service';
import { QUEUE_JOB_EVENTS } from '../outbox/queue-job-registry.service';
import {
  ProviderProfile,
  ProviderProfileDocument,
} from '../profile/schemas/provider-profile.schema';
import { Service, ServiceDocument } from '../service/schemas/service.schema';
import {
  GEMINI_BOT_FALLBACK_PROFILE,
  GEMINI_BOT_USER_ID,
  GEMINI_WELCOME_MESSAGE,
  normalizeConversationUsers,
} from './chat.constants';
import { parseSendMessagePayload } from './dto/chat.dto';
import { Conversation, ConversationDocument } from './schemas/conversation.schema';
import { Message, MessageDocument, serializeMessage } from './schemas/message.schema';

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);
  private readonly appUrl: string;

  constructor(
    @InjectModel(Conversation.name)
    private readonly conversationModel: Model<ConversationDocument>,
    @InjectModel(Message.name) private readonly messageModel: Model<MessageDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(ProviderProfile.name)
    private readonly providerProfileModel: Model<ProviderProfileDocument>,
    @InjectModel(Booking.name) private readonly bookingModel: Model<BookingDocument>,
    @InjectModel(Service.name) private readonly serviceModel: Model<ServiceDocument>,
    @InjectModel(Location.name) private readonly locationModel: Model<LocationDocument>,
    private readonly outboxService: OutboxService,
    private readonly transactionRunner: MongoTransactionRunner,
    private readonly configService: ConfigService,
  ) {
    this.appUrl = this.configService.get<string>('APP_URL', '');
  }

  /**
   * Authorizer callback hooked into AuthHooksService for `private-chat.<conversationId>`.
   * Verifies conversation existence and membership cleanly without AuthModule -> ChatModule imports.
   */
  async authorizePrivateChatChannel(conversationId: string, userId: string): Promise<boolean> {
    const trimmedConvId = String(conversationId ?? '').trim();
    if (!trimmedConvId || !userId) {
      return false;
    }

    const conversation = await this.conversationModel
      .findOne({ id: trimmedConvId }, { user_one: 1, user_two: 1 })
      .lean();
    if (!conversation) {
      return false;
    }

    return conversation.user_one === userId || conversation.user_two === userId;
  }

  async getUnreadCount(userId: string): Promise<Record<string, any>> {
    const convDocs = await this.conversationModel
      .find({ $or: [{ user_one: userId }, { user_two: userId }] }, { id: 1 })
      .lean();

    if (convDocs.length === 0) {
      return {
        success: true,
        data: { unread_count: 0 },
      };
    }

    const conversationIds = convDocs.map((c) => c.id);
    const unreadCount = await this.messageModel.countDocuments({
      conversation_id: { $in: conversationIds },
      sender_id: { $ne: userId },
      is_read: false,
    });

    return {
      success: true,
      data: { unread_count: unreadCount },
    };
  }

  async getConversations(userId: string): Promise<Record<string, any>> {
    try {
      if (userId !== GEMINI_BOT_USER_ID) {
        await this.ensureGeminiWelcomeConversation(userId);
      }

      const conversations = await this.conversationModel
        .find({ $or: [{ user_one: userId }, { user_two: userId }] })
        .sort({ last_message_at: -1, created_at: -1 })
        .lean();

      if (conversations.length === 0) {
        return {
          success: true,
          data: [],
        };
      }

      const conversationIds = conversations.map((c) => c.id);
      const otherUserIds = Array.from(
        new Set(
          conversations.map((c) => (c.user_one === userId ? c.user_two : c.user_one)).filter(Boolean),
        ),
      );

      const [users, providerProfiles, latestAgg] = await Promise.all([
        otherUserIds.length > 0 ? this.userModel.find({ id: { $in: otherUserIds } }).lean() : [],
        otherUserIds.length > 0
          ? this.providerProfileModel
              .find({ user_id: { $in: otherUserIds } }, { user_id: 1, business_name: 1 })
              .lean()
          : [],
        this.messageModel.aggregate([
          { $match: { conversation_id: { $in: conversationIds } } },
          { $sort: { created_at: -1, _id: -1 } },
          { $group: { _id: '$conversation_id', doc: { $first: '$$ROOT' } } },
        ]),
      ]);

      const userMap = new Map(users.map((u) => [u.id, u]));
      const providerMap = new Map(providerProfiles.map((p) => [p.user_id, p]));
      const lastMsgMap = new Map<string, Partial<Message>>(
        latestAgg.map((row: any) => [String(row._id), row.doc as Partial<Message>]),
      );

      const formatted = conversations.map((conv) => {
        const otherId = conv.user_one === userId ? conv.user_two : conv.user_one;
        const rawOther = userMap.get(otherId) ?? null;
        const providerProfile = providerMap.get(otherId) ?? null;
        const businessName = providerProfile?.business_name ?? null;

        let otherUser: Record<string, any> | null = null;
        if (rawOther) {
          otherUser = {
            id: rawOther.id,
            display_name: rawOther.display_name,
            avatar_url: resolveMediaUrl(rawOther.avatar_url ?? null, this.appUrl),
            provider_profile: providerProfile
              ? {
                  user_id: providerProfile.user_id,
                  business_name: providerProfile.business_name,
                }
              : null,
          };
        } else if (otherId === GEMINI_BOT_USER_ID) {
          otherUser = {
            ...GEMINI_BOT_FALLBACK_PROFILE,
          };
        }

        return {
          id: conv.id,
          other_user: otherUser,
          business_name: businessName,
          last_message: serializeMessage(lastMsgMap.get(conv.id) ?? null),
          last_message_at: toIsoTimestamp(conv.last_message_at),
        };
      });

      return {
        success: true,
        data: formatted,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Lỗi không xác định';
      this.logger.error(`getConversations error: ${message}`);
      throw new InternalServerErrorException({
        success: false,
        message: `Lỗi server: ${message}`,
      });
    }
  }

  async getMessages(
    userId: string,
    conversationId: string,
    pageParam?: string,
  ): Promise<Record<string, any>> {
    try {
      const conversation = await this.conversationModel.findOne({ id: conversationId }).lean();
      if (
        !conversation ||
        (conversation.user_one !== userId && conversation.user_two !== userId)
      ) {
        throw new NotFoundException({
          success: false,
          message: 'Không tìm thấy hội thoại',
        });
      }

      // Mark unread messages sent by the other participant as read
      await this.messageModel.updateMany(
        {
          conversation_id: conversationId,
          sender_id: { $ne: userId },
          is_read: false,
        },
        {
          $set: { is_read: true },
        },
      );

      const perPage = 50;
      const page = Math.max(1, Number.parseInt(String(pageParam ?? '1'), 10) || 1);
      const skip = (page - 1) * perPage;

      const [total, items] = await Promise.all([
        this.messageModel.countDocuments({ conversation_id: conversationId }),
        this.messageModel
          .find({ conversation_id: conversationId })
          .sort({ created_at: 1, _id: 1 })
          .skip(skip)
          .limit(perPage)
          .lean(),
      ]);

      return {
        success: true,
        data: items.map((m) => serializeMessage(m)),
        meta: {
          current_page: page,
          last_page: Math.max(1, Math.ceil(total / perPage)),
        },
      };
    } catch (err) {
      if (err instanceof HttpException) {
        throw err;
      }
      const message = err instanceof Error ? err.message : 'Lỗi không xác định';
      this.logger.error(`getMessages error: ${message}`);
      throw new InternalServerErrorException({
        success: false,
        message: `Lỗi server: ${message}`,
      });
    }
  }

  async sendMessage(
    userId: string,
    body: unknown,
    socketId?: string,
  ): Promise<Record<string, any>> {
    try {
      const parsed = parseSendMessagePayload(body);

      if (!parsed.conversation_id && parsed.recipient_id === userId) {
        throw new BadRequestException({
          success: false,
          message: 'Không thể tự gửi tin nhắn cho bản thân',
        });
      }

      const messageId = uuidv4();
      const newConversationId = uuidv4();

      const txResult = await this.transactionRunner.runInTransaction(async (session) => {
        const now = new Date();
        let conversation: Conversation | null = null;
        let isBotChat = false;

        if (!parsed.conversation_id) {
          const recipientId = parsed.recipient_id!;
          isBotChat = recipientId === GEMINI_BOT_USER_ID;
          conversation = await this.upsertConversationInSession(
            userId,
            recipientId,
            newConversationId,
            now,
            session,
          );
        } else {
          // Preserve P5-Q5 Laravel parity: supplied conversation_id checks existence only
          conversation = await this.conversationModel
            .findOneAndUpdate(
              { id: parsed.conversation_id },
              { $set: { last_message_at: now } },
              { session, returnDocument: 'after' },
            )
            .lean();

          if (!conversation) {
            throw new NotFoundException({
              success: false,
              message: 'Hội thoại không tồn tại',
            });
          }

          if (
            conversation.user_one === GEMINI_BOT_USER_ID ||
            conversation.user_two === GEMINI_BOT_USER_ID
          ) {
            isBotChat = true;
          }
        }

        const msgDoc = {
          id: messageId,
          conversation_id: conversation.id,
          sender_id: userId,
          content: parsed.content,
          is_read: false,
          created_at: now,
          updated_at: now,
        };
        await this.messageModel.create([msgDoc], { session });

        const recipientId =
          conversation.user_one === userId ? conversation.user_two : conversation.user_one;

        await this.outboxService.enqueue(session, {
          idempotency_key: `chat:message_sent:${messageId}`,
          aggregate_type: 'message',
          aggregate_id: messageId,
          dispatch_type: 'soketi',
          channel: [`chat.${conversation.id}`, `private-User.${recipientId}`],
          event_name: 'MessageSent',
          socket_id: socketId ?? null,
          payload: {
            id: messageId,
            conversation_id: conversation.id,
            sender_id: userId,
            content: parsed.content,
            is_read: false,
            created_at: now.toISOString(),
          },
        });

        if (isBotChat) {
          await this.outboxService.enqueue(session, {
            idempotency_key: `chat:process_gemini:${messageId}`,
            aggregate_type: 'gemini_chat',
            aggregate_id: messageId,
            dispatch_type: 'queue_job',
            event_name: QUEUE_JOB_EVENTS.PROCESS_GEMINI_CHAT,
            payload: {
              conversation_id: conversation.id,
              user_id: userId,
              trigger_message_id: messageId,
            },
          });
        }

        return {
          message: serializeMessage(msgDoc),
          conversationId: conversation.id,
        };
      });

      return {
        success: true,
        data: txResult.message,
        conversation_id: txResult.conversationId,
      };
    } catch (err) {
      if (err instanceof HttpException) {
        throw err;
      }
      const message = err instanceof Error ? err.message : 'Lỗi không xác định';
      this.logger.error(`sendMessage error: ${message}`);
      throw new InternalServerErrorException({
        success: false,
        message: `Lỗi server: ${message}`,
      });
    }
  }

  // ==================== INTERNAL CHATBOT TOOLS ====================

  async getChatbotUserBookings(userId: string): Promise<Record<string, any>> {
    const bookings = await this.bookingModel
      .find({ user_id: userId })
      .sort({ created_at: -1, _id: -1 })
      .limit(5)
      .lean();

    if (bookings.length === 0) {
      return {
        status: 'success',
        message: 'Người dùng chưa có đơn đặt chỗ nào.',
        data: [],
      };
    }

    const serviceIds = Array.from(
      new Set(bookings.map((b) => b.service_id).filter((id): id is string => Boolean(id))),
    );
    const services =
      serviceIds.length > 0
        ? await this.serviceModel
            .find({ id: { $in: serviceIds } }, { id: 1, name: 1, type: 1 })
            .lean()
        : [];
    const serviceMap = new Map(services.map((s) => [s.id, s]));

    return {
      status: 'success',
      data: bookings.map((b) => {
        const svc = serviceMap.get(b.service_id);
        return {
          booking_code: b.booking_code,
          service_name: svc?.name ?? null,
          service_type: svc?.type ?? null,
          status: b.status,
          payment_status: b.payment_status,
          total_amount: Number(b.total_amount ?? 0),
          check_in_date: b.check_in_date ?? null,
        };
      }),
    };
  }

  async searchChatbotServices(type?: string, location?: string): Promise<Record<string, any>> {
    const filter: Record<string, any> = {
      deleted_at: null,
      status: 'active',
    };

    const trimmedType = typeof type === 'string' ? type.trim() : '';
    if (trimmedType) {
      filter.type = trimmedType;
    }

    const trimmedLoc = typeof location === 'string' ? location.trim() : '';
    if (trimmedLoc) {
      const rx = new RegExp(escapeRegExp(trimmedLoc), 'i');
      const matchedLocations = await this.locationModel.find({ name: rx }, { id: 1 }).lean();
      if (matchedLocations.length === 0) {
        return {
          status: 'success',
          message: 'Không tìm thấy dịch vụ nào phù hợp.',
          data: [],
        };
      }
      filter.location_id = { $in: matchedLocations.map((l) => Number(l.id)) };
    }

    const services = await this.serviceModel
      .find(filter)
      .sort({ total_bookings: -1, created_at: -1 })
      .limit(5)
      .lean();

    if (services.length === 0) {
      return {
        status: 'success',
        message: 'Không tìm thấy dịch vụ nào phù hợp.',
        data: [],
      };
    }

    const locationIds = Array.from(
      new Set(
        services
          .map((s) => s.location_id)
          .filter((id): id is number => id !== null && id !== undefined)
          .map((id) => Number(id)),
      ),
    );
    const locations =
      locationIds.length > 0
        ? await this.locationModel.find({ id: { $in: locationIds } }, { id: 1, name: 1 }).lean()
        : [];
    const locationMap = new Map(locations.map((l) => [Number(l.id), l]));

    return {
      status: 'success',
      data: services.map((s) => ({
        id: s.id,
        slug: s.slug,
        name: s.name,
        type: s.type,
        location:
          s.location_id !== null && s.location_id !== undefined
            ? (locationMap.get(Number(s.location_id))?.name ?? 'N/A')
            : 'N/A',
        price: Number(s.base_price ?? 0),
      })),
    };
  }

  // ==================== SHARED HELPERS ====================

  async upsertConversationInSession(
    userA: string,
    userB: string,
    candidateConvId: string,
    now: Date,
    session?: ClientSession,
  ): Promise<Conversation> {
    const { user_one, user_two } = normalizeConversationUsers(userA, userB);

    const updated = await this.conversationModel
      .findOneAndUpdate(
        { user_one, user_two },
        {
          $setOnInsert: {
            id: candidateConvId,
            user_one,
            user_two,
          },
          $set: {
            last_message_at: now,
          },
        },
        {
          upsert: true,
          returnDocument: 'after',
          ...(session ? { session } : {}),
        },
      )
      .lean();

    return updated!;
  }

  private async ensureGeminiWelcomeConversation(userId: string): Promise<void> {
    const { user_one, user_two } = normalizeConversationUsers(userId, GEMINI_BOT_USER_ID);
    const existingConv = await this.conversationModel.findOne({ user_one, user_two }).lean();

    if (existingConv) {
      const existingMsg = await this.messageModel
        .findOne({ conversation_id: existingConv.id }, { id: 1 })
        .lean();
      if (existingMsg) {
        return;
      }
    }

    const candidateConvId = uuidv4();
    const welcomeMsgId = uuidv4();

    await this.transactionRunner.runInTransaction(async (session) => {
      const now = new Date();
      const conv = await this.conversationModel
        .findOneAndUpdate(
          { user_one, user_two },
          {
            $setOnInsert: {
              id: candidateConvId,
              user_one,
              user_two,
              last_message_at: now,
            },
          },
          { session, upsert: true, returnDocument: 'after' },
        )
        .lean();

      const hasMessage = await this.messageModel
        .findOne({ conversation_id: conv!.id }, { id: 1 })
        .session(session)
        .lean();

      if (!hasMessage) {
        await this.messageModel.create(
          [
            {
              id: welcomeMsgId,
              conversation_id: conv!.id,
              sender_id: GEMINI_BOT_USER_ID,
              content: GEMINI_WELCOME_MESSAGE,
              is_read: false,
              created_at: now,
              updated_at: now,
            },
          ],
          { session },
        );

        await this.conversationModel.updateOne(
          { id: conv!.id },
          { $set: { last_message_at: now } },
          { session },
        );
      }
    });
  }
}
