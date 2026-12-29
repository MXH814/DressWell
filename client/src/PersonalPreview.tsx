import { ArrowLeftRight, ArrowLeft, Bookmark, ShoppingBag, Plus, ChartNoAxesColumn, ChevronRight, LockKeyhole, Shirt, SlidersHorizontal } from 'lucide-react';
import { TryOn } from './tryOn/TryOn';
import { fromSlot } from './tryOn/images';
import { Collection, type Entry } from './collection/Collection';
import { usePrivatePhoto } from './PrivatePhotos';
import type { Member } from './collection/shared';
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { DisplayForm } from './Mannequin';
import { ApiError, parseConditions, suggest, withSession } from './previewApi';
import type { Conditions, Slot, Suggestion } from './previewApi';
import { Wardrobe } from './Wardrobe';
import { PriceComparison } from './PriceComparison';
import { labels, layerBoxes } from './outfitLayers';

const ProductAdvisor = lazy(() => import('./ProductAdvisor'));

function Layer({ slot }: { slot: Slot }) {
  const { url, onError } = usePrivatePhoto(slot.image);
  const [x, y, width, height] = layerBoxes[slot.position];
  return <g data-slot={slot.position}><title>{slot.snapshot.title}</title>
    {url
      ? <image href={url} {...{ x, y, width, height }} onError={onError} />
      : <g><rect {...{ x, y, width, height }} rx="8" fill="#e8e4db" stroke="#aca69c" strokeDasharray="3 3" />
          <text x={x + width / 2} y={y + height / 2} textAnchor="middle" fill="#59564e" fontSize="10">{labels[slot.position]} · 无图</text></g>}
  </g>;
}

function OutfitForm({ slots }: { slots: Slot[] }) {
  return <DisplayForm label={'无脸人台，' + slots.map(s => s.snapshot.title).join('、')}>
    {Object.keys(layerBoxes).map(position => {
      const slot = slots.find(s => s.position === position);
      return slot && <Layer key={position} slot={slot} />;
    })}
  </DisplayForm>;
}

const daily: Conditions = { occasion: '日常', manualConditions: [] };
const empty: Suggestion = { slots: [], reasons: [], missing: [] };

export function PersonalPreview({ member, onHome, onChat, onSearch, onPhoto, initialConditions, openList, advisor, initialPhoto, onCloset }: {
  advisor: boolean; initialPhoto?: File; onCloset: () => void;
  member: Member; onSearch: (s:string) => void; onHome: () => void; onChat: () => void; onPhoto: () => void;
  initialConditions?: Conditions; openList?: Entry;
}) {
  const { session, onRefresh: setSession, onExpired: expire } = member;
  const [collection, setCollection] = useState<Entry | undefined>(openList);
  const [create, setCreate] = useState(false);
  const [advising, setAdvising] = useState(false);
  const [managing, setManaging] = useState(false);
  const [pricing, setPricing] = useState(false);
  const [conditions, setConditions] = useState(initialConditions ?? daily);
  const [phrase, setPhrase] = useState('');
  const [occasionDraft, setOccasionDraft] = useState('');
  const [notesDraft, setNotesDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [outfit, setOutfit] = useState(empty);
  const [busy, setBusy] = useState(true);
  const running = useRef(false);
  const [message, setMessage] = useState('');
  const { slots, reasons, missing } = outfit;
  const reasonsToFold = reasons.length > 1 ? reasons.filter(reason => reason.includes('标有「')) : [];
  const notices = reasons.filter(reason => !reasonsToFold.includes(reason) && reason !== '已保留其他位置的选择。');
  const shoe = slots.find(s => s.position === 'shoes');
  const shoeGap = missing.find(gap => gap.position === 'shoes');
  const shoeNotice = shoeGap ? shoeGap.reason || '暂无可用鞋履。' : '';

  useEffect(() => { void load(conditions, !!initialConditions); }, []);

  async function load(generate?: Conditions, useAI = false) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage('');
    try {
      const requested = generate ?? conditions;
      const current = !generate && shoe ? slots : undefined;
      const result = await withSession(session, setSession, token => suggest(token, requested, current, useAI));
      // A shoe swap only recalculates the shoe gap. A full generation replaces all gaps.
      const retained = current ? missing.filter(gap =>
        gap.position !== 'shoes' && !result.missing.some(next => next.position === gap.position)
      ) : [];
      setOutfit({ ...result, missing: [...retained, ...result.missing] });
      setConditions(requested);
      setEditing(false);
      setPhrase('');
      const next = result.slots.find(s => s.position === 'shoes');
      if (result.missing.some(m => m.position === 'shoes')) return;
      if (current && next) setMessage('已换上' + next.snapshot.title + '。');
      else if (result.slots.length && !next && !result.missing.length) setMessage('当前搭配缺少鞋履，可稍后重新获取。');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return expire();
      setMessage(error instanceof TypeError || error instanceof DOMException ? '连接失败，请重试。' :
        error instanceof Error ? error.message : '无法读取搭配，请重试。');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function editConditions() {
    setPhrase('');
    setOccasionDraft(conditions.occasion);
    setNotesDraft(conditions.manualConditions.join('\n'));
    setMessage('');
    setEditing(true);
  }

  async function interpret() {
    if (!session || busy || !phrase.trim()) return;
    setBusy(true);
    setMessage('');
    try {
      const parsed = await withSession(session, setSession, token => parseConditions(token, phrase.trim()));
      setOccasionDraft(parsed.occasion);
      setNotesDraft(parsed.manualConditions.join('\n'));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return expire();
      setMessage('未能提取条件，可修改原话或手填。');
    } finally {
      setBusy(false);
    }
  }

  function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const occasion = String(form.get('occasion')).trim();
    const manualConditions = String(form.get('conditions')).split('\n').map(line => line.trim()).filter(Boolean);
    if (!occasion || [...occasion].length > 60) return setMessage('请填写 1 至 60 个字的场合。');
    if (manualConditions.length > 8 || manualConditions.some(line => [...line].length > 60)) {
      return setMessage('最多填写 8 条条件，每条最多 60 个字。');
    }
    void load({ occasion, manualConditions }, form.has('useAI'));
  }

  function resume(changed: boolean) {
    setCollection(undefined);
    setManaging(false);
    setCreate(false);
    if (changed) {
      setOutfit(empty);
      void load(conditions);
    }
  }
  function cancel() {
    setEditing(false);
    setMessage('');
  }
  if (advisor || advising) {
    if (busy) return <p role="status">正在读取衣橱…</p>;
    return <Suspense fallback={<p role="status">正在打开搜款…</p>}>
      <ProductAdvisor {...member} initialPhoto={initialPhoto} closet={slots}
        renderOutfit={items => <OutfitForm slots={items} />}
        onBack={() => { setAdvising(false); if (advisor) onCloset(); }} />
    </Suspense>;
  }
  if (pricing) return <PriceComparison onBack={() => setPricing(false)} onSearch={onSearch} member={member} />;
  if (managing) return <Wardrobe create={create} {...member} onBack={resume} />;
  if (collection) return <Collection entry={collection} member={member} start={{ conditions, slots }} onBack={resume} />;

  const add = <button className="swap add-now" disabled={busy} onClick={() => { setCreate(true); setManaging(true); }}>
    <Plus />添加衣物</button>;
  return <main className={editing ? 'studio account adjust' : 'studio try-on personal-room'}>
    <header>
      <button className="text-button" disabled={busy} onClick={editing ? cancel : onHome}>
        <ArrowLeft />{editing ? '返回衣橱' : '首页'}</button>
      {!editing && <nav>
        <button onClick={() => setPricing(true)} disabled={busy}><ChartNoAxesColumn />同款比价</button>
        <button onClick={() => setCollection('candidates')} disabled={busy}><ShoppingBag />待购清单</button>
        <button onClick={() => setCollection('saved')} disabled={busy}><Bookmark />已保存搭配</button>
      </nav>}
    </header>
    <section className={editing ? 'personal' : 'personal connected'}>
      <div className="closet-title">
        <h1>{editing ? '搭配条件' : '我的衣橱'}</h1>
        {!editing && <button className="text-button" disabled={busy} onClick={() => setManaging(true)}><Shirt />管理衣物</button>}
      </div>
      {editing ? <form key="conditions" onSubmit={generate}>
        <div className="phrase">
          <input aria-label="穿搭需求" value={phrase} maxLength={300} disabled={busy}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void interpret();
              }
            }} placeholder="明天上班要走路，可能下雨" onChange={e => setPhrase(e.target.value)} />
          <button type="button" disabled={busy || !phrase.trim()} onClick={interpret}>AI 提取条件</button>
        </div>
        <label>场合<input name="occasion" value={occasionDraft} onChange={e => setOccasionDraft(e.target.value)} placeholder="例如 通勤" disabled={busy} /></label>
        <label>手填条件（每行一条）
          <textarea name="conditions" value={notesDraft} onChange={e => setNotesDraft(e.target.value)} rows={3}
            placeholder={'下雨\n需要步行'} disabled={busy} />
        </label>
        <label className="ai-opt-in"><input type="checkbox" name="useAI" disabled={busy} />AI 选搭并说明理由</label>
        <button className="swap" disabled={busy}>生成搭配</button>
        <button type="button" className="text-button" disabled={busy}
          onClick={cancel}>取消</button>
      </form> : <>
        <button className="conditions" disabled={busy} onClick={editConditions}>
          <span>{[conditions.occasion, ...conditions.manualConditions].join(' · ')}</span>
          <strong><SlidersHorizontal />调整条件</strong>
        </button>
        <div className="scene">
          {slots.length ? <OutfitForm slots={slots} /> : <div className="empty-rail">
            <h2>{busy ? '正在读取衣橱…' : message ? '重新加载衣橱' : '从第一件衣物开始'}</h2>
            {!busy && !message && add}
          </div>}
        </div>
        <div className="suggestion">
          {!!slots.length && missing.filter(gap => gap.position !== 'shoes').map((gap, index) => <p className="gap" key={index}>
            {gap.reason || (labels[gap.position] || gap.position) + '暂无可用单品'}
          </p>)}
          {outfit.strategy === 'ai' && <p className="style-note">AI 建议 · {outfit.aiReason}</p>}
          {!!slots.length && outfit.strategy === 'rules' && <p>AI 暂无建议，已按衣橱规则搭配。</p>}
          {notices.map((reason, index) => <p key={index}>{reason}</p>)}
          {!!slots.length && <ul className="garments" aria-label="当前搭配">{slots.map(slot =>
            <li key={slot.position}>
              <span>{slot.snapshot.title}</span>
              {slot.position !== 'shoes' && <LockKeyhole aria-label={labels[slot.position] + '已锁定'} />}
            </li>)}</ul>}
          {!!reasonsToFold.length && <details className="reasons">
            <summary>搭配依据<ChevronRight /></summary>
            {reasonsToFold.map((reason, index) => <p key={index}>{reason}</p>)}
          </details>}
        </div>
        <div className="room-tools">
          <TryOn member={member} garments={slots.map(fromSlot)} disabled={busy} />
          {slots.length > 0 && add}
          <button disabled={busy} onClick={onChat}>AI 搭配师</button>
          <button disabled={busy} onClick={() => setAdvising(true)}>拍照搜款</button>
          <button disabled={busy} onClick={onPhoto}>拍照比价</button>
          {slots.length ? <button disabled={busy} onClick={() => setCollection('trial')}>保存当前搭配</button> :
            <button disabled={busy} onClick={() => onSearch('')}>去选购</button>}
        </div>
        {(slots.length > 0 || message) && <button className={slots.length ? 'swap' : 'text-button'} disabled={busy} onClick={() => void load()}>
          <ArrowLeftRight />{shoe ? '只换鞋' : '获取搭配'}
        </button>}
      </>}
      <p className={message.startsWith('已换上') && !busy ? 'sr-only' : 'feedback'} role="status">
        {busy ? '正在读取衣橱…' : message || (!editing && shoeNotice && (slots.length || !shoeNotice.includes('衣橱中还没有')) ? shoeNotice : '')}
      </p>
    </section>
  </main>;
}
