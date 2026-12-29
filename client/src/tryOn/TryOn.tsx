import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ImagePlus, Rotate3D, X } from 'lucide-react';
import { ApiError, apiUrl, request, withSession } from '../previewApi';
import type { Member } from '../collection/shared';
import { checkGateway, edgeEndpoint, generateSheet, TryOnError, type Gateway } from './gateway';
import { encodePhoto, references, type Garment } from './images';
import { Views, type Result } from './Views';
import './tryOn.css';

type Props = { member: Member; garments: Garment[]; disabled?: boolean };
type Phase = 'checking' | 'offline' | 'ready' | 'preparing' | 'pending' | 'done';
const inFlight = new Set<string>();

export function TryOn(props: Props) {
  const { garments, member } = props;
  if (!garments.length || member.session.role !== 'member') return null;
  // Changing the account or any selected item discards the previous fitting.
  const key = JSON.stringify([member.session.userId, garments]);
  return <Entry key={key} {...props} />;
}

function Entry({ member, garments, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>('checking');
  const [message, setMessage] = useState('');
  const [personal, setPersonal] = useState(false);
  const [portrait, setPortrait] = useState('');
  const [extras, setExtras] = useState<Record<number, string>>({});
  const [consent, setConsent] = useState(false);
  const [reading, setReading] = useState(false);
  const [result, setResult] = useState<Result>();
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const target = useRef(-1);
  const [gateway, setGateway] = useState<Gateway>();
  const generation = useRef(0);
  const latestUrl = useRef('');
  const { session, onRefresh, onExpired } = member;
  const busy = phase === 'pending' || phase === 'preparing';
  const missing = garments.some((g, i) => !g.src && !g.assetId && !extras[i]);
  const ready = phase === 'ready' && !reading && !missing && consent && (!personal || !!portrait);

  function release() {
    generation.current++;
    if (latestUrl.current) URL.revokeObjectURL(latestUrl.current);
    latestUrl.current = '';
  }
  useEffect(() => release, []);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  function exit() {
    setOpen(false);
    if (busy) return;
    release();
    setResult(undefined); setPersonal(false); setPortrait(''); setExtras({});
    setReading(false); setMessage(''); setConsent(false); setGateway(undefined);
    setPhase('checking');
  }

  function dismiss() {
    if (result) setOpen(false);
    else exit();
  }

  async function inspect() {
    setPhase('checking'); setMessage('');
    const id = ++generation.current;
    try {
      const configured = import.meta.env.VITE_SUPABASE_URL ?? '';
      const api = apiUrl('');
      const edge = edgeEndpoint(configured, api);
      const data = await withSession(session, onRefresh, async token => {
        if (!edge) return request('outfits/try-on/capability', undefined, token, 'GET');
        const res = await fetch(edge, {
          headers: { Authorization: 'Bearer ' + token }, credentials: 'omit', referrerPolicy: 'no-referrer',
          signal: AbortSignal.timeout(30000), cache: 'no-store', redirect: 'error',
        });
        if (res.status === 401) throw new ApiError(401, 'TOKEN_EXPIRED', '请重新登录。');
        if (!res.ok) throw new Error();
        return res.json();
      });
      if (id !== generation.current) return;
      setGateway({ ...checkGateway(data, configured, api), edge: !!edge });
      setPhase('ready');
    } catch (e) {
      if (id !== generation.current) return;
      if (e instanceof ApiError && e.status === 401) return onExpired();
      setPhase('offline');
      setMessage(e instanceof TryOnError ? e.message : '暂时连不上试穿服务。你的搭配仍在，没有发送照片。');
    }
  }

  async function choose(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file || reading || busy) return;
    const id = generation.current, index = target.current;
    setReading(true); setConsent(false); setMessage('');
    try {
      const data = await encodePhoto(file);
      if (id !== generation.current) return;
      if (index === -1) setPortrait(data);
      else setExtras(old => ({ ...old, [index]: data }));
    } catch (err) {
      if (id === generation.current) setMessage(err instanceof TryOnError ? err.message : '照片读取失败，请重新选择。');
    } finally {
      if (id === generation.current) setReading(false);
    }
  }

  async function submit() {
    const targetGateway = gateway;
    if (!ready || !targetGateway) return;
    if (inFlight.has(session.userId)) {
      setMessage('有一套试穿还在生成，请稍后再试。'); return;
    }
    inFlight.add(session.userId);
    const id = generation.current;
    setPhase('preparing'); setConsent(false); setMessage('');
    try {
      const { token, parts } = await withSession(session, onRefresh, async token => ({
        token, parts: await references(garments, extras, token, targetGateway),
      }));
      if (id !== generation.current) return;
      setPhase('pending');
      // Keep paid requests outside withSession — no replay on timeout, 401 or disconnect.
      const blob = await generateSheet(targetGateway, token, parts, personal ? portrait : undefined);
      if (id !== generation.current) return;
      const image = new Image();
      latestUrl.current = URL.createObjectURL(blob);
      image.src = latestUrl.current;
      try { await image.decode(); }
      catch { throw new TryOnError('试穿图无法显示，可能已计费。请先核对记录。'); }
      if (id !== generation.current) return;
      setResult({ url: image.src, width: image.naturalWidth, height: image.naturalHeight });
      setPhase('done');
    } catch (e) {
      if (id !== generation.current) return;
      if (latestUrl.current) URL.revokeObjectURL(latestUrl.current);
      latestUrl.current = '';
      if (e instanceof ApiError && e.status === 401) return onExpired();
      setPhase('ready');
      setMessage(e instanceof TryOnError ? e.message : '未能读取整套单品，请核对图片后再试。');
    } finally { inFlight.delete(session.userId); }
  }

  return <>
    <button type="button" className="dw-try" disabled={disabled} onClick={() => {
      setOpen(true);
      if (!busy && !result && phase !== 'ready') void inspect();
    }}><Rotate3D />{busy ? '查看试穿进度' : result ? '查看四面图' : '四面试穿'}</button>
    {open && createPortal(<dialog className="dw-fit" ref={dialog} aria-label="四面试穿"
      onCancel={e => { e.preventDefault(); dismiss(); }}
      onKeyDown={e => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          dismiss();
        }
      }}>
      <div className="dw-fit-title"><h2>四面试穿</h2>
        <button type="button" aria-label={busy ? '在后台继续试穿' : result ? '收起四面图' : '关闭试穿'}
          onClick={dismiss}><X /></button>
      </div>
      {phase === 'checking' && <p role="status">正在检查 MiniMax 试穿服务…</p>}
      {message && <p className="dw-alert" role="alert">{message}</p>}
      {phase === 'offline' && <button type="button" className="dw-action" onClick={inspect}>重新检查</button>}
      {phase === 'ready' && <>
        <div className="dw-modes">
          <button type="button" disabled={reading} aria-pressed={!personal} onClick={() => {
            setPersonal(false); setPortrait(''); setConsent(false);
          }}>模特试穿</button>
          <button type="button" disabled={reading} aria-pressed={personal} onClick={() => {
            setPersonal(true); setConsent(false);
          }}>用本人照片</button>
        </div>
        <input hidden type="file" ref={picker} onChange={choose} accept="image/png,image/webp,image/jpeg" />
        {personal && <button className="dw-pick" type="button" disabled={reading}
          onClick={() => { target.current = -1; picker.current?.click(); }}>
          {portrait ? <img src={portrait} alt="原照预览" /> : <ImagePlus />}
          {portrait ? '更换照片' : '选择本人的正面全身照'}
        </button>}
        <h3>本次试穿 · {garments.length} 件</h3>
        <div className="dw-items">{garments.map((g, i) =>
          <button key={i} type="button" disabled={reading} onClick={() => { target.current = i; picker.current?.click(); }}>
            {extras[i] ? <img src={extras[i]} alt="" /> : (g.assetId || g.src) ? <Check /> : <ImagePlus />}
            <span>{g.title}</span><small>{extras[i] ? '已补图' : g.assetId || g.src ? '换图' : '需补图'}</small>
          </button>)}</div>
        <p>补图仅用于这次试穿。侧面和背面由 AI 推测，无法判断尺码是否合身。</p>
        <label className="dw-consent"><input type="checkbox" checked={consent} disabled={reading}
          onChange={e => setConsent(e.target.checked)} />
          <span>{personal ? '我已成年，同意将本人照片和' : '同意将'}本套单品图发给 AIDAP 上的 {gateway?.model}，生成一张四面图。可能消耗额度，断开后仍可能计费。</span>
        </label>
        <button type="button" disabled={!ready} className="dw-action" onClick={submit}>
          {reading ? '正在本机处理图片…' : missing ? '请先补齐单品图片' : '生成四面图'}
        </button>
      </>}
      {busy && <div role="status"><p>{phase === 'preparing' ? '正在准备单品图片…' : '正在生成正面、左侧、背面和右侧…'}</p>
        <p>可以收起进度。请保留当前搭配和页面，离开后可能无法取回结果。</p>
        <button className="dw-action" type="button" onClick={exit}>收起进度</button>
      </div>}
      {result && <><Views result={result} original={personal ? portrait : undefined} />
        <p>换搭配或离开本页后，试穿图会清除。</p>
        <div className="dw-save">
          <button type="button" onClick={exit}>关闭并清除</button>
          <a className="dw-action" download="DressWell-四面试穿.jpg" href={result.url}>保存整图</a>
        </div></>}
    </dialog>, document.body)}
  </>;
}
