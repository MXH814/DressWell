import { TryOn } from './tryOn/TryOn';
import { fromSlot } from './tryOn/images';
import type { Member } from './collection/shared';
import { useState } from 'react';
import { Heart, Shirt } from 'lucide-react';
import { getPrices, type Prices } from './priceApi';
import { request, type Slot, type Suggestion } from './previewApi';
import { labels } from './outfitLayers';
import { category, money, publicUrl, type Listing } from './advisor';

export type Execute = (task: (token: string) => Promise<void>) => Promise<void>;
type Props = {
  member: Member;
  product: Listing;
  coupons: boolean;
  busy: boolean;
  execute: Execute;
  renderOutfit: (slots: Slot[]) => React.ReactNode;
  closet: Slot[];
  writeKeys: Map<string, string>;
  preferences: string;
};

export function AdvisorFitting({ member, product, busy, execute, renderOutfit, coupons, closet, writeKeys, preferences }: Props) {
  const [position, setPosition] = useState(category(product.title));
  const [quote, setQuote] = useState<{ prices: Prices; preferences: string }>();
  const prices = quote?.preferences === preferences ? quote.prices : undefined;
  const [preview, setPreview] = useState(false);
  const [variant, setVariant] = useState('');
  const [candidate, setCandidate] = useState('');
  const [outfit, setOutfit] = useState<Suggestion>();
  const [saved, setSaved] = useState(false);
  function keyFor(action: string) {
    const key = JSON.stringify([product.productId, action, position, variant]);
    if (!writeKeys.has(key)) writeKeys.set(key, crypto.randomUUID());
    return writeKeys.get(key)!;
  }

  async function collect(token: string) {
    if (candidate) return candidate;
    const result = await request('purchase-candidates', {
      title: Array.from(product.title.trim()).slice(0, 80).join(''), category: position,
      sourceUrl: publicUrl(product.url), ...(variant && { spec: { variantId: variant } }),
    }, token, 'POST', keyFor('collect'));
    if (!result.candidateId) throw Error('未收到收藏结果，请重试。');
    setCandidate(result.candidateId);
    return result.candidateId as string;
  }

  const keep = closet.filter(s => s.position !== position &&
      !(position === 'dress' && ['top', 'bottom'].includes(s.position)) &&
      !(['top', 'bottom'].includes(position) && s.position === 'dress'));

  // A local overlay is never promoted to a saved outfit without confirmation.
  const temporary: Slot = { position, locked: false, source: { type: 'candidate', candidateId: '' },
    image: null, availability: 'preview', snapshot: { title: product.title } };
  const previewSlots = outfit?.slots ?? [...keep, temporary];

  async function tryOn(token: string) {
    const candidateId = await collect(token);
    const draft = await request('outfits/suggestions', {
      occasion: '日常', manualConditions: [],
      slots: [...keep.map(({ position, source }) => ({ position, source, locked: true })),
        { position, locked: true, source: { type: 'candidate', candidateId } }],
    }, token) as Suggestion;
    if (!draft.slots.some(s => s.position === position && s.source.type === 'candidate' &&
      s.source.candidateId === candidateId)) throw Error('未能保留当前商品，请重试。');
    setOutfit(draft);
  }

  return <div className="fitting-tools">
    {product.variants.length > 0
      ? <div>
          <label>核实规格 <select value={variant} disabled={busy || !!candidate}
            onChange={e => { setVariant(e.target.value); setQuote(undefined); }}>
            <option value="">请选择颜色和尺码</option>
            {product.variants.map(v => <option key={v.variantId} value={v.variantId}>{v.color} · {v.size}</option>)}
          </select></label>
          <button disabled={busy || !variant} onClick={() => execute(async token => {
            const result = await getPrices(token, variant, coupons);
            if (result.simulated) throw Error('仅有演示报价，无法核验实际到手价。');
            setQuote({ prices: result, preferences });
          })}>核对到手价 · {coupons ? '仅计可用券' : '不用券'}</button>
          {prices && <section aria-live="polite">
            <strong>{prices.valid.length ? '有效报价 · ' + prices.platformCount + ' 个平台' : '暂无有效报价'}</strong>
            {prices.valid.map(row => <p key={row.quoteId}>
              <a href={row.sourceUrl} target="_blank" rel="noreferrer">{row.platform} · {row.shopName}</a>
              {' '}{money(row.payableMinor)} · 含运费 {money(row.shippingMinor!)}，优惠 {money(row.discountMinor!)}
            </p>)}
            {prices.excluded.map(row => <small key={row.quoteId}>{row.platform} · {row.reasons.join('、')}</small>)}
          </section>}
        </div>
      : <small>还没有已核验的规格报价。颜色、尺码、库存和到手价请在商品页确认。</small>}
    <div className="row-actions">
      <select aria-label="试搭位置" value={position} disabled={busy || !!candidate} onChange={e => setPosition(e.target.value)}>
        {Object.entries(labels).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>
      {!outfit && <button disabled={busy} onClick={() => setPreview(!preview)}>{preview ? '收起预览' : '仅预览'}</button>}
      <button disabled={busy || !!candidate || !publicUrl(product.url)}
        onClick={() => execute(async token => { await collect(token); })}>
        <Heart />{candidate ? '已存入待购' : '收藏到待购'}
      </button>
      <button disabled={busy || !publicUrl(product.url) || !!outfit} onClick={() => execute(tryOn)}>
        <Shirt />{candidate ? '试搭' : '收藏并试搭'}
      </button>
    </div>
    {(outfit || preview) && <section className="advisor-outfit">
      {renderOutfit(previewSlots.map(slot => slot.position === position && product.image
        ? { ...slot, image: { assetId: '', signedUrl: publicUrl(product.image, true) ?? null, expiresAt: null } } : slot))}
      <div>
        <h3>衣橱试搭</h3>
        {previewSlots.map(slot => <p key={slot.position}>{labels[slot.position]} · {slot.snapshot.title}</p>)}
        {!outfit && <small>仅本机预览，未保存搭配。</small>}
        {outfit && outfit.missing.length > 0 && <small>还缺{outfit.missing.map(m => labels[m.position]).join('、')}</small>}
        <TryOn member={member} disabled={busy} garments={previewSlots.map(slot => slot.position === position
          ? { position, title: product.title, src: publicUrl(product.image, true) } : fromSlot(slot))} />
        {outfit && <button disabled={busy || saved} onClick={() => execute(async token => {
          const { outfitId } = await request('outfits', {
            occasion: '日常', manualConditions: [],
            slots: outfit.slots.map(({ position, source, locked }) => ({ position, source, locked })),
          }, token, 'POST', keyFor('save'));
          if (!outfitId) throw Error('未能保存搭配，请重试。');
          setSaved(true);
        })}>{saved ? '已保存搭配' : '保存这套搭配'}</button>}
      </div>
    </section>}
  </div>;
}
