// Migrated from shopping-filter-heuristics and shopping-language-analyzer.
// Both runtimes derive this patch server-side. A client cannot supply filters or hits.
export function extractPriceMax(message: string) {
  if (
    /([0-9]{2,5}|[零〇一二两三四五六七八九十百千万]{1,8})\s*(?:元|块|rmb|RMB|¥)?\s*(?:以上|起|起步)/iu.test(
      message,
    )
  ) {
    return null;
  }

  const explicitCurrency = matchPrice(
    message,
    /(?:预算|价格|价位|不高于|不超过|别超过|不要超过|低于|小于|少于|控制在|最多|最高|封顶|以内|以下|内|under|below|less\s+than|up\s+to|max(?:imum)?|budget)?\s*([0-9]{2,5}|[零〇一二两三四五六七八九十百千万]{1,8})\s*(?:元|块|rmb|RMB|¥)/iu,
  );
  if (explicitCurrency) return explicitCurrency;

  const explicitBudget = matchPrice(
    message,
    /(?:预算|价格|价位|不高于|不超过|别超过|不要超过|低于|小于|少于|控制在|最多|最高|封顶|under|below|less\s+than|up\s+to|max(?:imum)?|budget)\D{0,8}([0-9]{2,5}|[零〇一二两三四五六七八九十百千万]{1,8})/iu,
  );
  if (explicitBudget) return explicitBudget;

  const rangeLimit = matchPrice(
    message,
    /([0-9]{2,5}|[零〇一二两三四五六七八九十百千万]{1,8})\s*(?:以内|以下|内|之内|封顶)/u,
  );
  if (rangeLimit) return rangeLimit;

  return null;
}

export function extractPriceMin(message: string) {
  message = message.replace(/不超过|别超过|不要超过|不高于/gu, "");
  const explicitFloor = matchPrice(
    message,
    /(?:不低于|高于|大于|超过|至少|最低|以上|above|over|more\s+than|at\s+least)\D{0,8}([0-9]{2,5}|[零〇一二两三四五六七八九十百千万]{1,8})/iu,
  );
  if (explicitFloor) return explicitFloor;

  const rangeFloor = matchPrice(
    message,
    /([0-9]{2,5}|[零〇一二两三四五六七八九十百千万]{1,8})\s*(?:以上|起|起步)/u,
  );
  if (rangeFloor) return rangeFloor;

  return null;
}

export function extractSortRule(message: string) {
  if (/匹配|匹配度|相似|相似度|最像|相关度|relevance|similarity/i.test(message)) {
    return "relevance_desc";
  }
  if (/从高到低|高到低|最贵|贵的优先|高价优先|price\s*desc/i.test(message)) {
    return "price_desc";
  }
  if (/便宜|低价|最便宜|最低价|价格优先|从低到高|低到高|省钱|cheapest|cheap|price\s*asc/i.test(message)) {
    return "price_asc";
  }
  if (/好评|评分|评价|口碑|review|rating/i.test(message)) {
    return "rating_desc";
  }
  if (/送达|到货|最快|快递快|发货快|delivery|arrive|fastest/i.test(message)) {
    return "delivery_asc";
  }
  return null;
}

const brands: Array<[string, RegExp]> = [
    ["Nike", /nike|耐克|奈克/i],
    ["Adidas", /adidas|阿迪|阿迪达斯/i],
    ["Puma", /puma|彪马/i],
    ["Anta", /anta|安踏/i],
    ["Li-Ning", /li[-\s]?ning|lining|李宁/i],
    ["New Balance", /new\s*balance|\bnb\b|新百伦|纽巴伦/i],
    ["ASICS", /asics|亚瑟士/i],
    ["Converse", /converse|匡威/i],
    ["Vans", /vans|万斯/i],
    ["HOKA", /hoka|霍卡/i],
    ["Salomon", /salomon|萨洛蒙/i],
    ["On", /\bon\b|昂跑/i],
  ];
function extractBrand(message: string) {
  return (
    brands.find(
      ([, pattern]) => pattern.test(message) && !isExclusionNear(message, pattern),
    )?.[0] ?? null
  );
}

const colors: Array<[string, RegExp]> = [
    ["black_white", /黑白|熊猫|black\s*white|white\s*black/i],
    ["white", /白色|白的|白鞋|小白鞋|米白|奶白|象牙白|乳白|off\s*white|ivory|white/i],
    ["black", /黑色|黑的|黑鞋|black/i],
    ["gray", /灰色|灰的|银色|银灰|grey|gray|silver/i],
    ["blue", /蓝色|蓝的|藏青|宝蓝|天蓝|blue|navy/i],
    ["red", /红色|红的|酒红|枣红|red/i],
    ["green", /绿色|绿的|军绿|墨绿|green/i],
    ["yellow", /黄色|黄的|金色|金黄|yellow|gold/i],
    ["brown", /棕色|棕的|褐色|咖色|卡其|brown|khaki|tan/i],
    ["beige", /米色|杏色|奶油色|beige|cream/i],
    ["pink", /粉色|粉的|玫粉|pink/i],
    ["purple", /紫色|紫的|purple|violet/i],
    ["orange", /橙色|橘色|orange/i],
    ["multi", /彩色|多色|拼色|撞色|multicolou?r|multi[-_\s]?color/i],
  ];
function extractColor(message: string) {
  for (const [color, pattern] of colors) {
    if (pattern.test(message) && !isExclusionNear(message, pattern)) return color;
  }
  return null;
}

export function extractShoeSize(message: string) {
  const numeric = /(?:^|[^0-9])([2-5][0-9](?:\.5)?)\s*码/u.exec(message)?.[1] ??
    /(?:鞋码|码数|穿|穿着|平时穿|尺码|欧码|size|wear)\s*(?:欧码|EU|is|:|是)?\s*(\d{2}(?:\.5)?)/i.exec(
      message,
    )?.[1] ?? null;
  if (numeric) return numeric;

  const chinese =
    /(?:鞋码|码数|穿|穿着|平时穿|尺码|欧码)\s*(?:是)?\s*([一二三四五六七八九十]{2,4})(?:码)?/u.exec(
      message,
    )?.[1] ?? null;
  const parsed = chinese ? parseChineseInteger(chinese) : null;
  return parsed && parsed >= 20 && parsed <= 60 ? String(parsed) : null;
}

function matchPrice(message: string, pattern: RegExp) {
  const value = pattern.exec(message)?.[1] ?? null;
  if (!value) return null;
  const parsed = parsePriceNumber(value);
  return parsed && parsed >= 10 ? String(parsed) : null;
}

function parsePriceNumber(value: string) {
  if (/^\d+$/.test(value)) return Number(value);
  return parseChineseInteger(value);
}

function parseChineseInteger(value: string) {
  const normalized = value.replace(/两/g, "二").replace(/〇/g, "零");
  const digitMap: Record<string, number> = {
    零: 0,
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  };
  if ([...normalized].every((char) => char in digitMap)) {
    return Number([...normalized].map((char) => digitMap[char]).join(""));
  }

  let total = 0;
  let current = 0;
  let lastUnit = 1;
  for (const char of normalized) {
    if (char in digitMap) {
      current = digitMap[char]!;
      continue;
    }
    const unit = char === "十" ? 10 : char === "百" ? 100 : char === "千" ? 1000 : char === "万" ? 10000 : 0;
    if (!unit) return null;
    total += (current || 1) * unit;
    current = 0;
    lastUnit = unit;
  }
  if (current > 0) {
    total += lastUnit >= 100 ? current * (lastUnit / 10) : current;
  }
  return total > 0 ? total : null;
}

function isExclusionNear(message: string, valuePattern: RegExp) {
  const valueMatch = valuePattern.exec(message);
  if (valueMatch?.index === undefined) {
    return /不要|不看|别要|别看|排除|去掉|剔除|exclude|remove|without/i.test(
      message,
    );
  }
  const start = Math.max(0, valueMatch.index - 5);
  const end = valueMatch.index;
  return /不要|不看|别要|别看|排除|去掉|剔除|exclude|remove|without/i.test(
    message.slice(start, end).split(/[，,。\s]/u).pop() ?? "",
  );
}

const platforms: Array<[string, RegExp]> = [
  ["taobao", /淘宝|taobao/i], ["tmall", /天猫|tmall/i],
  ["vipshop", /唯品会|vipshop/i], ["xianyu", /闲鱼|xianyu/i],
  ["suning", /苏宁|suning/i],
];

// The legacy ordinal resolver referenced the candidate summary. References
// here are validated against the ordered, owner-scoped snapshot in PostgreSQL.
function resolveRanks(text: string) {
  if (/前两个|前两款|前两双|前二/u.test(text)) return [1, 2];
  const ranks = [...text.matchAll(/第\s*(\d{1,3}|[一二两三四五六七八九十]{1,3})/gu)]
    .map((m) => parsePriceNumber(m[1]!));
  return [...new Set(ranks)];
}

export function advisorPatch(text: string) {
  text = text.normalize("NFKC").trim();
  const ranks = resolveRanks(text);
  const remove = /去掉|排除|不要第|不看第|换一批|这批都不要/u.test(text);
  const changeBatch = /换一批|全部换掉|这批都不要/u.test(text);
  const patch: Record<string, number | string | boolean | null> = {};
  const sort = extractSortRule(text);
  const brand = extractBrand(text);
  const color = extractColor(text);
  const size = extractShoeSize(text) ?? /\b(XXL|XL|XS|S|M|L)码?/iu.exec(text)?.[1]?.toUpperCase();
  const platform = platforms.find(([, pattern]) => pattern.test(text))?.[0];
  const range = /(\d{1,5})\s*(?:元)?\s*(?:-|~|到|至)\s*(\d{1,5})(?!\d|码)/u.exec(text);
  const max = range?.[2] ?? extractPriceMax(text);
  const min = range?.[1] ?? extractPriceMin(text);
  if (min) patch.minMinor = Number(min) * 100;
  if (max) patch.maxMinor = Number(max) * 100;
  if (brand) patch.brand = brand;
  if (color) patch.color = color;
  if (size) patch.size = size;
  if (platform) patch.platform = platform;
  if (sort && ["price_asc", "price_desc", "relevance_desc"].includes(sort)) patch.sort = sort;
  if (/不用券|不算券|不使用优惠券|不要券/u.test(text)) patch.coupons = false;
  else if (/用券|算券|优惠券|券后/u.test(text)) patch.coupons = true;
  if (/不限预算|取消预算|预算不限|价格不限|取消价格/u.test(text)) patch.maxMinor = patch.minMinor = null;
  if (/不限颜色|颜色不限|取消颜色/u.test(text)) patch.color = null;
  if (/不限品牌|品牌不限|取消品牌/u.test(text)) patch.brand = null;
  if (/尺码不限|不限尺码|取消尺码/u.test(text)) patch.size = null;
  if (/不限平台|平台不限|所有平台/u.test(text)) patch.platform = null;

  const keyword = /篮球鞋|跑步鞋|运动鞋|休闲鞋|板鞋|凉鞋|拖鞋|皮鞋|男鞋|女鞋|短袖|衬衫|夹克|连衣裙|牛仔裤|卫衣|外套|鞋|裙|裤|包|[a-z]{1,6}\d{3,10}/iu.exec(text);
  const reset = /清空条件|重置筛选|重新筛选/u.test(text);
  const clear = /取消选择|清空选择/u.test(text);
  const compare = /比价|比较|对比|哪[件双款个]便宜|最便宜/u.test(text);
  if (keyword) patch.keyword = keyword[0];
  else if (!Object.keys(patch).length && !ranks.length && !changeBatch && !reset && !clear &&
    !compare && !/相似|以图搜|看图|同款|这款|这件|这双|这个|推荐/u.test(text)) {
    patch.keyword = text.replace(/^(?:帮我|请|找找|找|搜一下|搜|看看|想买|我要)+/u, "").trim();
  }
  return {
    patch, ranks, remove, changeBatch, reset, clear,
    // Only fixed, trusted aliases enter SQL regular expressions.
    brandPattern: brands.find(([key]) => key === brand)?.[1].source.replaceAll("\\b", "\\y"),
    colorPattern: colors.find(([key]) => key === color)?.[1].source,
  };
}
