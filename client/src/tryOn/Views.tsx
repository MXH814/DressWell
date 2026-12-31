import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { canSplit, faces, offset, turn } from './gateway';

export type Result = { url: string; width: number; height: number };

export function Views({ result, original }: { result: Result; original?: string }) {
  const split = canSplit(result.width, result.height);
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState<'one' | 'sheet' | 'compare'>(split ? 'one' : 'sheet');
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const whole = mode === 'sheet';
  const move = (delta: number) => setIndex(i => turn(i, delta));
  function key(e: KeyboardEvent) {
    if (whole || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      move(e.key === 'ArrowLeft' ? -1 : 1);
    }
  }
  function start(e: PointerEvent) {
    if (whole || !e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }
  function finish(e: PointerEvent) {
    const from = drag.current;
    if (!from || from.id !== e.pointerId) return;
    drag.current = null;
    const x = e.clientX - from.x;
    if (Math.abs(x) > 36 && Math.abs(x) > 1.35 * Math.abs(e.clientY - from.y)) move(x < 0 ? 1 : -1);
  }
  return <div className="dw-views" onKeyDown={key}>
    {split ? <div className="dw-modes">
      <button autoFocus type="button" aria-pressed={mode === 'one'} onClick={() => setMode('one')}>分面查看</button>
      {original && <button type="button" aria-pressed={mode === 'compare'} onClick={() => setMode('compare')}>对照原照</button>}
      <button type="button" aria-pressed={whole} onClick={() => setMode('sheet')}>查看整图</button>
    </div> : <p role="status">结果尺寸不符合四宫格要求，已保留整图，未重新生成。</p>}
    <div className="dw-results">
      {mode === 'compare' && <figure><img src={original} alt="本人原照" /><figcaption>原照</figcaption></figure>}
      <figure>
        <div className={whole ? 'dw-result' : 'dw-result cropped'} onPointerDown={start}
          onPointerCancel={() => { drag.current = null; }} onPointerUp={finish}>
          <img key={whole ? -1 : index} src={result.url} draggable={false} alt={whole ? '四面试穿整图' : '试穿' + faces[index]}
            style={{ transform: whole ? 'none' : offset(index) }} />
        </div>
        <figcaption aria-live="polite">{whole ? 'AI 生成整图' : 'AI 试穿 · ' + faces[index]}</figcaption>
      </figure>
    </div>
    {!whole && <div className="dw-angles" role="group" aria-label="查看角度">
      <button type="button" aria-label="上一个角度" onClick={() => move(-1)}><ChevronLeft /></button>
      {faces.map((label, i) => <button type="button" key={label} aria-pressed={index === i} onClick={() => setIndex(i)}>{label}</button>)}
      <button type="button" aria-label="下一个角度" onClick={() => move(1)}><ChevronRight /></button>
    </div>}
    <p>侧面、背面和衣物细节由模型推测，不能据此判断尺码。分格不准时可查看整图。</p>
  </div>;
}
