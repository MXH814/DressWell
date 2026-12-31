import { useState } from 'react';
import { ApiError, request } from '../previewApi';
import { candidatePath, check, readCandidate, validCandidate, type Candidate } from './api';
import { useControls, useWriteKey } from './shared';

const transitions = {
  'mark-purchased': {
    confirm: '确认已购买', state: 'pending_delivery',
    explanation: '确认购买后，商品会标为待收。',
  },
  keep: {
    confirm: '确认留用', state: 'kept',
    explanation: '按当前规格加入衣橱？',
  },
  return: {
    confirm: '确认退货', state: 'returned',
    explanation: '退货后移出推荐，退款请联系商家。',
  },
} as const;
type Action = keyof typeof transitions;

async function changeState(token: string, current: Candidate, action: Action, key: string) {
  const result = await request(candidatePath(current.candidateId) + '/' + action, undefined, token, 'POST', key);
  const next: Candidate = action === 'mark-purchased' ? result : result.candidate;
  check(validCandidate(next) && next.candidateId === current.candidateId && next.state === transitions[action].state,
    '状态回执与当前待购款不符，请刷新核对。');
  const linked = next.linkedWardrobeItemId;
  const own = result.wardrobeItem;
  if (action === 'keep') {
    check(own?.itemId === linked && own.wearability === 'wearable' && own.title === next.title &&
      own.category === next.category && own.image?.assetId === next.screenshot?.assetId,
      '未能核对入橱记录，请刷新确认。');
  }
  if (action === 'return') {
    check(linked === current.linkedWardrobeItemId && (linked
      ? own?.itemId === linked && own.wearability === 'returned' : own === null),
    '退货结果与衣橱不一致，请刷新核对。');
  }
  return next;
}

export function Purchase({ item, changed, invalidate }: {
  item: Candidate; changed: (next: Candidate) => void; invalidate: () => void;
}) {
  const { run, notify } = useControls();
  const [pending, select] = useState<Action>();
  const keyFor = useWriteKey();
  const canBuy = item.state === 'saved_candidate';
  const canKeep = item.state === 'pending_delivery';
  const kept = item.state === 'kept';
  function confirm(action: Action) {
    const key = keyFor([item.candidateId, action]);
    // A lost response can hide a committed keep or return. Refresh even if the user backs out.
    if (action !== 'mark-purchased') invalidate();
    run(async token => {
      try {
        return { next: await changeState(token, item, action, key), conflict: false };
      } catch (error) {
        if (!(error instanceof ApiError && error.code === 'CANDIDATE_STATE_CONFLICT')) throw error;
        return { next: await readCandidate(token, item.candidateId), conflict: true };
      }
    }, ({ next, conflict }) => {
      select(undefined);
      changed(next);
      notify(conflict ? '状态已变化，已重新读取，请按当前状态操作。' :
        next.state === 'kept' ? '已加入衣橱。' :
        next.state === 'returned' ? '退货已记录。' : '已买待收，尚未入橱。');
    });
  }

  if (item.state === 'returned') return null;
  return <section className="stack">
    <h2>购买进度</h2>
    {pending ? <>
      <p>{transitions[pending].explanation}</p>
      <button className="swap" onClick={() => confirm(pending)}>{transitions[pending].confirm}</button>
      <button className="text-button" onClick={() => { select(undefined); notify(''); }}>取消</button>
    </> : <>
      {canBuy && <button className="outline" onClick={() => select('mark-purchased')}>标记已买待收</button>}
      {canKeep && <button className="swap" onClick={() => select('keep')}>留用入橱</button>}
      {(canKeep || kept) && <button className="outline" onClick={() => select('return')}>登记退货</button>}
    </>}
  </section>;
}
