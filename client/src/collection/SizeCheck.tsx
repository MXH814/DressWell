import { useState } from 'react';
import { request } from '../previewApi';
import { listItems, categories, type Category, type Item } from '../wardrobeApi';
import { check, text, type Spec } from './api';
import { specText, useControls, usePages } from './shared';

const dimensions = {
  chest: '胸围', shoulder: '肩宽', sleeve_length: '袖长', body_length: '衣长',
  waist: '腰围', hip: '臀围', inseam: '内长', foot_length: '脚长',
};
const forms = { flat_width: '平铺宽', circumference: '围度', length: '长度' };
const bases = { garment: '成衣', body: '人体', unknown: '口径未知' };
const units = { cm: '厘米', mm: '毫米', in: '英寸' };
type Measure = {
  dimension: keyof typeof dimensions; value: number; unit: keyof typeof units;
  basis: keyof typeof bases; form: keyof typeof forms;
};
type Row = {
  dimension: Measure['dimension']; reference: Measure | null; target: Measure | null;
  status: 'missing' | 'incomparable' | 'comparable'; deltaCm: number | null; reason: string;
};
type Result = { dimensions: Row[]; tryOnNotes: string[] };
export type FitTarget = { title: string; category: Category; spec: Spec; occasion: string };
const path = (id: string) => 'wardrobe/items/' + encodeURIComponent(id) + '/measurements';

function valid(m: Measure) {
  return Object.hasOwn(dimensions, m?.dimension) && Object.hasOwn(forms, m.form) &&
    Object.hasOwn(bases, m.basis) && Object.hasOwn(units, m.unit) && Number.isFinite(m.value) && m.value > 0;
}

function validRow(row: Row) {
  return Object.hasOwn(dimensions, row?.dimension) && text(row.reason) &&
    [row.reference, row.target].every(m => m === null || (valid(m) && m.dimension === row.dimension)) &&
    (row.status === 'comparable' ? Number.isFinite(row.deltaCm) &&
      row.reference?.basis === 'garment' && row.target?.basis === 'garment'
      : ['incomparable', 'missing'].includes(row.status) && row.deltaCm === null);
}

async function measurements(token: string, id: string, items?: Measure[]): Promise<Measure[]> {
  const response = await request(path(id), items ? { items } : undefined, token, items ? 'PUT' : 'GET');
  check(Array.isArray(response.items) && response.items.every(valid), '未取得完整的旧衣尺寸。');
  return response.items;
}

function describe(measure: Measure | null) {
  if (!measure) return '缺记录';
  const form = measure.form === 'length' ? dimensions[measure.dimension] : forms[measure.form];
  return bases[measure.basis] + form + ' ' + measure.value + ' ' + measure.unit;
}

function conversion(row: Row) {
  const a = row.reference, b = row.target;
  if (row.status !== 'comparable' || !a || !b || a.form === b.form) return;
  const flat = a.form === 'flat_width' ? a : b;
  return flat.value + ' ' + flat.unit + ' × 2 = ' + Number((flat.value * 2).toPrecision(12)) + ' ' + flat.unit;
}

function ResultView({ result, target }: { result: Result; target: FitTarget }) {
  const notes = [...new Set(result.tryOnNotes)];
  const interview = target.occasion.includes('面试') && (target.category === 'top' || target.title.includes('衬衫'));
  if (interview && !notes.some(note => /透光|透不透|透明/.test(note))) {
    notes.push('透光性待确认，建议穿上面试当天的内搭，在窗边试穿。');
  }
  const missing = (['shoulder', 'sleeve_length'] as const).filter(key =>
    ['outerwear', 'top', 'dress'].includes(target.category) && !result.dimensions.some(d => d.dimension === key));
  return <div className="stack">
    <h2>尺寸结果</h2>
    {!result.dimensions.length && <p>暂无可比尺寸</p>}
    {result.dimensions.map((row, index) => {
      const delta = row.deltaCm;
      const label = row.status === 'missing' ? '待补充' : row.status === 'incomparable' || delta === null ? '不可比较'
        : delta === 0 ? '一致 · 相差 0 cm' : '新款比旧衣' + (delta > 0 ? '大 ' : '小 ') + Math.abs(delta) + ' cm';
      return <div className="measure-result dimension" key={index}>
        <strong>{dimensions[row.dimension]} · {label}</strong>
        <p>旧衣 {describe(row.reference)}</p><p>新款 {describe(row.target)}</p>
        {conversion(row) && <p>{conversion(row)}</p>}
        {(row.status === 'incomparable' || conversion(row)) && <small>{row.reason}</small>}
      </div>;
    })}
    {!!missing.length && <p>{missing.map(d => dimensions[d]).join('、')}待核对</p>}
    {!!notes.length && <aside className="advice"><h2>试穿提醒</h2>{notes.map(note => <p key={note}>{note}</p>)}</aside>}
  </div>;
}

function Editor({ initial, save, cancel }: {
  initial: Measure[]; save: (rows: Measure[]) => void; cancel: () => void;
}) {
  const { notify } = useControls();
  const [items, setItems] = useState(initial.map(m => ({ ...m, value: String(m.value) })));
  function submit() {
    const rows = items.map(m => ({ ...m, value: Number(m.value) }));
    if (!rows.every(valid)) return notify('尺寸必须是大于零的数字。');
    if (new Set(rows.map(m => m.dimension + '/' + m.form)).size !== rows.length) {
      return notify('同一项的测量形式不能重复。');
    }
    save(rows);
  }
  return <div className="stack">
    <h2>记录旧衣尺寸</h2>
    {items.map((m, i) => {
      function change(patch: Partial<typeof m>) {
        setItems(items.map((old, index) => i === index ? { ...old, ...patch } : old));
      }
      function options(name: string, field: 'dimension' | 'unit' | 'basis' | 'form', values: Record<string, string>) {
        return <select value={m[field]} aria-label={name + ' ' + (i + 1)} onChange={e => change({ [field]: e.target.value })}>
          {Object.entries(values).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>;
      }
      return <div className="measure-edit" key={i}>
        {options('部位', 'dimension', dimensions)}{options('测量形式', 'form', forms)}
        {options('测量口径', 'basis', bases)}
        <input aria-label={'数值 ' + (i + 1)} type="number" step="any" inputMode="decimal"
          value={m.value} onChange={e => change({ value: e.target.value })} />
        {options('单位', 'unit', units)}
        <button type="button" className="text-button" onClick={() => setItems(items.filter((_, n) => i !== n))}>移除</button>
      </div>;
    })}
    <button className="outline" disabled={items.length >= 24} onClick={() => {
      const dimension = Object.keys(dimensions).find(d => !items.some(m => m.dimension === d)) as Measure['dimension'] || 'chest';
      setItems([...items, { dimension, form: ['chest', 'waist', 'hip'].includes(dimension) ? 'flat_width' : 'length',
        basis: 'garment', unit: 'cm', value: '' }]);
    }}>＋ 添加尺寸</button>
    <button className="swap" disabled={!items.length && !initial.length} onClick={submit}>
      {items.length || !initial.length ? '保存旧衣尺寸' : '确认清空全部尺寸'}
    </button>
    <button className="text-button" onClick={cancel}>取消编辑</button>
  </div>;
}

export function SizeCheck({ target }: { target: FitTarget }) {
  const { run, notify } = useControls();
  const { rows, more, ready } = usePages(listItems, i => i.itemId);
  const [reference, setReference] = useState<{ item: Item; items: Measure[] }>();
  const [editing, setEditing] = useState(false);
  const [result, setResult] = useState<Result>();
  const options = rows.filter(i => i.wearability !== 'returned')
    .sort((a, b) => Number(b.category === target.category) - Number(a.category === target.category));
  const variantId = target.spec.variantId;
  function select(item: Item) {
    setReference(undefined);
    setResult(undefined);
    run(token => measurements(token, item.itemId), items => setReference({ item, items }));
  }
  function compare(itemId: string) {
    setResult(undefined);
    run(async token => {
      const response = await request('size-comparisons', { itemId, variantId }, token);
      check(response.itemId === itemId && response.variantId === variantId &&
        Array.isArray(response.dimensions) && response.dimensions.every(validRow) &&
        Array.isArray(response.tryOnNotes) && response.tryOnNotes.every(text), '对照结果与所选衣物或规格不符，请重试。');
      return response as Result;
    }, setResult);
  }
  return <>
    <h1>尺码对照</h1>
    <div className="stack">
      <p>{target.title} · {target.occasion}<small>{specText(target.spec)}</small></p>
      <label>合身的旧衣<select value={reference?.item.itemId ?? ''} disabled={editing} onChange={e => {
        const item = options.find(i => i.itemId === e.target.value);
        if (item) select(item);
      }}>
        <option disabled value="">请选择参考衣物</option>
        {options.map(i => <option key={i.itemId} value={i.itemId}>{i.title} · {categories[i.category]}</option>)}
      </select></label>
      {ready && !options.length && <small>衣橱中暂无可选旧衣</small>}
      {!editing && more}
      {reference && (editing
        ? <Editor initial={reference.items} save={rows =>
          run(token => measurements(token, reference.item.itemId, rows), items => {
            setReference({ ...reference, items }); setEditing(false); notify('已保存旧衣尺寸。');
          })} cancel={() => { setEditing(false); notify(''); }} />
        : <>
          {!reference.items.length && <small>旧衣尺寸待补充</small>}
          {!result && reference.items.map(m => <small key={m.dimension + m.form}>{dimensions[m.dimension]} · {describe(m)}</small>)}
          <button className="outline" onClick={() => { setResult(undefined); setEditing(true); notify(''); }}>编辑旧衣尺寸</button>
          <button className="swap" onClick={() => compare(reference.item.itemId)}>对照这件旧衣</button>
          {result && <ResultView result={result} target={target} />}
        </>)}
    </div>
  </>;
}
