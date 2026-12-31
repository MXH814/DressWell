import { useState, type FormEvent } from 'react';
import { ApiError, request, sameSource } from '../previewApi';
import { listItems, type Item } from '../wardrobeApi';
import { labels } from '../outfitLayers';
import { check, lookPath, pageOf, readLook, text, validLook, type Look, type Piece } from './api';
import { PhotoTile, useControls, usePages, useWriteKey, when } from './shared';

type Props = { look: Look; reload: (updated: Look, explanation: string) => void };
type Note = {
  feedbackId: string; outfitId: string; outfitVersion: number; text: string; createdAt: string;
  items: Pick<Piece, 'position' | 'source' | 'snapshot'>[];
};

function validNote(note: Note, id: string) {
  return note?.outfitId === id && text(note.feedbackId) && text(note.text) &&
    Number.isInteger(note.outfitVersion) && note.outfitVersion > 0 && Number.isFinite(Date.parse(note.createdAt)) &&
    Array.isArray(note.items) && note.items.length > 0 && note.items.every(item =>
      text(item?.snapshot?.title) && Object.hasOwn(labels, item.position) &&
      (item.source?.type === 'wardrobe' ? text(item.source.itemId) :
        item.source?.type === 'candidate' && text(item.source.candidateId)));
}

// Never silently apply user input to the newer version of an outfit.
async function atVersion<T>(token: string, look: Look, operation: () => Promise<T>) {
  try {
    return { kind: 'saved', value: await operation() } as const;
  } catch (err) {
    if (!(err instanceof ApiError && ['OUTFIT_VERSION_CONFLICT', 'SLOT_LOCKED'].includes(err.code))) throw err;
    return { kind: 'conflict', latest: await readLook(token, look.outfitId) } as const;
  }
}

export function Feedback({ look, reload, initialText }: {
  look: Look; reload: (updated: Look, explanation: string, draft: string) => void; initialText?: string;
}) {
  const { run, notify } = useControls();
  const path = lookPath(look.outfitId) + '/feedback';
  const { rows, ready, more } = usePages((token, offset) =>
    pageOf(token, path, offset, (note: Note) => validNote(note, look.outfitId)), note => note.feedbackId);
  const [added, setAdded] = useState<Note[]>([]);
  const [draft, setDraft] = useState(initialText ?? '');
  const [positions, setPositions] = useState<string[]>([]);
  const keyFor = useWriteKey();
  const history = new Map([...added, ...rows].map(row => [row.feedbackId, row]));
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim() || !positions.length) return notify('请勾选这次试穿的单品并填写感受。');
    const body = { text: draft.trim(), positions, version: look.version };
    const key = keyFor([path, body, added.length]);
    run(token => atVersion(token, look, async () => {
      const note: Note = await request(path, body, token, 'POST', key);
      check(validNote(note, look.outfitId) && note.outfitVersion === look.version && note.text === body.text &&
        note.items.length === positions.length && positions.every(pos => note.items.some(item =>
          item.position === pos && look.slots.some(slot => slot.position === pos &&
            sameSource(slot.source, item.source) && slot.snapshot.title === item.snapshot.title))),
        '反馈关联的单品与当前搭配不符，请重新打开核对。');
      return note;
    }), result => {
      if (result.kind === 'conflict') return reload(result.latest,
        '搭配已更新，反馈未写入。文字已保留，请重新打开试穿反馈并选择单品。', draft);
      setAdded([result.value, ...added]);
      setDraft('');
      setPositions([]);
      notify('反馈已保存。');
    });
  }
  return <>
    <h1>试穿反馈</h1>
    <form className="stack" onSubmit={submit}>
      <p>关联单品</p>
      <div className="choices">{look.slots.map(slot => <button className="outline" key={slot.position} type="button"
        aria-pressed={positions.includes(slot.position)} onClick={() =>
          setPositions(positions.includes(slot.position) ? positions.filter(p => p !== slot.position) : [...positions, slot.position])}>
        {slot.snapshot.title}
      </button>)}</div>
      <label>试穿感受<textarea rows={3} maxLength={500} value={draft} onChange={e => setDraft(e.target.value)}
        placeholder="写下试穿感受" /></label>
      <button className="swap" disabled={!ready || !positions.length || !draft.trim()}>保存反馈</button>
      <section className="stack">
        <h2>历史反馈</h2>
        {ready && !history.size && <small>暂无反馈</small>}
        {[...history.values()].map(note => <article key={note.feedbackId} className="measure-result">
          <small>{when(note.createdAt)}</small>
          <strong>{note.items.map(i => i.snapshot.title).join('、')}</strong>
          <p>{note.text}</p>
        </article>)}
        {more}
      </section>
    </form>
  </>;
}

export function ReplaceShoes({ look, reload }: Props) {
  const { run } = useControls();
  const { rows, ready, more } = usePages(listItems, i => i.itemId);
  const current = look.slots.find(slot => slot.position === 'shoes')!;
  const [choice, pick] = useState<Item>();
  const occupied = new Set(look.slots.map(s => s.source.type === 'wardrobe' ? s.source.itemId : s.linkedWardrobeItemId));
  const options = rows.filter(i => i.category === 'shoes' && i.wearability === 'wearable' && !occupied.has(i.itemId));
  function save(shoes: Item) {
    const source = { type: 'wardrobe', itemId: shoes.itemId } as const;
    const body = { version: look.version, locked: false, source };
    run(token => atVersion(token, look, async () => {
      const next: Look = await request(lookPath(look.outfitId) + '/slots/shoes', body, token, 'PATCH');
      check(validLook(next) && next.outfitId === look.outfitId && next.version === look.version + 1 &&
        next.slots.length === look.slots.length && look.slots.every(old => next.slots.some(s =>
          s.position === old.position && (s.position === 'shoes'
            ? !s.locked && sameSource(s.source, source) && s.availability === 'wearable'
            : s.locked === old.locked && sameSource(s.source, old.source) && s.image?.assetId === old.image?.assetId))),
        '换鞋结果无法确认，请返回并重新读取搭配。');
      return next;
    }), result => {
      if (result.kind === 'conflict') return reload(result.latest, '搭配已更新，未再次换鞋。请核对后重试。');
      reload(result.value, '已换上' + shoes.title + '，原来的反馈仍在。');
    });
  }
  return <>
    <h1>更换鞋履</h1>
    <div className="stack">
      <p>当前穿着　{current.snapshot.title}</p>
      {ready && !options.length && <p>暂无其他可穿的鞋。</p>}
      {options.map(item => <button className="record" key={item.itemId} aria-pressed={choice === item} onClick={() => pick(item)}>
        <PhotoTile photo={item.image} fallback="鞋履" /><strong>{item.title}</strong>
      </button>)}
      {more}
      <button className="swap" disabled={!choice} onClick={() => choice && save(choice)}>
        {current.locked ? '解锁鞋履并保存替换' : '保存换鞋结果'}
      </button>
    </div>
  </>;
}
