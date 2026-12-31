import { useRef, useState, type FormEvent } from 'react';
import { request } from '../previewApi';
import { categories, uploadPhoto, type Category } from '../wardrobeApi';
import { candidatePath, check, products, validCandidate, variants, webUrl,
  type Candidate, type Product, type Variant } from './api';
import { useControls, useWriteKey } from './shared';

type Match = { product: Product; options: Variant[] };
type Ticket = { file: File; key: string; assetId?: string };

export function CandidateEditor({ prior, done }: { prior?: Candidate; done: (saved: Candidate) => void }) {
  const { run, notify } = useControls();
  const previous = prior?.spec;
  const [title, setTitle] = useState(prior?.title ?? '');
  const [category, setCategory] = useState<Category>(prior?.category ?? 'top');
  const [code, setCode] = useState(prior?.title ?? '');
  const [styleCode, setStyleCode] = useState(previous?.styleCode ?? '');
  const [color, setColor] = useState(previous?.color ?? '');
  const [size, setSize] = useState(previous?.size ?? '');
  const [verified, setVerified] = useState(previous?.variantId ?? '');
  const [matches, setMatches] = useState<{ items: Product[]; total: number }>();
  const [match, setMatch] = useState<Match>();
  const [photo, setPhoto] = useState<File>();
  const upload = useRef<Ticket | null>(null);
  const writeKey = useWriteKey();

  function clearSelection() {
    setVerified('');
    setMatch(undefined);
    setMatches(undefined);
    notify('');
  }

  function search(more = false) {
    const current = more && matches ? matches.items : [];
    if (!more) clearSelection();
    run(token => products(token, code.trim(), current.length), page => {
      setMatches({ items: current.concat(page.items), total: page.total });
      if (!page.total) notify('没找到这个商品，可以保留手填规格。');
    });
  }

  function selectProduct(item: Product) {
    if (verified) { setColor(''); setSize(''); }
    setVerified('');
    setStyleCode('');
    setMatch(undefined);
    run(token => variants(token, item), options => {
      setMatch({ product: item, options });
      if (!options.length) notify('此商品暂无可选色码，可手填后保存。');
    });
  }

  function chooseVariant(item: Product, selected: Variant) {
    setVerified(selected.variantId);
    setStyleCode(item.styleCode);
    setCategory(item.category);
    if (!title.trim()) setTitle(item.title);
    setColor(selected.color);
    setSize(selected.size);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const url = String(new FormData(event.currentTarget).get('url')).trim();
    if (!title.trim()) return notify('请填写衣物名称。');
    if (!photo && !url && !prior?.screenshot) return notify('请粘贴商品链接或选择一张截图。');
    if (url && !webUrl(url)) return notify('请使用完整的 http 或 https 商品链接。');
    const manual = { styleCode, color: color.trim(), size: size.trim() };
    const entries = Object.entries(manual).filter(([, value]) => value);
    // A partial spec update on the server inherits omitted fields. Do not silently restore a cleared field.
    if (!verified && previous && entries.length && (['styleCode', 'color', 'size'] as const)
      .some(key => previous[key] && !manual[key])) {
      return notify('请补齐原有的规格，或清空规格后保存。');
    }
    const spec = verified ? { variantId: verified } : entries.length ? Object.fromEntries(entries) : null;
    if (photo && upload.current?.file !== photo) upload.current = { file: photo, key: crypto.randomUUID() };
    const ticket = photo ? upload.current : null;
    run(async token => {
      if (ticket && !ticket.assetId) {
        ticket.assetId = await uploadPhoto(token, ticket, 'candidate_screenshot');
      }
      const body = { title: title.trim(), category, sourceUrl: url || null, spec,
        ...(ticket && { screenshotAssetId: ticket.assetId }) };
      const saved: Candidate = prior
        ? await request(candidatePath(prior.candidateId), body, token, 'PATCH')
        : await request('purchase-candidates', body, token, 'POST', writeKey(body));
      check(validCandidate(saved) && (prior ? saved.candidateId === prior.candidateId : saved.state === 'saved_candidate') &&
        saved.title === body.title && saved.category === category && saved.sourceUrl === body.sourceUrl &&
        (!ticket || saved.screenshot?.assetId === ticket.assetId) && (saved.spec?.variantId ?? '') === verified,
        '保存结果与待购款不符，请到待购清单核对。');
      return saved;
    }, done);
  }

  return <>
    <h1>{prior ? '编辑待购款' : '添加待购款'}</h1>
    <form onSubmit={submit} className="stack">
      <div className="row-fields">
        <label>衣物名称<input placeholder="例如 通勤短夹克" value={title} maxLength={80} onChange={e => setTitle(e.target.value)} /></label>
        <label>类别<select value={category} onChange={e => { clearSelection(); setCategory(e.target.value as Category); }}>
          {Object.entries(categories).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
      </div>
      <section className="stack">
        <h2>商品来源 <small>链接或截图</small></h2>
        <label>商品链接<input name="url" type="url" placeholder="https://" defaultValue={prior?.sourceUrl ?? ''} /></label>
        <label>商品截图{prior?.screenshot && '（已保存）'}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" onChange={e => setPhoto(e.target.files?.[0])} />
        </label>
      </section>
      <section className="stack">
        <h2>核对规格 <small>选填</small></h2>
        <div className="row-fields">
          <label>搜索商品<input placeholder="品牌、品名或颜色" value={code} maxLength={80} onChange={e => {
            if (verified) { setColor(''); setSize(''); }
            clearSelection(); setStyleCode(''); setCode(e.target.value);
          }} onKeyDown={e => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (code.trim()) search();
            }
          }} /></label>
          <button className="outline" disabled={!code.trim()} type="button" onClick={() => search()}>查找商品</button>
        </div>
        {!!matches?.items.length && <>
          <label>选择商品<select value={match?.product.productId ?? ''} onChange={e => {
            const item = matches.items.find(p => p.productId === e.target.value);
            if (item) selectProduct(item);
          }}>
            <option value="" disabled>选择商品（{matches.total} 款）</option>
            {matches.items.map(item => <option key={item.productId} value={item.productId}>{item.brand} {item.title}</option>)}
          </select></label>
          {matches.items.length < matches.total &&
            <button type="button" className="outline" onClick={() => search(true)}>加载更多商品</button>}
        </>}
        {match && <div className="choices" role="group" aria-label="可选色码">
          {match.options.map(v => <button type="button" className="outline" key={v.variantId}
            aria-pressed={v.variantId === verified} onClick={() => chooseVariant(match.product, v)}>{v.color} {v.size}</button>)}
        </div>}
        <div className="pair">
          <label>颜色<input maxLength={80} value={color} onChange={e => { setVerified(''); setColor(e.target.value); }} /></label>
          <label>尺码<input maxLength={80} value={size} onChange={e => { setVerified(''); setSize(e.target.value); }} /></label>
        </div>
      </section>
      <button className="swap">保存待购款</button>
    </form>
  </>;
}
