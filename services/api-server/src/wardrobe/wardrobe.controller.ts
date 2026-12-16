import { Controller } from '@nestjs/common';
import type { WardrobeItem } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { imageRef, ownedImage } from '../assets/storage';
import { Db, page, paged, Tx } from '../db';
import { Api, Call, Input, Schema } from '../http/contract';
import { found, invalid, Problem } from '../http/errors';

const categoryTitle: Record<Schema['GarmentCategory'], string> = {
  top: '上装', bottom: '下装', outerwear: '外套', dress: '连衣裙',
  shoes: '鞋', accessory: '配饰', other: '其他单品',
};

export function itemView(row: WardrobeItem): Schema['WardrobeItem'] {
  return {
    itemId: row.id, title: row.title, category: row.category as Schema['GarmentCategory'],
    brand: row.brand, color: row.color, size: row.size, sceneTags: row.sceneTags, notes: row.notes,
    status: row.status as Schema['WardrobeStatus'], wearability: row.wearability as Schema['Wearability'],
    image: imageRef(row.primaryAssetId), createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}

export async function ownedItem(db: Tx, userId: string, id: string) {
  return found(await db.wardrobeItem.findUnique({ where: { userId_id: { userId, id } } }));
}

@Controller()
export class WardrobeController {
  constructor(private readonly db: Db) {}

  @Api('listWardrobeItems')
  async list(@Input() { actor, query }: Call<'listWardrobeItems'>) {
    const { category, wearability, status = 'active' } = query;
    const where = { userId: actor.userId, category, wearability, status };
    const range = page(query);
    const [rows, total] = await this.db.$transaction([
      this.db.wardrobeItem.findMany({ where, ...range, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
      this.db.wardrobeItem.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return paged(rows.map(itemView), total, range);
  }

  @Api('getWardrobeItem')
  async get(@Input() { actor, path }: Call<'getWardrobeItem'>) {
    return itemView(await ownedItem(this.db, actor.userId, path.itemId));
  }

  @Api('createWardrobeItem')
  create(@Input() req: Call<'createWardrobeItem'>) {
    const { body, actor: { userId } } = req;
    return this.db.write(req, async tx => {
      if (body.primaryAssetId) await ownedImage(tx, userId, body.primaryAssetId, 'wardrobe_photo');
      return itemView(await tx.wardrobeItem.create({
        data: { ...body, id: randomUUID(), userId, title: body.title ?? categoryTitle[body.category] },
      }));
    });
  }

  @Api('updateWardrobeItem')
  update(@Input() req: Call<'updateWardrobeItem'>) {
    const { body, actor: { userId }, path: { itemId } } = req;
    return this.db.write(req, async tx => {
      const item = await ownedItem(tx, userId, itemId);
      if (item.wearability === 'returned' && body.wearability) {
        throw new Problem(409, 'ITEM_NOT_WEARABLE', '已退货衣物无法重新设为可穿。');
      }
      if (body.primaryAssetId && body.primaryAssetId !== item.primaryAssetId) {
        await ownedImage(tx, userId, body.primaryAssetId, 'wardrobe_photo');
      }
      return itemView(await tx.wardrobeItem.update({ where: { id: itemId, userId }, data: body }));
    });
  }

  @Api('getWardrobeMeasurements')
  async measurements(@Input() { actor, path }: Call<'getWardrobeMeasurements'>) {
    return { items: (await ownedItem(this.db, actor.userId, path.itemId)).measurements };
  }

  @Api('putWardrobeMeasurements')
  setMeasurements(@Input() req: Call<'putWardrobeMeasurements'>) {
    const { actor: { userId }, path: { itemId }, body: { items } } = req;
    const keys = items.map(m => m.dimension + '/' + m.form);
    if (new Set(keys).size !== keys.length) invalid('items', '同一维度和测量形式不能重复。');
    return this.db.write(req, async tx => {
      await ownedItem(tx, userId, itemId);
      await tx.wardrobeItem.update({ where: { id: itemId, userId }, data: { measurements: items } });
      return { items };
    });
  }
}
