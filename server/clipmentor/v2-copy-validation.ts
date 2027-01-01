import {checkCalloutEvidence} from './v2-callout-evidence';
import {teachingCopyKey} from '../../src/clipmentor/teaching-selection';
import {teachingCaptionLines} from '../../src/clipmentor/teaching-caption-cards';
import type {V2Bilingual, V2Blueprint, V2Group, V2Revision} from './v2-blueprint-generator';
import {invalidV3TimingOrCamera,v2ClaimErrors} from './v2-copy-claims';
import type {V2SourceDossier} from './v2-source-dossier';
import {teachingMotionPlan} from './v2-teaching-motion';
import {sentenceThrough} from './v2-replay-end';
import {matchesBoundOpening, v2OpeningQuestion} from './v2-opening';
import {hasEmptyResultClaim} from './v2-viewing-notes';
import {logViewing} from './v2-viewing-trace';
import {narrationWindow,narrationWordLimit,narrationWords,modelReplayCut,modelReplayStartCut,replayFrameStart,
  sameMeaningEnd,type viewingWords,type exchangeBoundary} from './v2-viewing-evidence';

export function v2PeerVoiceErrors({ms, zh}: V2Bilingual) {
  const errors: string[] = [];
  if (/一起拆解|拆解原作者的|表达节奏/u.test(zh)||/\b(?:bedah rentak|susunan struktur)\b/iu.test(ms)) {
    errors.push('口播须直接讲原片动作，去掉元分析套话');
  }
  if (/(?:^|[，。！？；,!?;.])\s*(?:顺着讲|(?:接着|然后)[，,]?\s*[她他])/u.test(zh)) {
    errors.push('中文口播须去掉机械接续填充词');
  }
  return errors;
}

export function v2TeachingErrors(group: V2Group, quotes: string[]) {
  const errors = v2PeerVoiceErrors({ms: group.narration_ms, zh: group.narration_zh});
  const labelErrors:string[] = [];
  const captionCopy=new Set(teachingCaptionLines(group.narration_ms).map(teachingCopyKey));
  group.callout_labels=group.callout_labels.filter(label=>{
    const key=teachingCopyKey(label);
    if (captionCopy.has(key)) return false;
    captionCopy.add(key);
    return true;
  });
  let needsLabelReview = false;
  for (const label of group.callout_labels) {
    const normalized = label.normalize('NFKC');
    const words = normalized.match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu) ?? [];
    if (words.length < 2 || words.length > 5 || /[\p{Script=Han}\r\n]/u.test(label) || Array.from(label).length > 36)
      labelErrors.push('画面短标签须为 2–5 个马来语词，限 36 字符且不可含中文或换行');
    const evidence = checkCalloutEvidence(normalized, quotes, group.visible_action, undefined, 'v2');
    if (evidence.kind === 'invalid') labelErrors.push(evidence.message);
    needsLabelReview ||= evidence.kind === 'review_frame';
    labelErrors.push(...v2ClaimErrors({ms:label,zh:''}));
  }
  if (Array.from(group.design_why_zh.trim()).length > 20) errors.push('审稿卡片标题 design_why_zh 不得超过 20 字');
  if (teachingCopyKey(group.design_why_zh) === teachingCopyKey(group.narration_zh)) {
    errors.push('教学要点不可复述整句中文口播，请写可复用的拍法');
  }
  return {errors, labelErrors, needsLabelReview};
}

// Compilation and local re-signing must agree on the evidence for both states in this window.
export function v3CalloutErrors(labels: readonly string[], quotes: string[], visibleAction: string,
  state: NonNullable<Parameters<typeof checkCalloutEvidence>[3]>) {
  const errors: string[] = [];
  if (labels.length < 1 || labels.length > 2) errors.push('短标数量错误');
  for (const label of labels) {
    if (!/^\S+(?:\s+\S+){1,4}$/u.test(label.trim()) || /[\p{Script=Han}\r\n]/u.test(label))
      errors.push('短标须为 2–5 词，且不可含中文或换行');
    const evidence = checkCalloutEvidence(label.normalize('NFKC'), quotes, visibleAction, state);
    if (evidence.kind === 'invalid') errors.push(evidence.message);
    errors.push(...v2ClaimErrors({ms:label, zh:''}));
  }
  return errors;
}

type Narration = Pick<V2Group,'narration_ms'|'narration_zh'> & {replay_window:readonly [number,number]};
export function v2GroupErrors({narration_ms,narration_zh,replay_window}:Narration,mode:'v2'|'v3'='v2') {
  const errors = v2ClaimErrors({ms: narration_ms, zh: narration_zh});
  const {min_words}=narrationWindow(replay_window);
  const words=narrationWords(narration_ms);
  if(!narration_zh.trim()||!narration_ms.trim())errors.push('口播不可为空');
  if(mode==='v3'&&[narration_zh,narration_ms].some(invalidV3TimingOrCamera))errors.push('教学口播不可报秒或断言物理机位');
  if (mode==='v2'&&(words<min_words || words>narrationWordLimit)) errors.push(`马来语口播需为 ${min_words}–${narrationWordLimit} 词`);
  if(teachingCaptionLines(narration_ms).some(page=>Array.from(page).length>48))
    errors.push('口播有无法原样放进分页字幕的超长词，请在蓝图人审前处理');
  return errors;
}

const chineseAudienceCondition =
  /如果\s*(?:你们?|您)\s*(?:(?:已经|曾经|曾|还没(?:有)?|尚未)\s*(?:(?:和|跟|与)我们\s*)?合作|(?:(?:和|跟|与)我们\s*)?合作过)/u;
const malayAudienceCondition =
  /\b(?:kalau|jika)\s+(?:(?:anda|korang|awak)\s+)?(?:(?:sudah|dah|belum)\s+(?:pernah\s+)?|pernah\s+)bekerjasama\b/iu;

const metricNumber = /(?:\bRM\s*\d|\d+(?:[.,]\d+)?\s*(?:[KM]\b|万|亿|次播放|件售出)|(?:播放量|销量|营收|tontonan|terjual)\s*\d)/iu;

export function validateV3Ending(line:{ms:string;zh:string}) {
  if(!line.ms.trim()||!line.zh.trim()||chineseAudienceCondition.test(line.zh)||malayAudienceCondition.test(line.ms)||
    metricNumber.test(line.ms+' '+line.zh)||v2ClaimErrors(line).length||teachingCaptionLines(line.ms).some(x=>[...x].length>48))
    throw Error('片尾必须是可排版的双语邀请，不得自填业绩、保证效果或添加受众条件句。');
}

const sentences = new Intl.Segmenter('zh',{granularity:'sentence'});
function mainlineError(value:string|undefined, min:number, max:number) {
  const line = value?.trim() ?? '';
  const length = Array.from(line).length;
  if (length<min || length>max || /[\r\n]/u.test(line) || [...sentences.segment(line)].length!==1)
    return `须为 ${min}–${max} 字符的单句`;
  if (line.includes('—') || hasEmptyResultClaim(line)) return '须写具体拍法，禁用破折号和空泛结果评语';
}

type SecondaryField = 'visual_emphasis' | 'callout_labels';
type FieldError = {group:number; field:SecondaryField};

export function validate(phase:'draft'|'review'|'polish', raw: unknown, dossier: V2SourceDossier,
  product: {name: string; category: string}, revision: V2Revision|undefined, words:ReturnType<typeof viewingWords>, edge?:ReturnType<typeof exchangeBoundary>) {
  // The draft and review envelopes already enforce shape. Merged labels can be empty after deduplication.
  const blueprint = structuredClone(raw) as V2Blueprint;
  const errors: string[] = [];
  const fieldErrors:FieldError[] = [];
  const copyErrors=new Map<number,string>();
  const exchangeErrors:string[]=[];
  if (revision) {
    if (revision.current.mainline_zh !== undefined) blueprint.mainline_zh = revision.current.mainline_zh;
    if ((revision.locked.length || revision.preserveDelivery) && blueprint.groups.length !== revision.current.groups.length) {
      errors.push('范围返修须保持组数');
    }
    if (revision.preserveDelivery || revision.groupOpinionsOnly) {
      blueprint.opening = structuredClone(revision.current.opening);
      blueprint.endings = structuredClone(revision.current.endings);
    }
    blueprint.groups = blueprint.groups.map((group, i) => {
      const prior = revision.current.groups[i];
      if (revision.locked.includes(i)) return structuredClone(prior);
      return group;
    });
  }
  const lineError = mainlineError(blueprint.mainline_zh,12,50);
  if (lineError) errors.push('mainline_zh ' + lineError);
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
    // A locked group from an older document has no role to rewrite.
    if (current.mainline_role!==undefined || !revision?.locked.includes(i)) {
      const roleError = mainlineError(current.mainline_role,6,30);
      if (roleError) fail('mainline_role ' + roleError);
      else if (i>0 && current.mainline_role?.trim()===blueprint.groups[i-1].mainline_role?.trim())
        fail('mainline_role 不得与上一组重复');
    }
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
export function restoreSecondaryFields(initial:ReturnType<typeof validate>, proposed:ReturnType<typeof validate>, raw:V2Blueprint) {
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
