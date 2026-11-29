import { ConflictException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { UserRole } from '../../common/decorators/roles.decorator';
import { RedisService } from '../../redis/redis.service';
import { User, UserDocument } from './schemas/user.schema';

export interface SyncFirebaseInput {
  uid: string;
  email: string;
  emailVerified?: boolean;
  name?: string | null;
  picture?: string | null;
  role?: 'tourist' | 'provider';
}

export interface SyncFirebaseResult {
  user: UserDocument;
  isNewUser: boolean;
}

function nonEmptyTrimmed(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly redisService: RedisService,
  ) {}

  /**
   * Sync user identity from Firebase into MongoDB `users`.
   * IMPORTANT (MASTER_MIGRATION_PLAN v3.3 - Cổng A):
   * - Never automatically creates a Wallet or grants 50,000,000 VND for new users.
   * - Preserves existing role & status when user already exists.
   * - Prevents account takeover when binding `firebase_uid` via email and handles concurrent double-sync cleanly.
   */
  async syncFirebaseUser(
    input: SyncFirebaseInput,
    session?: ClientSession,
  ): Promise<SyncFirebaseResult> {
    const firebaseUid = input.uid;
    const firebaseEmail = input.email;
    const requestedRole: UserRole = input.role ?? 'tourist';
    const cleanName = nonEmptyTrimmed(input.name);
    const cleanPicture = nonEmptyTrimmed(input.picture);

    let user = await this.userModel.findOne({ firebase_uid: firebaseUid }).session(session ?? null);

    if (!user && firebaseEmail) {
      const byEmail = await this.userModel
        .findOne({ email: firebaseEmail })
        .session(session ?? null);

      if (byEmail) {
        if (byEmail.firebase_uid && byEmail.firebase_uid !== firebaseUid) {
          throw new ConflictException({
            success: false,
            message: 'Email này đã được liên kết với một tài khoản Firebase khác.',
          });
        }
        if (input.emailVerified === false && !byEmail.firebase_uid) {
          throw new ConflictException({
            success: false,
            message: 'Vui lòng xác minh email trước khi liên kết tài khoản sẵn có.',
          });
        }
        const claimed = await this.userModel.findOneAndUpdate(
          { _id: byEmail._id, firebase_uid: null },
          { $set: { firebase_uid: firebaseUid } },
          { returnDocument: 'after', session: session ?? undefined },
        );
        if (!claimed) {
          throw new ConflictException({
            success: false,
            message: 'Email này đã được liên kết với một tài khoản Firebase khác.',
          });
        }
        await this.invalidateRoleCache(firebaseUid);
        user = claimed;
      }
    }

    if (!user) {
      const emailPrefix = nonEmptyTrimmed(firebaseEmail ? firebaseEmail.split('@')[0] : null);
      const displayName = cleanName ?? emailPrefix ?? 'Người dùng';

      try {
        const created = new this.userModel({
          id: uuidv4(),
          firebase_uid: firebaseUid,
          email: firebaseEmail,
          display_name: displayName,
          avatar_url: cleanPicture,
          role: requestedRole,
          status: 'active',
          social_active: false,
        });

        await created.save({ session: session ?? undefined });
        await this.invalidateRoleCache(firebaseUid);

        return { user: created, isNewUser: true };
      } catch (err: any) {
        // Handle React 19 StrictMode / concurrent double-signup race gracefully
        if (err?.code === 11000) {
          const raced = await this.userModel
            .findOne({ firebase_uid: firebaseUid })
            .session(session ?? null);
          if (raced) {
            return { user: raced, isNewUser: false };
          }
          const emailCollision = await this.userModel
            .findOne({ email: firebaseEmail })
            .session(session ?? null);
          if (emailCollision && emailCollision.firebase_uid !== firebaseUid) {
            throw new ConflictException({
              success: false,
              message: 'Email này đã được liên kết với một tài khoản Firebase khác.',
            });
          }
        }
        throw err;
      }
    }

    const nextDisplayName = cleanName ?? user.display_name;
    const nextAvatarUrl = cleanPicture ?? user.avatar_url;

    if (nextDisplayName !== user.display_name || nextAvatarUrl !== user.avatar_url) {
      user.display_name = nextDisplayName;
      user.avatar_url = nextAvatarUrl;
      await user.save({ session: session ?? undefined });
      await this.invalidateRoleCache(firebaseUid);
    }

    return { user, isNewUser: false };
  }

  async findByFirebaseUid(firebaseUid: string): Promise<UserDocument | null> {
    return this.userModel.findOne({ firebase_uid: firebaseUid });
  }

  async invalidateRoleCache(firebaseUid: string): Promise<void> {
    await this.redisService.del(`user_role_${firebaseUid}`);
  }
}
