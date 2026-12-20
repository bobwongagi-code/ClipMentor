import {assertShape, examples, list, object, polishCopy, text, type Schema} from './v2-copy-polish';
import {selectValues} from './v2-value-selection';
import {adjudicateValues, decisionSchema, valueReasonGuide, protectsDraft, splitValueDecisions, valueQuestions,
  type ValueDecision, type ValueRecord} from './v2-value-decisions';
import {teachingMotionPlan} from './v2-teaching-motion';
import {estimateLongestCut, modelReplayCut, modelReplayStartCut, replayFrameStart, locateExchangePayoff, reviewReplayContext, windowBudget,
  valueGaps, unreadExchange, viewingWords} from './v2-viewing-evidence';
import {logViewing, logValueDecisions, observeCopyReview} from './v2-viewing-trace';
import {optionalViewingNotes, reviewObservations, viewingBoundary, hasEmptyResultClaim} from './v2-viewing-notes';
import {sentenceThrough, type ReviewedReplayEnd} from './v2-replay-end';
import {checkCalloutEvidence} from './v2-callout-evidence';
import type {V2ReviewIssue} from '../../src/clipmentor/production-gate';
import {requestV2Draft, requestV2Review, requestV2Structured, V2PayloadError, V2TransportError, V2JournalError, type V2RequestPolicy, type V2ModelRequest} from './v2-model-request';
import type {V2Metrics, V2SourceDossier} from './v2-source-dossier';
import type {V2Window} from './v2-source-sentences';
import {sameStoryboardFrameIds, type V2Storyboard, type V2StoryboardPlan, type V2StoryboardShot} from './v2-storyboard-plan';
import {applyStoryboardReview, InterruptedStoryboardReview, storyboardShotMaxLength, validStoryboardCopy, type StoryboardCheck} from './v2-storyboard-review';
import {v2OpeningQuestion} from './v2-opening';
import {v2ClaimErrors} from './v2-copy-claims';
import {teachingCopyKey} from '../../src/clipmentor/teaching-selection';
import {teachingCaptionLines} from '../../src/clipmentor/teaching-caption-cards';

const stages = ['hook', 'pain_or_hook', 'core_proof', 'reassurance', 'advanced_cta'] as const;
const visualTechniques = ['freeze_overlay', 'action_steps', 'closeup_focus', 'split_compare'] as const;
export type V2Stage = typeof stages[number];
const number = {type: 'NUMBER'} as const;
const bilingual = object({ms: text, zh: text});
const groupSchema = object({
  stage: {type: 'STRING', enum: stages}, replay_window: list(number, 2, 2),
  sentence_ids: list(text, 1, 5), quote_zh: text, frame_id: text, visible_action: text,
  design_why_zh: text, narration_ms: text, narration_zh: text, claim_boundary: text,
  callout_labels: list(text, 1, 2),
  visual_emphasis: object({technique: {type:'STRING', enum:visualTechniques}, detail:text}),
});
const blueprintSchema = object({
  opening: object({hook: bilingual}),
  groups: list(groupSchema, 2, 5),
  endings: object({existing_partner: bilingual, new_contact: bilingual}),
});
const teachingCheck = object({group:{type:'INTEGER'}, filming_decision:text, preserves_contrast:text, copy_check:text});
const reviewSchema = (groups:number) => object({
  teaching_checks:list(teachingCheck,groups,groups),
  verdict:{type:'STRING',enum:['retain','revise']}, note:text, blueprint:blueprintSchema,
});
export type V2Bilingual = {ms: string; zh: string};
export type V2Group = {
  stage: V2Stage; replay_window: V2Window; sentence_ids: string[]; quote_zh: string; frame_id: string;
  visible_action: string; design_why_zh: string; narration_ms: string; narration_zh: string; claim_boundary: string;
  callout_labels: string[];
  visual_emphasis: {technique: typeof visualTechniques[number]; detail: string};
};
export interface V2Blueprint {
  opening: {hook: V2Bilingual};
  groups: V2Group[];
  endings: {existing_partner: V2Bilingual; new_contact: V2Bilingual};
}
export interface V2Revision {
  feedback: string;
  current: V2Blueprint;
  /** Zero-based groups whose source, picture and copy must stay intact. */
  locked: number[];
  /** Preview revisions keep the group positions and the reviewed delivery sections. */
  preserveDelivery?: true;
  groupOpinionsOnly?: true;
  replayEnds?: ReviewedReplayEnd[];
}
export type V2VisualCheck = {id: string; picture_stage: string; answer: 'yes' | 'no' | 'unknown'; observation: string};
export type V2VisualReview = {
  stages: Array<{id: string; pictureStage: string; question: string}>;
  images: Buffer[];
  planDigest: string;
  accepts: (candidate: Pick<V2Generation, 'blueprint' | 'storyboard'>) => Promise<boolean>;
};
export interface V2Generation {
  viewingNotesDegraded?:true;
  blueprint: V2Blueprint;
  storyboard?: V2Storyboard;
  review: {status: 'retained' | 'revised' | 'unavailable'; note: string; issue?: V2ReviewIssue; values?:ValueRecord[]; valueQuestions?:string[]};
  generationRetries: number;
  visualReview?: {planDigest: string; checks: V2VisualCheck[]};
}

const physicalAction = 'visible_action 只写 frame_id 单张绑定帧内肉眼可见的静态细节，不串写跨帧动作链。'
  + '稀疏帧未清晰拍到接触部位或完整过程，涂抹、吞服、拆装、试用等一律退回直接可见的递出、拿起、打开查看或放回，旁白、visible_action、引文一致。';
const boundary = '同组声画能定位的试探、调侃和预期反差可保留。没有可核实的原声时，只从可定位的措辞和可见动作解读，不猜笑声、语调或节拍。双人同框且说话人不明时，只讲先哪句试探、再哪句回应及可见反应；不把回话或夸奖归给画面焦点人物，不写成同一人改口。'
  + physicalAction
  + '价格或促销只引同组画面或原话明确给出的信息。成分、功效与因果不得超出核实事实。分镜 shot_ms 只描述绑定帧内肉眼可见的物件、动作和状态。单个动作或个例不能写成“直接证明”、terus buktikan 或“受众很广”。禁止把未呈现或未证实的功效、清洁因果写成事实。';
const phrasing = '句式随拍法自然变化，不复述动作流水账，不贴空洞效果标签。旁白与片尾禁用破折号“—”拼接，用自然断句留出配音停顿。'
  + '用自然的大马口语，避开“垫高预期”“一下就立住了”“biar satu pihak”这类书面分析腔。';
const peerVoice = '达人刚看完原片，别按时间轴复述动作和台词。删掉讲解，同行少学什么？'
  + '从 buyer_delta 里找同组声画能核实的前后变化，如状态切换、换人上手、预期落差或前后参照。一句点破这一拍高明在哪，帮买家打消什么具体顾虑。'
  + '先用地道大马同行口语构思，再自然写出对应中文，不把中文分析句逐字翻成马来语。' + phrasing
  + '参考每秒2词，按 candidate_windows 的实际窗长取舍。在 safe_max_words 预算内讲清前后变化和买家判断，讲清即止，不凑字、不超窗。合组按实际选段重估，别按整句跨度多写。';
const openingVoice = '开场 hook 双语各用一句短句，用简短同品类对比留住同行。类目不清时用 produk sejenis，省略长商品名或品牌。'
  + '以“Sama-sama rakam …, kenapa video ni …?”同行口吻设问。代码只接入这支视频已核对的至多两项指标及明确发布后时长，不自行报数或添加判断。'
  + '无成绩时问为什么这条视频更能让人停下来看并愿意下单。禁止剧透第 1 组的镜头动作、画面内容或拍摄细节，去掉“一起拆解”式过渡。';
function sceneDirection(hook:string | undefined) {
  return hook ? '只在 uses_scene 为真且场景改变购买判断时点明它的作用，融入同一拍法。' : '只讲商品证据与拍法。';
}

const coreHighlights = '按买家对卖点的新增理解选2–4组，必要时5组。动作、互动或音乐本身不算增量。'
  + '主观体验与形象联想只归当事人，不能写成商品属性或实测效果。保留判断变化的收句，按时序留白。';
const valueDirection = '逐项填 value_decisions。卖点由原声、画面、短标和旁白共同承担。viewingNotes 仅是初看草稿，事实只认同组原片帧拼图和转写原话。'
  + '非核心补充项只有改变达人下一条的拍摄决定才保留或合并，否则用 dropped + secondary 引锚点舍弃，不为覆盖单开一组。'
  + valueReasonGuide
  + '不凭同框猜关系、语气猜情绪、沉默推同意、反应推性能。笔记有无据细节或过度归因，全部字段删掉并标 corrected，说明依据，即使正文已避开也标。'
  + '从本组中马旁白各摘定位卖点的最短连续短语填 evidence 和 evidence_ms，勿凑引文。组号从1计。dropped 填原因，重复引等价组，否则组号0、前数组仅放源锚点、后数组空。';
const visualTechnique = '可见结果先找观众能核对的参照物，同条件只变一项。不可见体验保留谁先问、谁何时改口或亲自试用，只归因给说话者。'
  + '看帧时特别找画中画、贴图、截图、局部特写和道具演示，避免只选举产品说话的画面。'
  + '区分两种用途：用痛点示意、现象或痕迹、前后对比、实验图或道具把痛点和卖点说具体；'
  + '用消费者口碑、评价反馈、资质或检测认证图回应买家顾虑。'
  + '核对图出现时原作者在说什么、做什么，确认图的内容和时机服务于当时讲的痛点、卖点或背书。'
  + '只有确实让观众更容易看懂、愿意接着看或更有理由相信时，才优先纳入核心组。装饰性或脱节的图直接跳过。'
  + 'frame_id 对准旁白讲的对象：讲回应或改口就选当事人，讲视觉对照或辅助图就选细节清楚的帧。visible_action 写该帧可见事实，指代不明时只说能核对的差异。用辅助图时，口播讲清它怎样配合当时的原话或动作。'
  + '实验图、口碑和认证只说画面显示什么、原作者怎么说。禁止把图当成真实性、普遍效果或因果的实证，'
  + '禁止写成“直接证明有效”或“保证治愈”。';
const endingVoice = '两段片尾分别进入两支独立成片，定向发给对应达人。'
  + '禁止用“如果你已经和我们合作过”或“如果你还没合作过”筛选受众，马来语同样禁用 Kalau/Jika anda sudah pernah bekerjasama 或 Kalau belum bekerjasama 等开场。'
  + 'existing_partner 直接对已合作达人说，承接前面讲的拍法，请对方参考商品图和原片分镜开拍或沿用节奏。'
  + 'new_contact 只用一句简短自然的口语直接邀约，请对方看画面里的招募海报联系我们。不要拆成问答或多句说明，不编造海报之外的政策或数字。'
  + '直接邀请合作，开头和收尾都不用“想……的话”、kalau nak mula 或 kalau berminat nak mula 等条件句。';
const teachingPicture = '每组另给 1–2 条 2–5 词的马来语 callout_labels，只标画面里要盯住的对象、状态切换或关键动作，不重复口播结论或分页字幕，不写功效、价格、折扣或业绩数字。仅可引用该组原话或绑定帧能核实的客观编号、型号或数量。'
  + '若依据帧，visible_action 原样记下对应标识或可点数的数量与对象。呼应前组可复用本组也有证据的标识，或用半句旁白回扣，禁止跨窗借帧。'
  + '紧密因果选入同一连续源窗，detail 写明看哪里及可见变化。静态实物或局部差异用定格、closeup_focus；freeze_overlay 突出叠加图，split_compare 比较组内可见状态。仅当亮灯转折记下了重拍且相应切镜落在本组源窗，中马旁白各用半句指出哪一拍切了什么。'
  + 'action_steps 的 detail 开头明确选一种：静态步骤写“定格”，指明要并看或依次看的两三张动作帧；“连看”无法区分定格与动态。选连续动态回看时，detail 用“连播 起点–终点 秒”标明唯一教学短段，描述该段实际可见的接话或动作，按 frames 的秒数核算，最长 6 秒；原声回放窗可更长。超出就缩到变化发生的短段，无法讲清则收紧旁白。叠同组已审短标，全片最多两组。双人接话、神态松动或态度反转要靠过程辨认时，选 action_steps 连续动态回看，detail 指明源窗内哪句接哪句、看谁的反应；否则把旁白收紧到声画均可核对的问答动作。一两张静态表情帧撑不起笑场松口或改口。';
const storyboardLength = `建议不超过 140 字符，硬上限 ${storyboardShotMaxLength} 字符（含空格）。`;
const storyboardVoice = '为 storyboard_frames 每行返回一条 storyboard_shots，原样保留 id 与 frame_ids。'
  + '先在拼图中找到画面上方同时标有本行 R 编号与对应 F 编号的格子。shot_ms 只按该行 frame_ids 描述，禁止借用相邻格、其他分镜或蓝图回放中的动作和道具。'
  + '先写第一张绑定帧可见的主体或动作，只有第二张绑定帧显示不同动作才补一句。用自然马来语。'
  + storyboardLength
  + '无需报时间，左右手、动作方向和前后变化看不清就省略。不得依据台词猜测动作、使用经历、身份、状态或功效。';
type ExchangeRead = {closing_quote:string; reading:'reframes'|'same_meaning'|'unclear'; observation:string};
const exchangeListening = '核对 unread_exchange，先填 exchange_read，再写蓝图。起草独立核对看片笔记。仅有拼图和转写时只摘可定位的措辞，不据此认定语气、笑声或重拍。'
  + 'closing_quote 摘换题前能在词表中唯一定位的最后一句相关原话。立场没变也摘，歌曲或无关话题填 none。'
  + '若回话补出新用途、印象或购买依据，reading 填 reframes；只改变聊天气氛填 same_meaning，话意不明填 unclear。observation 写出前后原话的差别。'
  + '选用这条购买理由时，同组保留发问、关键回应和可见反应，收在相关词尾；两人观点不同也能成立。说话人有疑义时只讲问答顺序。';
const cardTitle = 'design_why_zh 是审稿卡片标题，配合本组 stage 用 8–14 字凝练本片的特色做法，写具体拍法，不复述口播。禁用“车内场景/近景展示”等泛空标签和“把…改成…/从…到…/让人看清…”套壳长句。';
const drafting = viewingBoundary + '引用填 S 句号。首句过长或并句时，回放和译文可从完整 W 词起点切入，末句可在完整 W 词尾收住。'
  + '人审指定回放终点时，严格使用 reviewedQuotes 中截止该时刻的原话与时间，义译、讲解均不得带入后文。'
  + '写给马来西亚带货创作者。素材是证据。按源片顺序选 2–5 组，首组 hook 或 pain_or_hook。'
  + coreHighlights + visualTechnique + teachingPicture
  + 'closing_cta.kind 为 none 或 plain 不建 advanced_cta；crafted 单列为末组 advanced_cta，按 closing_cta_window 预算完整保留铺垫到购买入口，讲清怎样自然带出入口而非干喊。守住 limit，不猜关系或心理。'
  + peerVoice
  + '安心感用 rasa selesa 或 rasa yakin，避开 jaminan 和 dijamin。'
  + '每组保留 1–5 条相邻原话的 ID、中文大意和一张范围内的关键帧 ID。'
  + cardTitle + openingVoice + endingVoice
  + '有人工意见时优先落实。保持锁定组的顺序与内容。preserveDelivery 时可改选中组的口播、画面和回放证据，保持组数、片头和片尾。' + boundary;
const valueReview = '以下仅适用于 teaching_turns 的卖点裁决。不明说话人用中性话序。保留关键参照、购买依据与必要回应，已拍清的过程不用复述。确实丢失关键证据才 restored，修复回放与双语。准确才 faithful。' + valueDirection;
const critique = (hasCandidates:boolean) => '终审只修事实偏差、声画与原话边界、卖点遗漏、硬校验错误及下列文案问题。保留自然大马口语、句式角度和节奏，勿改回分析腔或泛评。按送审稿顺序逐组填 teaching_checks，group 从1计，写短句。'
  + '① filming_decision：删掉讲解，达人下一条少学哪个具体拍摄决定？答不出就查是否只在报幕、应并组或舍弃。'
  + '② preserves_contrast：对照同组原帧原话，有笔记时参考从 buyer_delta 提取的 before 与 essentials，保住了哪处关键前后变化？点明丢失或重复、该补或删什么。'
  + '③ copy_check：查双语原意偏差、明显直译腔、中马语病与字词重复、泛评（如 lebih yakin 或更放心）、无据人群外推、破折号及短标违规。只局部修正问题词句，保留原句式角度，不整句推翻。'
  + '④ 同栏查归因、价格、功效、回应及单帧画面位置、持物和事实边界偏差，删去看不清的材质（如玻璃、纯棉）。'
  + '若无法从绑定帧可靠确认同框对象的左右或方位归属，只保留同框可见的色差或对比，不强填左右。两问都无问题填 ok。'
  + '以上问题须在 blueprint 中实质改掉再返回 revise。核对片尾对象和 limit。按每秒2词对照 narration_words 和 safe_max_words，needsPicturePlan 为真优先精简，不扩窗凑时长。'
  + '独立核验末组 advanced_cta。closing_cta.kind 为 none 或 plain 不建组。notes 听过完整原声，review 只看原帧与转写。'
  + '若为 crafted 且片尾 ASR 空白或截断（payoff_anchor 为帧或靠近片尾未转写区间），以 notes 记录的口播承接为据，不得仅因转写缺词删组。'
  + '此时只查是否把明显干喊误判为承接、是否编造未拍画面。明显干喊删该组并在 note 说明，虚构画面改正。'
  + '其余 crafted 对照原帧原话，确无购买入口或承接证据才删组并在 note 说明。保留组完整覆盖铺垫到入口，守住 limit，不猜关系或心理。'
  + '卡片标题8–14字，最多20字。' + physicalAction
  + '仅笔记或商品图有的细节删去并标 corrected。灭灯组不扯形式人设。'
  + '定格撑不起态度变化就收紧旁白或改连播。action_steps 的 detail 静态须以“定格”开头，动态须以“连播 起点–终点 秒”或“连播 F起–F止”开头，落在回放窗内且≤6秒。'
  + 'callout_labels 每条2–5个马来语词、≤36字符，无中文换行或商业词，编号须有对象和依据。'
  + '已合规且事实节奏无误的剪法、短标和回放窗保持不动。value_gaps 非空逐项查首尾，保留项若截掉证据，拉齐起止并包含结果帧，不可只标 corrected。'
  + '修好首稿代码校验问题。改动返回 revise 和完整蓝图，否则 retain。' + (hasCandidates ? valueReview : '');

function v2PeerVoiceErrors({ms, zh}: V2Bilingual) {
  const errors: string[] = [];
  if (/一起拆解|拆解原作者的|表达节奏/u.test(zh)||/\b(?:bedah rentak|susunan struktur)\b/iu.test(ms)) {
    errors.push('口播须直接讲原片动作，去掉元分析套话');
  }
  if (/(?:^|[，。！？；,!?;.])\s*(?:顺着讲|(?:接着|然后)[，,]?\s*[她他])/u.test(zh)) {
    errors.push('中文口播须去掉机械接续填充词');
  }
  return errors;
}

function v2TeachingErrors(group: V2Group, quotes: string[]) {
  const errors = v2PeerVoiceErrors({ms: group.narration_ms, zh: group.narration_zh});
  const labelErrors:string[] = [];
  const captionCopy=new Set(teachingCaptionLines(group.narration_ms).map(teachingCopyKey));
  const seenLabels=new Set<string>();
  let needsLabelReview = false;
  for (const label of group.callout_labels) {
    const normalized = label.normalize('NFKC');
    const words = normalized.match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu) ?? [];
    if (words.length < 2 || words.length > 5 || /[\p{Script=Han}\r\n]/u.test(label) || Array.from(label).length > 36)
      labelErrors.push('画面短标签须为 2–5 个马来语词，限 36 字符且不可含中文或换行');
    const evidence = checkCalloutEvidence(normalized, quotes, group.visible_action);
    if (evidence.kind === 'invalid') labelErrors.push(evidence.message);
    needsLabelReview ||= evidence.kind === 'review_frame';
    labelErrors.push(...v2ClaimErrors({ms:label,zh:''}));
    const key=teachingCopyKey(label);
    if(captionCopy.has(key)||seenLabels.has(key))labelErrors.push('画面短标签须彼此区分，并与分页字幕区分');
    seenLabels.add(key);
  }
  if (Array.from(group.design_why_zh.trim()).length > 20) errors.push('审稿卡片标题 design_why_zh 不得超过 20 字');
  if (teachingCopyKey(group.design_why_zh) === teachingCopyKey(group.narration_zh)) {
    errors.push('教学要点不可复述整句中文口播，请写可复用的拍法');
  }
  return {errors, labelErrors, needsLabelReview};
}

const chineseAudienceCondition =
  /如果\s*(?:你们?|您)\s*(?:(?:已经|曾经|曾|还没(?:有)?|尚未)\s*(?:(?:和|跟|与)我们\s*)?合作|(?:(?:和|跟|与)我们\s*)?合作过)/u;
const malayAudienceCondition =
  /\b(?:kalau|jika)\s+(?:(?:anda|korang|awak)\s+)?(?:(?:sudah|dah|belum)\s+(?:pernah\s+)?|pernah\s+)bekerjasama\b/iu;

export function v2GroupErrors({narration_ms, narration_zh}: Pick<V2Group, 'narration_ms' | 'narration_zh'>) {
  const errors = v2ClaimErrors({ms: narration_ms, zh: narration_zh});
  const words = narration_ms.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  if (words < 7 || words > 45) errors.push('马来语口播需为 7–45 词');
  if(teachingCaptionLines(narration_ms).some(page=>Array.from(page).length>48))
    errors.push('口播有无法原样放进分页字幕的超长词，请在蓝图人审前处理');
  return errors;
}

const metricNumber = /(?:\bRM\s*\d|\d+(?:[.,]\d+)?\s*(?:[KM]\b|万|亿|次播放|件售出)|(?:播放量|销量|营收|tontonan|terjual)\s*\d)/iu;

type SecondaryField = 'visual_emphasis' | 'callout_labels';
type FieldError = {group:number; field:SecondaryField};

function validate(phase:'draft'|'review', raw: unknown, dossier: V2SourceDossier, product: {name: string; category: string}, revision?: V2Revision, words:ReturnType<typeof viewingWords> = []) {
  assertShape(raw, blueprintSchema as Schema);
  const blueprint = structuredClone(raw) as V2Blueprint;
  const errors: string[] = [];
  const fieldErrors:FieldError[] = [];
  const copyErrors:string[] = [];
  if (revision) {
    if ((revision.locked.length || revision.preserveDelivery) && blueprint.groups.length !== revision.current.groups.length) {
      errors.push('范围返修须保持组数');
    }
    if (revision.preserveDelivery || revision.groupOpinionsOnly) {
      blueprint.opening = revision.current.opening;
      blueprint.endings = revision.current.endings;
    }
    blueprint.groups = blueprint.groups.map((group, i) => {
      const prior = revision.current.groups[i];
      if (revision.locked.includes(i)) return structuredClone(prior);
      return group;
    });
  }
  const hook = blueprint.opening.hook;
  const resolved = v2OpeningQuestion(product,dossier.metrics,hook);
  if (metricNumber.test(hook.ms + ' ' + hook.zh) && (hook.ms !== resolved.ms || hook.zh !== resolved.zh)) {
    errors.push('开场钩子不可自行填业绩数字');
  }
  if (!revision?.preserveDelivery) {
    errors.push(...v2PeerVoiceErrors(blueprint.opening.hook).map(error => 'opening: ' + error));
    for (const [audience, {ms, zh}] of Object.entries(blueprint.endings)) {
      if (chineseAudienceCondition.test(zh) || malayAudienceCondition.test(ms)) {
        errors.push(audience + ': 直接对定向受众开口，去掉按是否合作过筛选受众的条件句');
      }
    }
  }
  for (const [label, line] of Object.entries({opening: blueprint.opening.hook, ...blueprint.endings})) {
    for (const error of v2ClaimErrors(line)) errors.push(label + ': ' + error);
  }
  if (!['hook', 'pain_or_hook'].includes(blueprint.groups[0].stage)) errors.push('首组应为钩子');
  const cta = blueprint.groups.map(group => group.stage).lastIndexOf('advanced_cta');
  if (cta !== -1 && (cta !== blueprint.groups.length - 1
    || blueprint.groups.filter(group => group.stage === 'advanced_cta').length > 1)) errors.push('复合 CTA 最多 1 组且位于末组');
  const {duration_seconds: duration, fps} = dossier.transcription;
  const clamp = (n: number) => Math.max(0, Math.min(duration, n));
  const snapStart = (n: number) => clamp(replayFrameStart(n, fps));
  const snapEnd = (n: number) => n >= duration ? duration : clamp(Math.ceil(n * fps - 1e-7) / fps);
  let motionCount = 0;
  let hasNewMotion = false;
  let prior = -1;
  const labelReviewGroups = new Set<number>();
  const labelErrors = new Map<number,string>();
  for (const [i, current] of blueprint.groups.entries()) {
    const fail = (message: string) => errors.push('第 ' + (i + 1) + ' 组 ' + message);
    const failCopy = (message:string) => {
      fail(message);
      copyErrors.push(errors.at(-1)!);
    };
    const failField = (field:SecondaryField, message:string) => {
      fieldErrors.push({group:i+1,field});
      fail(message);
      if (field === 'callout_labels') labelErrors.set(i+1,errors.at(-1)!);
    };
    const indexes = current.sentence_ids.map(id => dossier.sentences.findIndex(sentence => sentence.id === id));
    const [start, proposedEnd] = current.replay_window;
    const bound = revision?.replayEnds?.find(item => item.group === i);
    const end = bound?.seconds ?? proposedEnd;
    if (bound && (end <= start || end > duration)) fail('人审回放终点超出合法时间窗');
    if (indexes.some((index, at) => index < 0 || at > 0 && index !== indexes[at - 1] + 1)) fail('原话须为 1–5 条登记的相邻句');
    else {
      const first = dossier.sentences[indexes[0]], last = dossier.sentences[indexes.at(-1)!];
      if (first.window[0] > end + 2 || last.window[1] < start - 2) fail('原话与回放窗不相邻');
      if (!revision?.locked.includes(i)) {
        let from = Math.min(start, first.window[0]);
        if (start > first.window[0] && start < first.window[1]) {
          const cut = modelReplayStartCut(words, first.window, start, fps);
          from = cut.start;
          logViewing({stage:'replay_start',phase,group:i+1,proposedStart:start,sentenceStart:first.window[0],
            outcome:cut.outcome,deltaMs:cut.deltaMs});
        }
        let stop = bound ? snapStart(end) : snapEnd(end);
        if (!bound && proposedEnd < last.window[1]) {
          const cut = modelReplayCut(words, last.window, proposedEnd, fps);
          stop = snapEnd(cut.stop);
          logViewing({stage:'replay_end',phase,group:i+1,proposedEnd,sentenceEnd:last.window[1],
            outcome:cut.outcome,deltaMs:cut.deltaMs});
        }
        current.replay_window = [snapStart(from),stop];
      }
    }
    const frame = dossier.frames.find(frame => frame.id === current.frame_id);
    const [alignedStart, stop] = current.replay_window;
    // Keep the selected evidence inside the actual playback window when it falls on the preceding frame.
    const earliest = Math.max(prior, alignedStart - 1 / fps);
    if (frame && frame.seconds < alignedStart && frame.seconds >= earliest) {
      current.replay_window[0] = Math.min(frame.seconds, snapStart(frame.seconds));
    }
    const [from] = current.replay_window;
    if (end <= start || stop <= from || from < prior) fail('回放窗为空或逆序');
    if (!frame || frame.seconds < from || frame.seconds >= stop) fail('关键帧不在回放窗内');
    prior = from;
    if (!revision?.locked.includes(i) && [current.design_why_zh,current.narration_zh,current.narration_ms].some(hasEmptyResultClaim))
      failCopy('用可复拍的动作、语气和信息顺序替换无依据的传播或成交评语');
    const motion = teachingMotionPlan(current,dossier.frames);
    if (motion) {
      motionCount++;
      // A locked description without a declared mode reserves a slot when adding motion.
      // A text-only revision must not reopen previously approved pictures.
      if (!revision?.locked.includes(i)) {
        hasNewMotion = true;
        if (motion.error) failField('visual_emphasis',motion.error);
      }
    }
    v2GroupErrors(current).forEach(failCopy);
    if (!revision?.locked.includes(i)) {
      const quotes = dossier.sentences.filter(sentence => current.sentence_ids.includes(sentence.id))
        .flatMap(sentence => sentenceThrough(sentence, stop, dossier.transcription.words, from) ?? []);
      if (quotes.length !== current.sentence_ids.length) fail('所引句在回放窗内没有完整词');
      const teaching = v2TeachingErrors(current, quotes.map(sentence => sentence.text));
      teaching.errors.forEach(failCopy);
      const observable = current.visible_action.replace(/(?:写着|标注|标明|印着)\s*[“「"][^”」"]*[”」"]/gu, '');
      if (/从未(?:使用|用过)|未曾使用|(?:未|没(?:有)?)使用过|未使用的/u.test(observable)) {
        fail('画面描述不可凭外观断定使用状态，请写可见的物品、动作或原图文字');
      }
      teaching.labelErrors.forEach(error => failField('callout_labels',error));
      if (Array.from(current.visual_emphasis.detail).length > 240) failField('visual_emphasis','教学剪法说明须简短');
      if (teaching.needsLabelReview) labelReviewGroups.add(i+1);
      const namedFrames=current.visual_emphasis.detail.match(/\bF\d{2,4}\b/gu)??[];
      if(namedFrames.some(id=>!dossier.frames.some(candidate=>candidate.id===id&&candidate.seconds>=from&&candidate.seconds<stop)))
        failField('visual_emphasis','教学剪法引用的关键帧必须来自该组已审回放窗');
    }
  }
  if (hasNewMotion && motionCount > 2) errors.push('整片连续动态回看最多两组');
  if (!revision?.preserveDelivery && !errors.length) {
    blueprint.opening.hook = resolved;
  }
  return {blueprint, errors, copyErrors, fieldErrors, labelErrors, labelReviewGroups, needsLabelReview:labelReviewGroups.size>0};
}

// Retry validation on the raw revision so window snapping and evidence checks use its own source choices.
function restoreSecondaryFields(initial:ReturnType<typeof validate>, proposed:ReturnType<typeof validate>, raw:V2Blueprint) {
  if (initial.blueprint.groups.length !== raw.groups.length || proposed.errors.length !== proposed.fieldErrors.length) return;
  const fields = proposed.fieldErrors.filter(({group,field},i,all) =>
    all.findIndex(item=>item.group===group && item.field===field)===i);
  const copy = structuredClone(raw);
  for (const {group,field} of fields) {
    if (initial.fieldErrors.some(item => item.group===group && item.field===field)) return;
    const prior = initial.blueprint.groups[group-1];
    const current = copy.groups[group-1];
    if (field==='visual_emphasis') current.visual_emphasis = prior.visual_emphasis;
    else current.callout_labels = prior.callout_labels;
  }
  return {copy,fields};
}

// Decode the internal decision receipt separately from the public blueprint and bound storyboard.
async function requestDraft(request:V2ModelRequest, payload:unknown, signal:AbortSignal, scene:string,
  count:number, omitted:boolean, frozen:boolean, storyboardPlan?:V2StoryboardPlan, allowRetry=true) {
  const wrapper = !!(storyboardPlan || omitted);
  const fields = {
    ...(omitted ? {exchange_read:{...object({
      closing_quote:text, reading:{type:'STRING',enum:['reframes','same_meaning','unclear']}, observation:text,
    }),propertyOrdering:['closing_quote','reading','observation']}} : {}),
    ...(frozen ? {} : {blueprint:blueprintSchema}),
    ...(storyboardPlan ? {storyboard_shots:list(object({id:text,frame_ids:list(text,1,2),shot_ms:text}),
      storyboardPlan.length,storyboardPlan.length)} : {}),
  };
  const mainSchema = wrapper ? {...object(fields),propertyOrdering:Object.keys(fields)} : blueprintSchema;
  const draftSchema = count ? object({...mainSchema.properties,...decisionSchema(count)}) : mainSchema;
  const instruction = (frozen ? '' : (omitted ? exchangeListening : '') + drafting + scene
    + (count ? 'required_values 是参考分组，A 项有据才合组或压缩保留，播到结果。essentials 只供核实事实和边界，遵守 limit。双语用同行短句讲清关键操作和结果，别照搬笔记逐条分析。忠实填 faithful，误读改义填 corrected，B 可选，C不单教。' + valueDirection : ''))
    + (storyboardPlan ? storyboardVoice : '');
  const {raw:response,generationRetries} = await requestV2Draft(request,instruction,payload,draftSchema,signal,allowRetry);
  const draft = splitValueDecisions(response,count);
  let raw = draft.copy;
  let hearing:ExchangeRead | undefined;
  let storyboard:V2Storyboard | undefined;
  if (wrapper) {
    assertShape(raw,mainSchema as Schema);
    const authored = raw as {blueprint?:V2Blueprint; storyboard_shots?:V2StoryboardShot[]; exchange_read?:ExchangeRead};
    raw = authored.blueprint;
    hearing = authored.exchange_read;
    if (storyboardPlan && authored.storyboard_shots) {
      const authoredShots = authored.storyboard_shots;
      const shots=storyboardPlan.map(({id,frames})=>{
        const matches=authoredShots.filter(shot=>shot.id===id);
        const shot=matches[0];
        if (matches.length !== 1 || !sameStoryboardFrameIds(shot.frame_ids, frames.map(frame => frame.id))
          || !validStoryboardCopy(shot.shot_ms)) throw new V2PayloadError('blueprint_storyboard_shot_invalid:' + id);
        return {...shot,shot_ms:shot.shot_ms.trim()};
      });
      storyboard={rows:storyboardPlan,shots};
    }
  }
  return {raw,hearing,storyboard,decisions:draft.decisions,generationRetries};
}

export async function generateV2Blueprint(input: {
  dossier: V2SourceDossier; product: {name: string; category: string}; brief: string; signal: AbortSignal;
  revision?: V2Revision; request?: V2ModelRequest; policy?:V2RequestPolicy;
  storyboardPlan?: V2StoryboardPlan;
  reviewedStoryboard?: V2Storyboard;
  frozenBlueprint?: V2Generation;
  visualReview?: (candidate: Pick<V2Generation,'blueprint'|'storyboard'>) => Promise<V2VisualReview | undefined>;
}): Promise<V2Generation> {
  const {dossier, product, brief, revision, signal, storyboardPlan, frozenBlueprint} = input;
  const request = input.request ?? requestV2Structured(dossier.sheets, signal, frozenBlueprint ? undefined : dossier.viewingMedia,
    frozenBlueprint ? undefined : dossier.productReference, input.policy);
  const words = frozenBlueprint ? [] : viewingWords(dossier.transcription);
  const source = {product, brief, words, sentences:dossier.sentences,frames:dossier.frames.map(({id,seconds,frame})=>({id,seconds,frame})),
    duration: dossier.transcription.duration_seconds, metrics: dossier.metrics satisfies V2Metrics | null};
  const storyboardFrames = storyboardPlan?.map(({id, range, frames}) => ({
    id, source_range_seconds: range, frame_ids: frames.map(frame => frame.id),
  }));
  if(frozenBlueprint&&!storyboardPlan)throw new V2PayloadError('blueprint_storyboard_recovery_plan_missing');
  const reviewedQuotes = revision?.replayEnds?.map(({group,seconds}) => ({
    group: group + 1, end_seconds: seconds,
    sentence: dossier.sentences.filter(s => s.window[0] < seconds && seconds < s.window[1])
      .map(s => sentenceThrough(s,seconds,dossier.transcription.words)),
  }));
  const viewingNotes = frozenBlueprint ? undefined : await optionalViewingNotes(dossier,request,signal,words);
  const opening = v2OpeningQuestion(product,dossier.metrics).ms;
  const turns = viewingNotes?.teaching_turns ?? [];
  const required_values = turns.length && !revision
    ? selectValues(turns,dossier.sentences,dossier.transcription.fps,opening) : [];
  const required = required_values.flatMap(span=>span.ids).filter(id=>turns.some(t=>t.candidate_id===id && t.priority==='A'));
  const scene = sceneDirection(viewingNotes?.format_hook);
  const omitted = revision ? undefined : unreadExchange(turns,dossier.sentences,words);
  const mainInput=frozenBlueprint?{storyboard_frames:storyboardFrames}
    :{source,examples,revision,reviewedQuotes,viewingNotes,unread_exchange:omitted,
      ...(viewingNotes?.closing_cta.kind === 'crafted' ? {closing_cta_window:windowBudget(viewingNotes.closing_cta.window)} : {}),
      ...(turns.length ? {
        required_values:required_values.map(({ids,sentence_ids,uses_scene})=>({ids,sentence_ids,uses_scene})),
        candidate_windows:turns.map(({candidate_id,window})=>({candidate_id,...windowBudget(window)})),
      } : {}),...(storyboardFrames?{storyboard_frames:storyboardFrames}:{})};
  const draft = await requestDraft(request,mainInput,signal,scene,turns.length,!!omitted,!!frozenBlueprint,storyboardPlan,input.policy?.allowRetry);
  const {raw,hearing,generationRetries} = draft;
  let storyboard = draft.storyboard ?? input.reviewedStoryboard;
  const original = frozenBlueprint ? {blueprint:frozenBlueprint.blueprint,errors:[],copyErrors:[],fieldErrors:[],
    labelErrors:new Map<number,string>(),labelReviewGroups:new Set<number>(),needsLabelReview:false}
    : validate('draft',raw,dossier,product,revision,words);
  const payoff = hearing && omitted && locateExchangePayoff(omitted.words,hearing.closing_quote);
  const reviewedTurns = turns.map(turn =>
    hearing?.reading === 'reframes' && payoff && omitted && turn.window === omitted.previous
      ? {...turn,window:[turn.window[0],payoff.window[1]] as const,payoff_anchor:payoff.id,quote_window:payoff.window}
      : turn);
  const assess = (copy:V2Blueprint, choices:ValueDecision[], prior?:V2Group[]) => adjudicateValues(
    reviewedTurns,choices,copy.groups,words,dossier.sentences,required,prior);
  const draftValues = assess(original.blueprint,draft.decisions);
  const visual = await input.visualReview?.({blueprint:original.blueprint,storyboard});
  let checkedDraft = original;
  const polished = await polishCopy({reviewed:original.blueprint, draftLabels:original, values:draftValues,
    frozen:!!frozenBlueprint, locked:revision?.locked ?? [], dossier, request, signal, allowRetry:input.policy?.allowRetry,
    validate:copy=>{
      // Polish owns only the title, bilingual lines and labels. Review still receives all unresolved errors.
      checkedDraft = validate('draft',copy,dossier,product,revision,words);
      return checkedDraft;
    },
    acceptsPicture:visual ? copy=>visual.accepts({blueprint:copy,storyboard}) : undefined});
  const initial = polished === original.blueprint ? original : {...checkedDraft,blueprint:polished};
  const endings = Object.values(initial.blueprint.endings).map(e=>e.ms);
  const replay = frozenBlueprint ? undefined : reviewReplayContext(initial.blueprint.groups,words,dossier.sentences,
    opening,endings,reviewedTurns);
  const checkSchema = object({
    id: text, picture_stage: text, answer: {type: 'STRING', enum: ['yes', 'no', 'unknown']}, observation: text,
  });
  const shotCheckSchema = object({
    id:text, frame_ids:list(text,1,2), verdict:{type:'STRING',enum:['visible','corrected','unsupported']},
    replacement_ms:list(text,0,1),
  });
  const fixedEnds = revision?.replayEnds?.map(end=>end.group) ?? [];
  const schema=object({
    ...(frozenBlueprint?{note:text}:reviewSchema(initial.blueprint.groups.length).properties),
    ...(visual?{visual_checks:list(checkSchema,visual.stages.length,visual.stages.length)}:{}),
    ...(storyboardPlan?{storyboard_checks:list(shotCheckSchema,storyboardPlan.length,storyboardPlan.length)}:{}),
  });
  return observeCopyReview(!!frozenBlueprint, async observation => {
    let teachingChecks: Array<{group:number; filming_decision:string; preserves_contrast:string; copy_check:string}> | undefined;
    let final = initial;
    let review: V2Generation['review'];
    let values = draftValues;
    let visualReview: V2Generation['visualReview'];
    try {
      const instruction=(frozenBlueprint?'只核对本轮分镜和画面计划。已保存蓝图保持原样，仅填写本轮画面检查结果及说明。':critique(!!reviewedTurns.length) + scene)
        +(visual?'末尾附逐项参照帧与计划帧，每项按先参照后计划排列。只按图回答 visual_checks，保持已取样的片头画面。':'')
        +(storyboardPlan?'按 storyboard_frames 找到同时标有本行 R 编号和绑定 F 编号的画面，逐行独立核对 shot_ms。'
          + '只在该行绑定图内核查每个动作、物品和状态。蓝图回放或其他行的画面不能为本行作证。'
          + '原句完整可见则记 visible，replacement_ms 留空。若原句有无证据细节，只用本行原帧写一句修正句，'
          + '重新核对修正句中的每个动作、物品与状态，确认全部可见且保留首张帧的重点后，记 corrected，replacement_ms 只填该句。replacement_ms ' + storyboardLength
          + '没有足够可见内容可写时记 unsupported，replacement_ms 留空。逐行原样返回 id 和 frame_ids。':'');
      const reviewed = initial.blueprint;
      const observations = viewingNotes && reviewObservations(viewingNotes,reviewedTurns);
      const reviewCopy = frozenBlueprint ? {} : {source,revision,reviewedQuotes,
        blueprint:reviewed,viewingNotes:observations && {...observations,
          teaching_turns:observations.teaching_turns.map((turn,i)=>({...turn,before:reviewedTurns[i].buyer_delta.before}))},
        ...(hearing && omitted ? {exchange_read:{closing_quote:hearing.closing_quote, payoff, previous:omitted.previous}} : {}),
        replay_context:replay,
        value_gaps:replay && valueGaps(reviewedTurns,replay.turn_coverage,words,dossier.sentences,
          reviewed.groups,[...(revision?.locked ?? []),...fixedEnds],{frames:dossier.frames,fps:dossier.transcription.fps}),
      };
      const responseSchema = object({...schema.properties,...decisionSchema(reviewedTurns.length)});
      const ordered = frozenBlueprint ? responseSchema : {...responseSchema,propertyOrdering:responseSchema.required};
      const response = await requestV2Review(request, instruction, {...reviewCopy,
        首稿代码校验问题:initial.errors,visual_stages:visual?.stages,
        ...(storyboardPlan?{storyboard_frames:storyboardFrames,storyboard_shots:storyboard!.shots}:{}),
      },ordered,visual?.images,signal,input.policy?.allowRetry);
      const {copy:result, decisions:choices} = splitValueDecisions(response,reviewedTurns.length);
      // Keep a readable verdict even when a malformed candidate fails the envelope schema.
      if (result && typeof result === 'object' && 'verdict' in result
        && (result.verdict === 'retain' || result.verdict === 'revise')) observation.verdict = result.verdict;
      observation.reason = 'invalid_response';
      assertShape(result, schema as Schema);
      const {verdict,note,blueprint,visual_checks,storyboard_checks,teaching_checks}=result as {
        teaching_checks?:typeof teachingChecks;
        verdict?: 'retain' | 'revise'; note: string; blueprint?: V2Blueprint; visual_checks?: V2VisualCheck[];
        storyboard_checks?: StoryboardCheck[];
      };
      if (teaching_checks) {
        if (teaching_checks.some(({group},i)=>group!==i+1)) throw new V2PayloadError('blueprint_teaching_check_order');
        teachingChecks = teaching_checks;
      }
      observation.reason = 'storyboard_rejected';
      const reviewedStoryboard = storyboardPlan ? applyStoryboardReview(storyboard!, storyboard_checks!) : storyboard;
      observation.reason = 'validation_errors';
      let proposed = verdict === 'revise' && !frozenBlueprint ? validate('review',blueprint,dossier,product,revision,words) : null;
      const recovery = proposed?.errors.length && blueprint ? restoreSecondaryFields(initial,proposed,blueprint) : undefined;
      if (recovery) proposed = validate('review',recovery.copy,dossier,product,revision,words);
      const acceptsPicture = async (candidate:V2Blueprint) => {
        if (!visual) return true;
        const previous = observation.reason;
        observation.reason = 'visual_check_failed';
        const accepted = await visual.accepts({blueprint:candidate,storyboard:reviewedStoryboard});
        observation.reason = accepted ? previous : 'visual_plan_rejected';
        return accepted;
      };
      if (proposed && !proposed.errors.length && await acceptsPicture(proposed.blueprint)) {
        const revised = assess(proposed.blueprint,choices,initial.blueprint.groups);
        const keep = !original.errors.length && !original.needsLabelReview
          && protectsDraft(draftValues,revised)
          && estimateLongestCut(original.blueprint.groups,opening,endings) <= 180
          && await acceptsPicture(original.blueprint);
        if (keep) {
          final = original;
          review = {status:'retained',note:'修订稿遗漏首稿已核对的商品价值，保留完整首稿。'};
        } else {
          final = proposed;
          values = revised;
          review = {status:'revised',note};
          if (recovery) console.info('[clipmentor-viewing]',JSON.stringify({stage:'review_field_recovery',fields:recovery.fields}));
        }
      } else {
        if (visual && reviewedStoryboard !== storyboard && !await acceptsPicture(initial.blueprint)) {
          throw new V2PayloadError('blueprint_storyboard_visual_plan_changed');
        }
        if (frozenBlueprint) review = frozenBlueprint.review;
        else if (verdict === 'retain' && !initial.errors.length) {
          values = assess(initial.blueprint,choices);
          review = {status:'retained',note};
        }
        else {
          if (!proposed) observation.reason = 'initial_invalid';
          const rejection = proposed && !proposed.errors.length ? '改稿与已审视觉计划不一致' : '首稿仍有校验问题';
          review = {status:'unavailable',issue:proposed?'revision_rejected':'invalid_response',note:proposed?.errors.join('，') || rejection};
        }
      }
      storyboard = reviewedStoryboard;
      if (visual && visual_checks) visualReview = {planDigest: visual.planDigest, checks: visual_checks};
    } catch (error) {
      if (observation.reason === 'request_failed' && error instanceof V2TransportError) {
        observation.reason = error.reason;
      }
      if (observation.reason === 'request_failed' && (error instanceof V2PayloadError || error instanceof SyntaxError
        || error instanceof Error && error.message === 'blueprint_unexpected_model_tool')) {
        observation.reason = 'invalid_response';
      }
      signal.throwIfAborted();
      const interrupted = error instanceof V2TransportError || error instanceof TypeError && observation.reason==='request_failed';
      if (storyboardPlan && interrupted && !initial.errors.length && !initial.needsLabelReview && !frozenBlueprint) {
        throw new InterruptedStoryboardReview(error,initial.blueprint);
      }
      if (storyboardPlan || error instanceof V2JournalError || error instanceof Error && error.message === 'blueprint_unexpected_model_tool') throw error;
      const issue = observation.verdict === 'revise' ? 'revision_rejected'
        : interrupted ? 'transport' : 'invalid_response';
      review = {status:'unavailable', issue, note:error instanceof Error ? error.message : String(error)};
    } finally {
      if (replay && (replay.turn_coverage.length || teachingChecks)) {
        const trace = {stage:'value_coverage',phase:'draft',candidates:replay.turn_coverage,teaching_checks:teachingChecks} as const;
        logViewing(trace);
      }
    }
    if (review.status === 'unavailable') final = original;
    if (final.errors.length) throw new V2PayloadError('blueprint_v2_validation:' + final.errors.join('，'));
    if (final.needsLabelReview && review.status === 'unavailable') {
      throw new V2PayloadError('blueprint_numeric_callout_visual_review_required');
    }
    if (reviewedTurns.length) {
      review = {...review,values,valueQuestions:valueQuestions(values)};
      logValueDecisions(values);
    }
    const blueprint = final.blueprint;
    return {blueprint,review,generationRetries,
      ...((frozenBlueprint?frozenBlueprint.viewingNotesDegraded:!viewingNotes)?{viewingNotesDegraded:true as const}:{}),...(storyboard?{storyboard}:{}),...(visualReview?{visualReview}:{})};
  });
}
