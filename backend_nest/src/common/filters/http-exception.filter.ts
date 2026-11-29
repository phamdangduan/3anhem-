import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();

      if (typeof body === 'object' && body !== null) {
        const record = body as Record<string, any>;
        // Preserve explicit Pusher / broadcasting auth shape ({ error: ... })
        if ('error' in record && !('success' in record)) {
          response.status(status).json(record);
          return;
        }
        // Preserve explicit { success: false, ... } payloads
        if ('success' in record) {
          response.status(status).json(record);
          return;
        }
        // Transform NestJS ValidationPipe array messages
        if (Array.isArray(record.message)) {
          response.status(status).json({
            success: false,
            message: record.message[0] ?? 'Dữ liệu không hợp lệ.',
            errors: record.message,
          });
          return;
        }
        response.status(status).json({
          success: false,
          message: String(record.message ?? exception.message),
        });
        return;
      }

      response.status(status).json({
        success: false,
        message: typeof body === 'string' ? body : exception.message,
      });
      return;
    }

    const message = exception instanceof Error ? exception.message : 'Internal Server Error';
    this.logger.error(`Unhandled exception: ${message}`, exception instanceof Error ? exception.stack : '');
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Lỗi hệ thống nội bộ.',
    });
  }
}
