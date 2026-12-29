import { useRef, type PointerEvent, type RefObject } from 'react';
import { fullFrame, type Box } from './advisorImage';

type Props = { url: string; image: RefObject<HTMLImageElement | null>; box: Box; onBox: (box: Box) => void };
export function AdvisorPhoto({ url, image, box, onBox }: Props) {
  const start = useRef<[number, number] | null>(null);
  const [x, y, w, h] = box;
  function point(e: PointerEvent<HTMLDivElement>): [number, number] {
    const rect = e.currentTarget.getBoundingClientRect();
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return [clamp((e.clientX - rect.left) / rect.width), clamp((e.clientY - rect.top) / rect.height)];
  }
  return <section className="subject">
    <div className="crop" onPointerDown={e => {
      if (!e.isPrimary) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      start.current = point(e);
    }} onPointerMove={e => {
      if (!start.current || !e.isPrimary) return;
      const [a, b] = start.current;
      const [c, d] = point(e);
      if (Math.abs(a - c) >= .02 && Math.abs(b - d) >= .02)
        onBox([Math.min(a, c), Math.min(b, d), Math.abs(a - c), Math.abs(b - d)]);
    }} onLostPointerCapture={() => { start.current = null; }}>
      <img ref={image} alt="待搜图片" src={url} draggable={false} />
      <span style={{ left: x*100 + '%', top: y*100 + '%', width: w*100 + '%', height: h*100 + '%' }} />
    </div>
    <small>拖动框选主体，或使用
      <button type="button" onClick={() => onBox([.2, .2, .6, .6])}>中央区域</button>
      <button type="button" onClick={() => onBox(fullFrame)}>整张图</button>
    </small>
  </section>;
}
