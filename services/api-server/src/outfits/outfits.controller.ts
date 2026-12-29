import { Controller } from '@nestjs/common';
import type { Outfit, TryOnFeedback } from '@prisma/client';
import { imageRef } from '../assets/storage';
import { Db, page, paged, Tx } from '../db';
import { Api, Call, Input, Schema } from '../http/contract';
import { found, invalid, Problem } from '../http/errors';
import { lockedSlot, resolveSlots, Slot, slotRelations, sourceFields, storedSlot, uniqueItems } from './slots';
import { buildSuggestion, suggestionContext } from './suggestions';
import { chooseOutfit, parseConditions, stylingAdvice } from '../stylist.generated';
import { memberModel, memberTryOnCapability } from '../config';

function summary(row: Outfit, assets: (string | null)[]): Schema['OutfitSummary'] {
  const previews = assets.flatMap(id => id ? [imageRef(id)!] : []).slice(0, 3);
  return { outfitId: row.id, occasion: row.occasion, version: row.version,
    savedAt: row.savedAt.toISOString(), updatedAt: row.updatedAt.toISOString(), previews };
}

function detail(row: Outfit, slots: Slot[]): Schema['Outfit'] {
  return { ...summary(row, slots.map(s => s.image?.assetId ?? null)), manualConditions: row.manualConditions, slots };
}

async function read(db: Tx, userId: string, id: string, version?: number) {
  const row = found(await db.outfit.findUnique({
    where: { userId_id: { userId, id } },
    include: { slots: { include: slotRelations, orderBy: { ordinal: 'asc' } } },
  }));
  if (version !== undefined && row.version !== version) {
    throw new Problem(409, 'OUTFIT_VERSION_CONFLICT', '搭配已更新，请重新读取。');
  }
  return detail(row, row.slots.map(storedSlot));
}

function feedbackView(row: TryOnFeedback): Schema['Feedback'] {
  return { feedbackId: row.id, outfitId: row.outfitId, outfitVersion: row.outfitVersion,
    text: row.text, items: row.items as Schema['Feedback']['items'], createdAt: row.createdAt.toISOString() };
}

@Controller()
export class OutfitsController {
  constructor(private readonly db: Db) {}

  @Api('getTryOnCapability')
  async tryOn(@Input() { actor, token }: Call<'getTryOnCapability'>) {
    return memberTryOnCapability(actor.role, token);
  }

  @Api('stylingAdvice')
  async advice(@Input() { actor, token, body }: Call<'stylingAdvice'>) {
    return { reply: await stylingAdvice(memberModel(actor.role, token, 'chat'), body.turns) };
  }

  @Api('parseStylingConditions')
  async parse(@Input() { actor, token, body }: Call<'parseStylingConditions'>) {
    if (!body.text.trim()) invalid('text', '请描述穿搭需求。');
    return { conditions: await parseConditions(memberModel(actor.role, token, 'chat'), body.text) };
  }

  @Api('suggestOutfit')
  async preview(@Input() { actor, token, body }: Call<'suggestOutfit'>) {
    const { slots, items } = await this.db.$transaction(tx => suggestionContext(tx, actor.userId, body),
      { isolationLevel: 'RepeatableRead' });
    if (!body.useAI) return buildSuggestion(slots, items, body);
    // Model latency must not hold a database transaction or change a locked draft.
    const model = slots.length || body.replacePosition ? undefined : memberModel(actor.role, token, 'chat');
    return chooseOutfit(model, body, items, candidates => buildSuggestion([...slots], candidates, body));
  }

  @Api('saveOutfit')
  save(@Input() req: Call<'saveOutfit'>) {
    const { actor: { userId }, body } = req;
    return this.db.write(req, async tx => {
      const slots = await resolveSlots(tx, userId, body.slots);
      const row = await tx.outfit.create({
        data: { userId, occasion: body.occasion, manualConditions: body.manualConditions },
      });
      await tx.outfitSlot.createMany({
        data: slots.map((s, ordinal) => ({
          userId, outfitId: row.id, ordinal, position: s.position, locked: s.locked, ...sourceFields(s),
        })),
      });
      return detail(row, slots);
    });
  }

  @Api('listOutfits')
  async list(@Input() { actor, query }: Call<'listOutfits'>) {
    const range = page(query);
    const where = { userId: actor.userId };
    const [rows, total] = await this.db.$transaction([
      this.db.outfit.findMany({
        where, ...range, orderBy: [{ savedAt: 'desc' }, { id: 'desc' }],
        include: { slots: { select: { assetId: true }, orderBy: { ordinal: 'asc' } } },
      }),
      this.db.outfit.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return paged(rows.map(row => summary(row, row.slots.map(s => s.assetId))), total, range);
  }

  @Api('getOutfit')
  get(@Input() { actor, path }: Call<'getOutfit'>) {
    return this.db.$transaction(tx => read(tx, actor.userId, path.outfitId), { isolationLevel: 'RepeatableRead' });
  }

  @Api('updateOutfitSlot')
  update(@Input() req: Call<'updateOutfitSlot'>) {
    const { actor: { userId }, path: { outfitId, position }, body } = req;
    return this.db.write(req, async tx => {
      const outfit = await read(tx, userId, outfitId, body.version);
      const current = found(outfit.slots.find(s => s.position === position));
      const locked = body.locked ?? current.locked;
      if (body.source && current.locked && locked) lockedSlot();
      const replacement = body.source && found((await resolveSlots(tx, userId, [{ source: body.source, position, locked }]))[0]);
      if (replacement) uniqueItems([...outfit.slots.filter(s => s !== current), replacement]);
      await tx.outfitSlot.update({
        where: { outfitId_position: { outfitId, position }, userId },
        data: { locked, ...(replacement && sourceFields(replacement)) },
      });
      await tx.outfit.update({ where: { id: outfitId, userId }, data: { version: { increment: 1 } } });
      return read(tx, userId, outfitId);
    });
  }

  @Api('createOutfitFeedback')
  addFeedback(@Input() req: Call<'createOutfitFeedback'>) {
    const { actor: { userId }, path: { outfitId }, body } = req;
    return this.db.write(req, async tx => {
      const outfit = await read(tx, userId, outfitId, body.version);
      const items = body.positions.map(position => {
        const slot = outfit.slots.find(s => s.position === position);
        if (!slot) invalid('positions', '反馈位置应属于当前搭配。');
        return { position, source: slot.source, snapshot: slot.snapshot };
      });
      return feedbackView(await tx.tryOnFeedback.create({
        data: { outfitId, outfitVersion: body.version, text: body.text, items },
      }));
    });
  }

  @Api('listOutfitFeedback')
  async listFeedback(@Input() { actor, path: { outfitId }, query }: Call<'listOutfitFeedback'>) {
    const range = page(query);
    return this.db.$transaction(async tx => {
      found(await tx.outfit.findUnique({ where: { id: outfitId, userId: actor.userId }, select: { id: true } }));
      const where = { outfitId };
      const rows = await tx.tryOnFeedback.findMany({ where, ...range, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      return paged(rows.map(feedbackView), await tx.tryOnFeedback.count({ where }), range);
    }, { isolationLevel: 'RepeatableRead' });
  }
}
