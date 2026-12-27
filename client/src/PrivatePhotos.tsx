import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, privateImageUrl, request, validImage, withSession, type Slot } from './previewApi';
import type { Member } from './collection/shared';

type ImageRef = NonNullable<Slot['image']>;
type Resolve = (image: ImageRef | null) => void;
type Sign = (assetId: string) => Promise<ImageRef | null>;
const SignContext = createContext<Sign | null>(null);

function safeLink(value: string | null) {
  return Boolean(privateImageUrl(value));
}

// Never distribute a partial or mismatched batch, even when the server returns HTTP 200.
async function sign(token: string, ids: string[]) {
  const data = await request('assets/images/signed-urls', { assetIds: ids }, token);
  const signed = new Map<string, ImageRef>();
  if (!Array.isArray(data.items) || data.items.length !== ids.length) return signed;
  for (const item of data.items as ImageRef[]) {
    if (!item || !validImage(item) || signed.has(item.assetId) || !ids.includes(item.assetId) ||
        !safeLink(item.signedUrl) || !item.expiresAt || !(Date.parse(item.expiresAt) > Date.now() + 1000)) {
      signed.clear();
      break;
    }
    signed.set(item.assetId, item);
  }
  return signed;
}

// Group the images mounted together. Pending reads never cross a page or a signed-in account.
function createSigner(active: () => Member | null): Sign {
  const waiting = new Map<string, Resolve[]>();
  const pending = new Set<string>();

  async function batch(ids: string[]) {
    const member = active();
    let result: Map<string, ImageRef> | undefined;
    try {
      if (member) {
        result = await withSession(member.session, next => active()?.onRefresh(next), token => sign(token, ids));
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) active()?.onExpired();
    } finally {
      for (const id of ids) {
        const image = active() ? result?.get(id) : null;
        waiting.get(id)?.forEach(resolve => resolve(image ?? null));
        waiting.delete(id);
      }
    }
  }

  function flush() {
    const ids = [...pending];
    pending.clear();
    for (let i = 0; i < ids.length; i += 50) void batch(ids.slice(i, i + 50));
  }

  return id => new Promise(resolve => {
    const existing = waiting.get(id);
    if (existing) { existing.push(resolve); return; }
    waiting.set(id, [resolve]);
    if (!pending.size) queueMicrotask(flush);
    pending.add(id);
  });
}

export function PrivatePhotos({ member, children }: { member: Member; children: ReactNode }) {
  const current = useRef<Member | null>(member);
  useLayoutEffect(() => {
    current.current = member;
    return () => { current.current = null; };
  }, [member]);
  const [signer] = useState(() => createSigner(() => current.current));
  return <SignContext.Provider value={signer}>{children}</SignContext.Provider>;
}

export function usePrivatePhoto(photo: ImageRef | null) {
  const renew = useContext(SignContext);
  const [replacement, setReplacement] = useState<{ original: ImageRef; image: ImageRef | null }>();
  const [failed, setFailed] = useState<ImageRef>();
  const current = replacement?.original === photo ? replacement.image : photo;
  const expiry = current?.expiresAt ? Date.parse(current.expiresAt) : Infinity;
  const url = current && failed !== current && expiry > Date.now() && safeLink(current.signedUrl)
    ? current.signedUrl : null;

  useEffect(() => {
    if (!photo?.assetId || !current || !renew) return;
    if (failed === current && current !== photo) return;
    let alive = true;
    function refresh() {
      if (!alive || !photo || !renew) return;
      void renew(photo.assetId).then(image => {
        if (alive) setReplacement({ original: photo, image });
      });
    }
    // Avoid timers overflowing for fixtures with distant expiry dates.
    const wait = expiry - Date.now();
    if (!url || wait <= 0) refresh();
    const timer = url && wait > 0 && wait < 2_147_483_647 ? window.setTimeout(refresh, wait) : undefined;
    return () => { alive = false; window.clearTimeout(timer); };
  }, [photo, current, failed, renew, expiry, url]);

  return { url, onError: () => { if (current) setFailed(current); } };
}
