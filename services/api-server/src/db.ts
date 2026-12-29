import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';
import type { Actor, Operation } from './http/contract';
import { found, Problem } from './http/errors';

export type Tx = Prisma.TransactionClient;
type WriteRequest = { actor: Actor; operation: Operation; key?: string; body: unknown; path: unknown };

export function fingerprint(req: WriteRequest) {
  const data = JSON.stringify([req.path, req.body ?? null], (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : value,
  );
  return createHash('sha256').update(data).digest('hex');
}

export function page(query: { limit?: number; offset?: number }) {
  return { take: query.limit ?? 20, skip: query.offset ?? 0 };
}

export function paged<T>(items: T[], total: number, range: { take: number; skip: number }) {
  return { items, total, limit: range.take, offset: range.skip };
}

@Injectable()
export class Db extends PrismaClient implements OnModuleDestroy {
  async onModuleDestroy() { await this.$disconnect(); }

  // Serialize only this owner's short writes. No network calls, image signing
  // or model inference while holding the lock. Replays observe committed rows.
  write<T>(req: WriteRequest, work: (tx: Tx) => Promise<T>): Promise<T> {
    const { actor, key, operation } = req;
    const userId = actor.userId;
    return this.$transaction(async tx => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "User" WHERE id = ${userId} AND role = ${actor.role}
        AND status = 'active' FOR UPDATE`;
      found(rows[0]);
      if (!key) return work(tx);
      const where = { userId, operation, key };
      const hash = fingerprint(req);
      const receipt = await tx.writeReceipt.findUnique({ where: { userId_operation_key: where } });
      if (receipt) {
        if (receipt.fingerprint !== hash) throw new Problem(409, 'IDEMPOTENCY_KEY_REUSED', '同一幂等键已用于不同的操作内容。');
        return receipt.result as T;
      }
      const result = await work(tx);
      await tx.writeReceipt.create({
        data: { ...where, fingerprint: hash, result: JSON.parse(JSON.stringify(result)) },
      });
      return result;
    });
  }
}
