import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';

export interface FieldError {
  field: string;
  message: string;
}

/** The one error shape every API response uses. */
export interface ErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details: FieldError[];
  /** Machine-readable reason the client acts on, e.g. MFA_REQUIRED or PASSWORD_CHANGE_REQUIRED. */
  code?: string;
}

const REASONS: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  410: 'Gone',
  413: 'Payload Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
};

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (res.headersSent) return;

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const raw = exception.getResponse();
      let message = exception.message;
      let details: FieldError[] = [];
      let code: string | undefined;
      if (typeof raw === 'string') {
        message = raw;
      } else if (raw && typeof raw === 'object') {
        const r = raw as { message?: string | string[]; details?: FieldError[]; code?: unknown };
        if (Array.isArray(r.message)) message = r.message.join('; ');
        else if (r.message) message = r.message;
        if (Array.isArray(r.details)) details = r.details;
        if (typeof r.code === 'string') code = r.code;
      }
      if (status === 429) message = 'Too many attempts. Please wait a moment and try again.';
      const body: ErrorBody = { statusCode: status, error: REASONS[status] ?? 'Error', message, details };
      if (code) body.code = code;
      res.status(status).json(body);
      return;
    }

    this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    const body: ErrorBody = {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
      message: 'Something went wrong on our side. Please try again.',
      details: [],
    };
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json(body);
  }
}
