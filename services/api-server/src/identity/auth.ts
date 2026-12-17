import { Controller, Injectable } from '@nestjs/common';
import type { User } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { config } from '../config';
import { Db } from '../db';
import { Actor, Api, Call, Input, Schema } from '../http/contract';
import { Problem, unavailable } from '../http/errors';

interface AuthUser {
  id: string;
  email?: string;
  is_anonymous?: boolean;
  user_metadata?: { display_name?: string };
}
interface AuthReply extends Partial<AuthUser> {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  user?: AuthUser;
  error_code?: string;
  msg?: string;
  error_description?: string;
}

export function userView({ userId, role, email, displayName }: Actor): Schema['CurrentUser'] {
  return { userId, role, email, displayName };
}

function actorOf(row: User): Actor {
  if (row.isAnonymous || row.status !== 'active' || (row.role !== 'member' && row.role !== 'quote_maintainer')) {
    throw new Problem(403, 'FORBIDDEN', '当前账号不可用。');
  }
  return {
    userId: row.id, role: row.role, email: row.email,
    displayName: row.displayName, authUserId: row.authUserId,
  };
}

@Injectable()
export class Identity {
  constructor(private readonly db: Db) {}

  private async auth(path: string, body?: object, token?: string): Promise<AuthReply> {
    const response = await fetch(config.supabase + '/auth/v1/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { apikey: config.anon, 'Content-Type': 'application/json',
        ...(token && { Authorization: 'Bearer ' + token }) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5500), redirect: 'error',
    }).catch(unavailable);
    if (response.status === 204) return {};
    const result: AuthReply = await response.json().catch(unavailable);
    if (response.ok) return result;
    if (response.status >= 500) unavailable();
    if (response.status === 429) throw new Problem(429, 'RATE_LIMITED', '操作过于频繁，请稍后重试。');
    if (result.error_code === 'email_not_confirmed') {
      throw new Problem(403, 'EMAIL_CONFIRMATION_REQUIRED', '请先完成邮箱确认。');
    }
    if (path === 'signup') throw new Problem(400, 'VALIDATION_ERROR', '注册未成功，请检查邮箱和密码。');
    if (path.includes('grant_type=password')) throw new Problem(401, 'INVALID_CREDENTIALS', '邮箱或密码错误。');
    if (path.includes('refresh_token')) throw new Problem(401, 'INVALID_REFRESH_TOKEN', '请重新登录。');
    if (/expired/i.test([result.msg, result.error_description, result.error_code].join(' '))) {
      throw new Problem(401, 'TOKEN_EXPIRED', '登录令牌已过期，请刷新会话。');
    }
    throw new Problem(401, 'UNAUTHENTICATED', '当前登录已失效。');
  }

  async identify(token: string) {
    if (!token) throw new Problem(401, 'UNAUTHENTICATED', '请先登录。');
    const user = await this.auth('user', undefined, token);
    if (!user.id || user.is_anonymous) throw new Problem(401, 'UNAUTHENTICATED', '请使用成员账号登录。');
    const row = await this.db.user.findUnique({ where: { authUserId: user.id } });
    if (!row) throw new Problem(401, 'UNAUTHENTICATED', '请重新登录以同步账号。');
    return actorOf(row);
  }

  async session(path: string, credentials: object, displayName?: string): Promise<Schema['RegisterResult']> {
    const reply = await this.auth(path, credentials);
    const user = reply.user ?? reply;
    if (!user.id || user.is_anonymous) unavailable();
    const authUserId = user.id;
    const name = user.user_metadata?.display_name;
    const row = await this.db.user.upsert({
      where: { authUserId },
      create: { id: randomUUID(), authUserId, email: user.email ?? null,
        displayName: displayName ?? (typeof name === 'string' ? name.slice(0, 80) || null : null) },
      // Never import authorization data from user-editable Auth metadata.
      update: { email: user.email ?? null },
    }).catch(() => { throw new Problem(503, 'USER_SYNC_FAILED', '无法同步账号，请稍后登录。'); });
    const profile = userView(actorOf(row));
    if (!reply.access_token && path === 'signup') {
      return { tokenType: 'Bearer', accessToken: null, refreshToken: null, expiresIn: null, confirmationRequired: true, user: profile };
    }
    if (!reply.access_token || !reply.refresh_token || !reply.expires_in) unavailable();
    return {
      tokenType: 'Bearer', accessToken: reply.access_token, refreshToken: reply.refresh_token,
      expiresIn: reply.expires_in, confirmationRequired: false, user: profile,
    };
  }

  async logout(token: string) {
    await this.auth('logout?scope=local', {}, token);
    return { loggedOut: true };
  }
}

@Controller()
export class AuthController {
  constructor(private readonly identity: Identity) {}

  @Api('register') register(@Input() { body }: Call<'register'>) {
    return this.identity.session('signup', {
      email: body.email, password: body.password, data: { display_name: body.displayName },
    }, body.displayName);
  }

  @Api('login') login(@Input() { body }: Call<'login'>) {
    return this.identity.session('token?grant_type=password', body);
  }

  @Api('refreshSession') refresh(@Input() { body }: Call<'refreshSession'>) {
    return this.identity.session('token?grant_type=refresh_token', { refresh_token: body.refreshToken });
  }

  @Api('getMe') me(@Input() { actor }: Call<'getMe'>) { return userView(actor); }

  @Api('logout') logout(@Input() { token }: Call<'logout'>) { return this.identity.logout(token); }
}
