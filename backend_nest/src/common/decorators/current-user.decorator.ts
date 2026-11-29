import { createParamDecorator, ExecutionContext, ForbiddenException } from '@nestjs/common';

export interface AuthRequestContext {
  firebaseUid: string;
  firebaseEmail: string | null;
  firebaseClaims: Record<string, any>;
  user: any | null;
}

export function requireAuthUserId(auth: AuthRequestContext | null | undefined): string {
  const userId = auth?.user?.id;
  if (!userId) {
    throw new ForbiddenException({
      success: false,
      message: 'Không xác định được danh tính người dùng.',
    });
  }
  return userId;
}

export const CurrentUser = createParamDecorator(
  (data: keyof AuthRequestContext | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const authCtx: AuthRequestContext | undefined = request.authContext;
    if (!authCtx) {
      return null;
    }
    return data ? authCtx[data] : authCtx;
  },
);
