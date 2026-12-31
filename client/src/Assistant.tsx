import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUp, Camera, ImagePlus, ScanLine, Sparkles } from 'lucide-react';
import { ApiError, parseConditions, request, withSession, type Conditions } from './previewApi';
import { categories, recognizePhoto, type Garment, type PhotoUpload } from './wardrobeApi';
import type { Member } from './collection/shared';

type Props = {
  onAdvisor: (file?: File) => void;
  mode: 'chat' | 'camera'; context: string; member: Member; chat: string[]; setChat: (turns: string[]) => void;
  onLook: (conditions: Conditions) => void; onBack: () => void; search: (s: string) => void; prices: (code: string) => void;
};

function keywordFor(item: Garment) {
  const keywords = ['牛仔裤','西裤','衬衫','短袖','毛衣','针织衫','夹克','外套','风衣','卫衣','运动鞋','跑步鞋','板鞋','乐福鞋','连衣裙','长裤','单肩包'];
  return keywords.find(word => item.title.includes(word)) || (item.category === 'shoes' ? '运动鞋' : item.title.slice(0,50));
}

export function Assistant({ mode, context, onAdvisor, member, chat, setChat, onLook, onBack, search, prices }: Props) {
  const [message, setMessage] = useState(context);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [code, setCode] = useState('');
  const [file, setFile] = useState<PhotoUpload>();
  const [image, setImage] = useState('');
  const [item, setItem] = useState<Garment>();
  const [conditions, setConditions] = useState<Conditions>();
  const log = useRef<HTMLDivElement>(null);
  const active = useRef(true);
  const shooting = mode === 'camera';
  useEffect(() => () => { active.current = false; }, []);
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file.file);
    setImage(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [chat,busy,error]);

  async function run<T>(label: string, task: (token: string) => Promise<T>, done: (result: T) => void) {
    if (busy) return;
    setBusy(label);
    setError('');
    try {
      const result = await withSession(member.session, member.onRefresh, task);
      if (active.current) done(result);
    } catch (e) {
      if (!active.current) return;
      if (e instanceof ApiError && e.status === 401) return member.onExpired();
      setError(e instanceof Error && !(e instanceof TypeError || e instanceof DOMException) ? e.message : '连接超时，请重试。');
    } finally { if (active.current) setBusy(''); }
  }
  const brief = (turns: string[]) => turns.filter((_,i) => i % 2 === 0).join('，').slice(-300);
  function send(value: string) {
    if (!value.trim() || busy) return;
    const turns = [...chat, value.trim()];
    void run('搭配师正在回复…', async token => {
      try {
        const data = await request('outfits/advice', { turns: turns.slice(-9) }, token);
        if (typeof data.reply === 'string' && data.reply.trim()) return { text:data.reply as string };
        throw new Error('搭配师暂时没有回应，请稍后重试。');
      } catch (e) {
        // Older gateways support condition extraction before conversational advice ships.
        if (!(e instanceof ApiError) || e.status !== 404) throw e;
        const parsed = await parseConditions(token, brief(turns));
        return { text: '已提取穿搭条件：' + [parsed.occasion,...parsed.manualConditions].join('、') + '。可以继续补充，或用衣橱生成搭配。', parsed };
      }
    }, result => {
      setConditions('parsed' in result ? result.parsed : undefined);
      setChat([...turns,result.text]);
      setMessage('');
    });
  }
  function change(next?: File) {
    if (!next) return;
    setFile(undefined);
    setItem(undefined);
    setCode('');
    setQuery('');
    setImage('');
    if (!/^image\/(jpeg|png|webp)$/.test(next.type) || next.size > 5 * 1024 * 1024 || !next.size) {
      return setError('请选择 5 MB 以内的 JPEG、PNG 或 WebP 图片。');
    }
    setError('');
    setFile({ file:next, key:crypto.randomUUID() });
  }
  return <main className="concierge">
    <div className="talk-head"><button disabled={!!busy} onClick={onBack} aria-label="返回"><ArrowLeft/></button>
      <h1>{shooting ? '拍照比价' : 'AI 搭配师'}</h1>
      {!shooting && chat.length > 0 && <button disabled={!!busy} onClick={() => { setChat([]); setConditions(undefined); setError(''); setMessage(''); }}>新对话</button>}
    </div>
    {shooting ? <div className="finder">
      <label className="viewfinder" htmlFor="choose-photo">{image ? <img src={image} alt="所选照片"/> : <ScanLine/>}</label>
      <div className="image-options">
        <label><Camera/>拍照<input type="file" accept="image/*" capture="environment" disabled={!!busy} onChange={e => {change(e.target.files?.[0]); e.target.value='';}}/></label>
        <label><ImagePlus/>从相册选择<input id="choose-photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={!!busy} onChange={e => {change(e.target.files?.[0]); e.target.value='';}}/></label>
      </div>
      <button className="solid" disabled={!!busy} onClick={() => onAdvisor(file?.file)}>
        {file ? '用这张图搜相似款' : '拍照搜款与多轮比价'}
      </button>
      {file && !item && <button className="scan-item" disabled={!!busy} onClick={() => run('识别中…', token => recognizePhoto(token,file), garment => {
        if (!garment) return setError('未识别出单品，请换图或搜索商品。');
        setItem(garment);
        setQuery(keywordFor(garment));
        setCode(garment.title);
      })}>{busy || '发送给 AI 识别'}</button>}
      {item && <div className="found"><h2>{item.title} · {item.color} · {categories[item.category]}</h2>
        <form onSubmit={e => {e.preventDefault(); search(query.trim());}}><input aria-label="相似款关键词" value={query} maxLength={50} onChange={e => setQuery(e.target.value)}/><button disabled={!query.trim()}>查看相似款价格</button></form></div>}
      {error && <p role="alert">{error}</p>}
      <form onSubmit={e => {e.preventDefault(); prices(item?.styleCode && code.trim() === item.title ? item.styleCode : code.trim());}}><input aria-label="搜索商品" maxLength={80} value={code} onChange={e => setCode(e.target.value)} placeholder="搜索品牌、品名或颜色"/><button disabled={!code.trim() || !!busy}>同款比价</button></form>
    </div> : <>
      <div className="transcript" ref={log} role="log">
        {!chat.length && <div className="intro"><Sparkles/><h2>今天想怎么穿？</h2>
          {['明天答辩，怎么穿得正式又自然？','下雨通勤，需要走很多路','酒红色夹克配什么裤子？'].map(q => <button key={q} disabled={!!busy} onClick={() => {setMessage(q);send(q);}}>{q}</button>)}
        </div>}
        {chat.map((line,i) => <div key={i} className={i%2 ? 'answer' : 'question'}>{line}</div>)}
        {!!chat.length && !busy && <button className="apply-look" onClick={() => conditions ? onLook(conditions) : run('提取条件…',token => parseConditions(token,brief(chat)),onLook)}>用我的衣橱生成搭配</button>}
        {busy && <p role="status">{busy}</p>}{error && <p role="alert">{error}</p>}
      </div>
      <form className="composer" onSubmit={e => {e.preventDefault();send(message);}}>
        <input aria-label="聊天消息" value={message} disabled={!!busy} maxLength={300} placeholder="说说场合、天气，或想搭的单品" onChange={e=>setMessage(e.target.value)}/>
        <button className="solid" disabled={!!busy || !message.trim()} aria-label="发送"><ArrowUp/></button>
      </form>
    </>}
  </main>;
}
