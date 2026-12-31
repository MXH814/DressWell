import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, withSession, type Session } from '../previewApi';
import type { Photo, Spec } from './api';
import { usePrivatePhoto } from '../PrivatePhotos';

export type Member = { session: Session; onRefresh: (next: Session) => void; onExpired: () => void };
type Action = <T>(task: (token: string) => Promise<T>, accept: (value: T) => void) => void;
type Controls = { run: Action; notify: (message: string) => void; busy: boolean };
const ControlsContext = createContext<Controls | null>(null);

export function useControls() {
  return useContext(ControlsContext)!;
}

function describe(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 404) return '没有找到这条记录，请返回列表刷新。';
    if (error.status === 409) return error.message || '记录已变化，请重新读取后再操作。';
    if (error.status === 429) return '操作太频繁了，请稍后再试。';
    if (error.status >= 500) return '服务暂时不可用，请稍后重试。';
  }
  if (error instanceof TypeError || error instanceof DOMException) return '连接失败，请检查网络后重试。';
  return error instanceof Error ? error.message : '暂时无法完成，请重试。';
}

export function Panel({ member, back, caption, children }: {
  member: Member; back: () => void; caption: string; children: ReactNode;
}) {
  const [message, notify] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const run: Action = async (task, accept) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    notify('');
    try {
      accept(await withSession(member.session, member.onRefresh, task));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) member.onExpired();
      else notify(describe(e));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return <ControlsContext.Provider value={{ run, notify, busy }}>
    <main className="studio collection">
      <header>
        <button className="text-button" disabled={busy} onClick={back}>‹ {caption}</button>
        <span className="brand">Dresswell<span>.</span></span>
      </header>
      <section className="collection-body">
        <p role="status" className="notice">{busy ? '处理中…' : message}</p>
        <fieldset disabled={busy} className="workspace">{children}</fieldset>
      </section>
    </main>
  </ControlsContext.Provider>;
}

// A lost response may still mean a committed write. Keep the key until its input changes.
export function useWriteKey() {
  const last = useRef<{ input: string; key: string } | null>(null);
  return (input: unknown) => {
    const serialized = JSON.stringify(input);
    if (last.current?.input !== serialized) last.current = { input: serialized, key: crypto.randomUUID() };
    return last.current.key;
  };
}

export function usePages<T>(fetch: (token: string, offset: number) => Promise<{ items: T[]; total: number }>,
  id: (item: T) => string) {
  const { run, busy } = useControls();
  const [rows, setRows] = useState<T[]>([]);
  const [offset, setOffset] = useState<number | null>(0);
  const [ready, setReady] = useState(false);
  function load() {
    if (offset === null) return;
    run(token => fetch(token, offset), page => {
      const next = new Map(rows.map(row => [id(row), row]));
      page.items.forEach(row => next.set(id(row), row));
      const end = offset + page.items.length;
      setRows([...next.values()]);
      setReady(true);
      setOffset(end < page.total && page.items.length ? end : null);
    });
  }
  useEffect(load, []);
  const more = offset !== null && !busy &&
    <button className="outline" onClick={load} type="button">{ready ? '加载更多' : '重新加载'}</button>;
  return { rows, ready, more };
}

const silhouettes: Record<string, string> = {
  上装: 'M15 6l-6 3-6 10 7 4 3-4v21h22V19l3 4 7-4-6-10-6-3c-3 7-15 7-18 0ZM18 7q6 6 12 0',
  下装: 'M13 5h22l3 37H27L24 20l-3 22H10L13 5ZM13 10h22M24 10v6M18 10q-1 6-6 6M30 10q1 6 6 6',
  外套: 'M18 5h12l8 5 5 24-6 2-4-15 2 20H13l2-20-4 15-6-2 5-24 8-5ZM18 5l6 13 6-13M24 18v23M15 31l5-2M33 31l-5-2',
  连衣裙: 'M17 4l4 1q3 7 6 0l4-1 2 8-4 8 10 20q-15 6-30 0l10-20-4-8 2-8ZM19 20h10',
  鞋履: 'M5 20l2-7q6 5 11-1l13 11q12 3 12 8v4H5V20ZM5 30h38M21 16l-4 4M25 19l-4 4M29 22l-4 4',
  配饰: 'M10 15h28l3 26H7l3-26ZM17 20V11a7 7 0 0114 0v9',
  搭配: 'M21 11a4 4 0 118 0q0 3-5 6v4L4 33v2h40v-2L24 21',
};

export function PhotoTile({ photo, fallback }: { photo: Photo; fallback: string }) {
  const { url, onError } = usePrivatePhoto(photo);
  return url
    ? <img className="tile" src={url} alt="" referrerPolicy="no-referrer" onError={onError} />
    : <span className="tile empty-tile">{silhouettes[fallback] ?
      <svg viewBox="0 0 48 48" width="30" height="30" aria-label={fallback} role="img">
        <path d={silhouettes[fallback]} fill="#e4dfd3" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg> : fallback}</span>;
}

export function specText(spec?: Spec | null) {
  if (!spec) return '未填写规格';
  return [...[spec.color, spec.size].filter(Boolean),
    spec.verification === 'verified' ? '已核实' : '待核实'].join(' · ');
}

export function when(date: string) {
  return new Date(date).toLocaleString('zh-CN', {
    year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}
