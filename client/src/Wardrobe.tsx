import { Camera, Pencil } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { usePrivatePhoto } from './PrivatePhotos';
import { ApiError, withSession, type Session } from './previewApi';
import { categories, listItems, recognizePhoto, saveItem, updateItem, type Draft, type Garment, type Item, type PhotoUpload } from './wardrobeApi';
import './wardrobe.css';

type Props = {
  create?: boolean;
  session: Session;
  onRefresh: (next: Session) => void;
  onExpired: () => void;
  onBack: (changed: boolean) => void;
};

function sameTags(left: string[] | undefined, right: string[] | undefined) {
  if (left === undefined || right === undefined) return left === right;
  return left.length === right.length && left.every((tag, i) => tag === right[i]);
}

export function Wardrobe({create, session, onRefresh, onExpired, onBack}: Props) {
  const [items, setItems] = useState<Item[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(0);
  const [loaded, setLoaded] = useState(false);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState<Item | 'new' | null>(create ? 'new' : null);
  const existing = editing && editing !== 'new' ? editing : undefined;
  const [photo, setPhoto] = useState<PhotoUpload>();
  const [thumbnail, setThumbnail] = useState('');
  useEffect(() => {
    if (!photo) { setThumbnail(''); return; }
    const url = URL.createObjectURL(photo.file);
    setThumbnail(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  const [automatic, setAutomatic] = useState(false);
  const [manual, setManual] = useState<Partial<Garment>>({});
  const [detected, setDetected] = useState<Garment>();
  const pending = useRef<Draft | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const tagInput = useRef<HTMLInputElement>(null);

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
      if (!loaded && changed) setMessage(message);
    });
  }
  useEffect(() => { if (!editing && !loaded) load(); }, [editing]);

  function open(item: Item | 'new' | null) {
    pending.current = null;
    setPhoto(undefined);
    setDetected(undefined);
    setAutomatic(false);
    setManual({});
    setEditing(item);
    setTags(item && item !== 'new' ? item.sceneTags ?? [] : []);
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

  function addTag() {
    const input = tagInput.current!;
    const tag = input.value.trim();
    if (!tag) return tags;
    if ([...tag].length > 32 || (tags.length >= 10 && !tags.includes(tag))) {
      setMessage('最多添加 10 个标签，每个最多 32 个字。');
      input.focus();
      return;
    }
    const next = tags.includes(tag) ? tags : [...tags, tag];
    setTags(next);
    input.value = '';
    setMessage('');
    return next;
  }

  function recognize(upload: PhotoUpload) {
    if (!/^image\/(jpeg|png|webp)$/.test(upload.file.type) || upload.file.size > 5 * 1024 * 1024) {
      return setMessage('识别支持 5 MB 以内的 JPEG、PNG 或 WebP，其他照片可手动登记。');
    }
    void run(token => recognizePhoto(token, upload), garment => {
      if (!garment) return setMessage('暂时无法识别，请手动填写。');
      setDetected(garment);
      setMessage('已识别');
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const color = String(data.get('color')).trim();
    const colorChange = color === (existing?.color ?? '') ? undefined : color || null;
    const title = String(data.get('title')).trim();
    const category = data.get('category') as Item['category'];
    if (existing && !title) return setMessage('请输入衣物名称。');
    const selected = addTag();
    if (!selected) return;
    // An omitted field preserves existing tags. An empty array explicitly clears them.
    const sceneTags = sameTags(selected, existing?.sceneTags ?? []) ? undefined : selected;
    if (existing && !photo && colorChange === undefined && sceneTags === undefined && existing.title === title && existing.category === category) return open(null);
    const prior = pending.current;
    if (!prior || prior.photo !== photo || prior.color !== colorChange || prior.title !== title || prior.category !== category ||
        !sameTags(prior.sceneTags, sceneTags)) {
      pending.current = { title, category, color: colorChange, sceneTags, photo, createKey: crypto.randomUUID() };
    }
    const draft = pending.current!;
    void run(token => saveItem(token, draft, existing), accept);
  }

  return <main className="studio wardrobe">
    <header>
      <button className="text-button" disabled={busy} onClick={() => editing && !(create && !loaded) ? open(null) : onBack(changed)}>
        ‹ {editing ? '取消' : '返回试搭'}
      </button>
      {!editing && loaded && <button className="text-button" disabled={busy} onClick={() => open('new')}>＋ 登记衣物</button>}
    </header>
    <section className="personal">
      <h1>{editing ? (existing ? '编辑衣物' : '登记衣物') : '我的衣橱'}</h1>
      <p className="feedback" role="status">{busy ? '正在处理…' : message}</p>
      {editing ? <form onSubmit={submit}>
        <label className="ai-opt-in"><input type="checkbox" checked={automatic} disabled={busy}
          onChange={e => {
            setAutomatic(e.target.checked);
            if (e.target.checked && photo) recognize(photo);
          }} />用 AI 自动识别</label>
        <label className="photo-select">
          {thumbnail ? <img src={thumbnail} alt="所选单品"/> : <Camera/>}
          {photo ? '更换照片' : '拍照或选照片'}<input type="file" name="photo" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" disabled={busy}
          onChange={e => {
            const file = e.target.files?.[0];
            const upload = file && { file, key: crypto.randomUUID() };
            setPhoto(upload);
            setDetected(undefined);
            setMessage('');
            if (automatic && upload) recognize(upload);
          }} /></label>
        <label className="item-field">类别<select name="category" value={manual.category ?? detected?.category ?? existing?.category ?? 'top'} disabled={busy}
          onChange={e => setManual({ ...manual, category: e.target.value as Item['category'] })}>
          {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label className="item-field">颜色<input name="color" maxLength={80} value={manual.color ?? detected?.color ?? existing?.color ?? ''}
          onChange={e => setManual({ ...manual, color: e.target.value })} disabled={busy} /></label>
        <label>名称<input name="title" maxLength={80} value={manual.title ?? detected?.title ?? existing?.title ?? ''}
          onChange={e => setManual({ ...manual, title: e.target.value })} placeholder="衣物名称" disabled={busy} /></label>
        <div className="scene-tags">
          <label htmlFor="scene-tag">场合标签（选填）</label>
          <div className="tag-entry">
            <input id="scene-tag" ref={tagInput} placeholder="通勤" disabled={busy}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  addTag();
                }
              }} />
            <button className="text-button" type="button" disabled={busy} onClick={addTag}>添加</button>
          </div>
          {tags.length > 0 && <div className="tag-list">{tags.map(tag =>
            <button key={tag} type="button" disabled={busy} aria-label={'移除标签 ' + tag}
              onClick={() => { setTags(tags.filter(value => value !== tag)); setMessage(''); }}>
              {tag} ×
            </button>)}</div>}
        </div>
        <button className="swap" disabled={busy}>保存衣物</button>
      </form> : <>
        {loaded && items.length === 0 && <p className="hint">还没有衣物</p>}
        <ul className="rack">{items.map(item => {
          const available = item.wearability === 'wearable';
          return <li key={item.itemId}>
            <ItemPhoto item={item} />
            <button className="edit-item" disabled={busy} onClick={() => open(item)}>
              <strong>{item.title}</strong><small>{categories[item.category]}{item.color && ' · ' + item.color}</small>
              <Pencil aria-label="编辑" />
              {!!item.sceneTags?.length && <small className="tag-summary">{item.sceneTags.join(' · ')}</small>}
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

function ItemPhoto({ item }: { item: Item }) {
  const { url, onError } = usePrivatePhoto(item.image);
  return url ? <img src={url} onError={onError} alt="" referrerPolicy="no-referrer" /> :
    <span className="swatch">{categories[item.category]}</span>;
}
