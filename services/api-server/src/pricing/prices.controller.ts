import { Controller } from '@nestjs/common';
import { config } from '../config';
import { Db, Tx } from '../db';
import { Api, Call, Input, Schema } from '../http/contract';
import { found } from '../http/errors';
import { compareQuotes, snapshot } from './compare';

const evidence = config.evidenceMode === 'acceptance_fixture'
  ? { equals: 'simulated' } : { in: ['verified', 'historical'] };

async function maintenance(tx: Tx, id: string): Promise<Schema['QuoteMaintenance']> {
  const row = found(await tx.priceQuote.findFirst({
    where: { id, evidence }, include: { history: { orderBy: { changedAt: 'asc' } } },
  }));
  return { quote: snapshot(row), history: row.history.map(change => ({
    changeId: change.id, fromStatus: 'active', toStatus: 'invalid',
    reason: change.reason, changedAt: change.changedAt.toISOString(),
  })) };
}

@Controller()
export class PricesController {
  constructor(private readonly db: Db) {}

  @Api('comparePrices')
  compare(@Input() { actor, body: { variantId, couponMode = 'eligible_only' } }: Call<'comparePrices'>) {
    return this.db.$transaction(async tx => {
      const { productId } = found(await tx.productVariant.findUnique({
        where: { id: variantId }, select: { productId: true },
      }));
      const now = new Date();
      const rows = await tx.priceQuote.findMany({
        where: { productId, evidence }, orderBy: { id: 'asc' },
        include: { eligibility: {
          where: { userId: actor.userId, validUntil: { gt: now } }, select: { eligible: true },
        } },
      });
      return compareQuotes(rows, variantId, couponMode, config.evidenceMode, now);
    }, { isolationLevel: 'RepeatableRead' });
  }

  @Api('getQuoteForMaintenance')
  get(@Input() { path }: Call<'getQuoteForMaintenance'>) {
    return this.db.$transaction(tx => maintenance(tx, path.quoteId), { isolationLevel: 'RepeatableRead' });
  }

  @Api('invalidateQuote')
  invalidate(@Input() req: Call<'invalidateQuote'>) {
    const { actor: { userId }, path: { quoteId }, body } = req;
    return this.db.write(req, async tx => {
      // Multiple maintainers may invalidate at once. Only the writer that
      // actually performed the transition records a history entry.
      const result = await tx.priceQuote.updateMany({
        where: { id: quoteId, evidence, status: 'active' }, data: { status: 'invalid' },
      });
      if (result.count) await tx.quoteStatusChange.create({ data: { userId, quoteId, reason: body.reason } });
      return maintenance(tx, quoteId);
    });
  }
}
