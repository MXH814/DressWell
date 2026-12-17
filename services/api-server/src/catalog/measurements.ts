import type { Schema } from '../http/contract';

type Measurement = Schema['Measurement'];
type Comparison = Schema['SizeComparisonDimension'];
const inCm = { cm: 1, mm: 0.1, in: 2.54 };
const canDouble = new Set(['chest', 'waist', 'hip']);

function compare(reference: Measurement | null, target: Measurement | null): Comparison {
  const dimension = (reference ?? target)!.dimension;
  const pair = { dimension, reference, target, deltaCm: null };
  if (!reference || !target) {
    return { ...pair, status: 'missing', reason: !reference ? '旧衣缺少该项记录。' : '商品缺少该项记录。' };
  }
  if (reference.basis !== 'garment' || target.basis !== 'garment') {
    return { ...pair, status: 'incomparable', reason: '需要两边都提供成衣尺寸，人体尺寸或未知口径无法直接比较。' };
  }
  const convert = reference.form !== target.form;
  if (convert && (!canDouble.has(dimension) || reference.form === 'length' || target.form === 'length')) {
    return { ...pair, status: 'incomparable', reason: '测量形式不一致，无法可靠换算。' };
  }
  const cm = (m: Measurement) => m.value * inCm[m.unit] * (convert && m.form === 'flat_width' ? 2 : 1);
  const deltaCm = Math.round((cm(target) - cm(reference)) * 100) / 100;
  if (!Number.isFinite(deltaCm)) return { ...pair, status: 'incomparable', reason: '请核对尺寸数值。' };
  const reason = convert ? '平铺宽度乘二换算为围度，统一为厘米后用商品减旧衣。' : '测量口径相同，统一为厘米后用商品减旧衣。';
  return { ...pair, status: 'comparable', deltaCm, reason };
}

export function compareMeasurements(reference: Measurement[], target: Measurement[]): Comparison[] {
  // A dimension may have both a flat width and a circumference. Pair matching
  // forms first, then pair remaining measurements by convertible form.
  const remaining = new Set(target);
  const pairs = reference.map(left => {
    const right = target.find(r => remaining.has(r) && r.dimension === left.dimension && r.form === left.form);
    if (right) remaining.delete(right);
    return { left, right };
  });
  const rows = pairs.map(({ left, right }) => {
    const alternatives = [...remaining].filter(r => r.dimension === left.dimension);
    const match = right ?? alternatives.find(r => compare(left, r).status === 'comparable') ?? alternatives[0];
    if (match) remaining.delete(match);
    return compare(left, match ?? null);
  });
  return [...rows, ...Array.from(remaining, right => compare(null, right))];
}
