import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { escapeRegExp } from '../../common/utils/string.util';
import { MongoTransactionRunner } from '../../database/mongo-transaction.runner';
import { User, UserDocument } from '../auth/schemas/user.schema';
import { Booking, BookingDocument } from '../booking/schemas/booking.schema';
import { OutboxService } from '../outbox/outbox.service';
import { OutboxEvent } from '../outbox/schemas/outbox-event.schema';
import { Service, ServiceDocument } from '../service/schemas/service.schema';
import {
  deterministicUuidFromKey,
  formatDateDdMmYyyy,
  formatVnThousandsComma,
  formatVnThousandsDot,
  GEMINI_BOT_USER_ID,
  normalizeConversationUsers,
} from './chat.constants';
import { GeminiService } from './gemini.service';
import { Conversation, ConversationDocument } from './schemas/conversation.schema';
import { Message, MessageDocument } from './schemas/message.schema';

const MAX_GEMINI_FUNCTION_LOOPS = 3;

const GEMINI_SYSTEM_INSTRUCTION =
  "Bạn là nhân viên CSKH xuất sắc của SocialTravelBooking. Giọng điệu ấm áp, chuyên nghiệp, luôn xưng hô 'Chúng tôi' và 'Bạn' (hoặc tùy theo xưng hô của khách).\n" +
  'Nhiệm vụ: Giải đáp thắc mắc, kiểm tra lịch sử đặt phòng/tour của khách, và gợi ý dịch vụ du lịch.\n' +
  'Khi khách hỏi về đơn hàng, hãy gọi hàm search_user_bookings. Nếu khách hỏi về 1 đơn cụ thể, hãy kiểm tra danh sách xem có không, nếu không có hãy yêu cầu mã đơn.\n' +
  'Khi khách muốn tìm tour hoặc khách sạn, hãy gọi hàm search_services.\n' +
  'Tuyệt đối không tự bịa ra thông tin đơn đặt hàng hoặc tên khách sạn/tour không có thật trên hệ thống.\n' +
  'Tuy nhiên, BẠN ĐƯỢC PHÉP TỰ DO SÁNG TẠO VÀ GỢI Ý các lịch trình du lịch (itinerary), cẩm nang du lịch, và kinh nghiệm đi chơi cho khách nếu họ yêu cầu. Trong lúc lên lịch trình, bạn có thể gọi hàm search_services để lồng ghép các dịch vụ có thật vào lịch trình để tăng tính thuyết phục.';

const GEMINI_TOOLS = [
  {
    name: 'search_user_bookings',
    description:
      'Tìm kiếm đơn đặt phòng/tour của khách hàng hiện tại. Sử dụng khi khách hỏi về lịch sử đặt, thời gian check-in, trạng thái đơn.',
    parameters: {
      type: 'OBJECT',
      properties: {
        service_type: {
          type: 'STRING',
          description: 'Loại dịch vụ: "hotel", "tour", "homestay", "vehicle", hoặc "all"',
        },
        booking_code: {
          type: 'STRING',
          description: 'Mã đơn hàng cụ thể nếu khách có cung cấp (ví dụ: BKG-1234)',
        },
      },
    },
  },
  {
    name: 'search_services',
    description: 'Tìm kiếm các dịch vụ, tour, khách sạn trên hệ thống để giới thiệu cho khách.',
    parameters: {
      type: 'OBJECT',
      properties: {
        keyword: {
          type: 'STRING',
          description: 'Từ khóa tìm kiếm (ví dụ: "Phú Quốc", "Đà Lạt", "Khách sạn 5 sao")',
        },
        service_type: {
          type: 'STRING',
          description: 'Loại dịch vụ cần tìm: "hotel", "tour", "homestay", "vehicle", hoặc "all"',
        },
      },
    },
  },
];

@Injectable()
export class ChatWorkersService {
  private readonly logger = new Logger(ChatWorkersService.name);

  constructor(
    @InjectModel(Conversation.name)
    private readonly conversationModel: Model<ConversationDocument>,
    @InjectModel(Message.name) private readonly messageModel: Model<MessageDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Booking.name) private readonly bookingModel: Model<BookingDocument>,
    @InjectModel(Service.name) private readonly serviceModel: Model<ServiceDocument>,
    private readonly geminiService: GeminiService,
    private readonly outboxService: OutboxService,
    private readonly transactionRunner: MongoTransactionRunner,
  ) {}

  /**
   * Outbox `queue_job` consumer for Phase 3/4 `BookingChatSystemMessage` events.
   * Formats rich Laravel `ChatService` markdown (including `#BK-DETAIL-{code}`)
   * and atomically persists `Message` + enqueues `MessageSent` idempotently.
   */
  async handleBookingChatSystemMessage(event: OutboxEvent): Promise<void> {
    const payload = event.payload ?? {};
    const touristId = typeof payload.tourist_id === 'string' ? payload.tourist_id.trim() : '';
    const providerUserId =
      typeof payload.provider_user_id === 'string' ? payload.provider_user_id.trim() : '';

    if (!touristId || !providerUserId) {
      throw new Error(
        `Invalid BookingChatSystemMessage outbox payload (${event.id}): missing tourist_id or provider_user_id.`,
      );
    }

    const eventKey = event.idempotency_key || event.id;
    const messageId = deterministicUuidFromKey('booking_chat_msg', eventKey);

    const existingMsg = await this.messageModel.findOne({ id: messageId }, { id: 1 }).lean();
    if (existingMsg) {
      return;
    }

    const action = typeof payload.action === 'string' ? payload.action.trim() : '';
    const bookingId = typeof payload.booking_id === 'string' ? payload.booking_id.trim() : '';
    const booking = bookingId ? await this.bookingModel.findOne({ id: bookingId }).lean() : null;
    const service = booking?.service_id
      ? await this.serviceModel.findOne({ id: booking.service_id }, { id: 1, name: 1 }).lean()
      : null;

    const bookingCode =
      String(booking?.booking_code ?? payload.booking_code ?? '').trim() || bookingId || 'N/A';
    const serviceName = String(service?.name ?? 'Dịch vụ').trim();
    const totalAmount = Number(booking?.total_amount ?? 0);

    const { senderId, recipientId, content } = this.buildBookingChatContent(
      action,
      touristId,
      providerUserId,
      bookingCode,
      serviceName,
      totalAmount,
      typeof payload.content === 'string' ? payload.content : '',
    );

    const { user_one, user_two } = normalizeConversationUsers(touristId, providerUserId);
    const candidateConvId = uuidv4();

    await this.transactionRunner.runInTransaction(async (session) => {
      const alreadySaved = await this.messageModel
        .findOne({ id: messageId }, { id: 1 })
        .session(session)
        .lean();
      if (alreadySaved) {
        return;
      }

      const now = new Date();
      const conversation = await this.conversationModel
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
          { session, upsert: true, returnDocument: 'after' },
        )
        .lean();

      const msgDoc = {
        id: messageId,
        conversation_id: conversation!.id,
        sender_id: senderId,
        content,
        is_read: false,
        created_at: now,
        updated_at: now,
      };
      await this.messageModel.create([msgDoc], { session });

      await this.outboxService.enqueue(session, {
        idempotency_key: `chat:booking_msg_sent:${eventKey}`,
        aggregate_type: 'message',
        aggregate_id: messageId,
        dispatch_type: 'soketi',
        channel: [`chat.${conversation!.id}`, `private-User.${recipientId}`],
        event_name: 'MessageSent',
        payload: {
          id: messageId,
          conversation_id: conversation!.id,
          sender_id: senderId,
          content,
          is_read: false,
          created_at: now.toISOString(),
        },
      });
    });

    this.logger.log(`Automated message processed for booking ${bookingCode} (${action})`);
  }

  /**
   * Outbox `queue_job` consumer for `ProcessGeminiChat`.
   * Executes Gemini HTTP + up to 3 tool-calling loops strictly OUTSIDE MongoDB transactions,
   * then persists the bot reply + enqueues `MessageSent` in a fresh ACID transaction.
   */
  async handleProcessGeminiChat(event: OutboxEvent): Promise<void> {
    const payload = event.payload ?? {};
    const conversationId =
      typeof payload.conversation_id === 'string' ? payload.conversation_id.trim() : '';
    const userId = typeof payload.user_id === 'string' ? payload.user_id.trim() : '';

    if (!conversationId || !userId) {
      throw new Error(
        `Invalid ProcessGeminiChat outbox payload (${event.id}): missing conversation_id or user_id.`,
      );
    }

    const eventKey = event.idempotency_key || event.id;
    const botMessageId = deterministicUuidFromKey('gemini_bot_msg', eventKey);

    // Fast idempotency check before calling external Gemini API
    const existingBotMsg = await this.messageModel.findOne({ id: botMessageId }, { id: 1 }).lean();
    if (existingBotMsg) {
      return;
    }

    const [conversation, user] = await Promise.all([
      this.conversationModel.findOne({ id: conversationId }, { id: 1 }).lean(),
      this.userModel.findOne({ id: userId }, { id: 1 }).lean(),
    ]);

    if (!conversation || !user) {
      this.logger.error(
        `ProcessGeminiChat: Conversation or User not found (conversation_id=${conversationId}, user_id=${userId})`,
      );
      return;
    }

    // Read latest 15 messages (descending -> reverse to chronological) outside transaction
    const recentDesc = await this.messageModel
      .find({ conversation_id: conversationId })
      .sort({ created_at: -1, _id: -1 })
      .limit(15)
      .lean();
    const recentMessages = [...recentDesc].reverse();

    const contents: Array<Record<string, any>> = [];
    let lastRole: 'model' | 'user' | null = null;

    for (const msg of recentMessages) {
      const role: 'model' | 'user' = msg.sender_id === GEMINI_BOT_USER_ID ? 'model' : 'user';
      const text = String(msg.content ?? '');

      if (role === lastRole && contents.length > 0) {
        contents[contents.length - 1].parts[0].text += `\n${text}`;
      } else {
        contents.push({
          role,
          parts: [{ text }],
        });
        lastRole = role;
      }
    }

    let replyText = 'Xin lỗi, tôi đang gặp chút sự cố. Bạn vui lòng thử lại sau nhé.';
    let loopCount = 0;

    while (loopCount < MAX_GEMINI_FUNCTION_LOOPS) {
      const response = await this.geminiService.generateContent(
        GEMINI_SYSTEM_INSTRUCTION,
        contents,
        GEMINI_TOOLS,
      );

      if (typeof response === 'string') {
        replyText = response;
        break;
      }

      if ('error' in response) {
        replyText = response.error;
        break;
      }

      if ('functionCall' in response) {
        const functionCall = response.functionCall;
        const functionName = functionCall.name;
        const functionArgs = functionCall.args ?? {};

        const modelPart: Record<string, any> = { functionCall };
        if (response.thoughtSignature) {
          modelPart.thoughtSignature = response.thoughtSignature;
        }
        contents.push({
          role: 'model',
          parts: [modelPart],
        });

        let functionResult: Record<string, any>;
        if (functionName === 'search_user_bookings') {
          functionResult = await this.searchUserBookings(userId, functionArgs);
        } else if (functionName === 'search_services') {
          functionResult = await this.searchServices(functionArgs);
        } else {
          functionResult = { error: 'Function not found' };
        }

        contents.push({
          role: 'user',
          parts: [
            {
              functionResponse: {
                name: functionName,
                response: {
                  name: functionName,
                  content: functionResult,
                },
              },
            },
          ],
        });

        loopCount++;
        continue;
      }

      break;
    }

    // Save bot reply & enqueue Soketi MessageSent in a NEW transaction after external HTTP
    await this.transactionRunner.runInTransaction(async (session) => {
      const alreadySaved = await this.messageModel
        .findOne({ id: botMessageId }, { id: 1 })
        .session(session)
        .lean();
      if (alreadySaved) {
        return;
      }

      const now = new Date();
      const botMessageDoc = {
        id: botMessageId,
        conversation_id: conversationId,
        sender_id: GEMINI_BOT_USER_ID,
        content: replyText,
        is_read: false,
        created_at: now,
        updated_at: now,
      };
      await this.messageModel.create([botMessageDoc], { session });

      await this.conversationModel.updateOne(
        { id: conversationId },
        { $set: { last_message_at: now } },
        { session },
      );

      await this.outboxService.enqueue(session, {
        idempotency_key: `chat:gemini_msg_sent:${eventKey}`,
        aggregate_type: 'message',
        aggregate_id: botMessageId,
        dispatch_type: 'soketi',
        channel: [`chat.${conversationId}`, `private-User.${userId}`],
        event_name: 'MessageSent',
        payload: {
          id: botMessageId,
          conversation_id: conversationId,
          sender_id: GEMINI_BOT_USER_ID,
          content: replyText,
          is_read: false,
          created_at: now.toISOString(),
        },
      });
    });
  }

  private buildBookingChatContent(
    action: string,
    touristId: string,
    providerUserId: string,
    bookingCode: string,
    serviceName: string,
    totalAmount: number,
    fallbackContent: string,
  ): { senderId: string; recipientId: string; content: string } {
    switch (action) {
      case 'booking_confirmed':
        return {
          senderId: providerUserId,
          recipientId: touristId,
          content:
            `**Xác nhận thanh toán:** Chúc mừng bạn đã thanh toán thành công đơn hàng **#${bookingCode}**.\n\n` +
            `Chúng tôi đã nhận được số tiền ${formatVnThousandsComma(totalAmount)} VND cho dịch vụ: **${serviceName}**.\n\n` +
            `Trạng thái: **Đã xác nhận**\n` +
            `Bạn có thể xem chi tiết đơn hàng tại đây: **#BK-DETAIL-${bookingCode}**`,
        };
      case 'checkin_requested':
        return {
          senderId: touristId,
          recipientId: providerUserId,
          content:
            `**Yêu cầu Check-in:** Khách hàng đã gửi yêu cầu Check-in cho đơn hàng **#${bookingCode}**.\n\n` +
            `Dịch vụ: **${serviceName}**\n` +
            `Vui lòng xác nhận yêu cầu Check-in.\n` +
            `**#BK-DETAIL-${bookingCode}**`,
        };
      case 'checkin_undone':
        return {
          senderId: touristId,
          recipientId: providerUserId,
          content:
            `**Hủy yêu cầu Check-in:** Khách hàng đã hoàn tác yêu cầu Check-in cho đơn hàng **#${bookingCode}**.\n\n` +
            `Dịch vụ: **${serviceName}**\n` +
            `**#BK-DETAIL-${bookingCode}**`,
        };
      case 'checked_out':
        return {
          senderId: touristId,
          recipientId: providerUserId,
          content:
            `**Check-out:** Khách hàng đã Check-out thành công cho đơn hàng **#${bookingCode}**.\n\n` +
            `Dịch vụ: **${serviceName}**\n` +
            `Trạng thái đơn hàng đã chuyển sang Hoàn thành.\n` +
            `**#BK-DETAIL-${bookingCode}**`,
        };
      case 'checkin_confirmed':
        return {
          senderId: providerUserId,
          recipientId: touristId,
          content:
            `**Xác nhận Check-in:** Chào mừng bạn! Nhà cung cấp đã xác nhận Check-in cho đơn hàng **#${bookingCode}**.\n\n` +
            `Dịch vụ: **${serviceName}**\n` +
            `Trạng thái đơn hàng: **Đang lưu trú/Đang diễn ra**\n` +
            `**#BK-DETAIL-${bookingCode}**`,
        };
      default: {
        const baseText = fallbackContent.trim() || `Cập nhật đơn hàng #${bookingCode}`;
        const withTag = baseText.includes('#BK-DETAIL-')
          ? baseText
          : `${baseText}\n**#BK-DETAIL-${bookingCode}**`;
        return {
          senderId: providerUserId,
          recipientId: touristId,
          content: withTag,
        };
      }
    }
  }

  private getBookingStatusLabel(status: string): string {
    switch (status) {
      case 'pending':
        return 'Chờ xác nhận';
      case 'confirmed':
        return 'Đã xác nhận (Chưa Check-in)';
      case 'ongoing':
        return 'Đang diễn ra (Đã Check-in)';
      case 'completed':
        return 'Đã hoàn thành (Đã Check-out)';
      case 'cancelled':
        return 'Đã hủy';
      default:
        return status;
    }
  }

  private async searchUserBookings(
    userId: string,
    args: Record<string, any>,
  ): Promise<Record<string, any>> {
    const filter: Record<string, any> = { user_id: userId };

    if (typeof args.booking_code === 'string' && args.booking_code.trim().length > 0) {
      filter.booking_code = new RegExp(escapeRegExp(args.booking_code.trim()), 'i');
    }

    if (
      typeof args.service_type === 'string' &&
      args.service_type.trim().length > 0 &&
      args.service_type.trim() !== 'all'
    ) {
      const matchingServices = await this.serviceModel
        .find({ type: args.service_type.trim() }, { id: 1 })
        .lean();
      if (matchingServices.length === 0) {
        return { message: 'Không tìm thấy đơn hàng nào phù hợp với yêu cầu.' };
      }
      filter.service_id = { $in: matchingServices.map((s) => s.id) };
    }

    const bookings = await this.bookingModel
      .find(filter)
      .sort({ created_at: -1, _id: -1 })
      .limit(5)
      .lean();

    if (bookings.length === 0) {
      return { message: 'Không tìm thấy đơn hàng nào phù hợp với yêu cầu.' };
    }

    const serviceIds = Array.from(
      new Set(bookings.map((b) => b.service_id).filter((id): id is string => Boolean(id))),
    );
    const services =
      serviceIds.length > 0
        ? await this.serviceModel
            .find({ id: { $in: serviceIds } }, { id: 1, name: 1, type: 1, address: 1 })
            .lean()
        : [];
    const serviceMap = new Map(services.map((s) => [s.id, s]));

    return {
      bookings: bookings.map((b) => {
        const svc = serviceMap.get(b.service_id);
        return {
          booking_code: b.booking_code,
          service_name: svc?.name ?? 'Không xác định',
          service_type: svc?.type ?? 'Không xác định',
          status: this.getBookingStatusLabel(String(b.status ?? '')),
          check_in_date: formatDateDdMmYyyy(b.check_in_date),
          total_amount: `${formatVnThousandsDot(Number(b.total_amount ?? 0))} VNĐ`,
        };
      }),
    };
  }

  private async searchServices(args: Record<string, any>): Promise<Record<string, any>> {
    const filter: Record<string, any> = {
      deleted_at: null,
      status: 'active',
    };

    if (
      typeof args.service_type === 'string' &&
      args.service_type.trim().length > 0 &&
      args.service_type.trim() !== 'all'
    ) {
      filter.type = args.service_type.trim();
    }

    if (typeof args.keyword === 'string' && args.keyword.trim().length > 0) {
      const rx = new RegExp(escapeRegExp(args.keyword.trim()), 'i');
      filter.$or = [{ name: rx }, { address: rx }];
    }

    const services = await this.serviceModel
      .find(filter)
      .sort({ created_at: -1, _id: -1 })
      .limit(5)
      .lean();

    if (services.length === 0) {
      return { message: 'Không tìm thấy dịch vụ nào phù hợp với từ khóa.' };
    }

    return {
      services: services.map((s) => ({
        id: s.id,
        name: s.name,
        type: s.type,
        price: `${formatVnThousandsDot(Number(s.base_price ?? 0))} VNĐ`,
        address: s.address ?? '',
        rating: Number(s.rating_avg ?? 0),
      })),
    };
  }
}
