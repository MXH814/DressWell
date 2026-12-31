import { buildEdit, editor, sheetSize, type Reference, TryOnError } from '../../../supabase/functions/try-on/edit.ts';
export { buildEdit, sheetSize, TryOnError, type Reference };

// The app API authenticates the member and discovers the model on their branch.
// A generated image can take much longer than a business API request. Send that
// single, non-idempotent POST directly to the same branch with the member JWT.
const branch = /^https:\/\/br-[a-z0-9-]+\.supabase\.aidap-global\.[a-z0-9-]+\.volces\.com$/;
export const faces = ['正面', '左侧', '背面', '右侧'] as const;
export const canSplit = (w: number, h: number) => w === sheetSize.width && h === sheetSize.height;
export const turn = (index: number, delta: number) => (index + delta + 4) % 4;
export const offset = (i: number) => `translate(${i % 2 * -50}%, ${Math.floor(i / 2) * -50}%)`;
export type Gateway = { origin: string; model: string; edge?: boolean };

export function edgeEndpoint(configured: string, api: string) {
  const origin = configured.trim().replace(/\/+$/, '');
  if (!origin) return;
  const apiOrigin = api.startsWith('/') ? '' : new URL(api).origin;
  if (!branch.test(origin) || (branch.test(apiOrigin) && origin !== apiOrigin)) {
    throw new TryOnError('试穿服务与当前站点不匹配，没有发送照片。');
  }
  return origin + '/functions/v1/try-on';
}
const messages: Record<string, string> = {
  disabled: '暂未开通 AI 试穿。搭配已保留，没有发送照片。',
  unavailable: '暂时无法确认 AIDAP 的生图能力。搭配已保留，没有发送照片。',
  unsupported: '当前没有可用的 MiniMax 试穿模型。搭配已保留，没有发送照片。',
  quota: '当前模型额度受限，请稍后再检查。没有发送照片。',
};

export function checkGateway(value: unknown, configured: string, api: string): Gateway {
  const { status, origin, model } = (value ?? {}) as Record<string, unknown>;
  if (status !== 'ready') {
    throw new TryOnError(typeof status === 'string' && Object.hasOwn(messages, status) ? messages[status] : messages.unavailable);
  }
  if (typeof origin !== 'string' || !branch.test(origin) || typeof model !== 'string' || !editor.test(model)) {
    throw new TryOnError(messages.unsupported);
  }
  // Pin the destination locally. An API response alone must never redirect the JWT.
  const bound = configured.trim().replace(/\/+$/, '');
  const apiOrigin = api.startsWith('/') ? '' : new URL(api).origin;
  if (origin !== (bound || apiOrigin) || (branch.test(apiOrigin) && origin !== apiOrigin)) {
    throw new TryOnError('试穿网关与当前站点的分支不一致，没有发送照片。');
  }
  return { origin, model };
}

export async function generateSheet(gateway: Gateway, jwt: string, parts: Reference[], portrait?: string) {
  if (!branch.test(gateway.origin) || !jwt || /\s/.test(jwt)) throw new TryOnError(messages.unavailable);
  const edit = buildEdit(gateway.model, parts, portrait);
  const payload = gateway.edge ? { parts, portrait, consent: true } : edit;
  const uncertain = new TryOnError('没有收到可用的四面图。请求可能已计费，请先核对记录，系统不会自动重试。');
  try {
    const path = gateway.edge ? '/functions/v1/try-on' : '/v1/images/edits';
    const response = await fetch(gateway.origin + path, {
      method: 'POST', redirect: 'error', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(620000),
      headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json',
        ...(gateway.edge && { 'Idempotency-Key': crypto.randomUUID() }) },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const reason = gateway.edge ? (await response.json().catch(() => null))?.error : undefined;
      if (!gateway.edge) await response.body?.cancel();
      if (reason === 'BUDGET') throw new TryOnError('MiniMax 生图额度不足，暂时无法试穿。');
      if (reason === 'MODEL_ACCESS') throw new TryOnError('云端 MiniMax 当前未开通图片编辑，请联系管理员。');
      if (reason === 'REJECTED') throw new TryOnError('图片未通过模型检查，请核对单品和人物照片。');
      if (reason === 'UNAVAILABLE') throw new TryOnError('试穿服务暂时不可用，还未发起生图。');
      if (response.status === 409) throw new TryOnError('刚提交过试穿，请等一分钟再试，没有重复生图。');
      if (response.status === 413 || reason === 'INVALID_IMAGES') throw new TryOnError('图片过大或格式不符合要求，请换一张图片。');
      if (response.status === 429) throw new TryOnError('试穿额度或频率受限，未自动重试。');
      if ([404, 405, 501].includes(response.status)) throw new TryOnError('当前 AIDAP 网关不支持 MiniMax 图片编辑。已保留搭配。');
      if ([401, 403].includes(response.status)) throw new TryOnError('当前账号无法使用图片编辑，请检查登录状态和模型权限。');
      throw uncertain;
    }
    const image = (await response.json())?.data?.[0]?.b64_json;
    if (typeof image !== 'string' || image.length > 16 * 1024 * 1024 || !image.startsWith('/9j/')) throw uncertain;
    const raw = atob(image);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    if (bytes.at(-2) !== 255 || bytes.at(-1) !== 217) throw uncertain;
    return new Blob([bytes], { type: 'image/jpeg' });
  } catch (e) {
    throw e instanceof TryOnError ? e : uncertain;
  }
}
