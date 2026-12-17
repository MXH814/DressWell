import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';

export class Problem extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: object) {
    super(message);
  }
}

export function invalid(field: string, message: string): never {
  throw new Problem(400, 'VALIDATION_ERROR', message, { fields: [{ field, message }] });
}

export function found<T>(value: T | undefined | null): T {
  if (value == null) throw new Problem(404, 'RESOURCE_NOT_FOUND', '资源不存在或不可访问。');
  return value;
}

export function unavailable(): never {
  throw new Problem(503, 'SERVICE_UNAVAILABLE', '服务暂时不可用，请稍后重试。');
}

export function requestId(res: Response): string {
  if (!res.locals.requestId) {
    res.locals.requestId = randomUUID();
    res.set('X-Request-Id', res.locals.requestId);
  }
  return res.locals.requestId;
}

@Catch()
export class ApiErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (res.headersSent) return;
    const id = requestId(res);
    let failure: Problem;
    if (error instanceof Problem) failure = error;
    else if (error instanceof HttpException && error.getStatus() < 500) {
      failure = error.getStatus() === 404
        ? new Problem(404, 'RESOURCE_NOT_FOUND', '未找到该资源。')
        : new Problem(400, 'VALIDATION_ERROR', '请检查请求格式。');
    } else {
      // Keep identifiers for diagnostics without logging JWTs, SQL or private payloads.
      console.error({ requestId: id, kind: error instanceof Error ? error.name : 'unknown' });
      failure = new Problem(503, 'SERVICE_UNAVAILABLE', '服务暂时不可用，请稍后重试。');
    }
    if (failure.status === 429) res.set('Retry-After', '30');
    const { status, code, message, details } = failure;
    res.set('Cache-Control', 'private, no-store').status(status).json({
      success: false, requestId: id, data: null, error: { code, message, details },
    });
  }
}
