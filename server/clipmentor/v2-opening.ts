import type {V2Metrics} from './v2-source-dossier';
import {v2ClaimErrors} from './v2-copy-claims';

export function v2OpeningQuestion(product: {name: string; category: string}, metrics?: V2Metrics | null) {
  const subjects = [product.name, product.category].map(value => value.trim()).filter(value =>
    value && !/当前商品|待核|内部名称|[\r\n。！？!?；;]/u.test(value)
      && !v2ClaimErrors({ms:value, zh:value}).length);
  const msSubject = subjects.find(subject => !/\p{Script=Han}/u.test(subject)) ?? 'produk sejenis';
  const zhSubject = subjects[0] ?? '这类商品';
  const msLead = `Sama-sama rakam video ${msSubject}, kenapa video ni`;
  const zhLead = `同样都是拍${zhSubject}，为什么这支视频`;

  if (metrics) {
    return {
      ms: `${msLead} boleh capai ${metrics.views.trim()} tontonan dan jualan ${metrics.revenue.trim()}?`,
      zh: `${zhLead}能拿到 ${metrics.views.trim()} 次播放、做出 ${metrics.revenue.trim()} 的营收？`,
    };
  }
  return {
    ms: `${msLead} lebih buat orang berhenti skrol dan rasa nak beli?`,
    zh: `${zhLead}更能让人停下来看，还愿意下单？`,
  };
}
