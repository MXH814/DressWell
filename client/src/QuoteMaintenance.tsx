import { useState, type FormEvent } from 'react';
import { request } from './previewApi';
import { check, text, webUrl } from './collection/api';
import { Panel, useControls, useWriteKey, when, type Member } from './collection/shared';

type RecordView = {
  quote: {
    quoteId: string; variantId: string | null; platform: string; shopName: string; sourceUrl: string;
    status: 'active' | 'invalid'; currency: 'CNY'; listPriceMinor: number | null;
    inventory: 'in_stock' | 'out_of_stock' | 'unknown'; evidence: 'verified' | 'historical' | 'simulated';
    verifiedAt: string | null; validUntil: string | null;
  };
  history: { changeId: string; fromStatus: 'active'; toStatus: 'invalid'; reason: string; changedAt: string }[];
};
const evidence = { verified: '已核实快照', historical: '历史快照', simulated: '课程模拟数据' };
const stock = { in_stock: '有货', out_of_stock: '缺货', unknown: '库存待核实' };
const validTime = (t: unknown) => typeof t === 'string' && Number.isFinite(Date.parse(t));
const path = (id: string) => 'price-quotes/' + encodeURIComponent(id);

function readRecord(data: RecordView, id: string) {
  const q = data?.quote;
  check(q?.quoteId === id && text(q.platform) && typeof q.shopName === 'string' && webUrl(q.sourceUrl) &&
    (q.variantId === null || text(q.variantId)) && (q.status === 'active' || q.status === 'invalid') &&
    q.currency === 'CNY' && (q.listPriceMinor === null || (Number.isSafeInteger(q.listPriceMinor) && q.listPriceMinor >= 0)) &&
    Object.hasOwn(evidence, q.evidence) && Object.hasOwn(stock, q.inventory) &&
    [q.verifiedAt, q.validUntil].every(t => t === null || validTime(t)) &&
    Array.isArray(data.history) && data.history.every(row => text(row?.changeId) && row.fromStatus === 'active' &&
      row.toStatus === 'invalid' && text(row.reason) && validTime(row.changedAt)) &&
    (q.status !== 'active' || data.history.length === 0),
  '报价来源或状态记录不完整，请重新查询。');
  return data;
}

function MaintenanceForm() {
  const { run, notify } = useControls();
  const [id, setId] = useState('');
  const [record, show] = useState<RecordView>();
  const [reason, setReason] = useState('');
  const [confirming, confirm] = useState(false);
  const keyFor = useWriteKey();
  const q = record?.quote;

  function clear() {
    show(undefined);
    setReason('');
    confirm(false);
    notify('');
  }

  function search(event: FormEvent) {
    event.preventDefault();
    const key = id.trim();
    clear();
    if (!key || key === '.' || key === '..' || key.length > 128) return notify('请输入有效的报价编号。');
    run(async token => readRecord(await request(path(key), undefined, token, 'GET'), key), show);
  }

  function invalidate() {
    if (!q || q.status !== 'active' || !confirming || !reason.trim()) return;
    const body = { status: 'invalid', reason: reason.trim() };
    const key = keyFor([q.quoteId, body]);
    run(async token => {
      const result = await request(path(q.quoteId) + '/status', body, token, 'PATCH', key);
      const next = readRecord(result, q.quoteId);
      check(next.quote.status === 'invalid' && next.quote.sourceUrl === q.sourceUrl && next.history.length > 0,
        '暂时无法确认撤下结果，请按原编号重新查询。');
      return next;
    }, next => {
      show(next);
      setReason('');
      confirm(false);
      notify(next.history.some(change => change.reason === body.reason)
        ? '这条报价已失效，成员刷新后不再参与排序。' : '已有失效记录，保留了原来的原因。');
    });
  }

  return <>
    <h1>报价维护</h1>
    <form className="row-fields" onSubmit={search}>
      <label>报价编号<input value={id} required maxLength={128} autoComplete="off"
        onChange={event => { clear(); setId(event.target.value); }} /></label>
      <button className="outline" disabled={!id.trim()}>查询报价</button>
    </form>
    {q && record && <section className="stack">
      <p><span className="tag">{q.status === 'invalid' ? '已失效' : '尚未撤下'}</span> {evidence[q.evidence]}</p>
      <div className="measure-result">
        <strong>{q.platform} · {q.shopName || '店名待核实'}</strong>
        <p>规格编号 {q.variantId || '待核实'} · {stock[q.inventory]}</p>
        <p>标价 {q.listPriceMinor === null ? '待核实' : '¥' + (q.listPriceMinor / 100).toFixed(2)}</p>
        <p>核验时间 {q.verifiedAt ? when(q.verifiedAt) : '待核实'}</p>
        <p>有效至 {q.validUntil ? when(q.validUntil) : '待核实'}</p>
        <a href={q.sourceUrl} target="_blank" rel="noreferrer">核对原始来源 ↗</a>
      </div>
      {q.status === 'active' && (confirming ? <>
        <p className="advice">确认撤下 {q.shopName || q.platform} 的报价 {q.quoteId}？撤下后无法在此恢复。</p>
        <p>原因 · {reason.trim()}</p>
        <button className="swap" onClick={invalidate}>确认撤下</button>
        <button className="text-button" onClick={() => { confirm(false); notify(''); }}>返回修改</button>
      </> : <>
        <label>失效原因<textarea rows={2} value={reason} maxLength={300}
          placeholder="例如 商家已下架此规格" onChange={e => setReason(e.target.value)} /></label>
        <button className="swap" disabled={!reason.trim()} onClick={() => confirm(true)}>撤下报价</button>
      </>)}
      {!!record.history.length && <h2>状态记录</h2>}
      {record.history.map(change => <article key={change.changeId} className="measure-result">
        <small>{when(change.changedAt)} · 已失效</small>
        <p>{change.reason}</p>
      </article>)}
    </section>}
  </>;
}

export function QuoteMaintenance({ member, exit }: { member: Member; exit: () => void }) {
  return <Panel member={member} back={exit} caption="退出维护"><MaintenanceForm /></Panel>;
}
