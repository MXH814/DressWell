import { useEffect, useState } from 'react';
import { apiUrl } from './previewApi';
import { DisplayForm } from './Mannequin';
import { layerBoxes } from './outfitLayers';
import './public-examples.css';

type Piece = { position: string; title: string; imageUrl: string };
type Example = { exampleId: string; title: string; occasion: string; slots: Piece[] };

function publicImage(url: string) {
  if (/^data:image\/(webp|png|jpeg|gif);base64,/i.test(url)) return true;
  if (!URL.canParse(url)) return false;
  const image = new URL(url);
  return image.protocol === 'https:' && !image.username && !image.password &&
    !image.pathname.startsWith('/api/') && !image.pathname.startsWith('/storage/v1/object/sign/');
}

function isExample(item: Example) {
  return typeof item?.exampleId === 'string' && typeof item.title === 'string' &&
    typeof item.occasion === 'string' && Array.isArray(item.slots) &&
    item.slots.every((piece: Piece) => Object.hasOwn(layerBoxes, piece?.position) &&
      typeof piece.title === 'string' && typeof piece.imageUrl === 'string' && publicImage(piece.imageUrl));
}

function PublicOutfit({ example }: { example: Example }) {
  const [failed, setFailed] = useState<string[]>([]);
  return <div className="scene">
    <DisplayForm label={example.title + '，' + example.slots.map(piece => piece.title).join('、')}>
      {Object.entries(layerBoxes).map(([position, [x, y, width, height]]) => {
        const piece = example.slots.find(slot => slot.position === position);
        if (!piece || failed.includes(position)) return null;
        return <image key={position} href={piece.imageUrl} x={x} y={y} width={width} height={height}
          crossOrigin="anonymous" onError={() => setFailed(previous => [...previous, position])} />;
      })}
    </DisplayForm>
    {failed.length > 0 && <small>部分单品图片加载失败</small>}
  </div>;
}

export function PublicExamples({ onBack }: { onBack: () => void }) {
  const [items, setItems] = useState<Example[]>([]);
  const [selected, setSelected] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(apiUrl('public/examples'), {
          credentials: 'omit', redirect: 'error',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        });
        if (!response.ok) throw new Error();
        const body = await response.json();
        const list = body?.data?.items;
        if (body?.success !== true || !Array.isArray(list) || !list.every(isExample)) throw new Error();
        if (controller.signal.aborted) return;
        setItems(list);
        setStatus('ready');
      } catch {
        if (!controller.signal.aborted) setStatus('failed');
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  const example = items[selected];
  return <main className="studio examples">
    <header>
      <button className="text-button" onClick={onBack}>‹ 返回试搭</button>
      <h1>公开示例</h1>
    </header>
    {example ? <section className="example-look" aria-live="polite">
      <div className="heading"><h2>{example.title}</h2><small>{example.occasion}</small></div>
      <PublicOutfit key={example.exampleId} example={example} />
      <ul aria-label="示例单品">
        {example.slots.map(piece => <li key={piece.position}>{piece.title}</li>)}
      </ul>
      {items.length > 1 && <nav aria-label="选择搭配">
        <button className="text-button" disabled={!selected} onClick={() => setSelected(selected - 1)}>上一套</button>
        <small>{selected + 1} / {items.length}</small>
        <button className="text-button" disabled={selected === items.length - 1}
          onClick={() => setSelected(selected + 1)}>下一套</button>
      </nav>}
    </section> : <section className="example-state">
      <p role="status">{status === 'loading' ? '正在加载公开示例…' :
        status === 'failed' ? '公开示例暂时无法加载。' : '暂时没有公开示例。'}</p>
      {status !== 'loading' && <button className="swap" onClick={() => {
        setStatus('loading');
        setAttempt(attempt + 1);
      }}>重新加载</button>}
    </section>}
  </main>;
}
