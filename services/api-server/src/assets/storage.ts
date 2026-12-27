import { Injectable } from '@nestjs/common';
import type { ImageAsset } from '@prisma/client';
import { Db, Tx } from '../db';
import { config } from '../config';
import { found, Problem, unavailable } from '../http/errors';
import type { Actor, Schema } from '../http/contract';

export function imageRef(assetId: string | null) {
  return assetId ? { assetId, signedUrl: null, expiresAt: null } : null;
}

export async function ownedImage(tx: Tx, userId: string, id: string, sourceType: string) {
  const asset = found(await tx.imageAsset.findFirst({
    where: { id, ownerUserId: userId, sourceType, deletedAt: null, bucketName: config.bucket },
  }));
  if (asset.uploadStatus !== 'uploaded') throw new Problem(409, 'UPLOAD_NOT_COMPLETE', '请先完成图片上传。');
  return asset;
}

function imageMatches(bytes: Buffer, mimeType: string) {
  switch (mimeType) {
    case 'image/jpeg': return bytes.subarray(0, 3).toString('hex') === 'ffd8ff';
    case 'image/png': return bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
    case 'image/webp': return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
    case 'image/heic':
    case 'image/heif': return /^ftyp(heic|heix|hevc|hevx|mif1|msf1)$/.test(bytes.toString('ascii', 4, 12));
    default: return false;
  }
}

interface SignedObject { path: string; signedURL: string | null; error: string | null }
const readSeconds = 600;

@Injectable()
export class Storage {
  constructor(private readonly db: Db) {}

  private async request(path: string, body?: object, full = false) {
    const res = await fetch(config.supabase + '/storage/v1' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: 'Bearer ' + config.service, apikey: config.service,
        ...(body ? { 'Content-Type': 'application/json' } : full ? {} : { Range: 'bytes=0-31' }),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5000), redirect: 'error',
    }).catch(unavailable);
    if (!res.ok) {
      const info = await res.json().catch(() => ({})) as { statusCode?: string };
      if (!body && (res.status === 404 || Number(info.statusCode) === 404)) {
        throw new Problem(409, 'UPLOAD_NOT_COMPLETE', '图片尚未上传。');
      }
      unavailable();
    }
    return res;
  }

  private url(path: string) {
    if (!path.startsWith('/object/')) unavailable();
    return config.supabase + '/storage/v1' + path;
  }

  async issue(asset: ImageAsset): Promise<Schema['UploadTicket']> {
    if (asset.uploadStatus === 'uploaded') {
      throw new Problem(409, 'UPLOAD_ALREADY_COMPLETED', '图片已上传，请读取原图片。', { assetId: asset.id });
    }
    const res = await this.request('/object/upload/sign/' + config.bucket + '/' + asset.objectKey, {});
    const { url } = await res.json() as { url: string };
    const uploadUrl = this.url(url);
    // The storage server, not our clock, controls this ticket's lifetime.
    const jwt = new URL(uploadUrl).searchParams.get('token')?.split('.')[1];
    if (!jwt) unavailable();
    const { exp } = JSON.parse(Buffer.from(jwt, 'base64url').toString()) as {exp: number};
    return {
      assetId: asset.id, uploadStatus: 'pending_upload', maxUploadBytes: 15728640,
      uploadTarget: {
        method: 'PUT', uploadUrl, headers: { 'Content-Type': asset.mimeType! },
        expiresAt: new Date(exp * 1000).toISOString(),
      },
    };
  }

  readPhoto(asset: ImageAsset, actor: Actor) {
    if (!asset.objectKey.startsWith('users/' + actor.authUserId + '/')) unavailable();
    return this.request('/object/authenticated/' + config.bucket + '/' + asset.objectKey, undefined, true);
  }

  async confirm(asset: ImageAsset, actor: Actor) {
    if (!asset.objectKey.startsWith('users/' + actor.authUserId + '/')) unavailable();
    const res = await this.request('/object/authenticated/' + config.bucket + '/' + asset.objectKey);
    const length = Number(res.headers.get('content-range')?.split('/')[1] ?? res.headers.get('content-length'));
    const contentType = res.headers.get('content-type')?.split(';')[0];
    const bytes = Buffer.from(await res.arrayBuffer());
    if (length !== asset.sizeBytes) throw new Problem(409, 'UPLOAD_NOT_COMPLETE', '图片大小和申请记录不一致。');
    if (!contentType || contentType !== asset.mimeType || !imageMatches(bytes, contentType)) {
      throw new Problem(400, 'INVALID_IMAGE_TYPE', '文件内容与声明的图片类型不符。');
    }
  }

  // Rehydrate image references in the outgoing DTO, including replayed writes.
  // Persisted snapshots and idempotency receipts contain IDs only, never signed URLs.
  async signReferences(value: unknown, actor: Actor, strict: boolean) {
    const refs: Schema['ImageRef'][] = [];
    function collect(item: unknown) {
      if (!item || typeof item !== 'object') return;
      if ('assetId' in item && 'signedUrl' in item && 'expiresAt' in item && item.signedUrl === null) {
        refs.push(item as Schema['ImageRef']);
      } else {
        Object.values(item).forEach(collect);
      }
    }
    collect(value);
    if (!refs.length) return;
    const ids = [...new Set(refs.map(r => r.assetId))];
    const assets = await this.db.imageAsset.findMany({
      where: { id: { in: ids }, ownerUserId: actor.userId, bucketName: config.bucket, uploadStatus: 'uploaded', deletedAt: null },
      select: { id: true, objectKey: true },
    });
    const paths = new Map(assets.filter(a => a.objectKey.startsWith('users/' + actor.authUserId + '/')).map(a => [a.id, a.objectKey]));
    if (strict && paths.size !== ids.length) found(null);
    if (!paths.size) return;
    const signed = new Map<string, string>();
    const expiresAt = new Date(Date.now() + readSeconds * 1000).toISOString();
    const keys = [...paths.values()];
    for (let i = 0; i < keys.length; i += 50) {
      const res = await this.request('/object/sign/' + config.bucket, {
        paths: keys.slice(i, i + 50), expiresIn: readSeconds,
      });
      for (const record of await res.json() as SignedObject[]) {
        if (record.signedURL && !record.error) signed.set(record.path, this.url(record.signedURL));
      }
    }
    for (const ref of refs) {
      const signedUrl = signed.get(paths.get(ref.assetId) ?? '');
      if (signedUrl) Object.assign(ref, { signedUrl, expiresAt });
      else if (strict) found(null);
    }
  }
}
