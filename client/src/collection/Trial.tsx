import { useState, type FormEvent } from 'react';
import { listItems, categories, type Item } from '../wardrobeApi';
import type { Conditions, Slot } from '../previewApi';
import { saveLook, type Candidate, type Choice, type Look } from './api';
import { TryOn } from '../tryOn/TryOn';
import { type Member, PhotoTile, specText, useControls, usePages, useWriteKey } from './shared';

export type StartingPoint = { conditions: Conditions; slots: Slot[] };
const order = ['top', 'dress', 'outerwear', 'bottom', 'shoes', 'accessory'] as const;
function clashes(a: string, b: string) {
  return a === b || a === 'dress' && (b === 'top' || b === 'bottom') ||
    b === 'dress' && (a === 'top' || a === 'bottom');
}

export function Trial({ member, candidate, start, done }: {
  member: Member;
  candidate?: Candidate; start: StartingPoint; done: (look: Look) => void;
}) {
  const { run, notify, busy } = useControls();
  const { rows, ready, more } = usePages(listItems, i => i.itemId);
  const [picked, setPicked] = useState<Record<string, string>>(() => Object.fromEntries(start.slots.flatMap(s =>
    s.source.type === 'wardrobe' && (!candidate || !clashes(s.position, candidate.category))
      ? [[s.position, s.source.itemId]] : [])));
  const nextKey = useWriteKey();
  const available = rows.filter(item => item.wearability === 'wearable' && item.category !== 'other' &&
    (!candidate || !clashes(item.category, candidate.category) && item.itemId !== candidate.linkedWardrobeItemId));
  const chosen = order.flatMap(position => available.filter(i => i.category === position && picked[position] === i.itemId));
  const unresolved = Object.keys(picked).filter(position => !chosen.some(item => item.category === position));
  const missing = candidate && ready && !more
    ? (['top', 'bottom', 'shoes'] as const).filter(position =>
      !clashes(candidate.category, position) && !available.some(i => clashes(position, i.category)))
    : [];

  function toggle(item: Item) {
    const next = { ...picked };
    for (const position of Object.keys(next)) if (clashes(position, item.category)) delete next[position];
    if (picked[item.category] !== item.itemId) next[item.category] = item.itemId;
    setPicked(next);
    notify('');
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || unresolved.length) return notify('请先核对不可用的单品。');
    const data = new FormData(event.currentTarget);
    const occasion = String(data.get('occasion')).trim();
    const manualConditions = String(data.get('notes')).split('\n').map(s => s.trim()).filter(Boolean);
    if (!occasion || [...occasion].length > 60) return notify('请填写 1 至 60 个字的场合。');
    if (manualConditions.length > 8 || manualConditions.some(line => [...line].length > 60)) {
      return notify('最多填写 8 条条件，每条最多 60 个字。');
    }
    if (!chosen.length) return notify('请至少选一件自己的衣物。');
    const slots: Choice[] = chosen.map(item => ({
      position: item.category, locked: item.category !== 'shoes', source: { type: 'wardrobe', itemId: item.itemId },
    }));
    if (candidate) slots.unshift({
      position: candidate.category, locked: true, source: { type: 'candidate', candidateId: candidate.candidateId },
    });
    const body = { occasion, manualConditions, slots };
    const key = nextKey(body);
    run(token => saveLook(token, body, key), done);
  }

  return <>
    <h1>{candidate ? '买前试搭' : '保存当前搭配'}</h1>
    <form className="stack" onSubmit={save}>
      <div className="lineup" role="group" aria-label="本套单品">
        {candidate && <div>
          <PhotoTile photo={candidate.screenshot} fallback={categories[candidate.category]} />
          <small>{candidate.state === 'pending_delivery' ? '已买待收' : '待购款'}</small><strong>{candidate.title}</strong>
        </div>}
        {chosen.map(item => <div key={item.itemId}>
          <PhotoTile photo={item.image} fallback={categories[item.category]} />
          <strong>{item.title}</strong>
        </div>)}
      </div>
      {candidate && <small>{specText(candidate.spec)}</small>}
      <TryOn member={member} disabled={busy || !ready || !!unresolved.length} garments={[
        ...chosen.map(item => ({ position: item.category, title: item.title, assetId: item.image?.assetId })),
        ...(candidate ? [{ position: candidate.category, title: candidate.title, assetId: candidate.screenshot?.assetId }] : []),
      ]} />
      <h2>从衣橱选择</h2>
      {!!missing.length && <p className="advice">
        暂无可穿的{missing.map(key => categories[key]).join('、')}。{chosen.length ? '可以先保存已选单品，或到衣橱补充。' : '可到衣橱补充。'}
      </p>}
      {ready && !available.length && <p>暂无可用衣物</p>}
      <div className="wardrobe-grid">{available.map(item => <button type="button" key={item.itemId}
        aria-pressed={picked[item.category] === item.itemId} onClick={() => toggle(item)}>
        <PhotoTile photo={item.image} fallback={categories[item.category]} />
        <span>{item.title}<small>{categories[item.category]}</small></span>
      </button>)}</div>
      {more}
      {ready && !!unresolved.length && <small>
        {unresolved.map(key => categories[key as Item['category']]).join('、')}
        {more ? '尚未加载，请先加载更多衣物。' : '已不可用，请重新选择或取消该位置。'}
      </small>}
      {ready && !more && !!unresolved.length &&
        <button type="button" className="outline" onClick={() =>
          setPicked(Object.fromEntries(chosen.map(i => [i.category, i.itemId])))}>移除不可用的位置</button>}
      <label>场合<input name="occasion" required maxLength={60} defaultValue={start.conditions.occasion} /></label>
      <label>搭配条件（每行一条）<textarea name="notes" rows={2} defaultValue={start.conditions.manualConditions.join('\n')} /></label>
      <button className="swap" disabled={!ready || !chosen.length || unresolved.length > 0}>保存这套搭配</button>
    </form>
  </>;
}
