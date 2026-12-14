import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, withSession, type Session } from './previewApi';
import { categories, listItems, saveItem, updateItem, type Draft, type Item } from './wardrobeApi';
import './wardrobe.css';

type Props = {
  session: Session;
  onRefresh: (next: Session) => void;
  onExpired: () => void;
  onBack: (changed: boolean) => void;
};

export function Wardrobe({session, onRefresh, onExpired, onBack}: Props) {
  const [items, setItems] = useState<Item[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(0);
  const [loaded, setLoaded] = useState(false);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState<Item | 'new' | null>(null);
  const existing = editing && editing !== 'new' ? editing : undefined;
  const pending = useRef<Draft | null>(null);

  async function run<T>(action: (token: string) => Promise<T>, success: (value: T) => void) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      success(await withSession(session, onRefresh, action));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return onExpired();
      setMessage(error instanceof TypeError || error instanceof DOMException ? '连接失败，请重试。' :
        error instanceof Error ? error.message : '操作失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  function load() {
    if (nextOffset === null) return;
    void run(token => listItems(token, nextOffset), page => {
      // A new item is displayed immediately, regardless of its position on the server.
      const merged = new Map(items.map(item => [item.itemId, item]));
      for (const item of page.items) merged.set(item.itemId, item);
      const end = nextOffset + page.items.length;
      setItems([...merged.values()]);
      setNextOffset(end < page.total && merged.size < page.total ? end : null);
      setLoaded(true);
    });
  }
  useEffect(() => { load(); }, []);

  function open(item: Item | 'new' | null) {
    pending.current = null;
    setEditing(item);
    setMessage('');
  }

  function accept(saved: Item) {
    if (items.some(item => item.itemId === saved.itemId)) {
      setItems(items.map(item => item.itemId === saved.itemId ? saved : item));
    } else {
      setItems([saved, ...items]);
    }
    setChanged(true);
    open(null);
    setMessage(saved.title + '已保存');
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = form.querySelector<HTMLInputElement>('input[type=file]')?.files?.[0];
    const title = String(data.get('title')).trim();
    const category = data.get('category') as Item['category'];
    if (existing && !title) return setMessage('请输入衣物名称。');
    if (existing && !file && existing.title === title && existing.category === category) return open(null);
    const prior = pending.current;
    if (!prior || prior.photo !== file || prior.title !== title || prior.category !== category) {
      pending.current = { title, category, photo: file, createKey: crypto.randomUUID(),
        uploadKey: prior && prior.photo === file ? prior.uploadKey : crypto.randomUUID(),
        assetId: prior?.photo === file ? prior?.assetId : undefined };
    }
    const draft = pending.current!;
    void run(token => saveItem(token, draft, existing), accept);
  }

  return <main className="studio wardrobe">
    <header>
      <button className="text-button" disabled={busy} onClick={() => editing ? open(null) : onBack(changed)}>
        ‹ {editing ? '取消' : '返回试搭'}
      </button>
      {!editing && loaded && <button className="text-button" disabled={busy} onClick={() => open('new')}>＋ 登记衣物</button>}
    </header>
    <section className="personal">
      <h1>{editing ? (existing ? '编辑衣物' : '登记衣物') : '我的衣橱'}</h1>
      <p className="feedback" role="status">{busy ? '正在处理…' : message}</p>
      {editing ? <form onSubmit={submit}>
        <label>类别<select name="category" defaultValue={existing?.category || 'top'} disabled={busy}>
          {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>名称<input name="title" maxLength={80} defaultValue={existing?.title} placeholder="例如 灰色羊毛外套" disabled={busy} /></label>
        <label>照片（选填）<input type="file" name="photo" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" disabled={busy} /></label>
        <button className="swap" disabled={busy}>保存衣物</button>
      </form> : <>
        {loaded && items.length === 0 && <p className="hint">还没有衣物，先登记一件吧。</p>}
        <ul className="rack">{items.map(item => {
          const available = item.wearability === 'wearable';
          return <li key={item.itemId}>
            {item.image?.signedUrl ? <img src={item.image.signedUrl} alt="" referrerPolicy="no-referrer" /> :
              <span className="swatch">{categories[item.category]}</span>}
            <button className="edit-item" disabled={busy} onClick={() => open(item)}>
              <strong>{item.title}</strong><small>{categories[item.category]} · 编辑</small>
            </button>
            {item.wearability === 'returned' ? <small>已退货</small> :
              <button className="wear" aria-label={item.title + '可穿'} role="switch" aria-checked={available}
                disabled={busy} onClick={() => void run(token => updateItem(token, item.itemId,
                  { wearability: available ? 'unavailable' : 'wearable' }), accept)}>
                {available ? '可穿' : '暂不可穿'}
              </button>}
          </li>;
        })}</ul>
        {!busy && nextOffset !== null &&
          <button className="text-button" onClick={load}>{loaded ? '加载更多' : '重新加载'}</button>}
      </>}
    </section>
  </main>;
}
