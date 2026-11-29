import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthRequestContext, CurrentUser } from '../../common/decorators/current-user.decorator';
import { FirebaseAuthGuard } from '../auth/guards/firebase-auth.guard';
import { SocialService } from './social.service';

@Controller('social')
@UseGuards(FirebaseAuthGuard)
export class SocialController {
  constructor(private readonly socialService: SocialService) {}

  // Static routes MUST be declared before parameterized `:userId` / `:id` routes
  @Get('profile/me')
  async getProfileMe(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    return this.socialService.getMyProfile(auth.firebaseUid);
  }

  @Get('users/search')
  async searchUsers(
    @CurrentUser() auth: AuthRequestContext,
    @Query('q') q?: string,
    @Query('limit') limit?: string,
    @Query('page') page?: string,
  ): Promise<Record<string, any>> {
    return this.socialService.searchUsers(auth.user, q, limit, page);
  }

  @Get('suggestions/users')
  async suggestUsers(@CurrentUser() auth: AuthRequestContext): Promise<Record<string, any>> {
    return this.socialService.getUserSuggestions(auth.user);
  }

  @Get('search/all')
  async searchAll(@Query('q') q?: string): Promise<Record<string, any>> {
    return this.socialService.searchAll(q);
  }

  @Get('tags/suggestions')
  async tagSuggestions(@Query('q') q?: string): Promise<Record<string, any>> {
    return this.socialService.getTagSuggestions(q);
  }

  @Get('notifications')
  async notifications(
    @CurrentUser() auth: AuthRequestContext,
    @Query('type') type?: string,
    @Query('page') page?: string,
  ): Promise<Record<string, any>> {
    return this.socialService.listNotifications(auth.user, type, page);
  }

  @Post('notifications/read-all')
  @HttpCode(HttpStatus.OK)
  async markAllNotificationsRead(
    @CurrentUser() auth: AuthRequestContext,
  ): Promise<Record<string, any>> {
    return this.socialService.markAllNotificationsRead(auth.user);
  }

  @Post('notifications/:id/read')
  @HttpCode(HttpStatus.OK)
  async markNotificationRead(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    return this.socialService.markNotificationRead(auth.user, id);
  }

  @Get('posts')
  async getPosts(
    @CurrentUser() auth: AuthRequestContext,
    @Query('q') q?: string,
    @Query('tag') tag?: string,
    @Query('location_id') location_id?: string,
    @Query('limit') limit?: string,
    @Query('page') page?: string,
    @Query('mode') mode?: string,
  ): Promise<Record<string, any>> {
    return this.socialService.getPostsIndex(auth.user, auth.firebaseUid, {
      q,
      tag,
      location_id,
      limit,
      page,
      mode,
    });
  }

  @Post('posts')
  @HttpCode(HttpStatus.CREATED)
  async createPost(
    @CurrentUser() auth: AuthRequestContext,
    @Body() body: Record<string, any>,
  ): Promise<Record<string, any>> {
    return this.socialService.createPost(auth.user, body);
  }

  @Post('posts/:postId/like')
  @HttpCode(HttpStatus.OK)
  async toggleLike(
    @CurrentUser() auth: AuthRequestContext,
    @Param('postId') postId: string,
  ): Promise<Record<string, any>> {
    return this.socialService.toggleLike(auth.user, postId);
  }

  @Get('posts/:postId/comments')
  async getComments(@Param('postId') postId: string): Promise<Record<string, any>> {
    return this.socialService.getPostComments(postId);
  }

  @Post('posts/:postId/comments')
  @HttpCode(HttpStatus.CREATED)
  async storeComment(
    @CurrentUser() auth: AuthRequestContext,
    @Param('postId') postId: string,
    @Body() body: Record<string, any>,
  ): Promise<Record<string, any>> {
    return this.socialService.storeComment(auth.user, auth.firebaseUid, postId, body);
  }

  @Get('posts/:id')
  async getPostDetail(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    return this.socialService.getPostDetail(auth.user, id);
  }

  @Delete('posts/:id')
  async deletePost(
    @CurrentUser() auth: AuthRequestContext,
    @Param('id') id: string,
  ): Promise<Record<string, any>> {
    return this.socialService.deletePost(auth.user, id);
  }

  @Post('users/:followingId/follow')
  @HttpCode(HttpStatus.OK)
  async toggleFollow(
    @CurrentUser() auth: AuthRequestContext,
    @Param('followingId') followingId: string,
  ): Promise<Record<string, any>> {
    return this.socialService.toggleFollow(auth.user, followingId);
  }

  @Get('users/:userId/followers')
  async getFollowers(
    @CurrentUser() auth: AuthRequestContext,
    @Param('userId') userId: string,
    @Query('per_page') per_page?: string,
    @Query('page') page?: string,
  ): Promise<Record<string, any>> {
    return this.socialService.getFollowers(auth.user, userId, per_page, page);
  }

  @Get('users/:userId/following')
  async getFollowing(
    @CurrentUser() auth: AuthRequestContext,
    @Param('userId') userId: string,
    @Query('per_page') per_page?: string,
    @Query('page') page?: string,
  ): Promise<Record<string, any>> {
    return this.socialService.getFollowing(auth.user, userId, per_page, page);
  }

  @Get('users/:userId/profile')
  async getOtherProfile(
    @CurrentUser() auth: AuthRequestContext,
    @Param('userId') userId: string,
  ): Promise<Record<string, any>> {
    return this.socialService.getOtherProfile(auth.user, userId);
  }

  @Get('users/:userId/posts')
  async getUserPosts(
    @CurrentUser() auth: AuthRequestContext,
    @Param('userId') userId: string,
    @Query('limit') limit?: string,
    @Query('page') page?: string,
  ): Promise<Record<string, any>> {
    return this.socialService.getUserPosts(auth.user, userId, limit, page);
  }

  @Get('users/:userId/replies')
  async getUserReplies(
    @Param('userId') userId: string,
    @Query('limit') limit?: string,
    @Query('page') page?: string,
  ): Promise<Record<string, any>> {
    return this.socialService.getUserReplies(userId, limit, page);
  }
}
