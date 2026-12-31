export type Listing = {
  productId: string; title: string; platform: string; shop: string | null;
  priceMinor: number; url: string; image: string | null; capturedAt: string | null;
  similarity: number | null; variants: { variantId: string; color: string; size: string }[];
};
export type Snapshot = {
  sessionId: string; snapshotId: string; turn: number; visual: boolean;
  products: Listing[]; selected: Listing[];
  filters: {
    minMinor?: number; maxMinor?: number; brand?: string; color?: string;
    size?: string; coupons?: boolean; keyword?: string; sort?: string; platform?: string;
  };
};

const names: Record<string, string> = {
  taobao: '淘宝', tmall: '天猫', vipshop: '唯品会', xianyu: '闲鱼', suning: '苏宁',
  black_white: '黑白', black: '黑色', white: '白色', gray: '灰色', blue: '蓝色',
  red: '红色', green: '绿色', yellow: '黄色', brown: '棕色', beige: '米色',
  pink: '粉色', purple: '紫色', orange: '橙色', multi: '彩色',
  relevance_desc: '相似优先', price_asc: '价格从低到高', price_desc: '价格从高到低',
};
export function label(value?: string) { return value && (names[value] ?? value); }
export function money(minor: number) { return '¥' + (minor / 100).toFixed(2).replace(/\.00$/, ''); }

export function explain({ filters: f, visual, products, selected }: Snapshot) {
  const terms = [label(f.platform), f.brand, label(f.color), f.keyword, f.minMinor && money(f.minMinor) + '起',
    f.maxMinor && money(f.maxMinor) + '以内', label(f.sort)].filter(Boolean);
  const result = products.length
    ? (visual ? '按图找到 ' : '找到 ') + products.length + ' 件候选。'
    : '暂无匹配结果，可以减少条件或重新选图。';
  return [
    selected.length && '已选中' + selected.length + '件。', terms.length && '当前条件为' + terms.join('、') + '。',
    result, f.size && '想要的尺码为 ' + f.size + '，库存待核实。',
    f.coupons !== undefined && (f.coupons ? '核价时仅计可用券。' : '核价时不用券。'),
  ].filter(Boolean).join('');
}

export function category(title: string) {
  if (/鞋|靴/.test(title)) return 'shoes';
  if (/连衣裙/.test(title)) return 'dress';
  if (/夹克|外套|大衣|风衣|羽绒/.test(title)) return 'outerwear';
  if (/裤|裙/.test(title)) return 'bottom';
  if (/包|帽|围巾/.test(title)) return 'accessory';
  return 'top';
}

export function publicUrl(raw: string | null, image = false) {
  if (!raw) return;
  try {
    const url = new URL(raw);
    const domains = image ? ['alicdn.com', 'appsimg.com', 'suning.cn'] :
      ['suning.com', 'taobao.com', 'tmall.com', 'vip.com', 'vipglobal.hk', 'goofish.com'];
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !domains.some(d => url.hostname === d || url.hostname.endsWith('.' + d))) return;
    return url.href;
  } catch { return; }
}
