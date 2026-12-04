export const claimEvidenceKinds = ['existence', 'reference', 'identity', 'timing'] as const;

/** Shared by the blueprint and rendered-video reviewers. Each entry supplies its own evidence. */
export const claimEvidenceInstruction = [
  '先从现行口播原句确定要核的主张；同一句可有多种主张，分别判断，再看相应的证据。',
  'existence 核所指画面能否辨认对象；遮挡时只判可见范围。',
  'reference 核回指时刻和此前实际播出的原镜头；当句讲的当前动作须有当前画面支持。',
  'identity 区分转述原作者的个人说法与本片断言是同一实物。前者核引语归属；后者需要能辨认同一实物的独立证据。两端外观相似不足以确认。',
  'timing 从该句实际起声前开始，连看起声时和随后发生了什么。画面入点、字幕起点和后来出现的清楚画面都不能代替起声位置。缺配音或无法定位，声画时点待核。',
].join('\n');
