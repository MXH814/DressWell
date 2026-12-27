import { searchTerms } from '../search.generated';
import { Controller } from '@nestjs/common';
import type { CatalogProduct } from '@prisma/client';
import { Db, page, paged } from '../db';
import { Api, Call, Input, Schema } from '../http/contract';
import { found } from '../http/errors';
import { ownedItem } from '../wardrobe/wardrobe.controller';
import { compareMeasurements } from './measurements';

function productSummary(product: CatalogProduct): Schema['ProductSummary'] {
  return { productId: product.id, styleCode: product.styleCode, title: product.title,
    category: product.category as Schema['GarmentCategory'], brand: product.brand };
}

function partial(value: string) {
  return { contains: value.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
}

@Controller()
export class CatalogController {
  constructor(private readonly db: Db) {}

  @Api('discoverProducts')
  async discover(@Input() { query }: Call<'discoverProducts'>) {
    const terms = searchTerms(query.keyword);
    const where = { currency: 'CNY', priceValue: { gt: 0 }, stockStatus: 'in_stock',
      AND: terms.map(group => ({ OR: group.map(value => {
        const filter = partial(value);
        return { OR: [{ title: filter }, { brand: filter }, { colorFamily: filter }, { modelLine: filter }] };
      }) })),
    };
    const range = page(query);
    if (!terms.length) return paged([], 0, range);
    const [products, total] = await this.db.$transaction([
      this.db.product.findMany({ where, ...range, orderBy: [{ priceValue: 'asc' }, { id: 'asc' }],
        select: { id: true, title: true, priceValue: true, platform: true, productUrl: true, sourceImageUrl: true } }),
      this.db.product.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return paged(products, total, range);
  }

  @Api('findProductsByStyleCode')
  async find(@Input() { query }: Call<'findProductsByStyleCode'>) {
    const { styleCode, brand } = query;
    const range = page(query);
    const terms = searchTerms(styleCode);
    if (query.match && !terms.length) return { styleCode, ...paged([], 0, range) };
    const where = query.match ? { brand,
      AND: terms.map(group => ({ OR: group.map(value => {
        const filter = partial(value);
        return { OR: [{ title: filter }, { brand: filter }, { styleCode: filter },
          { variants: { some: { color: filter } } }] };
      }) })),
    } : { styleCode, brand };
    const [products, total] = await this.db.$transaction([
      this.db.catalogProduct.findMany({ where, ...range, orderBy: { id: 'asc' } }),
      this.db.catalogProduct.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { styleCode, ...paged(products.map(productSummary), total, range) };
  }

  @Api('getProduct')
  async get(@Input() { path }: Call<'getProduct'>): Promise<Schema['Product']> {
    const product = found(await this.db.catalogProduct.findUnique({
      where: { id: path.productId },
      include: { variants: { select: { id: true, color: true, size: true }, orderBy: { id: 'asc' } } },
    }));
    return { ...productSummary(product), variants: product.variants.map(({ id, color, size }) => ({ variantId: id, color, size })) };
  }

  @Api('compareSizes')
  async compare(@Input() { actor, body: { itemId, variantId } }: Call<'compareSizes'>): Promise<Schema['SizeComparison']> {
    const [item, variant] = await Promise.all([
      ownedItem(this.db, actor.userId, itemId),
      this.db.productVariant.findUnique({ where: { id: variantId } }),
    ]);
    const dimensions = compareMeasurements(
      item.measurements as Schema['Measurement'][], found(variant).measurements as Schema['Measurement'][],
    );
    const tryOnNotes = ['尺寸无法判断活动余量和透光性，建议在实际光线下试穿确认。'];
    if (!dimensions.length || dimensions.some(d => d.status !== 'comparable')) {
      tryOnNotes.push('请补充同一测量口径的成衣尺寸，再判断缺项。');
    }
    return { itemId, variantId, dimensions, tryOnNotes };
  }
}
