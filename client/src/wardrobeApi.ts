import { ApiError, request, type Slot } from './previewApi';

export const categories = {
  top: '上装', bottom: '下装', outerwear: '外套', dress: '连衣裙',
  shoes: '鞋履', accessory: '配饰', other: '其他',
};
export type Category = keyof typeof categories;
export type Item = {
  itemId: string;
  title: string;
  category: Category;
  color?: string | null;
  sceneTags?: string[];
  wearability: 'wearable' | 'unavailable' | 'returned';
  image: Slot['image'];
};
type Page = { items: Item[]; total: number };
export type Draft = {
  title: string;
  category: Category;
  color?: string | null;
  sceneTags?: string[];
  photo?: PhotoUpload;
  createKey: string;
};

export type PhotoUpload = { file: File; key: string; assetId?: string };
export type Garment = { styleCode?: string; title: string; color: string; category: Category };

function validItem(item: Item) {
  return typeof item?.itemId === 'string' && item.itemId.length > 0 &&
    typeof item.title === 'string' && Object.hasOwn(categories, item.category) &&
    (item.color == null || typeof item.color === 'string') &&
    (item.sceneTags === undefined || (Array.isArray(item.sceneTags) &&
      item.sceneTags.every(tag => typeof tag === 'string'))) &&
    ['wearable', 'unavailable', 'returned'].includes(item.wearability);
}

export async function listItems(token: string, offset: number): Promise<Page> {
  const page = await request('wardrobe/items?limit=20&offset=' + offset, undefined, token, 'GET');
  if (!Array.isArray(page.items) || !page.items.every(validItem) || !Number.isInteger(page.total) ||
      page.total < 0 || (page.items.length === 0 && offset < page.total)) {
    throw new Error('未能读取衣物列表，请重试。');
  }
  return page;
}

export async function uploadPhoto(token: string, photo: PhotoUpload, sourceType: 'wardrobe_photo' | 'candidate_screenshot' = 'wardrobe_photo'): Promise<string> {
  if (photo.assetId) return photo.assetId;
  const { file, key } = photo;
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) || !file.size || file.size > 15 * 1024 * 1024) {
    throw new Error('请选择 15 MB 以内的 JPEG、PNG、WebP 或 HEIC/HEIF 照片。');
  }
  let ticket;
  try {
    ticket = await request('assets/images/upload-url', {
      contentType: file.type, sizeBytes: file.size, sourceType,
    }, token, 'POST', key);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'UPLOAD_ALREADY_COMPLETED' && error.details?.assetId) {
      photo.assetId = error.details.assetId;
      return photo.assetId;
    }
    throw error;
  }
  const { assetId, uploadTarget } = ticket;
  if (!assetId || uploadTarget?.method !== 'PUT' || !uploadTarget.uploadUrl) throw new Error('未取得上传地址。');
  const upload = await fetch(uploadTarget.uploadUrl, {
    method: 'PUT', headers: uploadTarget.headers, body: file, credentials: 'omit',
    redirect: 'error', signal: AbortSignal.timeout(30000),
  });
  if (!upload.ok) throw new Error('照片上传失败，请重试。');
  const saved = await request('assets/images/' + encodeURIComponent(assetId) + '/complete', undefined, token);
  if (saved.assetId !== assetId || saved.uploadStatus !== 'uploaded') throw new Error('照片确认失败，请重试。');
  photo.assetId = assetId;
  return assetId;
}

export async function recognizePhoto(token: string, photo: PhotoUpload): Promise<Garment | null> {
  const assetId = await uploadPhoto(token, photo);
  const { garment } = await request('wardrobe/recognitions', { assetId }, token);
  if (garment === null) return null;
  if (!garment || !Object.hasOwn(categories, garment.category) ||
      ![garment.title, garment.color].every(s => typeof s === 'string' && s.trim() && [...s].length <= 80)) {
    throw new Error('未能识别，请手动填写。');
  }
  return garment;
}

export async function saveItem(token: string, draft: Draft, existing?: Item): Promise<Item> {
  const assetId = draft.photo && await uploadPhoto(token, draft.photo);
  const title = draft.title.trim();
  const body = {
    ...(!existing || existing.category !== draft.category ? { category: draft.category } : {}),
    ...(title && title !== existing?.title && { title }),
    ...(assetId && { primaryAssetId: assetId }),
    ...(draft.color !== undefined && { color: draft.color }),
    ...(draft.sceneTags !== undefined && { sceneTags: draft.sceneTags }),
  };
  if (existing) return updateItem(token, existing.itemId, body);
  const saved = await request('wardrobe/items', body, token, 'POST', draft.createKey);
  if (!validItem(saved)) throw new Error('登记结果不完整，请重试。');
  return saved;
}

export async function updateItem(token: string, id: string, changes: object): Promise<Item> {
  const saved = await request('wardrobe/items/' + encodeURIComponent(id), changes, token, 'PATCH');
  if (!validItem(saved) || saved.itemId !== id) throw new Error('更新结果不一致，请刷新后重试。');
  return saved;
}
