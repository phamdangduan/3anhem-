import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InternalTokenGuard } from '../auth/guards/internal-token.guard';
import { ChatService } from './chat.service';

@Controller('internal/chatbot')
@UseGuards(InternalTokenGuard)
export class ChatbotController {
  constructor(private readonly chatService: ChatService) {}

  /**
   * Preserves both Laravel `GET /api/internal/chatbot/bookings/:userId` (routes/api.php)
   * and Wave 5.4 spec `POST /api/internal/chatbot/bookings/:userId` returning HTTP 200.
   */
  @Get('bookings/:userId')
  async getUserBookingsGet(@Param('userId') userId: string): Promise<Record<string, any>> {
    return this.chatService.getChatbotUserBookings(userId);
  }

  @Post('bookings/:userId')
  @HttpCode(HttpStatus.OK)
  async getUserBookingsPost(@Param('userId') userId: string): Promise<Record<string, any>> {
    return this.chatService.getChatbotUserBookings(userId);
  }

  @Get('services')
  async searchServices(
    @Query('type') type?: string,
    @Query('location') location?: string,
  ): Promise<Record<string, any>> {
    return this.chatService.searchChatbotServices(type, location);
  }
}
