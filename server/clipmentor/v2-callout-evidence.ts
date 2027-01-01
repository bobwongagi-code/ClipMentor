import {malayDigits, malayWholeNumber} from '../../src/clipmentor/opening-spoken-metrics';

// ASR may put spaces inside a number word. Keep scale and fraction words in
// the same phrase so "dua puluh tiga" cannot certify "3 warna".
const asrWord = (word: string) => [...word].join('\\s*');
const sale = `(?:${asrWord('terjual')}|sold)`;
const commercialLabel = new RegExp(String.raw`[%$€£¥]|\b(?:rm|myr)(?:\b|(?=\d))|\b(?:juta|ribu|${sale}|tontonan|diskaun|jualan|rebat|views?|sales|gmv|ringgit|percent|peratus|discount)\b|(?<!cut[- ])\boff\b|\d\s*(?:[km]|juta|ribu)\b`, 'iu');
const saleBefore = new RegExp(`(?:\\b${sale}(?:\\s+${asrWord('sebanyak')})?|销量|已售)\\s*$`, 'u');
const saleAfter = new RegExp(`^\\s*(?:(?:${['sudah','telah','dah'].map(asrWord).join('|')})\\s+)?${sale}\\b`, 'u');
const numberWords = [...malayDigits,'sepuluh','sebelas','belas','puluh','seratus','ratus','seribu','ribu',
  'juta','bilion','trilion','perpuluhan','titik','setengah'].map(asrWord).join('|');
const numeralWord = `(?:${numberWords})\\b`;
const priceNumber = new RegExp(`\\b${numeralWord}`, 'iu');
const priceModifier = /\b(?:murah|promosi|promo|turun|jimat|percuma|best|runtuh|gila|rendah|tinggi|mahal|sale|offer|free|deal|cashback|bonus|istimewa|berbaloi|terbaik|terendah|termurah|usd|sgd|eur|idr|gbp|yuan|dolar)\b/iu;

const priceAmount = new RegExp(String.raw`\bharga\b[\s:,-]+(?:(?:hanya|cuma|sekitar|dari|bawah|atas)\s+)?${numeralWord}|\b${numeralWord}\s+(?:ringgit|sen)\b`, 'iu');
function invalidPriceLabel(label: string) {
  const prices = label.match(/\bharga\b/gu);
  if (!prices) return false;
  return prices.length > 1 || !/\p{L}/u.test(label.replace(/\bharga\b/u, ''))
    || /[\p{N}\p{Sc}]/u.test(label) || priceModifier.test(label) || priceAmount.test(label);
}

function invalidV2PriceLabel(label: string) {
  if (!label.includes('harga')) return false;
  const rest = label.replace(/\b(?:dengar|semak|tanya|tengok|baca|tunjuk|cek)\s+harga\b/gu, '');
  return rest.includes('harga') || /[\p{N}\p{Sc}]/u.test(label) || priceNumber.test(label) || priceModifier.test(label);
}
const phrase = `${numeralWord}(?:\\s+${numeralWord})*`;
const numberOnly = new RegExp(`^${phrase}$`, 'u');
const code = `(kod|code|shade|model)\\s+([a-z]*\\d+[a-z\\d]*(?:[.-][a-z\\d]+)*|${phrase})`;
const count = `(?<!\\d[.,])(\\d+|${phrase})\\s+(warna|lapisan|unit|helai|keping|batang|botol|pek)`;
const objectiveIdentifier = new RegExp(`\\b(?:${code}|${count})\\b`, 'gu');

function identifierText(value: string) {
  return value.normalize('NFKC').toLowerCase()
    .replace(/(?:色号|编号)\s*[:：]?\s*/gu, ' kod ')
    .replace(/型号\s*[:：]?\s*/gu, ' model ')
    .replace(/(\d+)\s*(?:种颜色|色可选)/gu, '$1 warna')
    .replace(/(\d+)\s*层/gu, '$1 lapisan');
}

function identifiers(text: string): string[] {
  const keys: string[] = [];
  for (const match of text.matchAll(objectiveIdentifier)) {
    const [literal, prefix, id, amount, unit] = match;
    if (unit) {
      const before = text.slice(0, match.index);
      const after = text.slice(match.index + literal.length);
      if (saleBefore.test(before) || saleAfter.test(after)) continue;
    }
    const value = id ?? amount;
    const words = Array.from(value.matchAll(new RegExp(numeralWord, 'gu')), ([word]) => word.replace(/\s/gu, ''));
    if (unit) {
      const quantity = /^\d+$/u.test(value) ? malayWholeNumber(BigInt(value)) : words.join(' ');
      keys.push(quantity + ' ' + unit);
      continue;
    }
    const digits = words.map(word => malayDigits.findIndex(name => name === word));
    let key = id;
    if (words.length && !/\d/u.test(id)) key = digits.every(n => n >= 0) ? digits.join('') : words.join(' ');
    // A leading zero is significant in an identifier, unlike a unit count.
    const number = /^[1-9]\d*$/u.test(key) ? malayWholeNumber(BigInt(key)) : key;
    keys.push((prefix === 'model' ? 'model ' : 'kod ') + number);
  }
  return keys;
}

type CalloutEvidence = {kind: 'supported' | 'review_frame'} | {kind: 'invalid'; message: string};

export function checkCalloutEvidence(normalized: string, quotes: string[], visibleAction: string,
  state?:{window:readonly [number,number];frames:readonly {seconds:number;observation:string}[]},
  mode: 'v2' | 'v3' = 'v3'): CalloutEvidence {
  const label = identifierText(normalized);
  if (commercialLabel.test(normalized) || (mode === 'v2' ? invalidV2PriceLabel(label) : invalidPriceLabel(label)) || numberOnly.test(label.trim())
    || /\p{N}/u.test(label.replace(objectiveIdentifier, ''))) {
    return {kind: 'invalid', message: '画面短标签不可含业绩、价格、折扣或无对象的数字'};
  }
  let needsFrame = false;
  for (const id of identifiers(label)) {
    if (quotes.some(text => identifiers(identifierText(text)).includes(id))) continue;
    const bound=state?.frames.some(f=>f.seconds>=state.window[0]&&f.seconds<state.window[1]
      &&identifiers(identifierText(f.observation)).includes(id));
    if (state ? !bound : !identifiers(identifierText(visibleAction)).includes(id)) {
      return {kind: 'invalid', message: '短标签的客观标识须能对应本组原话或绑定帧：' + id};
    }
    needsFrame = true;
  }
  return {kind: needsFrame ? 'review_frame' : 'supported'};
}
