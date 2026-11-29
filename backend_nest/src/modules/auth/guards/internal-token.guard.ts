import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { InternalAuthMode } from '../../../config/env.validation';

export interface InternalAuditRecord {
  timestamp: string;
  method: string;
  path: string;
  sourceIp: string;
  userAgent: string;
  mode: InternalAuthMode;
  tokenStatus: 'valid' | 'valid_previous' | 'missing' | 'invalid';
}

@Injectable()
export class InternalTokenGuard implements CanActivate {
  private readonly logger = new Logger(InternalTokenGuard.name);

  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const mode = this.configService.get<InternalAuthMode>('INTERNAL_AUTH_MODE', 'audit');
    const primarySecret = this.configService.get<string>('INTERNAL_API_SECRET', '');
    const previousSecret = this.configService.get<string>('INTERNAL_API_SECRET_PREVIOUS', '');

    const rawHeader = request.headers?.['x-internal-token'];
    const token = Array.isArray(rawHeader) ? String(rawHeader[0] ?? '') : String(rawHeader ?? '');

    let tokenStatus: InternalAuditRecord['tokenStatus'] = 'missing';
    if (token.length > 0) {
      if (this.safeEquals(token, primarySecret)) {
        tokenStatus = 'valid';
      } else if (previousSecret && this.safeEquals(token, previousSecret)) {
        tokenStatus = 'valid_previous';
      } else {
        tokenStatus = 'invalid';
      }
    }

    if (tokenStatus === 'valid' || tokenStatus === 'valid_previous') {
      return true;
    }

    const auditRecord: InternalAuditRecord = {
      timestamp: new Date().toISOString(),
      method: String(request.method ?? 'UNKNOWN'),
      path: String(request.originalUrl ?? request.url ?? ''),
      sourceIp: String(request.ip ?? request.socket?.remoteAddress ?? 'unknown'),
      userAgent: String(request.headers?.['user-agent'] ?? 'unknown'),
      mode,
      tokenStatus,
    };

    if (mode === 'audit') {
      // Soft-audit phase: record caller telemetry WITHOUT breaking live n8n integrations
      this.logger.warn(`[INTERNAL_AUTH_AUDIT] ${JSON.stringify(auditRecord)}`);
      request.internalAuthAudit = auditRecord;
      return true;
    }

    this.logger.warn(`[INTERNAL_AUTH_BLOCKED] ${JSON.stringify(auditRecord)}`);
    throw new UnauthorizedException({
      success: false,
      message: 'Unauthorized: invalid or missing X-Internal-Token.',
    });
  }

  private safeEquals(provided: string, expected: string): boolean {
    if (!expected) return false;
    const providedBuf = Buffer.from(provided, 'utf8');
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (providedBuf.length !== expectedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(providedBuf, expectedBuf);
  }
}
