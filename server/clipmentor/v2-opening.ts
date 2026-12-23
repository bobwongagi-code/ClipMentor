import {selectOpeningPerformance} from '../../shared/clipmentor-opening-metrics';
import type {V2Metrics} from './v2-source-dossier';
import {v2ClaimErrors} from './v2-copy-claims';

type Bilingual = {ms: string; zh: string};

const invalidSubject = /当前商品|待核|内部名称|[\r\n。！？!?；;\d]/u;
function usableSubject(subject: string) {
  const value = subject.trim();
  return !!value && value.length <= 28 && value.split(/\s+/u).length <= 5
    && !invalidSubject.test(value)
    && !v2ClaimErrors({ms: value, zh: value}).length;
}

export function matchesBoundOpening(hook: Bilingual, bound: Bilingual) {
  return hook.zh === bound.zh && hook.ms.toLowerCase() === bound.ms.toLowerCase();
}

function modelOpeningLead(hook: Bilingual, msTail: string, zhTail: string, hasMetrics: boolean) {
  const ms = hook.ms.trim();
  const zh = hook.zh.trim();
  if (v2ClaimErrors({ms, zh}).length) return;
  const msMatch = /^(Sama-sama rakam (?:video )?([^,，?\r\n]{1,28}))[,，]\s*(kenapa video (?:ni|ini))\s+.+\?$/iu.exec(ms);
  const zhMatch = /^(同样[^，,？?\r\n]{1,28})[，,]为什么(这[支条个]视频)?.+[？?]$/u.exec(zh);
  if (!msMatch || !zhMatch) return;
  const [, msPrefix, msSubject, msQuestion] = msMatch;
  const [, zhPrefix, zhVideo] = zhMatch;
  if (!usableSubject(msSubject) || /\p{Script=Han}/u.test(msSubject) || !usableSubject(zhPrefix)) return;
  const msLead = `${msPrefix}, ${msQuestion}`;
  const zhLead = `${zhPrefix}，为什么${zhVideo ?? '这支视频'}`;
  const noDigits = !/\d/u.test(ms + zh);
  if (!hasMetrics) return noDigits ? {ms, zh} : undefined;
  const bound = {ms: `${msLead}${msTail}`, zh: `${zhLead}${zhTail}`};
  return noDigits || matchesBoundOpening({ms, zh}, bound) ? bound : undefined;
}

export function v2OpeningQuestion(product: {name: string; category: string}, metrics?: V2Metrics | null, hook?: Bilingual | null) {
  const category = product.category.trim();
  const usable = usableSubject(category);
  const msSubject = usable && !/\p{Script=Han}/u.test(category) ? category : 'produk sejenis';
  const zhSubject = usable ? category : '同类商品';
  const msLead = `Sama-sama rakam video ${msSubject}, kenapa video ni`;
  const zhLead = `同样都是拍${zhSubject}，为什么这支视频`;
  const selected = selectOpeningPerformance(metrics);
  const elapsed = metrics?.elapsed;
  const timeMs = elapsed ? ` dalam masa ${elapsed.relation === 'less_than' ? 'kurang daripada ' : ''}${elapsed.days} hari` : '';
  const timeZh = elapsed ? `能在${elapsed.relation === 'less_than' ? '不到' : ''}${elapsed.days}天内` : '能';
  const msTail = selected.length
    ? ` boleh capai ${selected.map(item => item.ms).join(' dan ')}${timeMs}?`
    : ' lebih buat orang berhenti skrol dan rasa nak beli?';
  const zhTail = selected.length
    ? `${timeZh}${selected.map(item => item.zh).join('，')}？`
    : '更能让人停下来看，还愿意下单？';
  if (hook) {
    const preserved = modelOpeningLead(hook, msTail, zhTail, selected.length > 0);
    if (preserved) return preserved;
  }
  return {ms: `${msLead}${msTail}`, zh: `${zhLead}${zhTail}`};
}
