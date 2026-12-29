export type Role = 'member' | 'quote_maintainer';
export type Session = { role?: Role; userId: string; accessToken: string; refreshToken: string };
type Source = { type: 'wardrobe'; itemId: string } | { type: 'candidate'; candidateId: string };
export type Slot = {
  position: string;
  source: Source;
  locked: boolean;
  availability: string;
  snapshot: { title: string };
  image: { assetId: string; signedUrl: string | null; expiresAt: string | null } | null;
};
export type Conditions = { occasion: string; manualConditions: string[] };
export type Suggestion = { strategy?: 'rules' | 'ai'; aiReason?: string; slots: Slot[]; reasons: string[]; missing: { position: string; reason: string }[] };

export class ApiError extends Error {
  status: number;
  code: string;
  details?: { assetId?: string };

  constructor(status: number, code: string, message: string, details?: { assetId?: string }) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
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
  const url = apiUrl(path);
  const send = () => fetch(url, {
    method,
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(key && { 'Idempotency-Key': key }),
      ...(token && { Authorization: 'Bearer ' + token }),
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(path === 'wardrobe/recognitions' ? 22000 : 16000),
  });
  // Retry only an interrupted read. Write retries require a deliberate user action.
  const response = await send().catch(error => {
    if (method !== 'GET' || !(error instanceof TypeError)) throw error;
    return send();
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.success !== true || !result.data) {
    const message = response.status === 503 ? '衣橱服务暂时不可用，请稍后重试。' :
      result?.error?.message || '接口暂时无法返回预览，请重试。';
    throw new ApiError(response.status, result?.error?.code || '', message, result?.error?.details);
  }
  return result.data;
}

export async function startSession(credentials: { email: string; password: string } | { refreshToken: string },
  action: 'login' | 'register' = 'login', role: Role = 'member'): Promise<Session> {
  const result = await request('auth/' + ('email' in credentials ? action : 'refresh'), credentials);
  const { user, confirmationRequired, tokenType, expiresIn, accessToken, refreshToken } = result;
  if (confirmationRequired === true) throw new ApiError(403, 'CONFIRMATION_REQUIRED', '请先完成邮箱确认，再登录。');
  if (user?.role !== role) throw new Error(role === 'member' ? '请使用成员账号登录个人衣橱。' : '请使用报价维护者账号登录。');
  if (confirmationRequired !== false || tokenType !== 'Bearer' || !Number.isInteger(expiresIn) || expiresIn < 1 ||
      typeof user.userId !== 'string' || !user.userId.trim() ||
      typeof accessToken !== 'string' || !accessToken.trim() ||
      typeof refreshToken !== 'string' || !refreshToken.trim()) throw new Error('登录信息无效，请重新登录。');
  return { userId: user.userId, accessToken, refreshToken, role };
}

export function privateImageUrl(value?: string | null): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value, location.origin);
    if (url.username || url.password) return;
    if (url.protocol === 'https:' || url.origin === location.origin && url.protocol === 'http:') return url.href;
    const storage = import.meta.env.VITE_LOCAL_STORAGE_ORIGIN || 'http://127.0.0.1:55221';
    if (location.hostname === '127.0.0.1' && url.hostname === '127.0.0.1' && url.origin === storage &&
        url.pathname.startsWith('/storage/v1/object/sign/')) return url.href;
  } catch {
    return;
  }
}

export function validImage(image: Slot['image']) {
  if (image === null) return true;
  return typeof image?.assetId === 'string' && image.assetId.trim().length > 0 &&
    (image.signedUrl === null || typeof image.signedUrl === 'string') &&
    (image.expiresAt === null || typeof image.expiresAt === 'string');
}

export function validSlot(slot: Slot) {
  const source = slot?.source;
  const id = source?.type === 'wardrobe' ? source.itemId : source?.type === 'candidate' ? source.candidateId : null;
  return typeof id === 'string' && id.length > 0 && typeof slot.position === 'string' &&
    typeof slot.locked === 'boolean' && typeof slot.snapshot?.title === 'string' &&
    typeof slot.availability === 'string' && validImage(slot.image);
}

export function sameSource(a: Source, b: Source) {
  return a.type === 'wardrobe' ? b.type === 'wardrobe' && a.itemId === b.itemId :
    b.type === 'candidate' && a.candidateId === b.candidateId;
}

export async function parseConditions(token: string, text: string): Promise<Conditions> {
  const { conditions } = await request('outfits/conditions', { text }, token);
  const field = (v: unknown) => typeof v === 'string' && v.trim() && [...v].length <= 60;
  if (!conditions || !field(conditions.occasion) || !Array.isArray(conditions.manualConditions) ||
      conditions.manualConditions.length > 8 || !conditions.manualConditions.every(field)) {
    throw new Error('未能提取条件，可直接手填。');
  }
  return conditions;
}

export async function suggest(accessToken: string, conditions: Conditions, current?: Slot[], useAI = false): Promise<Suggestion> {
  const body = {
    occasion: conditions.occasion, manualConditions: conditions.manualConditions,
    ...(current && {
      slots: current.map(({ position, source }) => ({
        position, locked: position !== 'shoes',
        source: source.type === 'wardrobe' ? { type: source.type, itemId: source.itemId } :
          { type: source.type, candidateId: source.candidateId },
      })),
      replacePosition: 'shoes',
    }),
  };
  const assisted = useAI && !current;
  const data = await request('outfits/suggestions', assisted ? { ...body, useAI: true } : body, accessToken) as Suggestion;
  if (data.strategy === 'ai' && (!assisted || typeof data.aiReason !== 'string' || !data.aiReason.trim())) {
    throw new Error('搭配建议不可用，请重新生成。');
  }
  if (!Array.isArray(data.slots) || !data.slots.every(validSlot) ||
      new Set(data.slots.map(s => s.position)).size !== data.slots.length ||
      !Array.isArray(data.reasons) || !data.reasons.every(reason => typeof reason === 'string') ||
      !Array.isArray(data.missing) || !data.missing.every(m => typeof m?.position === 'string' && typeof m.reason === 'string')) {
    throw new Error('搭配数据不完整，请重试。');
  }
  if (data.slots.some(slot => slot.availability !== 'wearable' || slot.source.type !== 'wardrobe')) {
    throw new Error('推荐中有不可穿的衣物，请重新获取搭配。');
  }
  if (!current) return data;
  const missingShoes = data.missing.some(m => m.position === 'shoes');
  const returned = new Map(data.slots.map(slot => [slot.position, slot]));
  const mismatch = () => new Error('换鞋结果与当前搭配不符，已保留原搭配，请重试。');
  if (returned.size !== current.length) throw mismatch();
  const slots = current.map(slot => {
    const next = returned.get(slot.position);
    if (!next) throw mismatch();
    const unchanged = sameSource(slot.source, next.source);
    if (slot.position === 'shoes' && !missingShoes) {
      if (next.locked || unchanged) throw mismatch();
      return next;
    }
    if (!unchanged || (slot.position !== 'shoes' && !next.locked)) throw mismatch();
    // A renewed signature can change the URL, but a retained item must keep its photo.
    if (slot.image?.assetId !== next.image?.assetId) throw mismatch();
    return { ...slot, image: next.image };
  });
  return { ...data, slots };
}

// Keep the result for late 401s from this token pair. A new login or rotation has its own key.
const renewals = new WeakMap<Session, Promise<Session>>();

async function renew(session: Session, onRefresh: (next: Session) => void) {
  const next = await startSession({ refreshToken: session.refreshToken }, 'login', session.role);
  if (next.userId !== session.userId) throw new Error('成员已变更。');
  onRefresh(next);
  return next;
}

export async function withSession<T>(session: Session, onRefresh: (next: Session) => void,
  action: (accessToken: string) => Promise<T>): Promise<T> {
  try {
    return await action(session.accessToken);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401 || error.code !== 'TOKEN_EXPIRED') throw error;
    let renewal = renewals.get(session);
    if (!renewal) {
      renewal = renew(session, onRefresh).catch(() => {
        throw new ApiError(401, 'UNAUTHENTICATED', '会话已结束，请重新登录。');
      });
      renewals.set(session, renewal);
    }
    const next = await renewal;
    return action(next.accessToken);
  }
}
