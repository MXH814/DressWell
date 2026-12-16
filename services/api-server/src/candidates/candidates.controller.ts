import { Controller } from '@nestjs/common';
import { Prisma, PurchaseCandidate } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { imageRef, ownedImage } from '../assets/storage';
import { Db, page, paged, Tx } from '../db';
import { Api, Call, Input, Schema } from '../http/contract';
import { found, invalid, Problem } from '../http/errors';
import { itemView } from '../wardrobe/wardrobe.controller';

function view(row: PurchaseCandidate): Schema['Candidate'] {
  return {
    candidateId: row.id, title: row.title, category: row.category as Schema['GarmentCategory'],
    sourceUrl: row.sourceUrl, screenshot: imageRef(row.screenshotAssetId),
    spec: row.spec as Schema['CandidateSpec'] | null, state: row.state as Schema['CandidateState'],
    linkedWardrobeItemId: row.linkedWardrobeItemId,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}

async function ownedCandidate(db: Tx, userId: string, id: string, allowed?: Schema['CandidateState'][]) {
  const row = found(await db.purchaseCandidate.findUnique({ where: { userId_id: { userId, id } } }));
  if (allowed && !allowed.some(state => row.state === state)) {
    throw new Problem(409, 'CANDIDATE_STATE_CONFLICT', '候选状态已变更，请重新读取。');
  }
  return row;
}

async function fields(
  db: Tx, userId: string, input: Schema['CandidateInputFields'], original?: PurchaseCandidate,
) {
  const { sourceUrl = original?.sourceUrl ?? null, screenshotAssetId = original?.screenshotAssetId ?? null } = input;
  if (!sourceUrl && !screenshotAssetId) invalid('sourceUrl', '请保留商品链接或截图。');
  if (input.screenshotAssetId) await ownedImage(db, userId, input.screenshotAssetId, 'candidate_screenshot');
  const title = input.title ?? original?.title;
  const category = input.category ?? original?.category;
  if (!title || !category) invalid('title', '请填写标题和品类。');
  const prior = original?.spec as Schema['CandidateSpec'] | null;
  let spec: Schema['CandidateSpec'] | null = null;
  if (input.spec === undefined) {
    spec = prior ?? null;
  } else if (input.spec?.variantId) {
    const variant = found(await db.productVariant.findUnique({
      where: { id: input.spec.variantId }, include: { product: true },
    }));
    if (variant.product.category !== category) invalid('category', '品类与已核对的规格不一致。');
    spec = { variantId: variant.id, styleCode: variant.product.styleCode, color: variant.color,
      size: variant.size, verification: 'verified' };
  } else if (input.spec) {
    // A manual change to the specification cannot inherit an old verification.
    spec = { variantId: null, verification: 'unverified', styleCode: input.spec.styleCode ?? prior?.styleCode ?? null,
      color: input.spec.color ?? prior?.color ?? null, size: input.spec.size ?? prior?.size ?? null };
  }
  if (input.spec === undefined && spec?.variantId && category !== original?.category) {
    const product = found(await db.productVariant.findUnique({
      where: { id: spec.variantId }, select: { product: { select: { category: true } } },
    }));
    if (product.product.category !== category) invalid('category', '品类与已核对的规格不一致。');
  }
  return { title, category, sourceUrl, screenshotAssetId, variantId: spec?.variantId ?? null, spec: spec ?? Prisma.DbNull };
}

@Controller()
export class CandidatesController {
  constructor(private readonly db: Db) {}

  @Api('listCandidates')
  async list(@Input() { actor, query }: Call<'listCandidates'>) {
    const where = { userId: actor.userId, state: query.state };
    const range = page(query);
    const [rows, total] = await this.db.$transaction([
      this.db.purchaseCandidate.findMany({ where, ...range, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
      this.db.purchaseCandidate.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return paged(rows.map(view), total, range);
  }

  @Api('getCandidate')
  async get(@Input() { actor, path }: Call<'getCandidate'>) {
    return view(await ownedCandidate(this.db, actor.userId, path.candidateId));
  }

  @Api('createCandidate')
  create(@Input() req: Call<'createCandidate'>) {
    const { actor: { userId }, body } = req;
    return this.db.write(req, async tx => {
      const data = await fields(tx, userId, body);
      return view(await tx.purchaseCandidate.create({ data: { ...data, userId } }));
    });
  }

  @Api('updateCandidate')
  update(@Input() req: Call<'updateCandidate'>) {
    const { actor: { userId }, path: { candidateId: id }, body } = req;
    return this.db.write(req, async tx => {
      const row = await ownedCandidate(tx, userId, id, ['saved_candidate', 'pending_delivery']);
      const data = await fields(tx, userId, body, row);
      return view(await tx.purchaseCandidate.update({ where: { id, userId }, data }));
    });
  }

  @Api('markCandidatePurchased')
  purchase(@Input() req: Call<'markCandidatePurchased'>) {
    const { actor: { userId }, path: { candidateId: id } } = req;
    return this.db.write(req, async tx => {
      await ownedCandidate(tx, userId, id, ['saved_candidate']);
      return view(await tx.purchaseCandidate.update({ where: { id, userId }, data: { state: 'pending_delivery' } }));
    });
  }

  @Api('keepCandidate')
  keep(@Input() req: Call<'keepCandidate'>) {
    const { actor: { userId }, path: { candidateId: id } } = req;
    return this.db.write(req, async tx => {
      const row = await ownedCandidate(tx, userId, id, ['pending_delivery']);
      const spec = row.spec as Schema['CandidateSpec'] | null;
      const item = await tx.wardrobeItem.create({ data: {
        id: randomUUID(), userId, title: row.title, category: row.category,
        primaryAssetId: row.screenshotAssetId, color: spec?.color, size: spec?.size,
        attributes: spec ? { candidateSpec: spec } : {},
      } });
      const kept = await tx.purchaseCandidate.update({
        where: { id, userId }, data: { state: 'kept', linkedWardrobeItemId: item.id },
      });
      return { candidate: view(kept), wardrobeItem: itemView(item) };
    });
  }

  @Api('returnCandidate')
  returnItem(@Input() req: Call<'returnCandidate'>) {
    const { actor: { userId }, path: { candidateId: id } } = req;
    return this.db.write(req, async tx => {
      const row = await ownedCandidate(tx, userId, id, ['pending_delivery', 'kept']);
      const item = row.linkedWardrobeItemId && await tx.wardrobeItem.update({
        where: { id: row.linkedWardrobeItemId, userId }, data: { wearability: 'returned' },
      });
      const returned = await tx.purchaseCandidate.update({ where: { id, userId }, data: { state: 'returned' } });
      return { candidate: view(returned), wardrobeItem: item ? itemView(item) : null };
    });
  }
}
