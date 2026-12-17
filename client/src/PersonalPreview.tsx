import { useState, type FormEvent } from 'react';
import { DisplayForm } from './Mannequin';
import { ApiError, startSession, withSession, suggest, type Session, type Slot } from './previewApi';

import { Wardrobe } from './Wardrobe';

const labels: Record<string, string> = {
  top: '上装', bottom: '下装', outerwear: '外套', dress: '连衣裙', accessory: '配饰', shoes: '鞋履',
};

const layerBoxes: Record<string, [number, number, number, number]> = {
  shoes: [53, 310, 105, 34], bottom: [64, 156, 83, 165], top: [41, 37, 128, 137],
  dress: [46, 40, 118, 219], outerwear: [38, 38, 134, 148], accessory: [135, 155, 50, 60],
};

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

export function PersonalPreview({ onClose }: { onClose: () => void }) {
  const [managing, setManaging] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const shoe = slots.find(s => s.position === 'shoes');

  async function load(login?: { email: string; password: string }, regenerate = false) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const active = login ? await startSession(login) : session;
      if (!active) return;
      setSession(active);
      const current = !login && !regenerate && shoe ? slots : undefined;
      const result = await withSession(active, setSession, token => suggest(token, current));
      setSlots(result.slots);
      const missing = result.missing.find(m => m.position === 'shoes');
      const next = result.slots.find(s => s.position === 'shoes');
      setMessage(missing?.reason || (current && next ? '已换上' + next.snapshot.title + '。' :
        next ? '' : '当前搭配缺少鞋履，可稍后重新获取。'));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSession(null);
        setSlots([]);
      }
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

  if (session && managing) {
    return <Wardrobe session={session} onRefresh={setSession} onExpired={() => {
      setSession(null);
      setSlots([]);
      setManaging(false);
      setMessage('会话已结束，请重新登录。');
    }} onBack={changed => {
      setManaging(false);
      if (changed) {
        setSlots([]);
        void load(undefined, true);
      }
    }} />;
  }

  return <main className="studio">
    <header><span className="brand">Dresswell<span>.</span></span>
      <button className="text-button" onClick={onClose}>返回示例</button></header>
    <section className={session ? "personal connected" : "personal"}>
      <div className="closet-title">
        <h1>我的衣橱试搭</h1>
        {session && <button className="text-button" disabled={busy} onClick={() => setManaging(true)}>管理衣物</button>}
      </div>
      {!session ? <form onSubmit={signIn}>
        <label>邮箱<input autoComplete="username" type="email" name="email" required /></label>
        <label>密码<input autoComplete="current-password" type="password" name="password" required /></label>
        <button className="swap" disabled={busy}>登录并预览</button>
      </form> : <>
        <div className="scene"><OutfitForm slots={slots} /></div>
        <ul className="garments" aria-label="当前搭配">{slots.map(slot =>
          <li key={slot.position}>
            <div><small>{labels[slot.position] || slot.position}</small><strong>{slot.snapshot.title}</strong></div>
            {slot.position !== 'shoes' && <small>已锁定</small>}
          </li>)}</ul>
        <button className="swap" disabled={busy} onClick={() => void load()}>{shoe ? '只换鞋' : '获取搭配'}</button>
      </>}
      <p className="feedback" role="status">{busy ? '正在读取衣橱…' : message}</p>
    </section>
  </main>;
}
