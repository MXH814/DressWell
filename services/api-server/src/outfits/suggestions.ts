import type { Tx } from '../db';
import type { Schema } from '../http/contract';
import { invalid } from '../http/errors';
import { lockedSlot, physicalId, Position, resolveSlots, Slot, stylingFields, StylingItem, wardrobeSlot } from './slots';

const labels: Record<Position, string> = {
  top: '上装', bottom: '下装', dress: '连衣裙', shoes: '鞋履', outerwear: '外套', accessory: '配饰',
};

// A manual condition is evidence only when the owner tagged the item.
// Do not infer waterproofing, fit or comfort from a product name or image.
function rank(item: StylingItem, input: Schema['OutfitSuggestionInput']) {
  const tags = new Set(item.sceneTags);
  const matches = [...new Set(input.manualConditions)].filter(condition => tags.has(condition));
  const occasion = tags.has(input.occasion);
  const score = matches.length * 4 + (occasion ? 2 : 0) + (item.primaryAssetId ? 1 : 0);
  return { item, score, matches, occasion };
}

export async function suggestionContext(
  tx: Tx, userId: string, input: Schema['OutfitSuggestionInput'],
) {
  const slots = await resolveSlots(tx, userId, input.slots ?? []);
  const target = input.replacePosition;
  const current = slots.find(s => s.position === target);
  if (target && !current) invalid('replacePosition', '请提交需要替换的原位置。');
  if (current?.locked) lockedSlot();

  const used = slots.map(physicalId).filter((id): id is string => !!id);
  const items = await tx.wardrobeItem.findMany({
    select: stylingFields,
    where: { userId, status: 'active', wearability: 'wearable', category: target ?? { not: 'other' }, id: { notIn: used } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  return { items, slots };
}

export function buildSuggestion(
  slots: Slot[], items: StylingItem[], input: Schema['OutfitSuggestionInput'],
): Schema['OutfitSuggestion'] {
  const target = input.replacePosition;
  const current = target ? slots.find(s => s.position === target) : undefined;
  const ranked = items.map(item => rank(item, input)).sort((a, b) => b.score - a.score);
  const best = (position: Position) => ranked.find(r => r.item.category === position);
  const reasons: string[] = [];
  const missing: Schema['OutfitSuggestion']['missing'] = [];
  const matched = new Set<string>();

  function select(position: Position, optional = false) {
    const candidate = best(position);
    if (optional && (!candidate || candidate.score < 2)) return;
    if (!candidate) {
      const reason = target ? '暂无其他可替换的' + labels[position] + '，已保留原搭配。'
        : '衣橱中还没有可穿的' + labels[position] + '。';
      missing.push({ position, reason });
      return;
    }
    const { item, matches, occasion } = candidate;
    const next = wardrobeSlot(item);
    if (target && current) slots[slots.indexOf(current)] = next;
    else slots.push(next);
    matches.forEach(tag => matched.add(tag));
    const evidence = [...new Set([...(occasion ? [input.occasion] : []), ...matches])];
    if (evidence.length) reasons.push(item.title + '标有「' + evidence.join('、') + '」。');
  }

  if (target) {
    select(target);
  } else {
    const has = (position: Position) => slots.some(s => s.position === position);
    const dress = best('dress');
    const separates = [best('top'), best('bottom')];
    if (!has('dress')) {
      if (!has('top') && !has('bottom') && dress &&
          (separates.some(s => !s) || dress.score > Math.max(...separates.map(s => s?.score ?? 0)))) {
        select('dress');
      } else {
        if (!has('top')) select('top');
        if (!has('bottom')) select('bottom');
      }
    }
    if (!has('shoes')) select('shoes');
    if (!has('outerwear')) select('outerwear', true);
    if (!has('accessory')) select('accessory', true);
  }
  if (!reasons.length && slots.length) reasons.push(target ? '已保留其他位置的选择。' : '按现有可穿单品组合，场合适配度需试穿确认。');
  const unknown = [...new Set(input.manualConditions)].filter(tag => !matched.has(tag));
  if (unknown.length) reasons.push('本次推荐缺少「' + unknown.join('、') + '」的标签依据，请自行确认。');
  return { slots, reasons, missing };
}
