import { useState, type FormEvent } from 'react';
import { DisplayForm } from './Mannequin';
import { ApiError, startSession, suggest, withSession } from './previewApi';
import type { Conditions, Session, Slot, Suggestion } from './previewApi';
import { Wardrobe } from './Wardrobe';
import { PriceComparison } from './PriceComparison';
import { labels, layerBoxes } from './outfitLayers';

function OutfitForm({ slots }: { slots: Slot[] }) {
  return <DisplayForm label={'无脸人台，' + slots.map(s => s.snapshot.title).join('、')}>
    {Object.entries(layerBoxes).map(([position, [x, y, width, height]]) => {
      const slot = slots.find(s => s.position === position);
      if (!slot) return null;
      return <g key={position} data-slot={position}><title>{slot.snapshot.title}</title>
        {slot.image?.signedUrl
          ? <image href={slot.image.signedUrl} {...{ x, y, width, height }} />
          : <g><rect {...{ x, y, width, height }} rx="8" fill="#e8e4db" stroke="#aca69c" strokeDasharray="3 3" />
              <text x={x + width / 2} y={y + height / 2} textAnchor="middle" fill="#59564e" fontSize="10">{labels[position]} · 无图</text></g>}
      </g>;
    })}
  </DisplayForm>;
}

const daily: Conditions = { occasion: '日常', manualConditions: [] };
const empty: Suggestion = { slots: [], reasons: [], missing: [] };

export function PersonalPreview({ onClose }: { onClose: () => void }) {
  const [managing, setManaging] = useState(false);
  const [pricing, setPricing] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [conditions, setConditions] = useState(daily);
  const [editing, setEditing] = useState(false);
  const [outfit, setOutfit] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const { slots, reasons, missing } = outfit;
  const shoe = slots.find(s => s.position === 'shoes');
  const shoeGap = missing.find(gap => gap.position === 'shoes');
  const shoeNotice = shoeGap ? shoeGap.reason || '暂无可用鞋履。' : '';

  function expire(reason = '会话已结束，请重新登录。') {
    setSession(null);
    setOutfit(empty);
    setConditions(daily);
    setEditing(false);
    setManaging(false);
    setPricing(false);
    setMessage(reason);
  }

  async function load(login?: { email: string; password: string }, generate?: Conditions) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const active = login ? await startSession(login) : session;
      if (!active) return;
      setSession(active);
      const requested = generate ?? conditions;
      const current = !login && !generate && shoe ? slots : undefined;
      const result = await withSession(active, setSession, token => suggest(token, requested, current));
      // A shoe swap only recalculates the shoe gap. A full generation replaces all gaps.
      const retained = current ? missing.filter(gap =>
        gap.position !== 'shoes' && !result.missing.some(next => next.position === gap.position)
      ) : [];
      setOutfit({ ...result, missing: [...retained, ...result.missing] });
      setConditions(requested);
      setEditing(false);
      const next = result.slots.find(s => s.position === 'shoes');
      if (result.missing.some(m => m.position === 'shoes')) return;
      if (current && next) setMessage('已换上' + next.snapshot.title + '。');
      else if (!next && !result.missing.length) setMessage('当前搭配缺少鞋履，可稍后重新获取。');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return expire(login ? error.message : undefined);
      setMessage(error instanceof TypeError || error instanceof DOMException ? '连接失败，请重试。' :
        error instanceof Error ? error.message : '无法读取搭配，请重试。');
    } finally {
      setBusy(false);
    }
  }

  function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void load({ email: String(form.get('email')).trim(), password: String(form.get('password')) });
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
    void load(undefined, { occasion, manualConditions });
  }

  if (session && pricing) {
    return <PriceComparison onBack={() => setPricing(false)} member={{ session, onRefresh: setSession, onExpired: expire }} />;
  }

  if (session && managing) {
    return <Wardrobe session={session} onRefresh={setSession} onExpired={expire} onBack={changed => {
      setManaging(false);
      if (changed) {
        setOutfit(empty);
        void load(undefined, conditions);
      }
    }} />;
  }

  return <main className="studio">
    <header><span className="brand">Dresswell<span>.</span></span>
      {session && !editing && <button className="text-button" disabled={busy} onClick={() => setPricing(true)}>同款比价</button>}
      <button className="text-button" onClick={onClose}>返回示例</button></header>
    <section className={session && !editing ? "personal connected" : "personal"}>
      <div className="closet-title">
        <h1>{editing ? '搭配条件' : '我的衣橱试搭'}</h1>
        {session && !editing && <button className="text-button" disabled={busy} onClick={() => setManaging(true)}>管理衣物</button>}
      </div>
      {!session ? <form key="login" onSubmit={signIn}>
        <label>邮箱<input autoComplete="username" type="email" name="email" required /></label>
        <label>密码<input autoComplete="current-password" type="password" name="password" required /></label>
        <button className="swap" disabled={busy}>登录并预览</button>
      </form> : editing ? <form key="conditions" onSubmit={generate}>
        <label>场合<input name="occasion" defaultValue={conditions.occasion} placeholder="例如 通勤" disabled={busy} /></label>
        <label>手填条件（选填）
          <textarea name="conditions" defaultValue={conditions.manualConditions.join('\n')} rows={4}
            placeholder={'下雨\n需要步行'} disabled={busy} aria-describedby="condition-hint" />
        </label>
        <small id="condition-hint">每行一条，最多 8 条，每条最多 60 个字。</small>
        <button className="swap" disabled={busy}>生成搭配</button>
        <button type="button" className="text-button" disabled={busy}
          onClick={() => { setEditing(false); setMessage(''); }}>取消</button>
      </form> : <>
        <button className="conditions" disabled={busy} onClick={() => { setEditing(true); setMessage(''); }}>
          <span>{[conditions.occasion, ...conditions.manualConditions].join(' · ')}</span>
          <strong>调整条件</strong>
        </button>
        <div className="scene"><OutfitForm slots={slots} /></div>
        <div className="suggestion">
          {missing.filter(gap => gap.position !== 'shoes').map((gap, index) => <p className="gap" key={index}>
            {labels[gap.position] || gap.position} · {gap.reason || '暂无可用单品'}
          </p>)}
          {reasons.map((reason, index) => <p key={index}>{reason}</p>)}
          <ul className="garments" aria-label="当前搭配">{slots.map(slot =>
            <li key={slot.position}>
              <div><small>{labels[slot.position] || slot.position}</small><strong>{slot.snapshot.title}</strong></div>
              {slot.position !== 'shoes' && <small>已锁定</small>}
            </li>)}</ul>
        </div>
        <button className="swap" disabled={busy} onClick={() => void load()}>{shoe ? '只换鞋' : '获取搭配'}</button>
      </>}
      <p className="feedback" role="status">
        {busy ? '正在读取衣橱…' : message || (!editing && shoeNotice)}
      </p>
    </section>
  </main>;
}
