import {firstCopySpokenSentences} from './production-creator-quality';

type Action = {kind:'retake'|'additional'; subject:string};
const record = '(?:rakam(?:kan)?|merakam(?:kan)?|shoot)';
const retake = new RegExp(`\\b${record}\\s+(?:semula|sekali lagi|balik)\\b|重录|重拍|重新(?:拍摄|录制)`, 'iu');
const additional = new RegExp(`\\b(?:tambah(?:kan)?\\s+(?:satu\\s+)?(?:merakam|rakam)|${record}\\s+(?:(?:satu|sebuah)\\s+)?(?:lagi|(?:syot|shot|klip|rakaman)\\s+tambahan))\\b|另拍|补拍|单独(?:拍摄|拍)`, 'iu');
const fullFace = /(?:\b(?:muka|wajah)\s+(?:penuh|sepenuhnya)|\b(?:seluruh|keseluruhan)\s+(?:muka|wajah)|全脸|整张脸)/iu;
const separateShot = /\b(?:tunjuk(?:kan)?|papar(?:kan)?|rakam(?:kan)?|merakam(?:kan)?)\b[^,;.!?]{0,95}\b(?:berasingan|tersendiri)\b|单独(?:拍摄|拍|给|展示)/iu;
const negated = /(?:\b(?:jangan|usah|tak(?:\s+(?:perlu|payah))?|tidak(?:\s+(?:perlu|usah))?|tanpa(?:\s+perlu)?)\s*(?:lagi\s*)?$|(?:无需|无须|不用|不必|没有|并未|不要|禁止)\s*$)/iu;

function actionInClause(clause:string):Action|undefined {
  const separate = fullFace.test(clause) ? separateShot.exec(clause) : null;
  const again = retake.exec(clause);
  const match = again ?? additional.exec(clause) ?? separate;
  if (!match) return;
  const before=clause.slice(0,match.index);
  if (/\b(?:syot|rakaman|klip)\s+(?:sedia ada|asal)\b/iu.test(before) && /\byang\b/iu.test(before)) return;
  if (negated.test(before) || /\b(?:pilih|simpan|kekalkan)\b[^,;.!?]*\byang\s*$/iu.test(before)) return;
  const object = clause.slice(match.index).split(/\b(?:supaya|agar|untuk|kerana|sebab|sambil)\b|以便|让观众/iu)[0];
  const subject = fullFace.test(object) ? '全脸' : object.slice(match[0].length).trim()
    .replace(/^(?:(?:satu|sebuah|syot|shot|klip|rakaman)\s+)+/iu,'').replace(/^一[个段次]/u,'').toLowerCase();
  return {kind:again?'retake':'additional',subject};
}

function clauses(text:string) {
  return text.split(/[,;.!?，。；！？]|\b(?:tetapi|sebaliknya|kemudian|lepas itu)\b|\bdan\s+(?=(?:rakam|tambah|ambil|tunjuk|pilih|simpan))|但(?:是)?|然后/iu);
}

// Match explicit new takes only. A reference to an existing shot or a visible face is not an observation of filming it.
export function unsupportedFilmingInstruction(narration:string, observed:()=>string[]):string|undefined {
  let observations:string[]|undefined;
  for (const sentence of firstCopySpokenSentences(narration)) {
    for (const clause of clauses(sentence)) {
      const requested=actionInClause(clause);
      if (!requested) continue;
      observations??=observed();
      const supported=observations.some(text=>clauses(text).some(fact=>{
        // Only an affirmative account of the source action can license that action.
        if (/\b(?:jangan|tidak|tak|bukan|mungkin|perlu|patut|boleh|cadang|jika)\b|没|未|不|建议|应当|可(?:以|能)|拆解|总览卡|假如/u.test(fact.toLowerCase())) return false;
        // Showing a face does not establish that the maker filmed another take.
        if (!/另拍|补拍|重拍|重录|重新(?:拍摄|录制)|单独(?:拍|录)|\b(?:dia|kreator|pencipta|jurukamera|pembuat video)\s+(?:merakam|mengambil|rakam)|\bdirakam\b/iu.test(fact)) return false;
        const actual=actionInClause(fact.replace(/\bdirakam\b/giu,'rakam'));
        return actual?.kind===requested.kind && (!requested.subject || actual.subject===requested.subject);
      }));
      if (!supported) return sentence;
    }
  }
}
