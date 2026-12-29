import { publicUrl } from '../advisor';
import { request, type Slot } from '../previewApi';
import { TryOnError, type Gateway } from './gateway';

export type Garment = {
  position: string;
  title: string;
  assetId?: string;
  // Only bundled images and approved public catalog photos. Never pass a signed link as a product URL.
  src?: string;
};

export function fromSlot(slot: Slot): Garment {
  return { position: slot.position, title: slot.snapshot.title, assetId: slot.image?.assetId };
}

export async function encodePhoto(photo: Blob) {
  if (photo.size > 15 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(photo.type)) {
    throw new TryOnError('请选择 15 MB 以内的 JPG、PNG 或 WebP 图片。');
  }
  const bitmap = await createImageBitmap(photo);
  try {
    const { width, height } = bitmap;
    if (Math.min(width, height) < 128 || Math.max(width, height) > Math.min(width, height) * 4) {
      throw new TryOnError('图片太小或过长，请换一张清晰的照片。');
    }
    // Bake in orientation and discard file metadata, including GPS coordinates.
    const ratio = Math.min(1, 1536 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new TryOnError('浏览器无法处理这张图片。');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', .9);
  } finally {
    bitmap.close();
  }
}

async function signedImages(parts: Garment[], token: string, origin: string) {
  const ids = [...new Set(parts.flatMap(p => p.assetId ? [p.assetId] : []))];
  const signed = new Map<string, string>();
  if (!ids.length) return signed;
  const data = await request('assets/images/signed-urls', { assetIds: ids }, token);
  const invalid = new TryOnError('衣物照片暂时无法读取，请重新选择或补图。');
  if (!Array.isArray(data.items) || data.items.length !== ids.length) throw invalid;
  for (const item of data.items) {
    if (!ids.includes(item?.assetId) || signed.has(item.assetId) || !URL.canParse(item.signedUrl) ||
        !(Date.parse(item.expiresAt) > Date.now() + 1000)) throw invalid;
    const url = new URL(item.signedUrl);
    if (url.origin !== origin || url.username || url.password ||
        !url.pathname.startsWith('/storage/v1/object/sign/')) throw invalid;
    signed.set(item.assetId, url.href);
  }
  return signed;
}

export async function references(garments: Garment[], replacements: Record<number, string>, token: string, gateway: Gateway) {
  const signed = await signedImages(garments.filter((_, i) => !replacements[i]), token, gateway.origin);
  const parts = [];
  for (const [i, garment] of garments.entries()) {
    let data = replacements[i];
    if (!data) {
      try {
        const src = garment.assetId ? signed.get(garment.assetId) : garment.src;
        if (!src) throw Error();
        const url = new URL(src, location.origin);
        if (!garment.assetId && url.origin !== location.origin && !publicUrl(url.href, true)) throw Error();
        const response = await fetch(url, {
          referrerPolicy: 'no-referrer', redirect: 'error', credentials: 'omit',
          cache: 'no-store', signal: AbortSignal.timeout(12000),
        });
        if (!response.ok || Number(response.headers.get('content-length')) > 15 * 1024 * 1024) throw Error();
        data = await encodePhoto(await response.blob());
      } catch {
        throw new TryOnError('无法读取「' + garment.title.slice(0, 22) + '」的照片，请点它补图。还没有发起生图。');
      }
    }
    parts.push({ position: garment.position, data });
  }
  return parts;
}
