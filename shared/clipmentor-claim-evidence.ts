export const claimEvidenceKinds = ['existence', 'reference', 'identity', 'timing'] as const;

/** Shared by the blueprint and rendered-video reviewers. Each entry supplies its own evidence. */
export const claimEvidenceInstruction = [
  '先从现行口播原句确定要核的主张；同一句可有多种主张，分别判断，再看相应的证据。',
  'existence 核所指画面能否辨认对象；遮挡时只判可见范围。',
  'reference 核回指时刻和此前实际播出的原镜头；当句讲的当前动作须有当前画面支持。',
  'identity 区分转述原作者的个人说法与本片断言是同一实物。前者核引语归属；后者需要能辨认同一实物的独立证据。两端外观相似不足以确认。',
  'timing 从该句实际起声前开始，连看起声时和随后发生了什么。画面入点、字幕起点和后来出现的清楚画面都不能代替起声位置。缺配音或无法定位，声画时点待核。',
].join('\n');

/** Used in both new blueprint and finished-film reviews. Historical request formats stay replayable. */
export const claimEvidenceLimits =
  '先后要说清是哪支片的顺序：原作者何时亮商品，与拆解片何时亮成绩卡分别核对。'
  +'判词也受证据范围约束：分清作者声称、个人体感、画面演示与实测。手触可表达感受；断言测得温度须有相应测量。'
  +'若结论取决于句中才听懂的指向，核那处原话对应的声画；只有句首定位时，句中同步留待核。'
  +'区分剪辑重播与口播明确回指。原句确实回指时需核前镜与当句；仅有分屏或重播，只能说明剪辑上的承接。'
  +'证据未看全时补看原片前后；已看到矛盾时指出该改哪句或哪一窗。';
