import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { FirebaseAuthGuard } from './firebase-auth.guard';
import { InternalTokenGuard } from './internal-token.guard';

/**
 * Allows either an authenticated Firebase user OR an internal/n8n caller
 * governed by InternalTokenGuard (supports audit -> enforce migration).
 */
@Injectable()
export class InternalOrFirebaseGuard implements CanActivate {
  constructor(
    private readonly firebaseAuthGuard: FirebaseAuthGuard,
    private readonly internalTokenGuard: InternalTokenGuard,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const hasBearer = Boolean(request.headers?.authorization);

    if (hasBearer) {
      return this.firebaseAuthGuard.canActivate(context);
    }

    return this.internalTokenGuard.canActivate(context);
  }
}
