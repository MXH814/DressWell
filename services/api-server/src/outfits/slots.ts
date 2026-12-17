import type { OutfitSlot, Prisma, PurchaseCandidate, WardrobeItem } from '@prisma/client';
import { imageRef } from '../assets/storage';
import type { Tx } from '../db';
import type { Schema } from '../http/contract';
import { found, invalid, Problem } from '../http/errors';

export type Slot = Schema['OutfitSlot'];
export type InputSlot = Schema['OutfitSlotInput'];
export type Position = Schema['SlotPosition'];
type Status = Pick<WardrobeItem, 'wearability' | 'status'>;
type CandidateStatus = Pick<PurchaseCandidate, 'state' | 'linkedWardrobeItemId'> & { item: Status | null };

// A preview needs no embeddings, notes, private metadata or measurement history.
export const stylingFields = {
  id: true, title: true, category: true, color: true, size: true, sceneTags: true,
  status: true, wearability: true, primaryAssetId: true,
} satisfies Prisma.WardrobeItemSelect;
export type StylingItem = Prisma.WardrobeItemGetPayload<{ select: typeof stylingFields }>;

const statusFields = { select: { status: true, wearability: true } };
export const slotRelations = {
  item: statusFields,
  candidate: { select: { state: true, linkedWardrobeItemId: true, item: statusFields } },
} satisfies Prisma.OutfitSlotInclude;

function availability(item: Status | null): Slot['availability'] {
  if (item?.wearability === 'returned') return 'returned';
  return item?.status === 'active' && item.wearability === 'wearable' ? 'wearable' : 'unavailable';
}

function candidateStatus(row: CandidateStatus) {
  const candidateState = row.state as Schema['CandidateState'];
  const status: Slot['availability'] = candidateState === 'returned' ? 'returned'
    : candidateState === 'kept' ? availability(row.item) : 'candidate';
  return { availability: status, candidateState, linkedWardrobeItemId: row.linkedWardrobeItemId ?? undefined };
}

export function wardrobeSlot(item: StylingItem, locked = false): Slot {
  return {
    position: item.category as Position, source: { type: 'wardrobe', itemId: item.id }, locked,
    snapshot: { title: item.title, category: item.category as Schema['GarmentCategory'], color: item.color, size: item.size },
    image: imageRef(item.primaryAssetId), availability: availability(item),
  };
}

function candidateSlot(row: PurchaseCandidate & CandidateStatus, locked: boolean): Slot {
  const spec = row.spec as Schema['CandidateSpec'] | null;
  return {
    position: row.category as Position, source: { type: 'candidate', candidateId: row.id }, locked,
    snapshot: { title: row.title, category: row.category as Schema['GarmentCategory'],
      color: spec?.color ?? null, size: spec?.size ?? null, candidateSpec: spec ?? undefined },
    image: imageRef(row.screenshotAssetId), ...candidateStatus(row),
  };
}

export function storedSlot(row: OutfitSlot & { item: Status | null; candidate: CandidateStatus | null }): Slot {
  const saved = { position: row.position as Position, locked: row.locked,
    snapshot: row.snapshot as Schema['GarmentSnapshot'], image: imageRef(row.assetId) };
  return row.candidate
    ? { ...saved, source: { type: 'candidate', candidateId: found(row.candidateId) }, ...candidateStatus(row.candidate) }
    : { ...saved, source: { type: 'wardrobe', itemId: found(row.itemId) }, availability: availability(row.item) };
}

export function sourceFields(slot: Slot) {
  return {
    itemId: slot.source.type === 'wardrobe' ? slot.source.itemId : null,
    candidateId: slot.source.type === 'candidate' ? slot.source.candidateId : null,
    snapshot: slot.snapshot, assetId: slot.image?.assetId ?? null,
  };
}

export function physicalId(slot: Slot) {
  return slot.source.type === 'wardrobe' ? slot.source.itemId : slot.linkedWardrobeItemId;
}

export function uniqueItems(slots: Slot[]) {
  const ids = slots.map(physicalId).filter(Boolean);
  if (new Set(ids).size !== ids.length) invalid('slots', '同一件衣物只能使用一次。');
}

export function lockedSlot(): never {
  throw new Problem(409, 'SLOT_LOCKED', '请先解锁要替换的位置。');
}

// Always resolve a draft against the owner's current rows. Never accept title,
// availability, image or product verification from the client.
export async function resolveSlots(tx: Tx, userId: string, input: InputSlot[]) {
  if (new Set(input.map(s => s.position)).size !== input.length) invalid('slots', '同一位置只能选择一件。');
  const itemIds = input.flatMap(s => s.source.type === 'wardrobe' ? [s.source.itemId] : []);
  const candidateIds = input.flatMap(s => s.source.type === 'candidate' ? [s.source.candidateId] : []);
  const items = itemIds.length ? await tx.wardrobeItem.findMany({
    where: { userId, id: { in: itemIds } }, select: stylingFields,
  }) : [];
  const candidates = candidateIds.length ? await tx.purchaseCandidate.findMany({
    where: { userId, id: { in: candidateIds } }, include: { item: statusFields },
  }) : [];
  const slots = input.map(({ position, source, locked }) => {
    const slot = source.type === 'wardrobe'
      ? wardrobeSlot(found(items.find(i => i.id === source.itemId)), locked)
      : candidateSlot(found(candidates.find(c => c.id === source.candidateId)), locked);
    if (slot.availability === 'unavailable' || slot.availability === 'returned') {
      throw new Problem(409, 'ITEM_NOT_WEARABLE', '所选单品当前不可穿，请重新选择。');
    }
    if (slot.position !== position) invalid('slots', '单品类别与位置不一致。');
    return slot;
  });
  uniqueItems(slots);
  return slots;
}
