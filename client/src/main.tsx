import { ArrowLeftRight, ArrowUpRight, ChartNoAxesColumn, Footprints, LockKeyhole, UserRound } from 'lucide-react';
import shirt from './assets/shirt.webp';
import jeans from './assets/jeans.webp';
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
      setMessage('暂无可替换的鞋。');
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
    <main className="studio try-on">
      <header>
        <span className="brand" lang="en">Dresswell<span>.</span></span>
        <nav>
          <button className="text-button" onClick={() => setPricing(true)}><ChartNoAxesColumn />同款比价</button>
          <button className="text-button" onClick={() => closet.current?.showModal()}><Footprints />我的鞋柜</button>
          <button className="member-entry" onClick={() => setPersonal(true)}><UserRound />登录衣橱</button>
        </nav>
      </header>
      <section className="fitting" aria-labelledby="heading">
        <div className="heading">
          <h1 id="heading">试搭间</h1>
          <button className="text-button" onClick={() => setExamples(true)}>公开示例 <ArrowUpRight /></button>
        </div>
        <div className="scene"><Mannequin outfit={outfit} shoe={current}/></div>
        <ul className="pieces-list" aria-label="当前搭配">
          <li><img src={shirt} alt=""/>白衬衫<LockKeyhole aria-label="上装已锁定" /></li>
          <li><img src={jeans} alt=""/>原色牛仔裤<LockKeyhole aria-label="裤子已锁定" /></li>
          <li><img src={photo(current.id)} alt=""/>{current.name}</li>
        </ul>
        <button className="swap" onClick={changeShoes}><ArrowLeftRight />只换鞋</button>
        <p className={message.startsWith('已换上') ? 'sr-only' : 'feedback'} role="status">{message}</p>
      </section>
      <dialog ref={closet} aria-labelledby="closet-title">
        <div className="closet-title"><h2 id="closet-title">我的鞋柜</h2><button className="text-button" onClick={() => closet.current?.close()}>完成</button></div>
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
