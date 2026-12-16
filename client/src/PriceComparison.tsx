import { useState } from 'react';
import { compareSamples, product, type Offer } from './prices';
import './prices.css';

function money(minor: number) {
  return '¥' + (minor / 100).toFixed(minor % 100 ? 2 : 0);
}

function Source({ offer }: { offer: Offer }) {
  const verified = new Date(offer.verifiedAt).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  return <div className="source">
    <strong>平台 {offer.platform} · {offer.shopName}</strong>
    <small>核验于 <time dateTime={offer.verifiedAt}>{verified}</time></small>
  </div>;
}

export function PriceComparison({ onBack }: { onBack: () => void }) {
  const [code, setCode] = useState(product.styleCode);
  const [searched, setSearched] = useState(true);
  const [variant, setVariant] = useState(product.variants[0]);
  const [coupons, setCoupons] = useState(true);
  const found = code.trim().toUpperCase() === product.styleCode;
  const { valid, excluded, platformCount } = compareSamples(variant.variantId, coupons);

  return <main className="studio pricing">
    <header>
      <button className="text-button" onClick={onBack}>‹ 返回试搭</button>
      <small>课程模拟数据</small>
    </header>
    <section className="results">
      <h1>同款比价</h1>
      <form onSubmit={event => { event.preventDefault(); setSearched(true); }}>
        <input aria-label="款号" maxLength={80} value={code} placeholder="输入款号" onChange={event => {
          setCode(event.target.value);
          setSearched(false);
        }} />
        <button disabled={!code.trim()} className="swap">查询</button>
      </form>
      {!searched || !found ? <p role="status" className="hint">
        {searched && '未找到匹配款号。'}示例款号 {product.styleCode}
      </p> : <>
        <div className="price-title"><h2>{product.title}</h2>
          <label><input type="checkbox" checked={coupons} onChange={event => setCoupons(event.target.checked)} />计算可用券</label>
        </div>
        <div className="specs" role="group" aria-label="颜色和尺码">
          {product.variants.map(option => <button key={option.variantId}
            aria-pressed={variant.variantId === option.variantId} onClick={() => setVariant(option)}>
            {option.color} {option.size}
          </button>)}
        </div>
        <div aria-live="polite" key={variant.variantId}>
          <p className="mode">{platformCount > 1 ? '跨平台比价 · ' + platformCount + ' 个平台' :
            platformCount === 1 ? '平台内比价 · 仅一个平台有有效报价，暂无跨平台比较' : '暂无有效报价'}</p>
          <ol aria-label="有效报价">
            {valid.map(offer => <li key={offer.quoteId}>
              <Source offer={offer} />
              <div className="payable"><small>{offer === valid[0] ? '最低到手价' : '到手价'}</small>
                <strong>{money(offer.payableMinor)}</strong></div>
              <small>标价 {money(offer.listPriceMinor)} − 优惠 {money(offer.discountMinor ?? 0)} ＋ 运费 {money(offer.shippingMinor ?? 0)}</small>
            </li>)}
          </ol>
          <details open={!valid.length}>
            <summary>已排除的报价（{excluded.length}）</summary>
            <ul>{excluded.map(offer => {
              const spec = product.variants.find(v => v.variantId === offer.variantId);
              return <li key={offer.quoteId}>
                <Source offer={offer} /><span>标价 {money(offer.listPriceMinor)}</span>
                <small>{spec?.color} {spec?.size} · {offer.reasons.join('、')}</small>
              </li>;
            })}</ul>
          </details>
        </div>
      </>}
    </section>
  </main>;
}
