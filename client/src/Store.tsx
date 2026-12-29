import { TryOn } from './tryOn/TryOn';
import { matchesSearch } from '../../supabase/functions/api-proxy/search';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, Camera, Check, Heart, Plus, Search, ShoppingBag, X } from 'lucide-react';
import { ApiError, request, privateImageUrl, withSession } from './previewApi';
import { categories, listItems, type Category, type Item } from './wardrobeApi';
import { validCandidate } from './collection/api';
import type { Member } from './collection/shared';
import archive from './snapshots.json';
import jacket from './assets/jacket.webp';
import knit from './assets/knit.webp';
import denim from './assets/denim.webp';
import suede from './assets/suede.webp';
import bag from './assets/bag.webp';
import oxford from './assets/oxford.webp';
import coat from './assets/coat.webp';
import slacks from './assets/slacks.webp';
import moccasin from './assets/moccasin.webp';

export type Page = 'home' | 'shop' | 'mix' | 'closet' | 'chat' | 'camera' | 'likes' | 'demo' | 'saved' | 'candidates' | 'prices' | 'advisor';
type Listing = Omit<typeof archive[number], 'sourceImageUrl'> & { sourceImageUrl: string | null };
export type Piece = { id: string; name: string; color: string; category: Category; image: string; assetId?: string; query: string; listing?: Listing };
const pieces: Piece[] = [
  {id:'jacket', name:'翻领短款夹克', color:'酒红', category:'outerwear', image:jacket, query:'夹克'},
  {id:'knit', name:'绞花圆领针织衫', color:'奶油白', category:'top', image:knit, query:'毛衣'},
  {id:'bag', name:'弯月单肩包', color:'浓咖', category:'accessory', image:bag, query:'单肩包'},
  {id:'denim', name:'直筒原色牛仔裤', color:'靛蓝', category:'bottom', image:denim, query:'牛仔裤'},
  {id:'suede', name:'复古低帮运动鞋', color:'浅驼', category:'shoes', image:suede, query:'运动鞋'},
  {id:'oxford', name:'牛津纺衬衫', color:'雾蓝', category:'top', image:oxford, query:'衬衫'},
  {id:'coat', name:'双排扣长风衣', color:'岩褐', category:'outerwear', image:coat, query:'风衣'},
  {id:'slacks', name:'高腰褶裥西裤', color:'炭灰', category:'bottom', image:slacks, query:'西裤'},
  {id:'moccasin', name:'厚底乐福鞋', color:'黑色', category:'shoes', image:moccasin, query:'乐福鞋'},
];
const platforms: Record<string,string> = {taobao:'淘宝', tmall:'天猫', suning:'苏宁', xianyu:'闲鱼', vipshop:'唯品会'};
const groups: Category[] = ['top','bottom','outerwear','shoes','accessory'];
function secure(value: unknown): value is string {
  if (typeof value !== 'string' || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password;
}
function listingPiece(row: Listing): Piece {
  const name = row.title;
  const category: Category = /鞋|靴/.test(name) ? 'shoes' : /裤|半裙/.test(name) ? 'bottom' :
    /包|帽|围巾/.test(name) ? 'accessory' : /外套|夹克|风衣|大衣|羽绒服/.test(name) ? 'outerwear' : /连衣裙/.test(name) ? 'dress' : 'top';
  return {id:'pool-' + row.id, name, color:platforms[row.platform] || row.platform, category,
    image:secure(row.sourceImageUrl) ? row.sourceImageUrl : '', query:name.slice(0,30), listing:row};
}
function validListing(row: Listing) {
  return !!row?.id && typeof row.title === 'string' && row.title.trim() && secure(row.productUrl) &&
    Number.isFinite(row.priceValue) && row.priceValue > 0 && typeof row.platform === 'string';
}
function Photo({ item }: {item: Piece}) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  if (!item.image || status === 'error') return <span className="no-image"><ShoppingBag/>{categories[item.category]}</span>;
  return <>
    {item.listing && status === 'loading' && <span className="image-loading"><ShoppingBag/></span>}
    <img src={item.image} alt={item.name} referrerPolicy="no-referrer" onLoad={() => setStatus('ready')} onError={() => setStatus('error')}/>
  </>;
}
function stored(name: string): Piece[] {
  try {
    const rows: Piece[] = JSON.parse(localStorage.getItem(name) || '[]');
    return rows.flatMap(item => {
      if (item?.listing && validListing(item.listing)) return [listingPiece(item.listing)];
      return pieces.filter(p => p.id === item?.id);
    });
  } catch { return []; }
}

type Props = {
  page: Page; member: Member | null; onFitLogin: () => void; go: (page: Page) => void; keyword: string; setKeyword: (s:string) => void;
  pendingItem?: Piece; setPendingItem: (value?: Piece) => void; ask: (text:string) => void;
  selected: string[]; setSelected: (ids:string[]) => void; prices: (code:string) => void;
  search: (term:string) => void; camera: () => void;
};
export function Store({page, member, onFitLogin, pendingItem, setPendingItem, ask, go, keyword, setKeyword, selected, setSelected, prices, search, camera}: Props) {
  const [mine, setMine] = useState(false);
  const [closet, setCloset] = useState<Item[]>([]);
  const [stockState, setStockState] = useState('');
  const [stockTotal, setStockTotal] = useState(0);
  const [filter, setFilter] = useState('');
  const [likes, setLikes] = useState(() => stored('dresswell.likes'));
  const [extras, setExtras] = useState(() => stored('dresswell.board'));
  const [detail, setDetail] = useState<Piece>();
  const [term, setTerm] = useState(keyword);
  const [results, setResults] = useState<{ query: string; items: Piece[] }>({ query: '', items: [] });
  const [source, setSource] = useState('正在查找…');
  const [limit, setLimit] = useState(20);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const writeKey = useRef(new Map<string,string>());
  const mix = page === 'mix';
  const shopping = page === 'shop';
  const favorites = page === 'likes';
  const personal: Piece[] = closet.filter(i => i.wearability === 'wearable' && i.category !== 'other').map(i => ({
    id:'own-' + i.itemId, name:i.title, assetId:i.image?.assetId, category:i.category, image:privateImageUrl(i.image?.signedUrl) || '',
    color:i.color || categories[i.category], query:i.title.slice(0,50),
  }));
  const outfit = selected.flatMap(id => [...pieces,...extras,...personal].filter(p => p.id === id));
  async function loadMine(offset = 0) {
    if (!member) return;
    setStockState('正在读取…');
    try {
      const result = await withSession(member.session,member.onRefresh,token => listItems(token,offset));
      setCloset(old => offset ? old.concat(result.items) : result.items);
      setStockTotal(result.total);
      setStockState('');
    } catch(e) {
      if (e instanceof ApiError && e.status === 401) return member.onExpired();
      setStockState('暂时无法读取衣橱');
    }
  }
  useEffect(() => {
    if (mix && member && (mine || selected.some(id => id.startsWith('own-'))) && !closet.length) void loadMine();
  }, [mix, mine, member?.session.userId]);
  useEffect(() => {
    if (!member) { setCloset([]); setMine(false); }
  }, [member?.session.userId]);
  const query = keyword.trim();
  const styleMatches = pieces.filter(item => matchesSearch(query, [item.color,item.name,item.query,categories[item.category]].join(' ')));
  const matches = results.query === query ? results.items : [];
  const shown = shopping ? matches : favorites ? likes : mix && mine ? personal : pieces;
  const filtered = shown.filter(item => !filter || item.category === filter);
  const hearted = (piece: Piece) => likes.some(p => p.id === piece.id);
  useEffect(() => { setTerm(keyword); setLimit(20); setFilter(''); }, [keyword, page]);
  useEffect(() => { if (detail) dialog.current?.showModal(); }, [detail]);
  useEffect(() => {
    setDetail(undefined);
    if (pendingItem && member) {
      setDetail(pendingItem);
      setPendingItem(undefined);
    }
  }, [page]);
  useEffect(() => {
    if (!shopping) return;
    let active = true;
    const offset = limit - 20;
    function local() {
      const rows = archive.filter(p => validListing(p) && (!query || matchesSearch(query, p.title)));
      if (query) rows.sort((a,b) => a.priceValue - b.priceValue);
      setSource('历史采集价');
      setResults({ query, items: rows.slice(0,limit).map(listingPiece) });
      setMore(rows.length > limit);
    }
    if (!member || !query) { local(); return; }
    if (!offset) setResults({ query, items: [] });
    setSource('正在查找…');
    setMore(false);
    const params = new URLSearchParams({keyword:query, offset:String(offset), limit:'20'});
    withSession(member.session, member.onRefresh, token => request('catalog/discover?' + params, undefined, token, 'GET'))
      .then(result => {
        if (!active) return;
        if (!Array.isArray(result.items) || result.offset !== offset || !Number.isInteger(result.total)) throw new Error();
        const rows = result.items.filter(validListing).map(listingPiece);
        setResults(old => ({ query, items: offset && old.query === query ? old.items.concat(rows) : rows }));
        setSource('商品池 · 历史采集价');
        setMore(offset + result.items.length < result.total && !!result.items.length);
      }).catch(e => {
        if (!active) return;
        if (e instanceof ApiError && e.status === 401) return member.onExpired();
        local();
        setSource('历史采集价 · 本地样本');
      });
    return () => { active = false; };
  }, [shopping, query, member?.session.userId, limit]);

  function toggle(item: Piece) {
    const next = hearted(item) ? likes.filter(p => p.id !== item.id) : [item,...likes];
    setLikes(next);
    try { localStorage.setItem('dresswell.likes', JSON.stringify(next)); } catch { /* Session-only favorites */ }
  }
  function tryOn(item: Piece) {
    const other = outfit.filter(p => p.category !== item.category &&
      !(item.category === 'dress' && ['top','bottom'].includes(p.category)) &&
      !(p.category === 'dress' && ['top','bottom'].includes(item.category)));
    const next = [...other,item];
    const custom = next.filter(p => p.listing);
    setExtras(custom);
    try { localStorage.setItem('dresswell.board',JSON.stringify(custom)); } catch { /* In-memory board */ }
    setSelected(next.map(p => p.id));
    setDetail(undefined);
    if (!mix) go('mix');
  }
  function show(item: Piece) {
    setError('');
    setSaved('');
    setDetail(item);
  }
  function findSimilar(item: Piece) {
    setDetail(undefined);
    if (!item.listing) return search(item.query);
    const identifier = item.name.match(/[A-Z]{1,5}\d{3,8}/)?.[0];
    prices(identifier || query || item.query);
  }
  async function save(item: Piece) {
    if (!member || !item.listing || busy) return;
    const body = {title:item.name.slice(0,80), category:item.category, sourceUrl:item.listing.productUrl};
    const key = writeKey.current.get(item.id) ?? crypto.randomUUID();
    writeKey.current.set(item.id, key);
    setBusy(true);
    setError('');
    try {
      const result = await withSession(member.session, member.onRefresh, token => request('purchase-candidates', body, token, 'POST', key));
      if (!validCandidate(result) || result.sourceUrl !== body.sourceUrl) throw new Error('保存结果异常，请核对待购清单。');
      setSaved(item.id);
    } catch(e) {
      if (e instanceof ApiError && e.status === 401) return member.onExpired();
      setError(e instanceof Error ? e.message : '保存失败，请重试。');
    } finally { setBusy(false); }
  }
  const heart = (item: Piece) => <button className="heart" aria-label={(hearted(item) ? '取消收藏' : '收藏')+item.name}
    aria-pressed={hearted(item)} onClick={() => toggle(item)}><Heart fill={hearted(item) ? 'currentColor' : 'none'}/></button>;
  const collection = <section className="shelf">
    <div className="shelf-head"><h2>{mix ? '替换单品' : favorites ? '我的收藏' : shopping ? query || '逛商品' : '精选单品'}</h2>
      {mix && member && <div className="mix-source">
        <button aria-pressed={!mine} onClick={() => {setMine(false);setFilter('');}}>精选</button>
        <button aria-pressed={mine} onClick={() => {setMine(true);setFilter('');}}>我的衣物</button>
      </div>}
      {shopping ? <span className="evidence" role="status">{source === '正在查找…' || filtered.length ? source : '暂无相关报价'}</span> :
        <div className="categories">{['',...groups].map(c => <button key={c} aria-pressed={filter===c} onClick={() => setFilter(c)}>
          {categories[c as Category] || '全部'}</button>)}</div>}
    </div>
    <div className="cards">{filtered.map(item => <article className="merch" key={item.id}>
      <div className={item.listing ? "photo actual" : "photo"}><button className="inspect" aria-label={(mix ? '换上' : '查看')+item.name} onClick={() => mix ? tryOn(item) : show(item)}><Photo item={item}/></button>
        {mix ? selected.includes(item.id) && <span className="picked"><Check/></span> : heart(item)}
      </div>
      <div className="caption"><button onClick={() => mix ? tryOn(item) : show(item)}><strong>{item.name}</strong>
        <span>{item.color}{item.listing && <b>¥{item.listing.priceValue}</b>}</span></button>
        {!mix && <button className="try" onClick={() => tryOn(item)} aria-label={'试搭'+item.name}><Plus/></button>}
      </div>
    </article>)}</div>
    {shopping && !filtered.length && source !== '正在查找…' && styleMatches.length > 0 && <div className="style-matches">
      <h2>相似单品</h2>
      {styleMatches.map(item => <button key={item.id} onClick={() => show(item)}><Photo item={item}/>{item.name}</button>)}
    </div>}
    {mix && mine && !filtered.length && <div className="no-rows">
      <p>{stockState || '暂无可穿单品'}</p><button onClick={() => go('closet')}>打开衣橱<ArrowRight/></button>
    </div>}
    {mix && mine && stockTotal > closet.length && <button className="more" disabled={!!stockState} onClick={() => loadMine(closet.length)}>加载更多</button>}
    {!filtered.length && !(mix && mine) && (!shopping || !styleMatches.length) && (!shopping || source !== '正在查找…') && <div className="no-rows">
      <p>{shopping ? '没有找到相关商品' : '还没有收藏这类单品'}</p>
      <button className="solid" onClick={() => shopping ? search('运动鞋') : go('home')}>{shopping ? '看看运动鞋' : '发现单品'}<ArrowRight/></button>
    </div>}
    {shopping && more && <button className="more" onClick={() => setLimit(limit+20)}>加载更多</button>}
  </section>;
  return <main className="wrap shop-main">
    {page === 'home' && <section className="campaign">
      <div><p>THE WINTER EDIT</p><h1>冬日叠穿</h1>
        <button onClick={() => { setSelected(['jacket','denim','suede','bag']); go('mix'); }}>试搭这一套<ArrowRight/></button>
      </div>
    </section>}
    {shopping && <section className="find-panel">
      <form onSubmit={e => {e.preventDefault(); setKeyword(term.trim());}}>
        <Search/><input aria-label="搜索商品" placeholder="搜索品牌、品名或颜色" value={term} maxLength={50} onChange={e => setTerm(e.target.value)}/>
        <button aria-label="拍照找款" type="button" onClick={camera}><Camera/></button><button className="solid">搜索</button>
      </form>
      <div className="shortcuts">{['阿迪达斯','耐克','夹克','运动鞋'].map(q => <button key={q} onClick={()=>search(q)}>{q}</button>)}
        </div><div className="shop-links"><button onClick={() => prices(term.trim())}>同款比价<ArrowUpRight/></button>
        <button onClick={() => go('candidates')}>待购清单<ShoppingBag/></button></div>
    </section>}
    {mix ? <div className="mixer"><section className="layout-panel">
      <div className="shelf-head"><h1>试搭间</h1><button onClick={() => go('demo')}>人台试穿示例<ArrowUpRight/></button></div>
      <div className="flatlay" aria-label="我的搭配">{outfit.map(p => <button className={'lay-'+p.category} key={p.id}
        aria-label={'移除'+p.name} onClick={() => setSelected(selected.filter(id => p.id !== id))}><Photo item={p}/><X/></button>)}
        {!outfit.length && <span>选择一件单品开始搭配</span>}
      </div>
      {member ? <TryOn member={member} disabled={outfit.length !== selected.length}
        garments={outfit.map(p => ({
          position: p.category, title: p.name, assetId: p.assetId, src: p.id.startsWith('own-') ? undefined : p.image || undefined,
        }))} /> : !!outfit.length && <button type="button" className="dw-try" onClick={onFitLogin}>登录后四面试穿</button>}
      <div className="mix-links"><button onClick={() => go('closet')}>{member ? '管理我的衣橱' : '用我的衣橱试搭'}</button>
        <button onClick={() => ask(outfit.length ? '我选了' + outfit.map(p => p.name.slice(0,26)).join('、') + '，怎么搭更合适？' : '')} className="solid">问搭配师 <ArrowRight/></button></div>
    </section>{collection}</div> : collection}
    {detail && <dialog className="detail" ref={dialog} onClose={() => setDetail(undefined)}>
      <button className="dismiss" aria-label="关闭" onClick={() => dialog.current?.close()}><X/></button>
      <div className="detail-photo"><Photo item={detail}/></div>
      <div className="detail-info"><div><h2>{detail.name}</h2>{heart(detail)}</div>
        <p>{detail.color} · {categories[detail.category]}</p>
        {detail.listing && <><p>历史采集价 ¥{detail.listing.priceValue}</p>
          <a href={detail.listing.productUrl} target="_blank" rel="noopener noreferrer">查看商家原页<ArrowUpRight/></a>
          {member ? <button disabled={busy} onClick={() => saved ? go('candidates') : save(detail)}>
            {saved ? '已保存 · 查看待购清单' : busy ? '保存中…' : '加入待购清单'}</button> :
            <button onClick={() => setPendingItem(detail)}>登录后加入待购</button>}
          {error && <p role="alert">{error}</p>}</>}
        <div className="detail-actions"><button onClick={() => findSimilar(detail)}>
          {detail.listing ? '同款比价' : '选购相似款'}</button>
          <button className="solid" onClick={() => tryOn(detail)}>加入试搭<Plus/></button></div>
      </div>
    </dialog>}
  </main>;
}
