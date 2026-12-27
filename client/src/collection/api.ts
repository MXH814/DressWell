import { request, sameSource, validImage, validSlot, type Conditions, type Slot } from '../previewApi';
import { categories, type Category } from '../wardrobeApi';
import { labels } from '../outfitLayers';

export type Photo = Slot['image'];
export const states = { saved_candidate: '待购', pending_delivery: '已买待收', kept: '已留用', returned: '已退货' };
export type Spec = {
  variantId: string | null; styleCode: string | null; color: string | null; size: string | null;
  verification: 'verified' | 'unverified';
};
export type Candidate = {
  candidateId: string; title: string; category: Category; spec: Spec | null;
  screenshot: Photo; sourceUrl: string | null; state: keyof typeof states; linkedWardrobeItemId: string | null;
};
export type Product = { productId: string; title: string; brand: string | null; styleCode: string; category: Category };
export type Variant = { variantId: string; color: string; size: string };
export type Summary = { outfitId: string; occasion: string; version: number; savedAt: string; previews: NonNullable<Photo>[] };
export type Piece = Slot & {
  snapshot: { category: Category; candidateSpec?: Spec; color: string | null; size: string | null };
  candidateState?: Candidate['state']; linkedWardrobeItemId?: string;
};
export type Look = Summary & Conditions & { slots: Piece[] };
export type Choice = Pick<Slot, 'position' | 'source' | 'locked'>;

export function text(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim();
}

export function check(ok: unknown, message = '返回的内容不完整，请重新加载。'): asserts ok {
  if (!ok) throw new Error(message);
}

export function webUrl(value: string) {
  try {
    const url = new URL(value);
    return /^https?:\/\//.test(value) && !!url.hostname && !url.username && !url.password && !/\s/.test(value);
  } catch { return false; }
}

export async function pageOf<T>(token: string, path: string, offset: number, valid: (item: T) => boolean) {
  const query = new URLSearchParams({ limit: '20', offset: String(offset) });
  const page = await request(path + (path.includes('?') ? '&' : '?') + query, undefined, token, 'GET');
  check(page.offset === offset && Array.isArray(page.items) && page.items.every(valid) &&
    Number.isSafeInteger(page.total) && page.total >= offset + page.items.length &&
    (page.items.length || page.total === offset));
  return { items: page.items as T[], total: page.total as number, styleCode: page.styleCode };
}

function validSpec(spec: Spec) {
  const fields = [spec?.styleCode, spec?.color, spec?.size];
  return spec?.verification === 'verified' ? text(spec.variantId) && fields.every(text) :
    spec?.verification === 'unverified' && spec.variantId === null && fields.every(s => s === null || text(s));
}

export function validCandidate(c: Candidate) {
  return text(c?.candidateId) && text(c.title) && Object.hasOwn(categories, c.category) &&
    Object.hasOwn(states, c.state) && (c.spec === null || validSpec(c.spec)) &&
    validImage(c.screenshot) && (c.sourceUrl === null ? !!c.screenshot : webUrl(c.sourceUrl)) &&
    (c.state === 'kept' ? text(c.linkedWardrobeItemId) : c.linkedWardrobeItemId === null ||
      (c.state === 'returned' && text(c.linkedWardrobeItemId)));
}

export const candidatePath = (id: string) => 'purchase-candidates/' + encodeURIComponent(id);
export const lookPath = (id: string) => 'outfits/' + encodeURIComponent(id);

export async function readCandidate(token: string, id: string): Promise<Candidate> {
  const c = await request(candidatePath(id), undefined, token, 'GET');
  check(validCandidate(c) && c.candidateId === id);
  return c;
}

export async function products(token: string, styleCode: string, offset: number) {
  const path = 'catalog/products?' + new URLSearchParams({ styleCode, match: 'keywords' });
  const page = await pageOf<Product>(token, path, offset, p => text(p?.productId) && text(p.title) &&
    text(p.styleCode) && Object.hasOwn(categories, p.category));
  check(page.styleCode === styleCode);
  return page;
}

export async function variants(token: string, item: Product): Promise<Variant[]> {
  const data = await request('catalog/products/' + encodeURIComponent(item.productId), undefined, token, 'GET');
  check(data.productId === item.productId && data.styleCode === item.styleCode && data.category === item.category &&
    Array.isArray(data.variants) && data.variants.every((v: Variant) => text(v?.variantId) && text(v.color) && text(v.size)));
  return data.variants;
}

export function validSummary(row: Summary) {
  return text(row?.outfitId) && text(row.occasion) && Number.isSafeInteger(row.version) && row.version > 0 &&
    Number.isFinite(Date.parse(row.savedAt)) && Array.isArray(row.previews) && row.previews.every(p => p && validImage(p));
}

function validPiece(slot: Piece) {
  if (!validSlot(slot) || !Object.hasOwn(labels, slot.position) || slot.snapshot.category !== slot.position) return false;
  if (slot.source.type === 'wardrobe') return ['wearable', 'unavailable', 'returned'].includes(slot.availability);
  if (slot.snapshot.candidateSpec !== undefined && !validSpec(slot.snapshot.candidateSpec)) return false;
  switch (slot.candidateState) {
    case 'saved_candidate':
    case 'pending_delivery': return slot.availability === 'candidate';
    case 'kept': return text(slot.linkedWardrobeItemId) && ['wearable', 'unavailable'].includes(slot.availability);
    case 'returned': return slot.availability === 'returned';
    default: return false;
  }
}

export function validLook(data: Look) {
  return validSummary(data) && Array.isArray(data.manualConditions) && data.manualConditions.every(text) &&
    Array.isArray(data.slots) && data.slots.length > 0 && data.slots.every(validPiece) &&
    new Set(data.slots.map(s => s.position)).size === data.slots.length;
}

export async function readLook(token: string, id: string): Promise<Look> {
  const look = await request(lookPath(id), undefined, token, 'GET');
  check(validLook(look) && look.outfitId === id, '搭配详情缺失或不匹配，请重新读取。');
  return look;
}

export async function saveLook(token: string, body: Conditions & { slots: Choice[] }, key: string): Promise<Look> {
  const saved: Look = await request('outfits', body, token, 'POST', key);
  check(validLook(saved) && saved.occasion === body.occasion &&
    JSON.stringify(saved.manualConditions) === JSON.stringify(body.manualConditions) &&
    saved.slots.length === body.slots.length && body.slots.every(p => saved.slots.some(s =>
      s.position === p.position && s.locked === p.locked && sameSource(p.source, s.source))),
    '保存结果与这套搭配不符，请重试或从已保存搭配核对。');
  return saved;
}
