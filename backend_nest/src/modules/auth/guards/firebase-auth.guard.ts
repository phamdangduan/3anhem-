import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator';
import { FirebaseAdminService } from '../firebase-admin.service';
import { User, UserDocument } from '../schemas/user.schema';

@Injectable()
export class FirebaseAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly firebaseAdminService: FirebaseAdminService,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const authHeader = String(request.headers?.authorization ?? '');
    const match = /^Bearer\s+(.+)$/i.exec(authHeader);

    if (!match || !match[1].trim()) {
      throw new UnauthorizedException({
        success: false,
        message: 'Token không được cung cấp.',
      });
    }

    const token = match[1].trim();
    const verified = await this.firebaseAdminService.verifyIdToken(token);

    let user = await this.userModel.findOne({ firebase_uid: verified.uid });
    if (!user && verified.email && verified.claims?.email_verified !== false) {
      // Only auto-bind migrated legacy PG users that have firebase_uid === null; never match another UID's account.
      user = await this.userModel.findOneAndUpdate(
        { email: verified.email, firebase_uid: null },
        { $set: { firebase_uid: verified.uid } },
        { returnDocument: 'after' },
      );
    }

    request.authContext = {
      firebaseUid: verified.uid,
      firebaseEmail: verified.email,
      firebaseClaims: verified.claims,
      user: user ?? null,
    };
    request.user = user ?? null;

    return true;
  }
}
