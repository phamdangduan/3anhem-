import { Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { AuthHooksService } from '../auth/auth-hooks.service';
import { AuthModule } from '../auth/auth.module';
import { CatalogModule } from '../catalog/catalog.module';
import { CounterModule } from '../counter/counter.module';
import { OutboxModule } from '../outbox/outbox.module';
import { ServiceModule } from '../service/service.module';
import { Comment, CommentSchema } from './schemas/comment.schema';
import { Follow, FollowSchema } from './schemas/follow.schema';
import { Like, LikeSchema } from './schemas/like.schema';
import { Post, PostSchema } from './schemas/post.schema';
import {
  SocialNotification,
  SocialNotificationSchema,
} from './schemas/social-notification.schema';
import { SocialProfile, SocialProfileSchema } from './schemas/social-profile.schema';
import { Tag, TagSchema } from './schemas/tag.schema';
import { SocialLegacyPostController } from './social-legacy-post.controller';
import { SocialProfileController } from './social-profile.controller';
import { SocialController } from './social.controller';
import { SocialService } from './social.service';

@Module({
  imports: [
    DatabaseModule,
    CounterModule,
    OutboxModule,
    AuthModule,
    CatalogModule,
    ServiceModule,
    MongooseModule.forFeature([
      { name: SocialProfile.name, schema: SocialProfileSchema },
      { name: Tag.name, schema: TagSchema },
      { name: Post.name, schema: PostSchema },
      { name: Like.name, schema: LikeSchema },
      { name: Comment.name, schema: CommentSchema },
      { name: Follow.name, schema: FollowSchema },
      { name: SocialNotification.name, schema: SocialNotificationSchema },
    ]),
  ],
  controllers: [
    SocialProfileController,
    SocialController,
    SocialLegacyPostController,
  ],
  providers: [SocialService],
  exports: [SocialService, MongooseModule],
})
export class SocialModule implements OnModuleInit {
  constructor(
    private readonly authHooks: AuthHooksService,
    private readonly socialService: SocialService,
  ) {}

  onModuleInit(): void {
    this.authHooks.registerSocialProfileHydrator((userId) =>
      this.socialService.hydrateSocialProfile(userId),
    );
  }
}
