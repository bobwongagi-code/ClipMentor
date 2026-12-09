import {selectOpeningPerformance} from '../../shared/clipmentor-opening-metrics';
import type {V2Metrics} from './v2-source-dossier';
import {v2ClaimErrors} from './v2-copy-claims';

export function v2OpeningQuestion(product: {name: string; category: string}, metrics?: V2Metrics | null) {
  const category = product.category.trim();
  const usable = category && category.length <= 28 && category.split(/\s+/u).length <= 5
    && !/当前商品|待核|内部名称|[\r\n。！？!?；;\d]/u.test(category)
    && !v2ClaimErrors({ms:category, zh:category}).length;
  const msSubject = usable && !/\p{Script=Han}/u.test(category) ? category : 'produk sejenis';
  const zhSubject = usable ? category : '同类商品';
  const msLead = `Sama-sama rakam video ${msSubject}, kenapa video ni`;
  const zhLead = `同样都是拍${zhSubject}，为什么这支视频`;
  const selected = selectOpeningPerformance(metrics);
  if (selected.length) {
    const elapsed = metrics?.elapsed;
    const timeMs = elapsed ? ` dalam masa ${elapsed.relation === 'less_than' ? 'kurang daripada ' : ''}${elapsed.days} hari` : '';
    const timeZh = elapsed ? `能在${elapsed.relation === 'less_than' ? '不到' : ''}${elapsed.days}天内` : '能';
    return {
      ms: `${msLead} boleh capai ${selected.map(item => item.ms).join(' dan ')}${timeMs}?`,
      zh: `${zhLead}${timeZh}${selected.map(item => item.zh).join('，')}？`,
    };
  }
  return {
    ms: `${msLead} lebih buat orang berhenti skrol dan rasa nak beli?`,
    zh: `${zhLead}更能让人停下来看，还愿意下单？`,
  };
}
