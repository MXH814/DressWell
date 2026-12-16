import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { map, mergeMap } from 'rxjs';
import { Storage } from '../assets/storage';
import { Identity } from '../identity/auth';
import { API_OPERATION, Route } from './contract';
import { Problem, requestId } from './errors';

@Injectable()
export class ApiInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly identity: Identity,
    private readonly storage: Storage,
  ) {}

  async intercept(ctx: ExecutionContext, next: CallHandler) {
    const route = this.reflector.get<Route>(API_OPERATION, ctx.getHandler());
    const req = ctx.switchToHttp().getRequest<Request & { call: unknown }>();
    const res = ctx.switchToHttp().getResponse<Response>();
    res.set('Cache-Control', 'private, no-store');
    const id = requestId(res);
    const success = (data: unknown) => ({ success: true, requestId: id, data, error: null });
    if (!route) return next.handle().pipe(map(success));
    const token = /^Bearer +([^\s]+)$/i.exec(req.get('Authorization') ?? '')?.[1] ?? '';
    const actor = route.role === 'public' ? undefined : await this.identity.identify(token);
    if (actor && route.role !== 'authenticated' && actor.role !== route.role) {
      throw new Problem(403, 'FORBIDDEN', '该账号无权执行此操作。');
    }
    const input = route.read(req);
    req.call = { ...input, actor, token };
    return next.handle().pipe(mergeMap(async data => {
      if (actor) {
        const strict = input.operation === 'signImageReads' || input.operation === 'completeImageUpload';
        await this.storage.signReferences(data, actor, strict);
      }
      return success(data);
    }));
  }
}
