import { matchesSearch } from '../../supabase/functions/api-proxy/search';
import { useEffect, useState } from 'react';
import { compareSamples, product as sample } from './prices';
import { findProducts, getPrices, getProduct, type CatalogPage, type Prices, type Product, type Quote, type Summary } from './priceApi';
import { ApiError, withSession, type Session } from './previewApi';
import './prices.css';

function money(minor: number | null) {
  if (minor === null) return '待核实';
  const cents = minor % 100;
  return '¥' + Math.floor(minor / 100) + (cents ? '.' + String(cents).padStart(2, '0') : '');
}

function Source({ offer }: { offer: Quote }) {
  const verified = offer.verifiedAt && new Date(offer.verifiedAt).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const platform = offer.platform.replace(/^platform_([ab])$/, (_, id) => id.toUpperCase());
  const name = '平台 ' + platform + ' · ' + offer.shopName;
  return <div className="source">
    <strong>{offer.sourceUrl ? <a href={offer.sourceUrl} target="_blank" rel="noreferrer">{name}</a> : name}</strong>
    <small>{offer.verifiedAt ? <>核验于 <time dateTime={offer.verifiedAt}>{verified}</time></> : '核验时间待确认'}</small>
  </div>;
}

function Quotes({ prices, product }: { prices: Prices; product: Product }) {
  const { valid, excluded, platformCount } = prices;
  return <div aria-live="polite">
    <p className="mode">{platformCount > 1 ? '跨平台比价 · ' + platformCount + ' 个平台' :
      platformCount === 1 ? '平台内比价 · 仅一个平台' : '暂无有效报价'}</p>
    <ol aria-label="有效报价">
      {valid.map(offer => {
        const lowest = offer.payableMinor === valid[0].payableMinor;
        return <li key={offer.quoteId} data-lowest={lowest}>
          <Source offer={offer} />
          <div className="payable">{lowest && <small>最低到手价</small>}
            <strong>{money(offer.payableMinor)}</strong></div>
          <small>标价 {money(offer.listPriceMinor)} − 优惠 {money(offer.discountMinor)} ＋ 运费 {money(offer.shippingMinor)}</small>
        </li>;
      })}
    </ol>
    <details open={!valid.length}>
      <summary>已排除的报价（{excluded.length}）</summary>
      <ul>{excluded.map(offer => {
        const spec = product.variants.find(v => v.variantId === offer.variantId);
        return <li key={offer.quoteId}>
          <Source offer={offer} /><span>标价 {money(offer.listPriceMinor)}</span>
          <small>优惠 {money(offer.discountMinor)} · 运费 {money(offer.shippingMinor)}</small>
          <small>{spec ? spec.color + ' ' + spec.size : '规格待核实'} · {offer.reasons.join('、')}</small>
        </li>;
      })}</ul>
    </details>
  </div>;
}

type Member = { session: Session; onRefresh: (next: Session) => void; onExpired: () => void };

export type PriceStart = {
  title: string; styleCode: string; variantId: string; color: string; size: string;
  origin: '待购款' | '搭配详情';
};

export function PriceComparison({ onBack, member, initial, query, onSearch }: {
  onBack: () => void; member?: Member; initial?: PriceStart; query?: string; onSearch?: (term: string) => void;
}) {
  const [code, setCode] = useState(initial?.title ?? (query && !/^[a-z0-9_-]*\d[a-z0-9_-]*$/i.test(query) ? query : ''));
  const [lastQuery, setLastQuery] = useState('');
  const [matches, setMatches] = useState<CatalogPage>();
  const [product, setProduct] = useState<Product | undefined>(() => {
    if (!member) return sample;
    if (!initial) return;
    const { styleCode, title, color, size, variantId } = initial;
    return { title, styleCode, variants: [{ variantId, color, size }] };
  });
  const [variant, setVariant] = useState(member ? initial?.variantId ?? '' : sample.variants[0].variantId);
  const [coupons, setCoupons] = useState(true);
  const [quotes, setQuotes] = useState<Prices>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const prices = member ? quotes : compareSamples(variant, coupons);

  async function run(action: (token: string) => Promise<void>) {
    if (!member || busy) return;
    setBusy(true);
    setMessage('');
    try {
      await withSession(member.session, member.onRefresh, action);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return member.onExpired();
      setMessage(error instanceof ApiError || error instanceof TypeError || error instanceof DOMException
        ? '查询失败，请稍后重试。' : '数据与当前查询不符，请重试。');
    } finally {
      setBusy(false);
    }
  }

  function clearProduct() {
    setProduct(undefined);
    setQuotes(undefined);
    if (member) setVariant('');
  }

  function search(more = false, value = code) {
    const styleCode = more ? lastQuery : value.trim();
    if (!styleCode) return;
    setLastQuery(styleCode);
    if (!member) {
      const found = matchesSearch(styleCode, [sample.title, sample.styleCode, '黑色 灰色 松林服饰 原色 夹克 外套'].join(' '));
      setProduct(found ? sample : undefined);
      setMessage(found ? '' : '未找到商品，试试“夹克”' );
      return;
    }
    const previous = more && matches ? matches.items : [];
    if (!more) {
      clearProduct();
      setMatches(undefined);
    }
    void run(async token => {
      const { items, total } = await findProducts(token, styleCode, previous.length);
      setMatches({ items: [...previous, ...items], total });
      if (!total) setMessage('未找到可核价的商品，请换个品牌或品名。');
      if (total === 1 && !more) setProduct(await getProduct(token, items[0]));
    });
  }

  function choose(item: Summary) {
    clearProduct();
    void run(async token => setProduct(await getProduct(token, item)));
  }

  function compare(id: string, useCoupons: boolean) {
    setVariant(id);
    setCoupons(useCoupons);
    setQuotes(undefined);
    if (member && id) void run(async token => setQuotes(await getPrices(token, id, useCoupons)));
  }

  // Use the recorded variant directly. A style code can represent more than one product.
  useEffect(() => { if (member && initial) compare(initial.variantId, true); else if (member && query) search(false, query); }, []);

  return <main className="studio pricing">
    <header>
      <button className="text-button" disabled={busy} onClick={onBack}>‹ 返回{initial?.origin ?? (query ? '查价' : '试搭')}</button>
      <small>{(!member || quotes?.simulated) && '课程模拟数据'}</small>
    </header>
    <section className="results">
      <h1>同款比价</h1>
      <form onSubmit={event => { event.preventDefault(); search(); }}>
        <input aria-label="搜索商品" maxLength={80} value={code} disabled={busy} placeholder="搜索品牌、品名或颜色" onChange={event => {
          setCode(event.target.value);
          clearProduct();
          setMatches(undefined);
          setMessage('');
        }} />
        <button disabled={busy || !code.trim()} className="swap">搜索</button>
      </form>
      {matches && matches.total > 1 && <div className="product-picker">
        <select aria-label="匹配商品" disabled={busy} value={product?.productId ?? ''} onChange={event => {
          const item = matches.items.find(match => match.productId === event.target.value);
          if (item) choose(item);
        }}>
          <option value="" disabled>选择商品（{matches.total} 款）</option>
          {matches.items.map(item => <option key={item.productId} value={item.productId}>{item.brand} {item.title}</option>)}
        </select>
        {matches.items.length < matches.total && <button className="text-button" disabled={busy} onClick={() => search(true)}>加载更多</button>}
      </div>}
      {(busy || message) && <p role="status" className="hint">{busy ? '正在查询…' : message}</p>}
      {!busy && !product && onSearch && <div className="related">
        {code.trim() ? <button onClick={() => onSearch(code.trim())}>查看相似商品的历史价格</button> :
          ['运动鞋','夹克','阿迪达斯','耐克'].map(word => <button key={word} onClick={() => onSearch(word)}>{word}</button>)}
      </div>}
      {product && <>
        <div className="price-title"><h2>{product.title}</h2>
          <label><input type="checkbox" disabled={busy} checked={coupons} onChange={event => compare(variant, event.target.checked)} />计算可用券</label>
        </div>
        <div className="specs" role="group" aria-label="颜色和尺码">
          {product.variants.map(option => <button key={option.variantId} disabled={busy}
            aria-pressed={variant === option.variantId} onClick={() => compare(option.variantId, coupons)}>
            {option.color} {option.size}
          </button>)}
        </div>
        {!product.variants.length && <p className="hint">暂无可选规格</p>}
        {prices && <Quotes key={variant} prices={prices} product={product} />}
        {member && variant && <button className="text-button refresh-price" disabled={busy}
          onClick={() => compare(variant, coupons)}>刷新报价</button>}
      </>}
    </section>
  </main>;
}
