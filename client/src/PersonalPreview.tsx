import { ArrowLeftRight, ChartNoAxesColumn, ChevronRight, LockKeyhole, Shirt, SlidersHorizontal } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { DisplayForm } from './Mannequin';
import { ApiError, parseConditions, privateImageUrl, startSession, suggest, withSession } from './previewApi';
import type { Conditions, Session, Slot, Suggestion } from './previewApi';
import { Wardrobe } from './Wardrobe';
import { PriceComparison } from './PriceComparison';
import { labels, layerBoxes } from './outfitLayers';

function OutfitForm({ slots }: { slots: Slot[] }) {
  return <DisplayForm label={'无脸人台，' + slots.map(s => s.snapshot.title).join('、')}>
    {Object.entries(layerBoxes).map(([position, [x, y, width, height]]) => {
      const slot = slots.find(s => s.position === position);
      if (!slot) return null;
      const image = privateImageUrl(slot.image?.signedUrl);
      return <g key={position} data-slot={position}><title>{slot.snapshot.title}</title>
        {image
          ? <image href={image} {...{ x, y, width, height }} />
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
  const [phrase, setPhrase] = useState('');
  const [occasionDraft, setOccasionDraft] = useState('');
  const [notesDraft, setNotesDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [outfit, setOutfit] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [register, setRegister] = useState(false);
  const { slots, reasons, missing } = outfit;
  const reasonsToFold = reasons.length > 1 ? reasons.filter(reason => reason.includes('标有「')) : [];
  const notices = reasons.filter(reason => !reasonsToFold.includes(reason) && reason !== '已保留其他位置的选择。');
  const shoe = slots.find(s => s.position === 'shoes');
  const shoeGap = missing.find(gap => gap.position === 'shoes');
  const shoeNotice = shoeGap ? shoeGap.reason || '暂无可用鞋履。' : '';

  function expire(reason = '会话已结束，请重新登录。') {
    setPhrase('');
    setOccasionDraft('');
    setNotesDraft('');
    setSession(null);
    setOutfit(empty);
    setConditions(daily);
    setEditing(false);
    setManaging(false);
    setPricing(false);
    setMessage(reason);
  }

  async function load(login?: { email: string; password: string }, generate?: Conditions, useAI = false) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const active = login ? await startSession(login, register ? 'register' : 'login') : session;
      if (!active) return;
      setRegister(false);
      setSession(active);
      const requested = generate ?? conditions;
      const current = !login && !generate && shoe ? slots : undefined;
      const result = await withSession(active, setSession, token => suggest(token, requested, current, useAI));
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
      else if (!next && !result.missing.length) setMessage('当前搭配缺少鞋履，可稍后重新获取。');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return expire(login ? error.message : undefined);
      if (register && error instanceof ApiError && error.code === 'CONFIRMATION_REQUIRED') setRegister(false);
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
    void load(undefined, { occasion, manualConditions }, form.has('useAI'));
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

  return <main className={session && !editing ? "studio try-on" : "studio account"}>
    <header><span className="brand">Dresswell<span>.</span></span>
      <nav>
        {session && !editing && <button className="text-button" disabled={busy} onClick={() => setPricing(true)}>
          <ChartNoAxesColumn />同款比价
        </button>}
        <button className="text-button exit" onClick={onClose}>{session ? '退出衣橱' : '返回示例'}</button>
      </nav>
    </header>
    <section className={session && !editing ? "personal connected" : "personal"}>
      <div className="closet-title">
        <h1>{editing ? '搭配条件' : session ? '我的衣橱' : register ? '创建账号' : '登录衣橱'}</h1>
        {session && !editing && <button className="text-button" disabled={busy} onClick={() => setManaging(true)}><Shirt />管理衣物</button>}
      </div>
      {!session ? <form key={register ? 'register' : 'login'} onSubmit={signIn}>
        <label>邮箱<input autoComplete="username" type="email" name="email" required /></label>
        <label>密码<input autoComplete={register ? "new-password" : "current-password"} type="password" name="password" minLength={register ? 8 : 1} maxLength={128} placeholder={register ? "至少 8 位" : undefined} required /></label>
        <button className="swap" disabled={busy}>{register ? '注册并进入衣橱' : '登录并预览'}</button>
        <button className="text-button" type="button" disabled={busy}
          onClick={() => { setRegister(!register); setMessage(''); }}>{register ? '返回登录' : '注册账号'}</button>
      </form> : editing ? <form key="conditions" onSubmit={generate}>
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
          onClick={() => { setEditing(false); setMessage(''); }}>取消</button>
      </form> : <>
        <button className="conditions" disabled={busy} onClick={editConditions}>
          <span>{[conditions.occasion, ...conditions.manualConditions].join(' · ')}</span>
          <strong><SlidersHorizontal />调整条件</strong>
        </button>
        <div className="scene"><OutfitForm slots={slots} /></div>
        <div className="suggestion">
          {missing.filter(gap => gap.position !== 'shoes').map((gap, index) => <p className="gap" key={index}>
            {gap.reason || (labels[gap.position] || gap.position) + '暂无可用单品'}
          </p>)}
          {outfit.strategy === 'ai' && <p className="style-note">AI 建议 · {outfit.aiReason}</p>}
          {outfit.strategy === 'rules' && <p>AI 暂无建议，已按衣橱规则搭配。</p>}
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
        <button className="swap" disabled={busy} onClick={() => void load()}>
          <ArrowLeftRight />{shoe ? '只换鞋' : '获取搭配'}
        </button>
      </>}
      <p className={message.startsWith('已换上') && !busy ? 'sr-only' : 'feedback'} role="status">
        {busy ? '正在读取衣橱…' : message || (!editing && shoeNotice)}
      </p>
    </section>
  </main>;
}
