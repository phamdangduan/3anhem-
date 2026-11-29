import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ChatService } from './chat.service';

@Controller('chat')
@UseGuards(FirebaseAuthGuard, RolesGuard)
@Roles('tourist', 'provider', 'admin')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Get('unread-count')
  async getUnreadCount(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    return this.chatService.getUnreadCount(String(auth.user.id));
  }

  @Get('conversations')
  async getConversations(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    return this.chatService.getConversations(String(auth.user.id));
  }

  @Get('conversations/:id/messages')
  async getMessages(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') conversationId: string,
    @Query('page') page?: string,
  ): Promise<Record<string, any>> {
    return this.chatService.getMessages(String(auth.user.id), conversationId, page);
  }

  @Post('messages')
  @HttpCode(HttpStatus.OK)
  async sendMessage(
    @CurrentUser() auth: AuthRequestContext,
    @Body() body: Record<string, any>,
    @Headers('x-socket-id') socketId?: string,
  ): Promise<Record<string, any>> {
    return this.chatService.sendMessage(String(auth.user.id), body, socketId);
  }
}
