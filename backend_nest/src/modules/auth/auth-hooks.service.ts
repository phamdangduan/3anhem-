import { Injectable } from '@nestjs/common';
import { UserDocument } from './schemas/user.schema';

export type TouristProfileHydrator = (userId: string) => Promise<Record<string, any> | null>;
export type SocialProfileHydrator = (userId: string) => Promise<Record<string, any> | null>;
export type RoleChangedToProviderHandler = (user: UserDocument) => Promise<void>;
export type BroadcastingChatAuthorizer = (
  conversationId: string,
  userId: string,
) => Promise<boolean>;

/**
 * Decoupled hook registry inside AuthModule (Wave 1) allowing Wave 2 profile
 * and Wave 4 Phase 5 modules to plug in hydration and channel authorization
 * cleanly without creating circular module imports.
 */
@Injectable()
export class AuthHooksService {
  private profileHydrator: TouristProfileHydrator | null = null;
  private socialProfileHydrator: SocialProfileHydrator | null = null;
  private roleChangedToProviderHandler: RoleChangedToProviderHandler | null = null;
  private broadcastingChatAuthorizer: BroadcastingChatAuthorizer | null = null;

  registerProfileHydrator(handler: TouristProfileHydrator): void {
    this.profileHydrator = handler;
  }

  registerSocialProfileHydrator(handler: SocialProfileHydrator): void {
    this.socialProfileHydrator = handler;
  }

  registerRoleChangedToProviderHandler(handler: RoleChangedToProviderHandler): void {
    this.roleChangedToProviderHandler = handler;
  }

  registerBroadcastingChatAuthorizer(handler: BroadcastingChatAuthorizer): void {
    this.broadcastingChatAuthorizer = handler;
  }

  async hydrateTouristProfile(userId: string): Promise<Record<string, any> | null> {
    if (!this.profileHydrator) {
      return null;
    }
    return this.profileHydrator(userId);
  }

  async hydrateSocialProfile(userId: string): Promise<Record<string, any> | null> {
    if (!this.socialProfileHydrator) {
      return null;
    }
    return this.socialProfileHydrator(userId);
  }

  async notifyRoleChangedToProvider(user: UserDocument): Promise<void> {
    if (!this.roleChangedToProviderHandler) {
      return;
    }
    await this.roleChangedToProviderHandler(user);
  }

  async authorizeChatChannel(conversationId: string, userId: string): Promise<boolean> {
    if (!this.broadcastingChatAuthorizer) {
      return false;
    }
    return this.broadcastingChatAuthorizer(conversationId, userId);
  }
}
