import {checkCalloutEvidence} from './v2-callout-evidence';
import {teachingCopyKey} from '../../src/clipmentor/teaching-selection';
import {teachingCaptionLines} from '../../src/clipmentor/teaching-caption-cards';
import type {V2Bilingual, V2Group} from './v2-blueprint-generator';
import {v2ClaimErrors} from './v2-copy-claims';
import {windowBudget,narrationWordLimit,narrationWords} from './v2-viewing-evidence';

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
    const evidence = checkCalloutEvidence(normalized, quotes, group.visible_action);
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

type Narration = Pick<V2Group,'narration_ms'|'narration_zh'> & {replay_window:readonly [number,number]};
export function v2GroupErrors({narration_ms,narration_zh,replay_window}:Narration) {
  const errors = v2ClaimErrors({ms: narration_ms, zh: narration_zh});
  const {min_words,safe_max_words}=windowBudget(replay_window);
  const words=narrationWords(narration_ms);
  // Window capacity is reviewed separately by the picture gate. The absolute ceiling always applies.
  if (words<min_words || words>narrationWordLimit) errors.push(`马来语口播需为 ${min_words}–${narrationWordLimit} 词，当前窗建议不超过 ${safe_max_words} 词`);
  if(teachingCaptionLines(narration_ms).some(page=>Array.from(page).length>48))
    errors.push('口播有无法原样放进分页字幕的超长词，请在蓝图人审前处理');
  return errors;
}
