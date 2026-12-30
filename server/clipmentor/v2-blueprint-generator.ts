import {productAstra} from '../astra-credentials';
import {v2PeerVoiceErrors,v2TeachingErrors,v2GroupErrors} from './v2-copy-validation';
import {assertShape, examples, list, object, polishCopy, styleAnchor, text, type Schema} from './v2-copy-polish';
import {selectValues} from './v2-value-selection';
import {adjudicateValues, decisionSchema, valueReasonGuide, protectsDraft, valueGroupErrors, reviewStructureErrors, splitValueDecisions, valueQuestions,
  type ValueDecision, type ValueRecord} from './v2-value-decisions';
import {teachingMotionPlan} from './v2-teaching-motion';
import {estimateLongestCut, modelReplayCut, modelReplayStartCut, replayFrameStart, locateExchangePayoff, reviewReplayContext, narrationWindow,
  exchangeBoundary, sameMeaningEnd, valueGaps, unreadExchange, viewingWords} from './v2-viewing-evidence';
import {logViewing, logValueDecisions, observeCopyReview} from './v2-viewing-trace';
import type {StageCheckpoints} from './v2-stage-checkpoints';
import {requireViewingNotes, reviewObservations, viewingBoundary, hasEmptyResultClaim} from './v2-viewing-notes';
import {sentenceThrough, type ReviewedReplayEnd} from './v2-replay-end';
import type {V2ReviewIssue} from '../../src/clipmentor/production-gate';
import {reviewFailure, runStageStructuredCall, type StageTrace, requestV2Draft, requestV2Review, requestV2Structured,
  V2PayloadError, V2TransportError, V2JournalError, type V2RequestPolicy, type V2ModelRequest} from './v2-model-request';
import type {V2SourceDossier} from './v2-source-dossier';
import type {V2Window} from './v2-source-sentences';
import {sameStoryboardFrameIds, type V2Storyboard, type V2StoryboardPlan, type V2StoryboardShot} from './v2-storyboard-plan';
import {applyStoryboardReview, InterruptedStoryboardReview, storyboardShotMaxLength, storyboardCopyIssue, type StoryboardCheck} from './v2-storyboard-review';
import {matchesBoundOpening, v2OpeningQuestion} from './v2-opening';
import {v2ClaimErrors} from './v2-copy-claims';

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
  stage_trace?:StageTrace;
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
const peerVoice = '先用一句话收束核心拍法主线。达人刚看完原片，别按时间轴复述动作和台词。删掉讲解，同行少学什么？'
  + '从 buyer_delta 里找同组声画能核实的前后变化，如状态切换、换人上手、预期落差或前后参照。一句点破这一拍高明在哪，帮买家打消什么具体顾虑。'
  + '先用地道大马同行口语构思，再自然写出对应中文，不把中文分析句逐字翻成马来语。' + phrasing
  + '写透本组卖点、达人学哪个具体拍法、粉丝看什么做判断。不为短窗删关键信息，不为长窗凑字。多细节或有先后顺序时，尽量在 visual_emphasis.detail 点明同窗内可切换的 2–3 张关键帧 Fxxx。';
const openingVoice = '开场 hook 双语各用一句短句，用简短同品类对比留住同行。类目不清时用 produk sejenis，省略长商品名或品牌。'
  + '以“Sama-sama rakam …, kenapa video ni …?”同行口吻设问。代码只接入这支视频已核对的至多两项指标及明确发布后时长，不自行报数或添加判断。'
  + '无成绩时问为什么这条视频更能让人停下来看并愿意下单。禁止剧透第 1 组的镜头动作、画面内容或拍摄细节，去掉“一起拆解”式过渡。';
function sceneDirection(hook:string | undefined) {
  return hook ? '只在 uses_scene 为真且场景改变购买判断时点明它的作用，融入同一拍法。' : '只讲商品证据与拍法。';
}

const coreHighlights = '按买家对卖点的新增理解选2–4组，必要时5组。B 级补充项不得单独开组。动作、互动或音乐本身不算增量。'
  + '主观体验与形象联想只归当事人，不能写成商品属性或实测效果。保留判断变化的收句，按时序留白。';
const valueDirection = '逐项填 value_decisions。卖点由原声、画面、短标和旁白共同承担。viewingNotes 仅是初看草稿，事实只认同组原片帧拼图和转写原话。'
  + '有 A 级候选时，除末组 advanced_cta 外每组须保留 A 项。非核心补充项仅在改变拍摄决定时并入相邻组，否则用 dropped + secondary 引锚点舍弃。'
  + valueReasonGuide
  + '不凭同框猜关系、语气猜情绪、沉默推同意、反应推性能。笔记有无据细节或过度归因，全部字段删掉并标 corrected，说明依据，即使正文已避开也标。'
  + '从终稿本组中马旁白各摘1–3条定位卖点的最短连续短语填 evidence 和 evidence_ms，勿凑引文。evidence 只摘 narration_zh，evidence_ms 只摘 narration_ms，严禁复制原片 ASR。组号从1计。dropped 填原因，重复引等价组，否则组号0、前数组只填源锚点、后数组空。';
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
  + '仅补出新用途、具体产品属性或新购买依据才填 reframes。只改变聊天气氛或单纯感叹好闻、好看、点赞填 same_meaning，此时 closing_quote 只摘 previous_words 末段，原窗收在其完整词尾，译文和口播不带入后续感叹。话意不明填 unclear。observation 写出前后原话的差别。'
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
  + '已精修的健康组中马口播逐字保留。只局部修正事实、时序或帧窗边界、门禁及明显直译错误，对 cuts 标 unpolished:true 的组补齐口语和语气。' + styleAnchor
  + '① filming_decision：删掉讲解，达人下一条少学哪个具体拍摄决定？答不出就查是否只在报幕、应并组或舍弃。'
  + '② preserves_contrast：对照同组原帧原话，有笔记时参考从 buyer_delta 提取的 before 与 essentials，保住了哪处关键前后变化？点明丢失或重复、该补或删什么。'
  + '③ copy_check：查双语原意偏差、明显直译腔、中马语病与字词重复、泛评（如 lebih yakin 或更放心）、无据人群外推、破折号及短标违规。只局部修正问题词句，保留原句式角度，不整句推翻。'
  + '④ 同栏查归因、价格、功效、回应及单帧画面位置、持物和事实边界偏差，删去看不清的材质（如玻璃、纯棉）。'
  + '若无法从绑定帧可靠确认同框对象的左右或方位归属，只保留同框可见的色差或对比，不强填左右。两问都无问题填 ok。'
  + '以上问题须在 blueprint 中实质改掉再返回 revise。核对片尾对象和 limit。检查精简后是否删丢关键拍法或前后对照、有无事实偏差或残留空话，不因口播长于原片窗而削词。'
  + 'exchange_read 若给出 stop，独立成组时回放止于 stop（含已绑定的结果帧），原话只到 closing_quote，核正译文、口播和剪法，不引后续感叹。'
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

const chineseAudienceCondition =
  /如果\s*(?:你们?|您)\s*(?:(?:已经|曾经|曾|还没(?:有)?|尚未)\s*(?:(?:和|跟|与)我们\s*)?合作|(?:(?:和|跟|与)我们\s*)?合作过)/u;
const malayAudienceCondition =
  /\b(?:kalau|jika)\s+(?:(?:anda|korang|awak)\s+)?(?:(?:sudah|dah|belum)\s+(?:pernah\s+)?|pernah\s+)bekerjasama\b/iu;

const metricNumber = /(?:\bRM\s*\d|\d+(?:[.,]\d+)?\s*(?:[KM]\b|万|亿|次播放|件售出)|(?:播放量|销量|营收|tontonan|terjual)\s*\d)/iu;

type SecondaryField = 'visual_emphasis' | 'callout_labels';
type FieldError = {group:number; field:SecondaryField};

function validate(phase:'draft'|'review'|'polish', raw: unknown, dossier: V2SourceDossier,
  product: {name: string; category: string}, revision: V2Revision|undefined, words:ReturnType<typeof viewingWords>, edge?:ReturnType<typeof exchangeBoundary>) {
  // Draft and polish are checked before merging. An internal group may have lost its last duplicate label.
  if (phase==='review') assertShape(raw, blueprintSchema as Schema);
  const blueprint = structuredClone(raw) as V2Blueprint;
  const errors: string[] = [];
  const fieldErrors:FieldError[] = [];
  const copyErrors=new Map<number,string>();
  const exchangeErrors:string[]=[];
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
  if (metricNumber.test(hook.ms + ' ' + hook.zh) && (!dossier.metrics || !matchesBoundOpening(hook,resolved))) {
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
      copyErrors.set(i+1,errors.at(-1)!);
    };
    const failField = (field:SecondaryField, message:string) => {
      fieldErrors.push({group:i+1,field});
      fail(message);
      if (field === 'callout_labels') labelErrors.set(i+1,errors.at(-1)!);
    };
    const cap = revision ? undefined : sameMeaningEnd(edge,current.replay_window,fps);
    if (cap) {
      if (current.replay_window[1]>cap+(cap===edge?.frameEnd ? 0.005 : 1/fps)) {
        fail('同义回应不扩窗，请按原候选词尾核对原话、译文和口播，删除窗外内容');
        exchangeErrors.push(errors.at(-1)!);
      }
      const ids=current.sentence_ids.filter(id=>!dossier.sentences.some(s=>s.id===id && s.window[0]>=cap));
      if (ids.length) current.sentence_ids=ids;
      if (phase==='polish') current.replay_window[1]=snapEnd(cap);
    }
    const indexes = current.sentence_ids.map(id => dossier.sentences.findIndex(sentence => sentence.id === id));
    const [start, proposedEnd] = current.replay_window;
    const bound = revision?.replayEnds?.find(item => item.group === i);
    const end = bound?.seconds ?? cap ?? proposedEnd;
    if (bound && (end <= start || end > duration)) fail('人审回放终点超出合法时间窗');
    if (indexes.some((index, at) => index < 0 || at > 0 && index !== indexes[at - 1] + 1)) fail('原话须为 1–5 条登记的相邻句');
    else {
      const first = dossier.sentences[indexes[0]], last = dossier.sentences[indexes.at(-1)!];
      if (first.window[0] > end + 2 || last.window[1] < start - 2) fail('原话与回放窗不相邻');
      if (phase!=='polish' && !revision?.locked.includes(i)) {
        let from = Math.min(start, first.window[0]);
        if (start > first.window[0] && start < first.window[1]) {
          const cut = modelReplayStartCut(words, first.window, start, fps);
          from = cut.start;
          logViewing({stage:'replay_start',phase,group:i+1,proposedStart:start,sentenceStart:first.window[0],
            outcome:cut.outcome,deltaMs:cut.deltaMs});
        }
        let stop = bound ? snapStart(end) : snapEnd(end);
        if (!cap && !bound && proposedEnd < last.window[1]) {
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
  return {blueprint, errors, exchangeErrors, copyErrors, fieldErrors, labelErrors, labelReviewGroups, needsLabelReview:labelReviewGroups.size>0};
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
    const next = proposed.blueprint.groups[group-1];
    const [a,b] = prior.replay_window, [c,d] = next.replay_window;
    const overlap = Math.min(b,d) - Math.max(a,c);
    if (overlap < (Math.max(b,d) - Math.min(a,c)) / 2) return;
    if (prior.frame_id !== next.frame_id && !prior.sentence_ids.some(id => next.sentence_ids.includes(id))) return;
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
  return runStageStructuredCall('draft',request,signal,async scoped=>{
    const {raw:response,generationRetries} = await requestV2Draft(scoped,instruction,payload,draftSchema,signal,allowRetry);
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
          const invalid = 'blueprint_storyboard_shot_invalid:' + id;
          if (matches.length !== 1 || !sameStoryboardFrameIds(shot.frame_ids, frames.map(frame => frame.id))) {
            throw new V2PayloadError(invalid);
          }
          const issue = storyboardCopyIssue(shot.shot_ms);
          if (issue) throw new V2PayloadError(issue === 'invalid_copy' ? invalid : invalid + ':' + issue);
          return {...shot,shot_ms:shot.shot_ms.trim()};
        });
        storyboard={rows:storyboardPlan,shots};
      }
    }
    if (!wrapper) assertShape(raw,blueprintSchema as Schema);
    return {raw,hearing,storyboard,decisions:draft.decisions,generationRetries};
  });
}

export type DraftCheckpoint = Awaited<ReturnType<typeof requestDraft>>;

export async function generateV2Blueprint(input: {
  checkpoints?: StageCheckpoints; copyOnly?:boolean;
  dossier: V2SourceDossier; product: {name: string; category: string}; brief: string; signal: AbortSignal;
  revision?: V2Revision; request?: V2ModelRequest; policy?:V2RequestPolicy;
  storyboardPlan?: V2StoryboardPlan;
  reviewedStoryboard?: V2Storyboard;
  frozenBlueprint?: V2Generation;
  visualReview?: (candidate: Pick<V2Generation,'blueprint'|'storyboard'>) => Promise<V2VisualReview | undefined>;
}): Promise<V2Generation> {
  const {dossier, product, brief, revision, signal, frozenBlueprint, checkpoints} = input;
  const {background}=dossier;
  const saved = checkpoints?.saved;
  signal.throwIfAborted();
  const words = frozenBlueprint ? [] : viewingWords(dossier.transcription);
  const makeRequest=async()=>input.request ?? requestV2Structured(background ? async()=>{
    await background.join();
    return dossier.sheets;
  } : dossier.sheets, signal, frozenBlueprint ? undefined : dossier.viewingMedia,
    frozenBlueprint ? undefined : dossier.productReference, input.policy, await productAstra());
  let viewingNotes = frozenBlueprint ? undefined : saved?.notes;
  let live:V2ModelRequest|undefined;
  if (!viewingNotes && !frozenBlueprint && !input.copyOnly) {
    live=await makeRequest();
    background?.start();
    viewingNotes = await runStageStructuredCall('notes',live,signal,
      scoped=>requireViewingNotes(dossier,scoped,signal,words,input.policy?.allowRetry));
    await checkpoints?.save('notes',viewingNotes,live.routing?.trace);
  }
  await background?.join();
  signal.throwIfAborted();
  checkpoints?.bindCopy();
  if (saved?.review) return saved.review;
  const request = live ?? await makeRequest();
  const trace = request.routing?.trace;
  if (!live && saved) trace?.push(...saved.trace);
  const storyboardPlan=input.reviewedStoryboard ? undefined : input.storyboardPlan ?? dossier.storyboardPlan;
  const source = {product, brief, words, sentences:dossier.sentences,frames:dossier.frames.map(({id,seconds,frame})=>({id,seconds,frame})),
    duration: dossier.transcription.duration_seconds, has_opening_metrics: Boolean(dossier.metrics)};
  const storyboardFrames = storyboardPlan?.map(({id, range, frames}) => ({
    id, source_range_seconds: range, frame_ids: frames.map(frame => frame.id),
  }));
  if(frozenBlueprint&&!storyboardPlan)throw new V2PayloadError('blueprint_storyboard_recovery_plan_missing');
  const reviewedQuotes = revision?.replayEnds?.map(({group,seconds}) => ({
    group: group + 1, end_seconds: seconds,
    sentence: dossier.sentences.filter(s => s.window[0] < seconds && seconds < s.window[1])
      .map(s => sentenceThrough(s,seconds,dossier.transcription.words)),
  }));
  const opening = v2OpeningQuestion(product,dossier.metrics).ms;
  const turns = viewingNotes?.teaching_turns ?? [];
  const required_values = !revision && turns.length ? selectValues(turns,dossier.sentences,dossier.transcription.fps,opening) : [];
  const required = required_values.flatMap(span=>span.ids).filter(id=>turns.some(t=>t.candidate_id===id && t.priority==='A'));
  const scene = sceneDirection(viewingNotes?.format_hook);
  const omitted = revision ? undefined : unreadExchange(turns,dossier.sentences,words);
  const mainInput=frozenBlueprint?{storyboard_frames:storyboardFrames}
    :{source,examples,revision,reviewedQuotes,viewingNotes,unread_exchange:omitted && {...omitted,
      previous_words:words.filter(w=>w.window[0]>=omitted.previous[0] && w.window[1]<=omitted.previous[1])},
      ...(viewingNotes?.closing_cta.kind === 'crafted' ? {closing_cta_window:narrationWindow(viewingNotes.closing_cta.window)} : {}),
      ...(turns.length ? {
        required_values:required_values.map(({ids,sentence_ids,uses_scene})=>({ids,sentence_ids,uses_scene})),
        candidate_windows:turns.map(({candidate_id,window})=>({candidate_id,...narrationWindow(window)})),
      } : {}),...(storyboardFrames?{storyboard_frames:storyboardFrames}:{})};
  const draft = saved?.draft ?? await requestDraft(request,mainInput,signal,scene,turns.length,
    !!omitted,!!frozenBlueprint,storyboardPlan,input.policy?.allowRetry);
  if (!saved?.draft) await checkpoints?.save('draft',draft,trace);
  const {raw,hearing,generationRetries} = draft;
  const draftStoryboard = draft.storyboard ?? input.reviewedStoryboard;
  const edge=omitted && hearing?.reading==='same_meaning' ? exchangeBoundary(omitted,words,turns,hearing.closing_quote,dossier) : undefined;
  const original = frozenBlueprint ? {blueprint:frozenBlueprint.blueprint,errors:[],exchangeErrors:[],copyErrors:new Map<number,string>(),fieldErrors:[],
    labelErrors:new Map<number,string>(),labelReviewGroups:new Set<number>(),needsLabelReview:false}
    : validate('draft',raw,dossier,product,revision,words,edge);
  const payoff = hearing && hearing.reading!=='same_meaning' && omitted ? locateExchangePayoff(omitted.words,hearing.closing_quote) : undefined;
  const reviewedTurns = turns.map(turn =>
    hearing?.reading === 'reframes' && payoff && omitted && turn.window === omitted.previous
      ? {...turn,window:[turn.window[0],payoff.window[1]] as const,payoff_anchor:payoff.id,quote_window:payoff.window}
      : turn);
  const assess = (copy:V2Blueprint, choices:ValueDecision[], prior?:V2Group[]) => adjudicateValues(
    reviewedTurns,choices,copy.groups,words,dossier.sentences,required,prior);
  const draftValues = assess(original.blueprint,draft.decisions);
  const draftErrors = valueGroupErrors(draft.decisions,original.blueprint.groups,reviewedTurns);
  const visual = await input.visualReview?.({blueprint:original.blueprint,storyboard:draftStoryboard});
  const {checked,unpolished} = saved?.polish ? {
    checked:saved.polish.checkedBlueprint ? validate('polish',saved.polish.checkedBlueprint,dossier,product,revision,words,edge) : undefined,
    unpolished:saved.polish.unpolished,
  } : await polishCopy({reviewed:original.blueprint, draftLabels:original, values:draftValues,
    frozen:!!frozenBlueprint, locked:revision?.locked ?? [], dossier, request, signal, allowRetry:input.policy?.allowRetry,
    validate:copy=>validate('polish',copy,dossier,product,revision,words),
    acceptsPicture:visual ? copy=>visual.accepts({blueprint:copy,storyboard:draftStoryboard}) : undefined});
  if (!saved?.polish) await checkpoints?.save('polish',{checkedBlueprint:checked?.blueprint ?? null,unpolished},trace);
  // A snapped draft no longer reveals that its quote extended out of bounds. Only review can clear that issue.
  const initial = checked ? {...checked,errors:[...checked.errors,...original.exchangeErrors]} : original;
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
  const result = await runStageStructuredCall<V2Generation>('review',request,signal,(scoped,decline)=>observeCopyReview(!!frozenBlueprint, async observation => {
    let storyboard = draftStoryboard;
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
        ...(hearing && omitted ? {exchange_read:{closing_quote:edge?.closing_quote ?? (hearing.reading==='same_meaning'?'none':hearing.closing_quote),
          payoff, stop:edge?.frameEnd ?? edge?.stop, previous:omitted.previous}} : {}),
        replay_context:replay && {...replay,cuts:replay.cuts.map((cut,i)=>unpolished.includes(i+1)?{...cut,unpolished:true}:cut)},
        value_gaps:replay && valueGaps(reviewedTurns,replay.turn_coverage,words,dossier.sentences,
          reviewed.groups,[...(revision?.locked ?? []),...fixedEnds],{frames:dossier.frames,fps:dossier.transcription.fps}),
      };
      const responseSchema = object({...schema.properties,...decisionSchema(reviewedTurns.length)});
      const ordered = frozenBlueprint ? responseSchema : {...responseSchema,propertyOrdering:responseSchema.required};
      const response = await requestV2Review(scoped, instruction, {...reviewCopy,
        首稿代码校验问题:[...initial.errors,...draftErrors],visual_stages:visual?.stages,
        ...(storyboardPlan?{storyboard_frames:storyboardFrames,storyboard_shots:storyboard!.shots}:{}),
      },ordered,visual?.images,signal,input.policy?.allowRetry);
      const {copy:result, decisions:choices, targetRows} = splitValueDecisions(response,reviewedTurns.length);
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
      let proposed = verdict === 'revise' && !frozenBlueprint ? validate('review',blueprint,dossier,product,revision,words,edge) : null;
      const recovery = proposed?.errors.length && blueprint ? restoreSecondaryFields(initial,proposed,blueprint) : undefined;
      if (recovery) proposed = validate('review',recovery.copy,dossier,product,revision,words,edge);
      if (proposed) proposed.errors.push(...reviewStructureErrors(targetRows, proposed.blueprint.groups, note,
        !revision && viewingNotes?.closing_cta.kind === 'crafted' && initial.blueprint.groups.some(g => g.stage === 'advanced_cta'),reviewedTurns));
      const retainedErrors = targetRows.length ? valueGroupErrors(targetRows,initial.blueprint.groups,reviewedTurns) : draftErrors;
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
        const keep = !draftErrors.length && !original.errors.length && !original.needsLabelReview
          && protectsDraft(draftValues,revised)
          && estimateLongestCut(original.blueprint.groups,opening,endings) <= 180
          && await acceptsPicture(original.blueprint);
        if (keep) {
          logViewing({stage:'review_rejection',candidate:['protects_draft'],draft:original.errors});
          decline('protects_draft');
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
        else if (verdict === 'retain' && !initial.errors.length && !retainedErrors.length) {
          values = assess(initial.blueprint,choices);
          review = {status:'retained',note};
        }
        else {
          if (!proposed && !retainedErrors.length) observation.reason = 'initial_invalid';
          const rejection = proposed && !proposed.errors.length ? '改稿与已审视觉计划不一致' : '首稿仍有校验问题';
          review = {status:'unavailable',issue:proposed?'revision_rejected':'invalid_response',note:(proposed?.errors ?? retainedErrors).join('，') || rejection};
        }
      }
      if (review.status==='unavailable') {
        logViewing({stage:'review_rejection',candidate:proposed?.errors.length?proposed.errors:[observation.reason],draft:original.errors});
        decline(observation.reason);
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
      if (observation.reason!=='visual_check_failed') reviewFailure(error,decline,original.errors);
      const interrupted = error instanceof V2TransportError || error instanceof TypeError && observation.reason==='request_failed';
      if (storyboardPlan && interrupted && !draftErrors.length && !initial.errors.length && !initial.needsLabelReview && !frozenBlueprint) {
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
    if (review.status === 'unavailable' && checked) {
      if (!initial.errors.length && !initial.needsLabelReview) values = assess(initial.blueprint,draft.decisions);
      else if (!original.errors.length && !original.needsLabelReview) final = original;
    }
    const errors = review.status==='unavailable' ? [...final.errors,...draftErrors] : final.errors;
    if (errors.length) throw new V2PayloadError('blueprint_v2_validation:' + errors.join('，'));
    if (final.needsLabelReview && review.status === 'unavailable') throw new V2PayloadError('blueprint_numeric_callout_visual_review_required');
    if (reviewedTurns.length) {
      review = {...review,values,valueQuestions:valueQuestions(values)};
      logValueDecisions(values);
    }
    return {blueprint:final.blueprint,review,generationRetries,...(request.routing?{stage_trace:request.routing.trace}:{}),
      ...(frozenBlueprint?.viewingNotesDegraded?{viewingNotesDegraded:true as const}:{}),...(storyboard?{storyboard}:{}),...(visualReview?{visualReview}:{})};
  }),result=>result.review.status);
  await checkpoints?.save('review',result,trace);
  return result;
}
