import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { initialOutfit, initialShoes, swapShoes } from './outfit';
import type { ShoeStatus } from './outfit';
import { PriceComparison } from './PriceComparison';
import { Mannequin } from './Mannequin';
import loafers from './assets/loafers.webp';
import sneakers from './assets/sneakers.webp';
import './studio.css';
import { PublicExamples } from './PublicExamples';
import { PersonalPreview } from './PersonalPreview';

function Studio() {
  const [examples, setExamples] = useState(false);
  const [pricing, setPricing] = useState(false);
  const [personal, setPersonal] = useState(false);
  const [outfit, setOutfit] = useState(initialOutfit);
  const [shoes, setShoes] = useState(initialShoes);
  const [message, setMessage] = useState('');
  const closet = useRef<HTMLDialogElement>(null);
  const current = shoes.find(shoe => shoe.id === outfit.shoeId)!;
  const photo = (id: string) => id === 'loafers' ? loafers : sneakers;

  function changeShoes() {
    const next = swapShoes(outfit, shoes);
    if (next === outfit) {
      setMessage('暂无可替换的鞋，已保留当前搭配。');
      return;
    }
    setOutfit(next);
    setMessage('已换上' + shoes.find(shoe => shoe.id === next.shoeId)!.name + '。');
  }

  function updateStatus(id: string, status: ShoeStatus) {
    setShoes(previous => previous.map(shoe => shoe.id === id ? { ...shoe, status } : shoe));
    setMessage('');
  }

  if (examples) return <PublicExamples onBack={() => setExamples(false)} />;
  if (pricing) return <PriceComparison onBack={() => setPricing(false)} />;
  if (personal) return <PersonalPreview onClose={() => setPersonal(false)} />;

  return (
    <main className="studio">
      <header><span className="brand" lang="en">Dresswell<span>.</span></span>
        <button className="text-button" onClick={() => setPricing(true)}>同款比价</button>
        <button className="text-button" onClick={() => closet.current?.showModal()}>我的鞋柜</button>
      </header>
      <section className="fitting" aria-labelledby="heading">
        <div className="heading"><h1 id="heading">试搭间</h1><button className="text-button" onClick={() => setExamples(true)}>公开示例 ›</button></div>
        <div className="scene"><Mannequin outfit={outfit} shoe={current}/></div>
        <p className="locked"><svg width="13" height="15" viewBox="0 0 14 16" fill="none" aria-hidden="true"><rect x="2" y="7" width="10" height="8" rx="2" stroke="currentColor"/><path d="M4 7V5a3 3 0 0 1 6 0v2" stroke="currentColor"/></svg>上装和裤子已锁定</p>
        <div className="selection"><img src={photo(current.id)} alt=""/><div><small>当前鞋履</small><h2>{current.name}</h2></div>
          <button className="swap" onClick={changeShoes}>只换鞋 <span aria-hidden="true">↔</span></button>
        </div>
        <p className="feedback" role="status">{message}</p>
      </section>
      <dialog ref={closet} aria-labelledby="closet-title">
        <div className="closet-title"><h2 id="closet-title">我的鞋柜</h2><button className="text-button" onClick={() => closet.current?.close()}>完成</button></div>
        <p className="hint">只有可穿的鞋会参与替换。</p>
        {shoes.map(shoe => <label className="shoe-row" key={shoe.id}>
          <img src={photo(shoe.id)} alt=""/><span>{shoe.name}</span>
          <select aria-label={shoe.name + '状态'} value={shoe.status} onChange={event => updateStatus(shoe.id, event.target.value as ShoeStatus)}>
            <option value="wearable">可穿</option><option value="unavailable">暂不可穿</option><option value="returned">已退货</option>
          </select>
        </label>)}
        <button className="text-button" onClick={() => setPersonal(true)}>连接个人衣橱</button>
      </dialog>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Studio/>);
