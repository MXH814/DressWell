// Each group is an OR of alternative names. All groups must match the same product.
const aliases = [
  ['adidas', '阿迪达斯', '阿迪'], ['nike', '耐克'], ['new balance', 'newbalance', '新百伦'],
  ['puma', '彪马'], ['anta', '安踏'], ['li-ning', '李宁'], ['uniqlo', '优衣库'],
  ['asics', '亚瑟士'], ['skechers', '斯凯奇'], ['converse', '匡威'],
  ['跑步鞋', '跑鞋'], ['乐福鞋', '乐福'], ['牛仔裤', '牛仔长裤'], ['夹克', '茄克'],
];

export function searchTerms(query: string): string[][] {
  const normalized = query.normalize('NFKC').toLowerCase().trim();
  const words = normalized.replace(/new\s+balance/g, 'newbalance')
    .replace(/(阿迪达斯|阿迪|耐克|新百伦|彪马|安踏|李宁|优衣库|亚瑟士|斯凯奇|匡威|黑色|灰色|白色|蓝色|红色|女款|男款)/g, ' $1 ')
    .replace(/([a-z0-9])([\u4e00-\u9fff])/g, '$1 $2')
    .split(/[\s,，、]+/).filter(Boolean);
  return [...new Set(words)].map(word => {
    if (word === 'newbalance') return ['newbalance','new balance','新百伦'];
    if (word === '女款' || word === '男款') return [word.charAt(0)];
    return aliases.find(group => group.includes(word)) ?? [word];
  });
}

export function matchesSearch(query: string, text: string) {
  const terms = searchTerms(query);
  const haystack = text.normalize('NFKC').toLowerCase();
  return terms.length > 0 && terms.every(group => group.some(term => haystack.includes(term)));
}
