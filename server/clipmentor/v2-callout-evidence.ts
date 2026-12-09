const commercialLabel = /[%$€£¥]|\b(?:rm|myr)(?:\b|(?=\d))|\b(?:juta|ribu|terjual|tontonan|harga|diskaun|jualan|rebat|views?|sold|sales|gmv|ringgit|percent|peratus|discount)\b|(?<!cut[- ])\boff\b|\d\s*(?:[km]|juta|ribu)\b/iu;
const objectiveIdentifier = /\b(?:(?:kod|code|model|shade)\s+[a-z]*\d+[a-z\d]*(?:[.-][a-z\d]+)*|(?<!\d[.,])\d+\s+(?:warna|lapisan|unit|helai|keping|batang|botol|pek))\b/giu;

const digitNames = ['kosong','satu','dua','tiga','empat','lima','enam','tujuh','lapan','sembilan'];
// The ASR word stream can split a Malay syllable. Match whole numeral phrases,
// including scale words, so the tail of "dua puluh tiga" cannot certify a count of 3.
const numberWords = [...digitNames,'sepuluh','sebelas','belas','puluh','seratus','ratus','seribu','ribu',
  'juta','perpuluhan','titik','setengah'].map(word => [...word].join('\\s*')).join('|');
const numeralWord = `(?:${numberWords})\\b`;
const spokenNumber = new RegExp(`\\b${numeralWord}(?:\\s+${numeralWord})*`, 'gu');

function canonicalIdentifiers(value: string) {
  return value.normalize('NFKC').toLowerCase()
    .replace(/(?:色号|编号)\s*[:：]?\s*|\b(?:code|shade)\s+/gu, ' kod ')
    .replace(/型号\s*[:：]?\s*/gu, ' model ')
    .replace(/(\d+)\s*(?:种颜色|色可选)/gu, '$1 warna')
    .replace(/(\d+)\s*层/gu, '$1 lapisan')
    .replace(/\s+/gu, ' ').trim()
    .replace(spokenNumber, (phrase: string, offset: number, text: string) => {
      const words = phrase.match(new RegExp(numeralWord, 'gu'))!;
      const digits = words.map(word => digitNames.indexOf(word.replace(/\s/gu, '')));
      if (digits.includes(-1)) return phrase;
      if (digits.length > 1 && !/\b(?:kod|model) $/u.test(text.slice(0, offset))) return phrase;
      return digits.join('');
    });
}

function identifiers(text: string): string[] {
  return canonicalIdentifiers(text).match(objectiveIdentifier) ?? [];
}

type CalloutEvidence = {kind: 'supported' | 'review_frame'} | {kind: 'invalid'; message: string};

export function checkCalloutEvidence(normalized: string, quotes: string[], visibleAction: string): CalloutEvidence {
  if (commercialLabel.test(normalized) || /\p{N}/u.test(normalized.replace(objectiveIdentifier, ''))) {
    return {kind: 'invalid', message: '画面短标签不可含业绩、价格、折扣或无对象的数字'};
  }
  let needsFrame = false;
  for (const id of identifiers(normalized)) {
    if (quotes.some(text => identifiers(text).includes(id))) continue;
    if (!identifiers(visibleAction).includes(id)) {
      return {kind: 'invalid', message: '短标签的客观标识须能对应本组原话或绑定帧：' + id};
    }
    needsFrame = true;
  }
  return {kind: needsFrame ? 'review_frame' : 'supported'};
}
