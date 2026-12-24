export type Session = { accessToken: string; refreshToken: string };
type Source = { type: 'wardrobe'; itemId: string } | { type: 'candidate'; candidateId: string };
export type Slot = {
  position: string;
  source: Source;
  locked: boolean;
  availability: string;
  snapshot: { title: string };
  image: { signedUrl: string | null } | null;
};
type Suggestion = { slots: Slot[]; missing: { position: string; reason: string }[] };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: { assetId?: string }) {
    super(message);
  }
}

export function apiUrl(path: string, configured: string = import.meta.env?.VITE_API_BASE_URL ?? '') {
  const base = configured.trim();
  if (!base) return '/api/v1/' + path;

  const invalid = new Error('网关地址配置无效，请联系管理员。');
  if (/[\\?#\s]/.test(base) || base.startsWith('//')) throw invalid;
  const relative = base.startsWith('/');
  if (!relative && !/^https?:\/\/[^/]/i.test(base)) throw invalid;
  let url: URL;
  try {
    url = new URL(base, relative ? 'https://localhost' : undefined);
  } catch {
    throw invalid;
  }
  if (url.username || url.password || url.pathname.startsWith('//')) throw invalid;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw invalid;

  const prefix = url.pathname.replace(/\/+$/, '');
  const root = prefix.endsWith('/api/v1') ? prefix : prefix + '/api/v1';
  return (relative ? '' : url.origin) + root + '/' + path;
}

export async function request(path: string, body: unknown, token?: string, method = 'POST', key?: string) {
  const response = await fetch(apiUrl(path), {
    method,
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(key && { 'Idempotency-Key': key }),
      ...(token && { Authorization: 'Bearer ' + token }),
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.success !== true || !result.data) {
    const message = response.status === 503 ? '衣橱服务暂时不可用，请稍后重试。' :
      result?.error?.message || '接口暂时无法返回预览，请重试。';
    throw new ApiError(response.status, result?.error?.code || '', message, result?.error?.details);
  }
  return result.data;
}

export async function startSession(credentials: { email: string; password: string } | { refreshToken: string }): Promise<Session> {
  const result = await request('auth/' + ('email' in credentials ? 'login' : 'refresh'), credentials);
  if (typeof result.accessToken !== 'string' || !result.accessToken ||
      typeof result.refreshToken !== 'string' || !result.refreshToken) throw new Error('登录信息无效，请重新登录。');
  return { accessToken: result.accessToken, refreshToken: result.refreshToken };
}

function validSlot(slot: Slot) {
  const source = slot?.source;
  const id = source?.type === 'wardrobe' ? source.itemId : source?.type === 'candidate' ? source.candidateId : null;
  return typeof id === 'string' && id.length > 0 && typeof slot.position === 'string' &&
    typeof slot.locked === 'boolean' && typeof slot.snapshot?.title === 'string' &&
    typeof slot.availability === 'string' && (slot.image === null || slot.image?.signedUrl === null ||
      typeof slot.image?.signedUrl === 'string');
}

function sameSource(a: Source, b: Source) {
  return a.type === 'wardrobe' ? b.type === 'wardrobe' && a.itemId === b.itemId :
    b.type === 'candidate' && a.candidateId === b.candidateId;
}

export async function suggest(accessToken: string, current?: Slot[]): Promise<Suggestion> {
  const body = {
    occasion: '日常', manualConditions: [],
    ...(current && {
      slots: current.map(({ position, source }) => ({
        position, locked: position !== 'shoes',
        source: source.type === 'wardrobe' ? { type: source.type, itemId: source.itemId } :
          { type: source.type, candidateId: source.candidateId },
      })),
      replacePosition: 'shoes',
    }),
  };
  const data = await request('outfits/suggestions', body, accessToken) as Suggestion;
  if (!Array.isArray(data.slots) || !data.slots.every(validSlot) ||
      new Set(data.slots.map(s => s.position)).size !== data.slots.length ||
      !Array.isArray(data.missing) || !data.missing.every(m => typeof m?.position === 'string' && typeof m.reason === 'string')) {
    throw new Error('搭配数据不完整，请重试。');
  }
  if (!current) return data;
  const missingShoes = data.missing.some(m => m.position === 'shoes');
  const returned = new Map(data.slots.map(slot => [slot.position, slot]));
  const mismatch = () => new Error('换鞋结果与当前搭配不符，已保留原搭配。');
  if (returned.size !== current.length) throw mismatch();
  const slots = current.map(slot => {
    const next = returned.get(slot.position);
    if (!next) throw mismatch();
    const unchanged = sameSource(slot.source, next.source);
    if (slot.position === 'shoes' && !missingShoes) {
      if (next.availability !== 'wearable' || next.locked || unchanged) throw mismatch();
      return next;
    }
    if (!unchanged || (slot.position !== 'shoes' && !next.locked)) throw mismatch();
    return { ...slot, image: next.image };
  });
  return { slots, missing: data.missing };
}

export async function withSession<T>(session: Session, onRefresh: (next: Session) => void,
  action: (accessToken: string) => Promise<T>): Promise<T> {
  try {
    return await action(session.accessToken);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401 || error.code !== 'TOKEN_EXPIRED') throw error;
    let next: Session;
    try {
      next = await startSession({ refreshToken: session.refreshToken });
    } catch {
      throw new ApiError(401, 'UNAUTHENTICATED', '会话已结束，请重新登录。');
    }
    onRefresh(next);
    return action(next.accessToken);
  }
}
