import { useState } from 'react';
import { categories } from '../wardrobeApi';
import { PriceComparison, type PriceStart } from '../PriceComparison';
import { CandidateEditor } from './CandidateEditor';
import { Purchase } from './Purchase';
import { Feedback, ReplaceShoes } from './LookActions';
import { TryOn } from '../tryOn/TryOn';
import { fromSlot } from '../tryOn/images';
import { Trial, type StartingPoint } from './Trial';
import { SizeCheck, type FitTarget } from './SizeCheck';
import { pageOf, readCandidate, readLook, states, validCandidate, validSummary,
  type Candidate, type Look, type Piece, type Spec, type Summary } from './api';
import { Panel, PhotoTile, specText, useControls, usePages, when, type Member } from './shared';
import './collection.css';

export type Entry = 'candidates' | 'saved' | 'trial';
type Screen = { page: 'candidates' | 'saved' } | { page: 'trial' | 'edit'; item?: Candidate } |
  { page: 'prices'; initial: PriceStart } |
  { page: 'candidate'; item: Candidate } | { page: 'fit'; target: FitTarget } |
  { page: 'look'; look: Look; message?: string; draft?: string } |
  { page: 'feedback'; look: Look; draft?: string } | { page: 'shoes'; look: Look };
type Open = (screen: Screen) => void;

function Compare({ title, spec, origin, open }: {
  title: string; spec?: Spec | null; origin: PriceStart['origin']; open: Open;
}) {
  if (spec?.verification !== 'verified') return null;
  const { styleCode, variantId, color, size } = spec;
  if (!styleCode || !variantId || !color || !size) return null;
  return <button className={origin === '待购款' ? 'outline' : 'text-button'} onClick={() =>
    open({ page: 'prices', initial: { title, styleCode, variantId, color, size, origin } })}>
    {origin === '待购款' ? '查这个色码的价格' : '按保存时的规格查价'}
  </button>;
}

function Candidates({ open }: { open: Open }) {
  const { run } = useControls();
  const { rows, ready, more } = usePages((token, offset) =>
    pageOf(token, 'purchase-candidates', offset, validCandidate), c => c.candidateId);
  return <>
    <h1>待购清单</h1>
    <div className="stack">
      <button className="swap" onClick={() => open({ page: 'edit' })}>＋ 添加待购款</button>
      {ready && !rows.length && <p className="empty">暂无待购款</p>}
      {rows.map(c => <button className="record" key={c.candidateId}
        onClick={() => run(token => readCandidate(token, c.candidateId), item => open({ page: 'candidate', item }))}>
        <PhotoTile photo={c.screenshot} fallback={categories[c.category]} />
        <span><strong>{c.title}</strong><small>{specText(c.spec)}</small></span>
        <span className="tag">{states[c.state]}</span>
      </button>)}
      {more}
    </div>
  </>;
}

function Saved({ open }: { open: Open }) {
  const { run } = useControls();
  const { rows, ready, more } = usePages((token, offset) =>
    pageOf(token, 'outfits', offset, validSummary), l => l.outfitId);
  return <>
    <h1>已保存搭配</h1>
    <div className="stack">
      {ready && !rows.length && <p className="empty">还没有保存过搭配</p>}
      {rows.map((row: Summary) =>
        <button className="record saved-row" key={row.outfitId}
          onClick={() => run(token => readLook(token, row.outfitId), look => open({ page: 'look', look }))}>
          <span className="previews">
            {(row.previews.length ? row.previews : [null]).map((photo, i) =>
              <PhotoTile key={i} photo={photo} fallback="搭配" />)}
          </span>
          <span><strong>{row.occasion}</strong><small>{when(row.savedAt)}</small>
</span>
          <span aria-hidden="true">›</span>
        </button>)}
      {more}
    </div>
  </>;
}

function CandidateView({ item, open, invalidate, occasion, onChange }: {
  item: Candidate; open: Open; invalidate: () => void; occasion: string; onChange: (next: Candidate) => void;
}) {
  const { run } = useControls();
  const editable = item.state === 'saved_candidate' || item.state === 'pending_delivery';
  return <>
    <div className="item-heading">
      <h1>{item.title}</h1>
      {editable && <button className="text-button" onClick={() => open({ page: 'edit', item })}>编辑待购款</button>}
    </div>
    <div className="stack item-detail">
      <p><span className="tag">{states[item.state]}</span> {categories[item.category]} · {specText(item.spec)}</p>
      {item.screenshot && <div className="product-photo"><PhotoTile photo={item.screenshot} fallback="截图暂不可用" /></div>}
      {item.sourceUrl && <a href={item.sourceUrl} target="_blank" rel="noreferrer">查看原商品 ↗</a>}
      {editable && item.category !== 'other' && <button className="swap" onClick={() => open({ page: 'trial', item })}>用我的衣物试搭</button>}
      {editable && item.category === 'other' && <small>请先选定具体的穿搭类别。</small>}
      <div className="pair item-options">
        {item.state !== 'returned' && <Compare open={open} title={item.title} spec={item.spec} origin="待购款" />}
        {item.spec?.variantId && item.state !== 'returned' &&
          <button className="outline" onClick={() => open({ page: 'fit',
            target: { title: item.title, category: item.category, spec: item.spec!, occasion } })}>尺码对照</button>}
      </div>
      {!item.spec?.variantId && editable && <small>选定目录规格后可对照尺码。</small>}
      <Purchase key={item.state} item={item} changed={onChange} invalidate={invalidate} />
      <div className="item-tools">
        <button className="text-button" onClick={() => open({ page: 'saved' })}>打开已保存搭配</button>
        <button className="text-button" onClick={() => run(token => readCandidate(token, item.candidateId), onChange)}>
          刷新待购款
        </button>
      </div>
    </div>
  </>;
}

function sourceLabel(slot: Piece) {
  if (slot.source.type === 'wardrobe') return '我的衣橱';
  return '候选 · ' + states[slot.candidateState!];
}

function LookView({ member, look, open, replace, message }: { member: Member; look: Look; open: Open; replace: Open; message?: string }) {
  const { run } = useControls();
  function refresh() {
    run(token => readLook(token, look.outfitId), latest => replace({ page: 'look', look: latest }));
  }
  return <>
    <h1>{look.occasion}</h1>
    <div className="stack">
      {message && <p className="advice">{message}</p>}
      <small>{when(look.savedAt)}</small>
      {!!look.manualConditions.length && <p>{look.manualConditions.join(' · ')}</p>}
      <h2>保存的单品</h2>
      <ul className="pieces">{look.slots.map(slot => {
        const { title, candidateSpec: spec, category } = slot.snapshot;
        const status = { wearable: '可穿', unavailable: '暂不可穿', returned: '已退货', candidate: '未入橱' }[slot.availability];
        return <li key={slot.position}>
          <div className="record">
            <PhotoTile photo={slot.image} fallback={categories[category]} />
            <span><strong>{title}</strong><small>{sourceLabel(slot)}{slot.candidateState === 'returned' ? '' : ' · ' + status}</small>
              {slot.source.type === 'candidate' && <small>保存时规格 · {specText(spec)}</small>}
            </span>
          </div>
          {spec?.variantId && <button className="text-button" onClick={() => open({
            page: 'fit', target: { title, category, spec, occasion: look.occasion },
          })}>对照保存时的尺码</button>}
          {slot.source.type === 'candidate' && <Compare open={open} title={title} spec={spec} origin="搭配详情" />}
        </li>;
      })}</ul>
      <TryOn member={member} garments={look.slots.map(fromSlot)}
        disabled={look.slots.some(s => s.availability === 'returned' || s.availability === 'unavailable')} />
      <div className="pair">
        <button className="swap" onClick={() => open({ page: 'feedback', look })}>试穿反馈</button>
        {look.slots.some(s => s.position === 'shoes') &&
          <button className="outline" onClick={() => open({ page: 'shoes', look })}>更换鞋履</button>}
      </div>
      <button className="text-button" onClick={refresh}>重新读取搭配</button>
    </div>
  </>;
}

export function Collection({ entry, member, start, onBack }: {
  entry: Entry; member: Member; start: StartingPoint; onBack: (wardrobeChanged: boolean) => void;
}) {
  const [stack, setStack] = useState<Screen[]>([{ page: entry }]);
  const [wardrobeChanged, setChanged] = useState(false);
  const screen = stack[stack.length - 1];
  const open: Open = next => {
    if (screen.page === 'look' && next.page === 'feedback' && screen.draft) {
      setStack([...stack.slice(0, -1), { page: 'look', look: screen.look }, { ...next, draft: screen.draft }]);
    } else setStack([...stack, next]);
  };
  const replace: Open = next => setStack([...stack.slice(0, -1), next]);
  function back() {
    if (stack.length === 1) onBack(wardrobeChanged);
    else setStack(stack.slice(0, -1));
  }
  function reload(look: Look, message: string, draft?: string) {
    setStack([...stack.slice(0, -2), { page: 'look', look, message, draft }]);
  }
  function render() {
    switch (screen.page) {
      case 'candidates': return <Candidates open={open} />;
      case 'saved': return <Saved open={open} />;
      case 'candidate': return <CandidateView item={screen.item} open={open} invalidate={() => setChanged(true)}
        occasion={start.conditions.occasion} onChange={item => {
          if (item.state === 'kept' || item.state === 'returned') setChanged(true);
          replace({ page: 'candidate', item });
        }} />;
      case 'edit': return <CandidateEditor prior={screen.item} done={item =>
        setStack([{ page: 'candidates' }, { page: 'candidate', item }])} />;
      case 'trial': return <Trial member={member} candidate={screen.item} start={start} done={look =>
        setStack([{ page: 'saved' }, { page: 'look', look }])} />;
      case 'look': return <LookView member={member} look={screen.look} open={open} replace={replace} message={screen.message} />;
      case 'feedback': return <Feedback look={screen.look} reload={reload} initialText={screen.draft} />;
      case 'shoes': return <ReplaceShoes look={screen.look} reload={reload} />;
      case 'fit': return <SizeCheck target={screen.target} />;
    }
  }
  if (screen.page === 'prices') return <PriceComparison member={member} initial={screen.initial} onBack={back} />;
  const parent = stack.at(-2)?.page;
  const caption = !parent ? '返回试搭' : parent === 'saved' ? '已保存搭配' :
    parent === 'candidates' ? '待购清单' : parent === 'candidate' ? '待购款详情' : '搭配详情';
  return <Panel key={screen.page} member={member} back={back} caption={caption}>{render()}</Panel>;
}
