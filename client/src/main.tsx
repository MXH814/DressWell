import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, Camera, ChartNoAxesColumn, Heart, House, Layers, LogOut, Search, Shirt, Sparkles, UserRound } from 'lucide-react';
import { ApiError, request, startSession, withSession, type Session, type Conditions } from './previewApi';
import { PrivatePhotos } from './PrivatePhotos';
import { PersonalPreview } from './PersonalPreview';
import { PriceComparison } from './PriceComparison';
import { QuoteMaintenance } from './QuoteMaintenance';
import { Demo } from './Demo';
import { Store, type Page, type Piece } from './Store';
import { Assistant } from './Assistant';
import './studio.css';
import './shop.css';

const sessionKey = 'dresswell.member.v1';
function readSession(): Session | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(sessionKey) || 'null');
    if (value?.role === 'member' && [value.userId, value.accessToken, value.refreshToken]
      .every(s => typeof s === 'string' && s.trim())) return value;
  } catch { /* Storage may be disabled. */ }
  return null;
}

function Login({ onBack, onSuccess, reason, resumeStaff }: {
  onBack: () => void; onSuccess: (session: Session) => void; reason: string; resumeStaff: boolean;
}) {
  const [mode, setMode] = useState<'login' | 'register' | 'staff'>(resumeStaff ? 'staff' : 'login');
  const [error, setError] = useState(reason);
  const [busy, setBusy] = useState(false);
  const staff = mode === 'staff';
  const register = mode === 'register';
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      const credentials = { email: String(form.get('email')).trim(), password: String(form.get('password')) };
      onSuccess(await startSession(credentials, register ? 'register' : 'login', staff ? 'quote_maintainer' : 'member'));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CONFIRMATION_REQUIRED') setMode('login');
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : '连接失败，请重试。');
    } finally { setBusy(false); }
  }
  return <main className="studio account sign-in">
    <header><button className="text-button" disabled={busy} onClick={onBack}><ArrowLeft />返回</button><span className="brand">Dresswell.</span></header>
    <section className="personal"><h1>{staff ? '报价维护' : register ? '创建账号' : '登录衣橱'}</h1>
      <form key={mode} onSubmit={submit}>
        <label>邮箱<input autoComplete="username" type="email" name="email" required disabled={busy}/></label>
        <label>密码<input autoComplete={register ? 'new-password' : 'current-password'} type="password" name="password" minLength={register ? 8 : 1} maxLength={128} placeholder={register ? '至少 8 位' : undefined} disabled={busy} required/></label>
        <p role="status" className="feedback">{error}</p>
        <button className="swap" disabled={busy}>{busy ? '正在连接…' : staff ? '登录报价维护' : register ? '注册并进入衣橱' : '登录并预览'}</button>
        <div className="login-links">
          {!staff && <button type="button" disabled={busy} onClick={() => { setMode(register ? 'login' : 'register'); setError(''); }}>{register ? '返回登录' : '注册账号'}</button>}
          {!register && <button type="button" disabled={busy} onClick={() => { setMode(staff ? 'login' : 'staff'); setError(''); }}>{staff ? '返回成员登录' : '报价维护入口'}</button>}
        </div>
      </form>
    </section>
  </main>;
}

const nav = [
  { id: 'home', label: '发现', Icon: House }, { id: 'shop', label: '选购', Icon: Search },
  { id: 'mix', label: '试搭间', Icon: Layers }, { id: 'chat', label: 'AI 搭配师', Icon: Sparkles },
  { id: 'closet', label: '我的衣橱', Icon: Shirt },
] as const;
const pages: Page[] = ['home','shop','mix','closet','chat','camera','likes','demo','saved','candidates','prices','advisor'];
function current(): Page {
  const id = location.hash.slice(1) as Page;
  if (pages.includes(id)) return id;
  return new URLSearchParams(location.search).get('advisor') === '1' ||
    import.meta.env.VITE_ADVISOR_ENABLED === 'true' ? 'advisor' : 'home';
}

function App() {
  const [session, setSession] = useState(readSession);
  const activeSession = useRef(session);
  const [page, setPage] = useState(current);
  const [resumeStaff, setResumeStaff] = useState(false);
  const [fitLogin, setFitLogin] = useState(false);
  const [pendingItem, setPendingItem] = useState<Piece>();
  const [returnAfterLogin, setReturnAfterLogin] = useState<Page>('home');
  const [context, setContext] = useState('');
  const [reason, setReason] = useState('');
  const [look, setLook] = useState<Conditions>();
  const [keyword, setKeyword] = useState('');
  const [code, setCode] = useState('');
  const [photo, setPhoto] = useState<File>();
  const [chat, setChat] = useState<string[]>([]);
  const [from, setFrom] = useState<Page>('home');
  const [selected, setSelected] = useState<string[]>(['knit','denim','suede','bag']);
  useEffect(() => {
    function pop() { setFitLogin(false); setPage(current()); setLook(undefined); setPhoto(undefined); }
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
  function go(next: Page) {
    if (next === 'chat' && page !== 'chat') setFrom(page);
    if (next !== 'chat') setContext('');
    if (next !== 'advisor') setPhoto(undefined);
    if (!session && page !== next) setReturnAfterLogin(page);
    if (page !== next) history.pushState(null, '', '#' + next);
    setPage(next);
    setLook(undefined);
    setReason('');
    setResumeStaff(false);
    window.scrollTo(0, 0);
  }
  function remember(next: Session | null) {
    activeSession.current = next;
    setSession(next);
    try {
      if (next?.role === 'member') sessionStorage.setItem(sessionKey, JSON.stringify(next));
      else sessionStorage.removeItem(sessionKey);
    } catch { /* Keep the active tab usable with in-memory state. */ }
  }
  function clear() {
    remember(null);
    setChat([]);
    setPendingItem(undefined);
    setKeyword('');
    setCode('');
    setLook(undefined);
    setSelected(['knit','denim','suede','bag']);
  }
  function logout() {
    if (session) {
      // Local logout must also work when the server cannot be reached.
      void withSession(session, () => {}, token => request('auth/logout', undefined, token)).catch(() => {});
    }
    clear();
    go(session?.role === 'quote_maintainer' ? 'closet' : 'home');
  }
  function expired() {
    clear();
    go('closet');
    setReturnAfterLogin('home');
    setResumeStaff(session?.role === 'quote_maintainer');
    setReason('会话已结束，请重新登录。');
  }
  const member = session && {
    session,
    onRefresh: (next: Session) => { if (activeSession.current === session) remember(next); },
    onExpired: () => { if (activeSession.current?.userId === session.userId) expired(); },
  };
  const home = () => go('home');
  const camera = () => { setFrom(page); go('camera'); };
  if (!member && page === 'mix' && fitLogin) {
    return <Login reason="登录后可用当前搭配生成四面图。" resumeStaff={false}
      onBack={() => setFitLogin(false)} onSuccess={next => { remember(next); setFitLogin(false); }} />;
  }
  if (!member && pendingItem) {
    return <Login reason={reason} resumeStaff={false} onBack={() => setPendingItem(undefined)} onSuccess={remember}/>;
  }
  if (member?.session.role === 'quote_maintainer') return <QuoteMaintenance member={member} exit={logout}/>;
  if (page === 'demo') return <Demo onHome={home} onMember={() => go('closet')}/>;
  if (!member && ['chat','camera','closet','saved','candidates','prices','advisor'].includes(page)) {
    return <Login resumeStaff={resumeStaff} onBack={() => go(returnAfterLogin)} onSuccess={remember} reason={reason}/>;
  }
  if (member && (page === 'closet' || page === 'saved' || page === 'candidates' || page === 'advisor')) {
    return <PrivatePhotos member={member} key={member.session.userId}>
      <PersonalPreview member={member} onHome={home} onChat={() => {setFrom('closet'); go('chat');}} onSearch={search} onPhoto={camera}
        initialConditions={look} openList={page === 'saved' || page === 'candidates' ? page : undefined}
         advisor={page === 'advisor'} initialPhoto={photo} onCloset={() => go('closet')}/>
    </PrivatePhotos>;
  }
  if (member && page === 'prices') return <PriceComparison member={member} query={code} onSearch={search} onBack={() => go(from)}/>;
  function search(value: string) { setKeyword(value); go('shop'); }
  function prices(value: string) { setCode(value); setFrom(page); go('prices'); }
  return <div className="storefront">
    <header className="topbar"><div className="wrap top-inner">
      <button className="wordmark" onClick={home}>Dresswell<span>.</span></button>
      <nav aria-label="主导航">{nav.map(({id,label,Icon}) => <button key={id} aria-current={id === page ? 'page' : undefined}
        onClick={() => id === 'shop' ? search('') : go(id)}><Icon/>{label}</button>)}</nav>
      <div className="utilities">
        <button aria-label="查价格" title="查价格" onClick={() => prices('')}><ChartNoAxesColumn/></button>
        <button className="snap" onClick={camera} aria-label="拍照比价"><Camera/><span>拍照比价</span></button>
        <button onClick={() => go('likes')} aria-label="我的收藏"><Heart fill={page === 'likes' ? 'currentColor' : 'none'}/></button>
        {member ? <button onClick={logout} aria-label="退出登录" title="退出登录"><LogOut/></button> :
          <button className="login-btn" onClick={() => go('closet')} aria-label="登录衣橱"><UserRound/><span>登录</span></button>}
      </div>
    </div></header>
    {member && (page === 'camera' || page === 'chat') ?
      <Assistant key={page} mode={page} onAdvisor={file => { setPhoto(file); go('advisor'); }} member={member} context={context} chat={chat} setChat={setChat} search={search} prices={prices}
        onBack={() => go(from !== page && from !== 'prices' ? from : 'home')}
        onLook={conditions => { go('closet'); setLook(conditions); }}/>
      : <Store onFitLogin={() => setFitLogin(true)} page={page} member={member} go={go} search={search} keyword={keyword} setKeyword={setKeyword}
          pendingItem={pendingItem} setPendingItem={setPendingItem}
          ask={text => { setContext(text); go('chat'); }} selected={selected} setSelected={setSelected} prices={prices} camera={camera}/>}
  </div>;
}

createRoot(document.getElementById('root')!).render(<App/>);
