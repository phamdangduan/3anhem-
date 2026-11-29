import { Injectable, Logger, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as admin from 'firebase-admin';
import { v4 as uuidv4 } from 'uuid';
import { resolveAndValidateFirebaseCredentialsFile } from '../../config/env.validation';

export interface VerifiedFirebaseToken {
  uid: string;
  email: string | null;
  claims: Record<string, any>;
}

@Injectable()
export class FirebaseAdminService implements OnModuleInit {
  private readonly logger = new Logger(FirebaseAdminService.name);
  private firebaseAuth: admin.auth.Auth | null = null;
  private firebaseApp: admin.app.App | null = null;

  constructor(private readonly configService: ConfigService) {}

  onModuleInit(): void {
    const nodeEnv = this.configService.get<string>('NODE_ENV', 'development');
    const allowDevJwt = this.configService.get<boolean>('ALLOW_INSECURE_DEV_JWT', false);
    const credPath = this.configService.get<string>('FIREBASE_CREDENTIALS_PATH', '');

    if (nodeEnv === 'production') {
      if (allowDevJwt) {
        throw new Error(
          'FATAL SECURITY ERROR: ALLOW_INSECURE_DEV_JWT is prohibited when NODE_ENV=production.',
        );
      }
      const { serviceAccount } = resolveAndValidateFirebaseCredentialsFile(credPath);
      this.initializeApp(serviceAccount);
      return;
    }

    if (!allowDevJwt) {
      const { serviceAccount } = resolveAndValidateFirebaseCredentialsFile(credPath);
      this.initializeApp(serviceAccount);
      return;
    }

    // Development / test with explicit ALLOW_INSECURE_DEV_JWT=true
    try {
      const { serviceAccount } = resolveAndValidateFirebaseCredentialsFile(credPath);
      this.initializeApp(serviceAccount);
    } catch (err) {
      this.firebaseAuth = null;
      this.logger.warn(
        `[SECURITY WARN] Firebase Admin SDK unavailable (${(err as Error).message}). Insecure dev JWT decode fallback is enabled because NODE_ENV=${nodeEnv} and ALLOW_INSECURE_DEV_JWT=true.`,
      );
    }
  }

  private initializeApp(serviceAccount: Record<string, any>): void {
    const appName = `stb-firebase-${uuidv4()}`;
    this.firebaseApp = admin.initializeApp(
      {
        credential: admin.credential.cert(serviceAccount as admin.ServiceAccount),
      },
      appName,
    );
    this.firebaseAuth = this.firebaseApp.auth();
  }

  async verifyIdToken(bearerToken: string): Promise<VerifiedFirebaseToken> {
    const nodeEnv = this.configService.get<string>('NODE_ENV', 'development');
    const allowDevJwt = this.configService.get<boolean>('ALLOW_INSECURE_DEV_JWT', false);

    if (this.firebaseAuth) {
      try {
        const decoded = await this.firebaseAuth.verifyIdToken(bearerToken, true);
        return {
          uid: decoded.sub || decoded.uid,
          email: typeof decoded.email === 'string' ? decoded.email : null,
          claims: decoded as Record<string, any>,
        };
      } catch (err: any) {
        const code = String(err?.code ?? '');
        if (code === 'auth/id-token-revoked') {
          throw new UnauthorizedException({
            success: false,
            message: 'Token đã bị thu hồi. Vui lòng đăng nhập lại.',
          });
        }
        throw new UnauthorizedException({
          success: false,
          message: `Token không hợp lệ: ${err?.message ?? 'Verification failed'}`,
        });
      }
    }

    // Strict defense-in-depth: never allow fallback outside explicit non-prod opt-in
    if (nodeEnv === 'production' || !allowDevJwt) {
      throw new UnauthorizedException({
        success: false,
        message: 'Firebase verifier is not initialized in strict mode.',
      });
    }

    return this.decodeInsecureDevJwt(bearerToken);
  }

  private decodeInsecureDevJwt(token: string): VerifiedFirebaseToken {
    const parts = token.split('.');
    if (parts.length < 2) {
      throw new UnauthorizedException({
        success: false,
        message: 'Token không hợp lệ: malformed JWT structure.',
      });
    }

    try {
      const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const jsonStr = Buffer.from(normalized, 'base64').toString('utf8');
      const parsed = JSON.parse(jsonStr) as Record<string, any>;

      if (!parsed || typeof parsed.sub !== 'string' || !parsed.sub.trim()) {
        throw new Error('Missing sub claim');
      }

      return {
        uid: parsed.sub.trim(),
        email: typeof parsed.email === 'string' ? parsed.email : null,
        claims: parsed,
      };
    } catch (err) {
      throw new UnauthorizedException({
        success: false,
        message: `Token không hợp lệ: ${(err as Error).message}`,
      });
    }
  }
}
