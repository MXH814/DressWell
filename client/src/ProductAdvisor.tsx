import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Camera, RotateCcw, Search, X } from 'lucide-react';
import { ApiError, request, withSession, type Session, type Slot } from './previewApi';
import { explain, label, money, publicUrl, type Listing, type Snapshot } from './advisor';
import { embedSubject, fullFrame, prepareImageSearch } from './advisorImage';
import { AdvisorFitting, type Execute } from './AdvisorFitting';
import { AdvisorPhoto } from './AdvisorPhoto';
import './advisor.css';

function Picture({ item }: { item: Listing }) {
  const src = publicUrl(item.image, true);
  return <span className="listing-photo">{src && <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer"
    onError={e => { e.currentTarget.hidden = true; }} />}</span>;
}

function Source({ item }: { item: Listing }) {
  const url = publicUrl(item.url);
  return <>
    <small>{label(item.platform)} · {item.shop || '店铺待确认'}</small>
    {url ? <a href={url} target="_blank" rel="noreferrer">{item.title} ↗</a> : <span>{item.title}</span>}
    <small>{item.capturedAt?.slice(0, 10) || '日期未知'} 采集</small>
  </>;
}

type Props = {
  session: Session; onRefresh: (s: Session) => void; onExpired: () => void; onBack: () => void;
  initialPhoto?: File; closet: Slot[]; renderOutfit: (slots: Slot[]) => React.ReactNode;
};

export default function ProductAdvisor({ session, onRefresh, onExpired, onBack, closet, renderOutfit, initialPhoto }: Props) {
  const [phrase, setPhrase] = useState('');
  const [url, setUrl] = useState(() => initialPhoto ? URL.createObjectURL(initialPhoto) : '');
  const [box, setBox] = useState(fullFrame);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [checked, setChecked] = useState<number[]>([]);
  const [messages, setMessages] = useState<{ user: string; answer: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const writeKeys = useRef(new Map<string, string>());
  const photo = useRef<HTMLImageElement>(null);
  const retry = useRef({ payload: '', key: '' });
  const historyKey = 'advisor:last:' + session.userId;
  const [lastId, setLastId] = useState(() => {
    try { return sessionStorage.getItem(historyKey); } catch { return null; }
  });
  const compare = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!url) return;
    void prepareImageSearch().catch(() => { /* Submit will retry with the same crop. */ });
    return () => URL.revokeObjectURL(url);
  }, [url]);

  const execute: Execute = async task => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await withSession(session, onRefresh, task);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onExpired();
      setError(e instanceof ApiError && e.code === 'ADVISOR_INDEX_EMPTY'
        ? '现在没有可用商品图，请移除照片改用文字。'
        : e instanceof DOMException || e instanceof TypeError ? '连接中断，重新提交会沿用本次请求。'
        : e instanceof Error ? e.message : '操作失败，请重试。');
    } finally {
      setBusy(false);
    }
  };

  function reset(nextUrl = '') {
    setSnapshot(undefined);
    setMessages([]);
    setPhrase('');
    setChecked([]);
    setBox(fullFrame);
    setError('');
    setUrl(nextUrl);
    retry.current = { payload: '', key: '' };
  }

  function ask(input: string) {
    const text = input.trim() || (url ? '找相似款' : '');
    if (!text) return;
    void execute(async token => {
      const image = url && photo.current ? await embedSubject(photo.current, box) : undefined;
      const body = { text, image, previousSnapshotId: snapshot?.snapshotId };
      const payload = JSON.stringify(body);
      if (payload !== retry.current.payload) retry.current = { payload, key: crypto.randomUUID() };
      const result: Snapshot = await request('advisor-turns', body, token, 'POST', retry.current.key);
      if (!result.snapshotId || !Array.isArray(result.products) || !Array.isArray(result.selected)) {
        throw Error('未能读取本轮结果，请重试。');
      }
      retry.current = { payload: '', key: '' };
      setSnapshot(result);
      setLastId(result.snapshotId);
      try { sessionStorage.setItem(historyKey, result.snapshotId); } catch { /* Private mode can disable tab storage. */ }
      setPhrase('');
      setChecked([]);
      setUrl('');
      setMessages(items => [...items, { user: text, answer: explain(result) }]);
      if (result.selected.length) requestAnimationFrame(() => compare.current?.scrollIntoView({ block: 'nearest' }));
      else window.scrollTo(0, 0);
    });
  }

  const selected = snapshot?.selected ?? [];
  const budget = snapshot?.filters.maxMinor;
  const floor = Math.min(...selected.map(item => item.priceMinor));
  const prompts = snapshot
    ? ['便宜优先', '最多三百元', '不限颜色', '换一批', '重置筛选']
    : ['天猫跑步鞋，预算三百元', '黑色夹克，价格从低到高'];
  return <main className="advisor">
    <header>
      <button disabled={busy} onClick={onBack}><ArrowLeft /> 我的衣橱</button>
      <span className="brand">Dresswell<span>.</span></span>
      <button disabled={busy} onClick={() => reset()}><RotateCcw /> 重新找</button>
    </header>
    <section className="advisor-input">
      <h1>{snapshot ? '继续挑选' : '从一张图，找到合适的款式'}</h1>
      {!snapshot && <p>选择商品图或输入需求。以图搜款在本机提取特征，服务端保存特征和对话。</p>}
      {messages.length > 1 && <details><summary>之前的对话 · {messages.length - 1} 轮</summary>
        {messages.slice(0, -1).map((m, i) => <p key={i}>{m.user}<br />{m.answer}</p>)}</details>}
      {messages.length > 0 && <div aria-live="polite">
        <strong>{messages.at(-1)!.user}</strong><p>{messages.at(-1)!.answer}</p>
      </div>}
      {url && <AdvisorPhoto url={url} box={box} image={photo} onBox={value => { if (!busy) setBox(value); }} />}
      <form onSubmit={e => { e.preventDefault(); ask(phrase); }}>
        <label className="pick">
          <Camera />{snapshot ? '换图' : '选图'}
          <input aria-label="选择商品图片" disabled={busy} type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            if (file.size > 15 * 1024 * 1024 || !['image/jpeg','image/png','image/webp'].includes(file.type)) {
              setError('请选择不超过 15 MB 的 JPG、PNG 或 WebP 图片。');
              return;
            }
            const draft = phrase;
            reset(URL.createObjectURL(file));
            setPhrase(draft);
          }} />
        </label>
        {url && <button type="button" disabled={busy} aria-label="移除图片" onClick={() => setUrl('')}><X /></button>}
        <input aria-label="搜款要求" type="text" value={phrase} disabled={busy} maxLength={240}
          onChange={e => setPhrase(e.target.value)} placeholder={snapshot ? '第二双，黑色42码，不用券' : '款式、颜色或预算'} />
        <button className="primary" disabled={busy || (!phrase.trim() && !url)}><Search />{snapshot ? '发送' : '搜款'}</button>
      </form>
      <div className="row-actions">
        {prompts.map(p => <button key={p} disabled={busy} onClick={() => ask(p)}>{p}</button>)}
        {!snapshot && !url && lastId && <button disabled={busy} onClick={() => execute(async token => {
          const restored: Snapshot = await request('advisor-snapshots/' + encodeURIComponent(lastId), undefined, token, 'GET');
          setSnapshot(restored);
          setMessages([{ user: '上次的搜款', answer: explain(restored) }]);
        })}>恢复上次搜款</button>}
      </div>
    </section>
    {busy && <p className="progress" role="status">{url ? '正在本机提取图片特征并搜索…' : '正在处理…'}</p>}
    {error && <p className="progress" role="alert">{error}</p>}
    {selected.length > 0 && <section ref={compare} className="selection">
      <h2>已选商品 · 采集价比较</h2>
      <p>相似款可能有不同规格，差价按历史标价计算，不含运费和优惠。</p>
      {selected.map(item => <article key={item.productId}>
        <div className="listing">
          <Picture item={item} />
          <div><Source item={item} /></div>
          <strong>{money(item.priceMinor)}
            {budget !== undefined && item.priceMinor > budget && <small>超预算 {money(item.priceMinor - budget)}</small>}
            {selected.length > 1 && <small>{item.priceMinor === floor ? '组内最低' : '高 ' + money(item.priceMinor - floor)}</small>}
          </strong>
        </div>
        <AdvisorFitting member={{ session, onRefresh, onExpired }} key={item.productId} product={item} closet={closet} writeKeys={writeKeys.current}
          preferences={[snapshot?.filters.color, snapshot?.filters.size, snapshot?.filters.coupons].join('/')}
          busy={busy} execute={execute} renderOutfit={renderOutfit} coupons={snapshot?.filters.coupons !== false} />
      </article>)}
      <button onClick={() => ask('取消选择')} disabled={busy}>清空选择</button>
    </section>}
    {snapshot && <>
      <div className="result-heading">
        <h2>{snapshot.visual ? '看起来相似的商品' : '搜款结果'}</h2>
        <button className="primary" disabled={busy || !checked.length}
          onClick={() => ask(checked.map(rank => '第' + rank + '款').join('和') + '，比较采集价')}>
          比较所选 {checked.length || ''}
        </button>
      </div>
      <p>标价来自商品采集记录，库存与现价待核实。点商品名查看来源。</p>
      {snapshot.visual && <small>只检索已建图片索引的商品。按外观相似度筛选，不保证同款。</small>}
      {!snapshot.products.length && <p className="no-hits">没有匹配条件的商品，可尝试重置筛选。</p>}
      <ol className="result-list">
        {snapshot.products.map((item, index) => <li key={item.productId}>
          <Picture item={item} />
          <div>
            <div className="result-rank"><b>第 {index + 1} 款</b><strong>{money(item.priceMinor)}</strong></div>
            <Source item={item} />
            <div className="result-rank">
              <label><input type="checkbox" disabled={busy} checked={checked.includes(index + 1)}
                onChange={e => setChecked(e.target.checked ? [...checked, index + 1] : checked.filter(n => n !== index + 1))} />
                加入比较</label>
              <button disabled={busy} onClick={() => ask('第' + (index + 1) + '款')}>选这件</button>
            </div>
          </div>
        </li>)}
      </ol>
    </>}
  </main>;
}
