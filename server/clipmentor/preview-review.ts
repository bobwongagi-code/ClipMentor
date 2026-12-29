import { claimEvidenceInstruction, claimEvidenceKinds, claimEvidenceLimits } from '../../shared/clipmentor-claim-evidence';
import { narrationSentences, reviewWords as phraseWords } from '../../shared/voice-word-timing';
import type { SpeechWindow, PreviewSourceEntry } from './preview-speech-windows';
import { createHash } from 'node:crypto';
import { echoesMediaSecret, videoRequestDigest, videoInput, VIDEO_URL_MAX_BYTES, VIDEO_REQUEST_MAX_BYTES, type VideoInput } from './video-input';
import { PREVIEW_REVIEW_TIMEOUT_MS } from '../../shared/clipmentor-preview-deadline';

// Conservative Rootify route bounds. Larger official API limits do not prove gateway support.
export const EXTERNAL_VIDEO_URL_MAX_BYTES = VIDEO_URL_MAX_BYTES;
export const INLINE_REQUEST_MAX_BYTES = VIDEO_REQUEST_MAX_BYTES;
export const PREVIEW_REVIEW_MODEL = 'gemini-3.8-flash';
export const PREVIEW_REVIEW_ENDPOINT = `https://rootifyaiapi.rootifyglobal.com/v1beta/models/${PREVIEW_REVIEW_MODEL}:generateContent`;
// Five focus points plus unit receipts exceeded 8192 shared thought/output tokens in a real run.
// Keep new continuous preview reviews aligned with the Blueprint V2 output budget.
export const PREVIEW_REVIEW_MAX_OUTPUT_TOKENS = 12_288;
export const PREVIEW_REVIEW_VERSION = 'teaching-evidence-v1';

export interface PreviewFocus {
  point_id: string;
  teaching_goal_zh: string;
  product_relevance: string;
  approved_connection?: string;
  filming_conditions?: string[];
}
interface PreviewCue {
  text:string;
  phase:'original'|'explanation';
  narration?:string[];
  output_ranges?:Array<[number,number]>;
}
export interface PreviewReferenceText {
  channel: 'narration' | 'annotation';
  start_seconds: number;
  end_seconds: number;
  text: string;
}
export interface PreviewReviewInput {
  duration_seconds: number;
  claim_review?: 'source-claims-v1';
  speech_windows?: SpeechWindow[];
  source_entries?: PreviewSourceEntry[];
  points: PreviewFocus[];
  units: Array<{ unit_id: string; point_ids: string[]; output_range_seconds?: [number, number];
    approved_claims?: Array<{kind:(typeof claimEvidenceKinds)[number];quote:string;anchor?:'speech_onset'|'source_entry';
      line_narration?:string;source_frame?:{source_hash:string;seconds:number};
      earlier_playback?:Array<{source_unit:string;source_hash:string;source_frame:number;output_seconds:number|null}>}>;
    approved_teaching_ranges?: Array<[number, number]>;
    approved_narration?: string[];
    approved_cues?: PreviewCue[] }>;
  reference_text: PreviewReferenceText[];
  check_blueprint_alignment?: true;
  visual_criteria?: Array<{point_id:string;quote:string;question:string;pictureStage?:string;fileName:string;seconds:number;base64:string}>;
}
export interface ReviewReceipt {
  start_seconds: number;
  end_seconds: number;
  channel: 'original' | 'narration' | 'annotation' | 'visual_organization';
  observed: string;
  quote?: string;
}
type FindingState = 'supported' | 'not_supported' | 'insufficient_evidence';
interface Finding {
  status: FindingState;
  reasoning: string;
  evidence: ReviewReceipt[];
}
export interface PreviewTeachingJudgment {
  coverage: Array<{ point_id: string; depiction: ReviewReceipt[]; teaching: Finding }>;
  continuity: Array<{
    unit_id: string;
    point_ids: string[];
    previous: ReviewReceipt[];
    current: ReviewReceipt[];
    relation: 'continuation' | 'recap' | 'new_information';
    narrative: Finding;
    teaching: Finding;
  }>;
  blueprint_alignment?: Finding;
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
const textList = (v:unknown):v is string[] => Array.isArray(v)&&v.every(text);
const hash = (v: string | Uint8Array) => createHash('sha256').update(v).digest('hex');
const normalize = (v: string) => v.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]+/gu, '');
const range = (v: Record<string, unknown>, duration: number, observation=false) => typeof v.start_seconds === 'number'
  && typeof v.end_seconds === 'number' && Number.isFinite(v.start_seconds) && Number.isFinite(v.end_seconds)
  && v.start_seconds >= 0 && v.start_seconds < duration && v.end_seconds > v.start_seconds
  && v.end_seconds <= (observation ? Math.max(duration,Number(duration.toFixed(2))) : duration);

function validNativeStrip(strip:unknown):strip is PreviewSourceEntry['native_strip'] {
  return object(strip)&&typeof strip.fps==='number'&&Number.isFinite(strip.fps)&&strip.fps>0&&strip.fps<=120
    &&[strip.first_frame,strip.onset_frame,strip.last_frame,strip.columns].every(Number.isSafeInteger)
    &&Number(strip.first_frame)>=0&&Number(strip.first_frame)<=Number(strip.onset_frame)&&Number(strip.onset_frame)<=Number(strip.last_frame)
    &&Number(strip.columns)>=1&&text(strip.base64)&&strip.base64.length<=2_000_000&&/^[A-Za-z0-9+/]+={0,2}$/.test(strip.base64);
}

export function validatePreviewReviewInput(value: unknown): PreviewReviewInput {
  if (!object(value) || typeof value.duration_seconds !== 'number' || !Number.isFinite(value.duration_seconds)
    || value.duration_seconds <= 0 || !Array.isArray(value.points) || !value.points.length
    || !Array.isArray(value.units) || !value.units.length || !Array.isArray(value.reference_text)) throw new Error('Invalid preview review input');
  const ids = new Set<string>();
  const alignment=value.check_blueprint_alignment===true;
  if(value.check_blueprint_alignment!==undefined&&!alignment)throw Error('Invalid preview blueprint alignment flag');
  for (const point of value.points) {
    if (!object(point) || !text(point.point_id) || ids.has(point.point_id)
      || !text(point.teaching_goal_zh) || !text(point.product_relevance)) throw new Error('Invalid or duplicate focus point');
    if(alignment&&((point.approved_connection!==undefined&&!text(point.approved_connection))
      ||(point.filming_conditions!==undefined&&!textList(point.filming_conditions))))throw Error('Invalid approved teaching conditions');
    ids.add(point.point_id);
  }
  for (const reference of value.reference_text) {
    if (!object(reference) || !(typeof reference.channel === 'string' && ['narration', 'annotation'].includes(reference.channel))
      || !range(reference, value.duration_seconds) || !text(reference.text)) throw new Error('Invalid reference text');
  }
  if(value.claim_review!==undefined&&value.claim_review!=='source-claims-v1')throw Error('Invalid claim review version');
  const units = new Set<string>();
  for (const unit of value.units) {
    if (!object(unit) || !text(unit.unit_id) || units.has(unit.unit_id) || !Array.isArray(unit.point_ids)
      || !unit.point_ids.length || !unit.point_ids.every((id) => typeof id === 'string' && ids.has(id))) throw new Error('Invalid review unit');
    if (unit.output_range_seconds !== undefined && (!Array.isArray(unit.output_range_seconds) || unit.output_range_seconds.length !== 2
      || !range({ start_seconds: unit.output_range_seconds[0], end_seconds: unit.output_range_seconds[1] }, value.duration_seconds))) throw new Error('Invalid unit output range');
    if(alignment&&!unit.unit_id.startsWith('delivery/')&&unit.output_range_seconds===undefined)throw Error('Approved teaching unit requires an output range');
    const outputRange=unit.output_range_seconds as [number,number]|undefined;
    const validRanges=(ranges:unknown)=>ranges===undefined||!!outputRange&&Array.isArray(ranges)&&ranges.length>0
      &&ranges.every(s=>Array.isArray(s)&&s.length===2&&s.every(n=>typeof n==='number'&&Number.isFinite(n))
        &&s[0]>=outputRange[0]&&s[1]<=outputRange[1]&&s[1]>s[0]);
    if(alignment&&((unit.approved_narration!==undefined&&!textList(unit.approved_narration))||!validRanges(unit.approved_teaching_ranges)))
      throw Error('Invalid approved teaching ranges or narration');
    const claims=unit.approved_claims;
    if(claims!==undefined&&(value.claim_review!=='source-claims-v1'||!Array.isArray(claims)||!claims.every(c=>object(c)
      &&claimEvidenceKinds.some(kind=>kind===c.kind)&&text(c.quote)&&(c.line_narration===undefined||text(c.line_narration)&&c.line_narration.includes(c.quote))
      &&(c.source_frame===undefined||object(c.source_frame)&&typeof c.source_frame.source_hash==='string'&&/^[a-f0-9]{64}$/.test(c.source_frame.source_hash)
        &&typeof c.source_frame.seconds==='number'&&Number.isFinite(c.source_frame.seconds)&&c.source_frame.seconds>=0)
      &&(c.earlier_playback===undefined||Array.isArray(c.earlier_playback)&&c.earlier_playback.every(p=>object(p)&&text(p.source_unit)
        &&typeof p.source_hash==='string'&&/^[a-f0-9]{64}$/.test(p.source_hash)&&Number.isSafeInteger(p.source_frame)&&Number(p.source_frame)>=0
        &&(p.output_seconds===null||typeof p.output_seconds==='number'&&p.output_seconds>=0&&p.output_seconds<Number(value.duration_seconds))))
      &&(c.anchor===undefined||c.kind==='timing'&&['source_entry','speech_onset'].includes(String(c.anchor))))))throw Error('Invalid frozen claims');
    const cues=unit.approved_cues;
    if(alignment&&cues!==undefined&&(!Array.isArray(cues)||!cues.every(c=>object(c)&&text(c.text)
      &&(c.phase==='original'||c.phase==='explanation')&&(c.narration===undefined||textList(c.narration))&&validRanges(c.output_ranges))))
      throw Error('Invalid approved teaching cues');
    units.add(unit.unit_id);
  }
  // Whitelist fields: author reasons, expected verdicts and prior reviews never enter the prompt.
  const visual=value.visual_criteria;
  if(visual!==undefined&&(!Array.isArray(visual)||!visual.length||visual.length>4||new Set(visual.map(v=>object(v)?v.point_id:null)).size!==visual.length
    ||!visual.every(v=>object(v)&&typeof v.point_id==='string'&&v.point_id.startsWith('delivery/criterion/')&&ids.has(v.point_id)
      &&(v.pictureStage===undefined||text(v.pictureStage)&&v.pictureStage.length<=80)&&text(v.quote)&&v.quote.length<=1000&&text(v.question)&&v.question.length<=300&&text(v.fileName)&&v.fileName.length<=240
      &&typeof v.seconds==='number'&&Number.isFinite(v.seconds)&&v.seconds>=0&&text(v.base64)&&v.base64.length<=1_500_000&&/^[A-Za-z0-9+/]+={0,2}$/.test(v.base64))))
    throw Error('Invalid preview visual criteria');
  const speech=value.speech_windows;
  if(speech!==undefined&&(!Array.isArray(speech)||!speech.every(w=>{
    if(!object(w)||!Number.isInteger(w.reference_index)||typeof w.voice_sha256!=='string'||!/^[a-f0-9]{64}$/.test(w.voice_sha256))return false;
    const ref=(value.reference_text as PreviewReferenceText[])[Number(w.reference_index)];
    const strip=w.native_strip;
    if(strip!==undefined&&!validNativeStrip(strip))return false;
    return ref?.channel==='narration'&&typeof w.start_seconds==='number'&&typeof w.onset_seconds==='number'&&typeof w.end_seconds==='number'
      &&w.start_seconds>=ref.start_seconds&&w.start_seconds<=w.onset_seconds&&w.onset_seconds<w.end_seconds&&w.end_seconds<=ref.end_seconds
      &&typeof w.voice_onset_seconds==='number'&&Number.isFinite(w.voice_onset_seconds)&&w.voice_onset_seconds>=0
      &&(w.basis==='reported_word'||w.basis==='sentence_candidate')&&text(w.opening)&&(w.basis!=='reported_word'||Number.isSafeInteger(w.word_index)&&Number(w.word_index)>=0);
  }))) throw Error('Invalid rendered speech evidence');
  const entries=value.source_entries;
  if(entries!==undefined&&(!Array.isArray(entries)||!entries.every(e=>object(e)&&text(e.unit_id)&&units.has(e.unit_id)
    &&typeof e.output_seconds==='number'&&e.output_seconds>=0&&e.output_seconds<Number(value.duration_seconds)
    &&text(e.quote)&&validNativeStrip(e.native_strip))))throw Error('Invalid source entry evidence');
  return { duration_seconds: value.duration_seconds,
    points: value.points.map((p) => ({ point_id: p.point_id, teaching_goal_zh: p.teaching_goal_zh, product_relevance: p.product_relevance,
      ...(alignment&&p.approved_connection!==undefined?{approved_connection:p.approved_connection}:{}),
      ...(alignment&&p.filming_conditions!==undefined?{filming_conditions:[...p.filming_conditions]}:{}) })),
    units: value.units.map((u) => ({ unit_id: u.unit_id, point_ids: [...u.point_ids], ...(u.output_range_seconds === undefined ? {} : { output_range_seconds: [...u.output_range_seconds] as [number, number] }),
      ...(u.approved_claims?{approved_claims:u.approved_claims.map((c:NonNullable<PreviewReviewInput['units'][number]['approved_claims']>[number])=>({kind:c.kind,quote:c.quote,...(c.anchor?{anchor:c.anchor}:{}),
        ...(c.line_narration?{line_narration:c.line_narration}:{}),...(c.source_frame?{source_frame:{source_hash:c.source_frame.source_hash,seconds:c.source_frame.seconds}}:{}),
        ...(c.earlier_playback?{earlier_playback:c.earlier_playback.map(p=>({source_unit:p.source_unit,source_hash:p.source_hash,source_frame:p.source_frame,output_seconds:p.output_seconds}))}:{})}))}:{}),
      ...(alignment&&u.approved_teaching_ranges?{approved_teaching_ranges:u.approved_teaching_ranges.map((r:[number,number])=>[...r] as [number,number])}:{}),
      ...(alignment&&u.approved_narration?{approved_narration:[...u.approved_narration]}:{}),
      ...(alignment&&u.approved_cues?{approved_cues:u.approved_cues.map((c:PreviewCue)=>({text:c.text,phase:c.phase,
        ...(c.narration?{narration:[...c.narration]}:{}),...(c.output_ranges?{output_ranges:c.output_ranges.map(([start,end]):[number,number]=>[start,end])}:{})}))}:{}) })),
    reference_text: value.reference_text.map((r) => ({ channel: r.channel, start_seconds: r.start_seconds,
      end_seconds: r.end_seconds, text: r.text })),
    ...(Array.isArray(visual)?{visual_criteria:visual.map(v=>({point_id:v.point_id,quote:v.quote,question:v.question,...(v.pictureStage===undefined?{}:{pictureStage:v.pictureStage}),fileName:v.fileName,seconds:v.seconds,base64:v.base64}))}:{}),
    ...(Array.isArray(entries)?{source_entries:entries.map(e=>({unit_id:e.unit_id,quote:e.quote,output_seconds:e.output_seconds,native_strip:e.native_strip}))}:{}),
    ...(value.claim_review==='source-claims-v1'?{claim_review:'source-claims-v1' as const}:{}),
    ...(Array.isArray(speech)?{speech_windows:speech.map(w=>({reference_index:w.reference_index,voice_sha256:w.voice_sha256,
      voice_onset_seconds:w.voice_onset_seconds,start_seconds:w.start_seconds,onset_seconds:w.onset_seconds,end_seconds:w.end_seconds,basis:w.basis,opening:w.opening,...(w.word_index===undefined?{}:{word_index:w.word_index}),...(w.native_strip?{native_strip:{fps:w.native_strip.fps,first_frame:w.native_strip.first_frame,onset_frame:w.native_strip.onset_frame,last_frame:w.native_strip.last_frame,columns:w.native_strip.columns,base64:w.native_strip.base64}}:{})}))}:{}),
    ...(alignment?{check_blueprint_alignment:true as const}:{}) };
}

export function assertExternalVideoUrlSize(bytes: number): void {
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > EXTERNAL_VIDEO_URL_MAX_BYTES) {
    throw new Error('External video URL exceeds the documented 15MB limit; use bounded inline input or an explicitly supported file-upload route');
  }
}

export function previewBlueprintAlignmentDigest(input:PreviewReviewInput) {
  if(!input.check_blueprint_alignment)return undefined;
  const {visual_criteria,speech_windows: _renderEvidence,source_entries:_entryEvidence,...approved}=validatePreviewReviewInput(input);
  const criteria=new Set(visual_criteria?.map(c=>c.point_id));
  return hash(JSON.stringify({...approved,
    points:approved.points.filter(p=>!criteria.has(p.point_id)),
    units:approved.units.filter(u=>!u.point_ids.every(id=>criteria.has(id)))}));
}

/** Missing review evidence needs inspection before another edit. A repeated
 * substantive finding is identified by what was reported, not the new MP4 hash. */
export function previewAlignmentFindingKeys(receipt:unknown){
  if(!object(receipt)||!object(receipt.effective_review)||!text(receipt.effective_review.blueprint_alignment_input_sha256))return [];
  const result=receipt.result,judgment=object(result)?result.judgment:undefined;
  if(!object(judgment))return [];
  const key=(id:unknown,report:unknown)=>{
    if(!text(id)||!object(report)||report.status!=='not_supported'||!text(report.reasoning)||!Array.isArray(report.evidence))return [];
    return [hash(JSON.stringify([id,report.reasoning,report.evidence.map(e=>object(e)?[e.channel,e.observed,e.quote]:null)]))];
  };
  return [
    ...key('blueprint_alignment',judgment.blueprint_alignment),
    ...(Array.isArray(judgment.coverage)?judgment.coverage.flatMap(p=>object(p)?key(p.point_id,p.teaching):[]):[]),
    ...(Array.isArray(judgment.continuity)?judgment.continuity.flatMap(u=>object(u)?key(u.unit_id,u.teaching):[]):[]),
  ];
}

export function previewReceiptFailure(receipt:unknown):string|undefined{
 if(!object(receipt)||!object(receipt.result))return;
 const result=receipt.result;
 if((Array.isArray(result.finish_reasons)&&(result.finish_reasons.length!==1||result.finish_reasons[0]!=='STOP'))
  ||(Array.isArray(result.issues)&&result.issues.includes('incomplete_generation')))
  return 'preview_review_incomplete_generation';
 if(Array.isArray(result.issues)&&result.issues.includes('invalid_judgment_schema'))
  return 'preview_review_invalid_judgment_schema';
}

/** Only an evidenced negative finding under the current manifest can authorize editing. */
export function previewReviewRepairBlock(receipt:unknown):string|undefined{
 const failure=previewReceiptFailure(receipt);
 if(failure)return failure;
 if(!object(receipt)||!object(receipt.result)||!object(receipt.effective_review))return 'preview_review_evidence_unverified';
 const result=receipt.result,gate=receipt.effective_review;
 const issues=result.issues,blockers=gate.blockers;
 const negative=(issue:unknown):issue is string=>typeof issue==='string'&&issue.endsWith(':not_supported');
 if(!Array.isArray(issues)||!Array.isArray(blockers)||gate.manifest_binding!=='frozen_at_request'
  ||!Array.isArray(result.finish_reasons)||result.finish_reasons.length!==1||result.finish_reasons[0]!=='STOP'
  ||!issues.some(negative)||issues.some(issue=>!negative(issue))
  ||blockers.some(issue=>issue!=='saved_review_not_passed'&&!issues.includes(issue))
  ||!issues.every(issue=>blockers.includes(issue)))return 'preview_review_evidence_unverified';
}

export function previewAlignmentRepairPause(previous:unknown,current:unknown):string|undefined{
  if(!object(current)||!object(current.effective_review)||!text(current.effective_review.blueprint_alignment_input_sha256)
    ||!Array.isArray(current.effective_review.blockers))return;
  const blockers=current.effective_review.blockers;
  if(blockers.some(issue=>typeof issue==='string'&&(issue==='missing_blueprint_alignment'||issue==='blueprint_alignment:insufficient_evidence'
    ||issue.endsWith(':approved_cue_visual_evidence_missing')||issue.endsWith(':teaching_evidence_outside_approved_unit'))))
    return 'preview_blueprint_alignment_evidence_missing';
  if(Array.isArray(previous)&&previewAlignmentFindingKeys(current).some(key=>previous.includes(key)))return 'preview_blueprint_alignment_no_progress';
}

export const previewReviewFormats=[
  'cue-channels-decimal-12288','cue-channels-12288','claim-receipts-12288','claim-receipts',
  'story-evidence','bounded-thinking','decision-first','compact','original',
] as const;
export type PreviewReviewFormat=(typeof previewReviewFormats)[number];
const usesCueChannels=(format:PreviewReviewFormat)=>format==='cue-channels-decimal-12288'||format==='cue-channels-12288';
const previewOutputTokens=(format:PreviewReviewFormat)=>
  usesCueChannels(format)||format==='claim-receipts-12288'?PREVIEW_REVIEW_MAX_OUTPUT_TOKENS:16_384;

function previewReviewShell(part: ReturnType<typeof videoInput>['part'], input: PreviewReviewInput, format:PreviewReviewFormat) {
  const clean = validatePreviewReviewInput(input);
  const {visual_criteria:criteria,speech_windows,source_entries,...rest}=clean;
  const material={...rest,...(source_entries?{source_entries:source_entries.map(({unit_id,quote,output_seconds})=>({unit_id,quote,output_seconds}))}:{}),...(speech_windows?{speech_windows:speech_windows.map(({native_strip,voice_sha256:_hash,...window})=>window)}:{})};
  const visualInstruction=criteria?.some(c=>c.pictureStage!==undefined)?'用实际导出视频指定pictureStage的画面回答问题；同一point的多个单元逐个核对，每段给定位在本单元窗口内的视觉证据，不能以一组代全部，缺该阶段填insufficient_evidence。参照图仅用于对比。':'用实际导出视频的本段画面回答每个问题，参照图仅用于对比。';
  const instruction = `你是独立视听复核员，面向创作者学习产品表达的教学预览。正常顺序看完视频，只按视频和下列学习目标评审，不改稿，不猜作者意图，不强行找问题。
分别判断动作是否出现、教学作用是否传达，以及叙事承接和教学承接。顺序可理解不等于为什么值得学已经传达；可以回顾，也可以由清晰的画面组织承担解释，不强制每点一句旁白或固定回看用语。原片有动作不自动完成教学解释。目标是表达方式，不是产品功效认证。
每个supported判断给实际预览时间及证据。口播/短标引用原句；画面组织说明具体对象、阶段和组合如何表达对应价值，不只写“清楚、自然、方便”。不要把目标清单里的意义冒充视频已经说出的意义。听不清留未知。reference_text是工程文字依据，不是逐词听审结果。narration或annotation证据必须独立填写quote字段，引用对应时间、对应channel的reference_text原句，不能只在observed中加引号。若没有可核的文字依据，用visual_organization描述实际可见对象和布局，不能把画面描述标作无quote的annotation。没有充分依据用insufficient_evidence，不用推测补全。允许不同项目有不同结论，不计算成片总分。
只返回JSON，结构如下。所有时间是本次预览从0开始的秒数。对于output_range_seconds起点为0的片头单元，previous填空数组，不能虚构前置画面；current及正向判断仍须给实际区间和证据。其他单元必须有前后画面证据。coverage恰好包含每个point_id一次；continuity恰好包含每个units里的unit_id一次，保留对应point_ids，不把所有单元泛称一组。
{"coverage":[{"point_id":"目标ID","depiction":[证据],"teaching":判断}],"continuity":[{"unit_id":"单元或衔接ID","point_ids":["相关目标ID"],"previous":[证据],"current":[证据],"relation":"continuation或recap或new_information","narrative":判断,"teaching":判断}]}
判断={"status":"supported或not_supported或insufficient_evidence","reasoning":"实际依据及限制","evidence":[证据]}
证据={"start_seconds":0,"end_seconds":1,"channel":"original或narration或annotation或visual_organization","observed":"实际观察","quote":"仅口播或文字时引用；视觉组织可不填"}
学习目标和工程文字：\n${JSON.stringify(material)}${clean.points.some(p=>p.point_id.startsWith('delivery/'))
 ?'\n以 delivery/ 开头的是交付验收。根据实际导出像素和口播判断所列要求，逐项给时间证据；teaching 字段在这里填交付效果，无需教学知识。coverage 的每项正向结论（包括 delivery/criterion/ 项）都必须在自己的teaching.evidence中给至少一条与本段相交的visual_organization证据；口播提问标准也要另附实际画面证据，不能只给narration或借用其他coverage行。片头可用本段和相邻画面核承接。'
 :''}${criteria?'\n用户原话、问题和参照另附。'+visualInstruction+'无法在实际导出中定位时填 insufficient_evidence。':''}${clean.check_blueprint_alignment?
 '\n逐点用本组实际画面、字幕或口播核对 approved_connection 和 filming_conditions：具体说出实际内容怎样兑现已审手法和购买判断依据，没兑现填 not_supported，证据不清填 insufficient_evidence。逐组 continuity.teaching 核对已审原声与讲解顺序、approved_narration 和 approved_cues 是否在对应阶段或句子出现且指向本组。短标附 output_ranges 时，在给定阶段时窗内引用。教学证据必须落在 approved_teaching_ranges 内（没有时用 output_range_seconds），跨段则分条。逐项短标给本组 visual_organization 证据，quote 逐字记录实际看到的文字，同一短标在本组可共用一条证据。reference_text 是工程记录，不可充当实际听到或看到的证明，也不代表额外文字已获批准。\n顶层另必填 blueprint_alignment（同“判断”结构）：连续检查整片（含组间及片尾），核查是否有未审新增、替换的教学论断、口播、短标或视觉主张。发现则填 not_supported 并给成片位置；无法核清填 insufficient_evidence；确认兑现已审范围且无此类新增才填 supported，简述检查范围并给实际时间证据。允许已审原声、背景、片头片尾和正常画面组织。':''
 }`+(format==='compact'?
  '\n先完成全部 coverage、continuity 和要求的全片判断，再检查 JSON 闭合。observed 与 reasoning 只写短句，指出当前判断所需的对象和位置，避免重述任务或复制一整段画面。相同承接证据可以引用同一实际区间。只保留足以支撑当前判断的证据，必须的单元、时间、引文和独立视觉证据仍逐项填写。':'');
  const claimInstruction=clean.speech_windows===undefined?'':('\n'+claimEvidenceInstruction+
    '\n每个 continuity 单元填 claims 数组，逐项写 {point_id,kind}，覆盖本单元每个问题，可为同题分列多项。若已有 approved_claims，逐条照录 quote、kind 和已指定的 anchor；纯教学建议可将 point_id 放在 teaching_only_points 数组，沿用教学判断。另从实际成片判断口播所指对象是否须在起声时已经可见，若是，新增 timing/speech_onset 判项，不能用蓝图的入点、存在或回指判词代替本次成片核对。时序题另填 anchor 为 source_entry 或 speech_onset。以口播起声为条件时，从 speech_windows 选本句候选，在所附实际视频连续播放候选前后，先听到原话，再看起声当下和随后。reported_word 是已绑定录音的词时标。sentence_candidate 仅为独立录音中唯一顺序匹配的句子候选，必须亲耳确认 opening 的开头，歧义待核。不要把后来出现、音轨排期或切点当起声。每个 speech_onset 项填 reference_index、onset_seconds（照录）、heard_quote（从起声开始听到的原词，重复开头须引到可区分为止）、start_seconds、end_seconds（连续观看范围）、at_onset、later（分别写实际画面）。起声附件是实际导出相邻采样点之间的每个原生帧，按行从左至右，onset_frame 指示实际起声所在帧。缺附件或分辨率不足留待核。source_entry 仅检查 source_entries 中与本句原片窗匹配的实际入点，填 start_seconds、end_seconds、at_entry；没有入点附件或看不清则待核。已有 earlier_playback 的回指须在原视频中核实各处，填写 earlier_observations 数组，每项给 output_seconds 和实际 observed；定位缺失待核。在当前教学 evidence 中给实际画面观察。不能确认原词、位置或画面精度，或缺所需声画，teaching 填 insufficient_evidence。');
  // Previously reserved requests must still reconstruct their exact wire fingerprint.
  const claimReceipts=usesCueChannels(format)||format==='claim-receipts-12288'||format==='claim-receipts';
  const storyEvidence=claimReceipts||format==='story-evidence';
  const boundedThinking=storyEvidence||format==='bounded-thinking';
  const storyInstruction=storyEvidence&&clean.claim_review
    ?'\n'+claimEvidenceLimits+(claimReceipts?'':' 未预设的时点主张，heard_quote 已唯一引完整现行句时，只交一次。只听到开头或主张另有范围时，quote 指出实际主张。已有 approved_claims 的原句仍按原绑定。')
    :'';
  const receiptShape=claimReceipts&&clean.claim_review&&clean.speech_windows!==undefined
    ? '\n提交前逐条核对这两处。\n'
      +'每条实际需要验证的 speech_onset 必须填写 quote（逐字引用本条完整主张）、heard_quote（实际从该起声听到、足以唯一定位的原话）和本条自己的 evidence。'
      +'两段引文相同时也分别填写。不得用只到逗号的听辨开头替代完整主张。只验证会改变判决的时点。'
      +'形状为 {point_id,kind:"timing",anchor:"speech_onset",quote,heard_quote,reference_index,onset_seconds,start_seconds,end_seconds,at_onset,later,evidence:[{channel:"visual_organization",start_seconds,end_seconds,observed}]}。'
      +'实际画面证据须覆盖 onset_seconds，不能用起声后才出现的画面代替。\n'
      +'逐组把 approved_cues 中实际看到的每个不同短标逐字填入 continuity.teaching.evidence。'
      +'阶段条也要记录。每条含 channel:"visual_organization"、quote、实际出现的 start_seconds/end_seconds 和 observed。看不清则留待核。'
    : '';
  const responseInstruction=boundedThinking||format==='decision-first'?instruction+
    '\n使用紧凑 JSON，无 Markdown 或额外说明。先在每个判断中填 status，再写一句 reasoning，再给必要证据。observed 只写区分现象所需的一句话。承接只给最近的前后证据，删除重复举例。所有组、跨组和整片检查必须齐全。对于 not_supported，给实际成片时间、对象和可复核的内容差异。无法定位就填 insufficient_evidence。保持引文原样。':instruction;
  const cueChannels=usesCueChannels(format)&&clean.check_blueprint_alignment&&!clean.reference_text.some(r=>r.channel==='annotation')
    ? '\n本次 reference_text 仅含 narration，不含任何 annotation 条目。画面阶段标（如 Video asal、Lihat semula）与短标严禁使用 channel:"annotation"，一律使用 channel:"visual_organization"，在 quote 中逐字记录实际看到的文字。每组实际看到的全部 approved_cues（含阶段标与短标）必须逐条填入对应组的 continuity.teaching.evidence，不得只写在 coverage 或 continuity.narrative 中。' : '';
  const decimalIntervals=cueChannels&&format==='cue-channels-decimal-12288'
    ? '所有证据区间必须满足 end_seconds > start_seconds；持续不足1秒的短标按实际小数秒（如 31.7 至 32.5）填写，严禁把起止同时取整为相同整数。' : '';
  const prompt=responseInstruction + claimInstruction + storyInstruction + receiptShape + cueChannels + decimalIntervals;
  const shell = { contents: [{ role: 'user', parts: [
    part, { text: prompt },
  ] }], generationConfig: { maxOutputTokens: previewOutputTokens(format), temperature: 0, responseMimeType: 'application/json',
    ...(boundedThinking?{thinkingConfig:{thinkingLevel:'LOW' as const}}:{}) } };
  for(const {base64,...criterion} of criteria??[])shell.contents[0].parts.push({text:JSON.stringify(criterion)},
    {inlineData:{mimeType:'image/jpeg',data:base64}} as typeof shell.contents[0]['parts'][number]);
  for(const entry of source_entries??[]){
    const {base64,...frames}=entry.native_strip;
    shell.contents[0].parts.push({text:JSON.stringify({unit_id:entry.unit_id,source_entry_seconds:entry.output_seconds,...frames})},
      {inlineData:{mimeType:'image/jpeg',data:base64}} as typeof shell.contents[0]['parts'][number]);
  }
  for(const window of speech_windows??[])if(window.native_strip){
    const {base64,...frames}=window.native_strip;
    shell.contents[0].parts.push({text:JSON.stringify({reference_index:window.reference_index,onset_seconds:window.onset_seconds,...frames})},
      {inlineData:{mimeType:'image/jpeg',data:base64}} as typeof shell.contents[0]['parts'][number]);
  }
  return {shell,clean,instruction:prompt};
}

/** Pure bounded preflight without reading/base64-encoding the whole file or minting an unverified URL. */
export function previewReviewIdentity(sha256:string, bytes:number, input:PreviewReviewInput, format:PreviewReviewFormat=previewReviewFormats[0]) {
  if(!/^[a-f0-9]{64}$/.test(sha256)||!Number.isSafeInteger(bytes)||bytes<=0)throw Error('Invalid preview media identity');
  const {shell,clean,instruction}=previewReviewShell({inlineData:{mimeType:'video/mp4',data:''},videoMetadata:{fps:5}},input,format);
  if(Buffer.byteLength(JSON.stringify(shell))+4*Math.ceil(bytes/3)>INLINE_REQUEST_MAX_BYTES)throw Error('Preview exceeds bounded inline request size');
  return {input:clean,video_sha256:sha256,input_sha256:hash(JSON.stringify(clean)),instruction_sha256:hash(instruction),version:PREVIEW_REVIEW_VERSION,
    logical_request_sha256:videoRequestDigest(shell,{sha256,bytes}),max_output_tokens:shell.generationConfig.maxOutputTokens};
}
export function buildPreviewReviewRequest(video: VideoInput, input: PreviewReviewInput, format:PreviewReviewFormat=previewReviewFormats[0]) {
  const media=videoInput(video),{shell,clean,instruction}=previewReviewShell(media.part,input,format);
  const body = JSON.stringify(shell);
  if (Buffer.byteLength(body) > INLINE_REQUEST_MAX_BYTES) throw new Error('Inline request exceeds size limit');
  const thinkingLevel=shell.generationConfig.thinkingConfig?.thinkingLevel;
  return { body, input: clean, video_sha256: media.sha256, input_sha256: hash(JSON.stringify(clean)),
    instruction_sha256: hash(instruction), request_sha256: hash(body), version: PREVIEW_REVIEW_VERSION,
    media_transfer: media.receipt, max_output_tokens:shell.generationConfig.maxOutputTokens,
    ...(thinkingLevel?{thinking_level:thinkingLevel}:{}) };
}

type PreviewWireMetadata=Omit<ReturnType<typeof buildPreviewReviewRequest>,'body'|'input'>;

/** The first physical segment has no predecessor. This boundary marker is not frame evidence. */
function filmOriginPrevious(row:Record<string,unknown>,input:PreviewReviewInput){
  const unit=input.units.find(u=>u.unit_id===row.unit_id);
  if(unit?.output_range_seconds?.[0]!==0||!Array.isArray(row.current)
    ||!row.current.some(e=>object(e)&&e.start_seconds===0&&typeof e.end_seconds==='number'&&e.end_seconds>0)
    ||!Array.isArray(row.previous))return false;
  if(!row.previous.length)return true;
  const p=row.previous[0];
  return row.previous.length===1&&object(p)&&p.start_seconds===0&&p.end_seconds===0
    &&p.channel==='visual_organization'&&text(p.observed)&&(p.quote===undefined||p.quote==='');
}

export function evaluatePreviewTeachingJudgment(value: unknown, input: PreviewReviewInput) {
  const issues: string[] = [];
  const receipt = (v: unknown): v is ReviewReceipt => object(v) && range(v, input.duration_seconds,true)
    && (typeof v.channel === 'string' && ['original', 'narration', 'annotation', 'visual_organization'].includes(v.channel))
    && text(v.observed) && (v.quote === undefined || text(v.quote) || (v.quote === '' && ['original','visual_organization'].includes(String(v.channel))));
  const receipts = (v: unknown): v is ReviewReceipt[] => Array.isArray(v) && v.every(receipt);
  const finding = (v: unknown): v is Finding => object(v)
    && (typeof v.status === 'string' && ['supported', 'not_supported', 'insufficient_evidence'].includes(v.status))
    && text(v.reasoning) && receipts(v.evidence);
  if (!object(value) || !Array.isArray(value.coverage) || !Array.isArray(value.continuity)) {
    return { status: 'review_required' as const, issues: ['invalid_judgment_schema'], unit_results: [], full_film_accepted: false as const };
  }
  const continuityRows: unknown[] = value.continuity;
  const covered = new Set<string>();
  const assessFinding = (f: Finding, teaching: boolean, id: string) => {
    if (f.status !== 'supported') issues.push(`${id}:${f.status}`);
    if (f.status==='insufficient_evidence')return;
    if (!f.evidence.length) issues.push(`${id}:${f.status==='supported'?'unsupported_positive':'negative_evidence_missing'}`);
    if (f.status==='supported'&&teaching&&!f.evidence.some((e) => e.channel !== 'original')) issues.push(`${id}:appearance_not_teaching`);
    for (const e of f.evidence) {
      if (e.channel === 'narration' || e.channel === 'annotation') {
        const matchingText = input.reference_text.filter((r) => r.channel === e.channel
          && e.start_seconds < r.end_seconds && e.end_seconds > r.start_seconds)
          .sort((a, b) => a.start_seconds - b.start_seconds).map((r) => r.text).join(' ');
        if (!e.quote || !normalize(matchingText).includes(normalize(e.quote))) issues.push(`${id}:unverified_quote`);
      }
    }
  };
  if(input.check_blueprint_alignment){
    if(!finding(value.blueprint_alignment))issues.push('missing_blueprint_alignment');
    else assessFinding(value.blueprint_alignment,false,'blueprint_alignment');
  }
  const inApprovedRanges=(e:ReviewReceipt,windows:Array<[number,number]>)=>
    windows.some(([start,end])=>{
      // At 5 fps allow one observed frame of drift, never a sliver borrowed from another unit.
      const overlap=Math.min(e.end_seconds,end)-Math.max(e.start_seconds,start);
      const overshoot=Math.max(start-e.start_seconds,e.end_seconds-end,0);
      const rounding=Number.EPSILON*Math.max(1,end,e.end_seconds);
      return overlap>0 && overshoot<=0.2+rounding && overlap+rounding>=overshoot;
    });
  const inApprovedUnit=(e:ReviewReceipt,unit:PreviewReviewInput['units'][number])=>
    inApprovedRanges(e,unit.approved_teaching_ranges??(unit.output_range_seconds?[unit.output_range_seconds]:[]));
  for (const row of value.coverage) {
    if (!object(row) || !text(row.point_id) || !input.points.some((p) => p.point_id === row.point_id)
      || covered.has(row.point_id) || !receipts(row.depiction) || !finding(row.teaching)) { issues.push('invalid_coverage_row'); continue; }
    covered.add(row.point_id);
    const {teaching,point_id:pointId}=row;
    assessFinding(teaching, true, pointId);
    if(teaching.status==='not_supported'&&input.check_blueprint_alignment
      &&!input.units.some(unit=>unit.point_ids.includes(pointId)&&teaching.evidence.some(e=>inApprovedUnit(e,unit))))
      issues.push(`${row.point_id}:negative_evidence_outside_unit`);
    if(input.check_blueprint_alignment&&!row.point_id.startsWith('delivery/')&&row.teaching.status==='supported'){
      const teaching=row.teaching;
      const units=input.units.filter(unit=>unit.point_ids.includes(row.point_id as string));
      if(!units.length||units.some(unit=>!teaching.evidence.some(e=>e.channel!=='original'&&inApprovedUnit(e,unit))))
        issues.push(`${row.point_id}:teaching_evidence_outside_approved_unit`);
    }
    if(row.point_id.startsWith('delivery/')&&row.teaching.status==='supported'){
      const pointId=row.point_id,teaching=row.teaching,localized=input.visual_criteria?.some(c=>c.point_id===pointId&&c.pictureStage!==undefined);
      const windows=input.units.filter(unit=>unit.point_ids.includes(pointId)).map(unit=>unit.output_range_seconds);
      if(!windows.length||windows.some(window=>!window||!teaching.evidence.some(e=>e.channel==='visual_organization'&&(localized?e.start_seconds>=window[0]&&e.end_seconds<=window[1]:e.start_seconds<window[1]&&e.end_seconds>window[0]))))
        issues.push(`${row.point_id}:delivery_visual_evidence_missing_in_section`);
    }
  }
  for (const p of input.points) if (!covered.has(p.point_id)) issues.push(`${p.point_id}:missing_coverage`);
  if (!value.continuity.length) issues.push('missing_continuity');
  const units = new Set<string>();
  for (const row of value.continuity) {
    if (!object(row) || !text(row.unit_id) || units.has(row.unit_id) || !input.units.some((u) => u.unit_id === row.unit_id) || !Array.isArray(row.point_ids)
      || !row.point_ids.length || !row.point_ids.every((id) => input.points.some((p) => p.point_id === id))
      || !Array.isArray(row.previous) || (!receipts(row.previous)&&!filmOriginPrevious(row,input)) || !receipts(row.current)
      || !(typeof row.relation === 'string' && ['continuation', 'recap', 'new_information'].includes(row.relation))
      || !finding(row.narrative) || !finding(row.teaching)) { issues.push('invalid_continuity_row'); continue; }
    units.add(row.unit_id);
    const expected = input.units.find((u) => u.unit_id === row.unit_id)!;
    const window=expected.output_range_seconds;
    if(input.claim_review==='source-claims-v1'&&row.teaching.status!=='insufficient_evidence') {
      const claims=row.claims;
      if(!Array.isArray(claims)||expected.approved_claims?.some(frozen=>!claims.some(c=>object(c)&&c.kind===frozen.kind
        &&text(c.quote)&&c.quote===frozen.quote&&(!frozen.anchor||c.anchor===frozen.anchor)))
        ||!expected.point_ids.every(id=>claims.some(c=>object(c)&&c.point_id===id)||Array.isArray(row.teaching_only_points)&&row.teaching_only_points.includes(id))
        ||!claims.every(c=>object(c)&&typeof c.point_id==='string'&&expected.point_ids.includes(c.point_id)&&claimEvidenceKinds.some(kind=>kind===c.kind))) {
        issues.push(`${row.unit_id}:claim_kind_missing`);
      } else for(const claim of claims) {
        const frozen=expected.approved_claims?.find(c=>c.kind===claim.kind&&c.quote===claim.quote);
        if(row.teaching.status==='supported'&&frozen?.earlier_playback){
          if(!frozen.earlier_playback.every(p=>p.output_seconds!==null&&Array.isArray(claim.earlier_observations)
            &&claim.earlier_observations.some((e:unknown)=>object(e)&&e.output_seconds===p.output_seconds&&text(e.observed))))
            issues.push(`${row.unit_id}:earlier_playback_unverified`);
        }
        if(claim.kind!=='timing')continue;
        const timingEvidence = claim.evidence === undefined ? row.teaching.evidence : claim.evidence;
        const visualTimingEvidence = receipts(timingEvidence)
          ? timingEvidence.filter(e => e.channel === 'visual_organization')
          : [];
        if(claim.anchor==='source_entry'){
          if(!input.source_entries?.some(e=>e.unit_id===row.unit_id&&e.quote===claim.quote&&e.output_seconds===claim.start_seconds)
            ||!window||claim.start_seconds<window[0]||!range(claim,input.duration_seconds)||claim.end_seconds>window[1]
            ||!text(claim.at_entry)||!visualTimingEvidence.some(e=>e.start_seconds===claim.start_seconds
              &&e.end_seconds<=claim.end_seconds))issues.push(`${row.unit_id}:source_entry_evidence_unverified`);
          continue;
        }
        const anchor=input.speech_windows?.find(w=>w.reference_index===claim.reference_index&&w.onset_seconds===claim.onset_seconds);
        const ref=anchor&&input.reference_text[anchor.reference_index];
        const heard=text(claim.heard_quote)?normalize(claim.heard_quote):'';
        const words=text(claim.heard_quote)?phraseWords(claim.heard_quote):[];
        const referenceWords=ref?phraseWords(ref.text):[];
        // An independently discovered claim may be the entire heard sentence. Never infer a
        // larger assertion from an opening phrase or replace a quote the reviewer actually supplied.
        const wholeHeard=claim.quote===undefined && !frozen && ref && text(claim.heard_quote)
          && narrationSentences(ref.text).includes(claim.heard_quote.trim());
        const claimQuote=wholeHeard?claim.heard_quote:claim.quote;
        if(claim.anchor!=='speech_onset'||!anchor||!ref||!window||!heard||!words.length||!text(claimQuote)||!normalize(ref.text).includes(normalize(claimQuote))
          ||(frozen?.line_narration&&ref.text!==frozen.line_narration)
          ||(expected.approved_narration?.length&&!expected.approved_narration.includes(ref.text))
          ||referenceWords.filter((_,index)=>words.every((word,i)=>referenceWords[index+i]===word)).length!==1
          ||!(anchor.basis==='reported_word'?words.every((w,i)=>referenceWords[anchor.word_index!+i]===w):words.every((w,i)=>phraseWords(anchor.opening)[i]===w))
          ||!phraseWords(claimQuote).some((_,i)=>words.every((w,j)=>phraseWords(claimQuote)[i+j]===w))
          ||!anchor.native_strip
          ||!text(claim.at_onset)||!text(claim.later)
          ||!range(claim,input.duration_seconds)||claim.start_seconds<Math.max(window[0],ref.start_seconds)
          ||claim.start_seconds>anchor.onset_seconds||(anchor.start_seconds<anchor.onset_seconds&&claim.start_seconds===anchor.onset_seconds)
          ||claim.end_seconds<=anchor.onset_seconds||claim.end_seconds>Math.min(window[1],ref.end_seconds)
          ||!visualTimingEvidence.some(e=>e.start_seconds<=anchor.onset_seconds&&e.end_seconds>anchor.onset_seconds)) {
          issues.push(`${row.unit_id}:speech_onset_evidence_unverified`);
        }
      }
    }
    if(input.check_blueprint_alignment&&!expected.unit_id.startsWith('delivery/')&&row.teaching.status==='supported'
      &&(!row.current.some(e=>inApprovedUnit(e,expected))||!row.teaching.evidence.some(e=>e.channel!=='original'&&inApprovedUnit(e,expected))))
      issues.push(`${row.unit_id}:teaching_evidence_outside_approved_unit`);
    if(input.check_blueprint_alignment&&row.teaching.status==='supported'){
      const quoteKey=(value:string)=>value.normalize('NFC').replace(/\s+/gu,' ').trim();
      const observed=row.teaching.evidence.filter(e=>e.channel==='visual_organization'&&text(e.quote)&&inApprovedUnit(e,expected));
      if(expected.approved_cues?.some(cue=>!observed.some(e=>quoteKey(e.quote!)===quoteKey(cue.text)
        &&(!cue.output_ranges||inApprovedRanges(e,cue.output_ranges)))))
        issues.push(`${row.unit_id}:approved_cue_visual_evidence_missing`);
    }
    if(window&&input.visual_criteria?.some(c=>c.pictureStage!==undefined&&expected.point_ids.includes(c.point_id))&&row.teaching.status==='supported'){
      const located=(e:ReviewReceipt)=>e.channel==='visual_organization'&&e.start_seconds>=window[0]&&e.end_seconds<=window[1];
      if(!row.current.some(located)||!row.teaching.evidence.some(located))issues.push(`${row.unit_id}:visual_evidence_outside_requested_window`);
    }
    if (JSON.stringify([...row.point_ids].sort()) !== JSON.stringify([...expected.point_ids].sort())) issues.push(`${row.unit_id}:unit_point_mismatch`);
    if ((!row.previous.length&&!filmOriginPrevious(row,input)) || !row.current.length) issues.push(`${row.unit_id}:missing_front_back_evidence`);
    assessFinding(row.narrative, false, `${row.unit_id}:narrative`);
    assessFinding(row.teaching, true, `${row.unit_id}:teaching`);
    if(input.check_blueprint_alignment&&window&&[row.narrative,row.teaching].some(f=>f.status==='not_supported'
      &&!f.evidence.some(e=>e.start_seconds<window[1]&&e.end_seconds>window[0])))issues.push(`${row.unit_id}:negative_evidence_outside_unit`);
    // The observation can describe just the original, with the explanation in the same approved unit.
    const alignedGroup=input.check_blueprint_alignment===true && !expected.unit_id.startsWith('delivery/');
    for (const e of row.teaching.evidence) {
      if (row.current.some(c=>e.start_seconds<c.end_seconds && e.end_seconds>c.start_seconds)) continue;
      if (alignedGroup && inApprovedUnit(e,expected)) continue;
      issues.push(`${row.unit_id}:teaching_evidence_outside_current`);
    }
  }
  for (const unit of input.units) if (!units.has(unit.unit_id)) issues.push(`${unit.unit_id}:missing_continuity`);
  // Preserve the model's narrative opinion, but a unit cannot waive its own missing focus points.
  const unit_results = input.units.map((unit) => {
    const rawUnit = continuityRows.find((r) => object(r) && r.unit_id === unit.unit_id);
    const unitIssues = issues.filter((issue) => issue.startsWith(`${unit.unit_id}:`)
      || unit.point_ids.some((id) => issue.startsWith(`${id}:`)));
    return { unit_id: unit.unit_id,
      model_narrative: object(rawUnit) && finding(rawUnit.narrative) ? rawUnit.narrative.status : 'insufficient_evidence',
      teaching_status: unitIssues.length ? 'review_required' as const : 'pass' as const,
      issues: unitIssues };
  });
  return { status: issues.length ? 'review_required' as const : 'pass' as const,
    issues, unit_results, full_film_accepted: false as const };
}

/** Re-evaluate only bounded observation/origin contract rejections, retaining the immutable original result.
 * Negative judgments, missing quotes, incomplete generation and real overruns never qualify. */
export function previewBoundaryRevalidation(result:unknown,input:PreviewReviewInput){
  if(!object(result)||result.status!=='review_required'||typeof result.raw_public_judgment!=='string'
    ||JSON.stringify(parsePreviewTeachingJudgment(result.raw_public_judgment))!==JSON.stringify(result.judgment)||!Array.isArray(result.finish_reasons)
    ||result.finish_reasons.length!==1||result.finish_reasons[0]!=='STOP'||!Array.isArray(result.issues)||!result.issues.length)return null;
  if(evaluatePreviewTeachingJudgment(result.judgment,input).status!=='pass'||!object(result.judgment))return null;
  const j=result.judgment as unknown as PreviewTeachingJudgment;
  const originIds=new Set(j.continuity.filter(row=>filmOriginPrevious(row as unknown as Record<string,unknown>,input)).map(row=>row.unit_id));
  const missingPrevious=':missing_front_back_evidence';
  if(!result.issues.every(i=>typeof i==='string'&&(/^(invalid_coverage_row|invalid_continuity_row)$/.test(i)
    ||/:(missing_coverage|missing_continuity)$/.test(i)
    ||i.endsWith(missingPrevious)&&originIds.has(i.slice(0,-missingPrevious.length)))))return null;
  const receipts=[...j.coverage.flatMap(c=>[...c.depiction,...c.teaching.evidence]),...j.continuity.flatMap(c=>[...c.previous,...c.current,...c.narrative.evidence,...c.teaching.evidence])];
  const origin=j.continuity.some(row=>filmOriginPrevious(row as unknown as Record<string,unknown>,input));
  if(!origin&&!receipts.some(e=>e.end_seconds>input.duration_seconds))return null;
  return {method:origin?'film-origin-continuity-v1':'observation-centisecond-eof-v1',original_status:result.status,original_issues:[...result.issues],
    raw_judgment_sha256:hash(String(result.raw_public_judgment)),time_precision_seconds:0.01,
    max_eof_rounding_seconds:0.005,scope:origin?'first_segment_has_no_predecessor_not_frame_evidence':'observation_times_only_not_edit_boundaries'};
}

/** Remove only a complete Markdown JSON envelope; never repair JSON or rewrite judgments. */
export function parsePreviewTeachingJudgment(raw: string): unknown {
  const trimmed = raw.trim();
  const envelope = /^```(?:json)?\s*\n([\s\S]*?)\n```$/i.exec(trimmed);
  try { return JSON.parse(envelope ? envelope[1] : trimmed); } catch { return null; }
}

/** One call, no hidden repair/retry/provider switch. Errors never echo keys or upstream bodies. */
export async function reviewClipMentorPreview(
  video: VideoInput, input: PreviewReviewInput,
  deps: { key: string; signal?: AbortSignal; format?:PreviewReviewFormat; post: (body: string, key: string, signal: AbortSignal, metadata: PreviewWireMetadata) => Promise<{ status: number; body: unknown }> },
) {
  if (!deps.key.trim() || /[\r\n]/.test(deps.key)) throw new Error('Preview review server credential unavailable');
  const media=videoInput(video);
  const {body, input:clean, ...metadata}=buildPreviewReviewRequest(media,input,deps.format);
  const request={...metadata,input:clean};
  let response: { status: number; body: unknown };
  const signal=deps.signal ? AbortSignal.any([deps.signal,AbortSignal.timeout(PREVIEW_REVIEW_TIMEOUT_MS)]) : AbortSignal.timeout(PREVIEW_REVIEW_TIMEOUT_MS);
  signal.throwIfAborted();
  try { response = await deps.post(body, deps.key, signal, metadata); }
  catch { throw new Error('Preview review transport failed; attempt consumed, no automatic retry'); }
  if(response.status!==200)return interpretPreviewResponse(response,request,deps.key);
  if(JSON.stringify(response.body)?.includes(deps.key)||echoesMediaSecret(response.body,media))throw Error('Preview review response rejected for credential echo');
  return interpretPreviewResponse(response,request,deps.key);
}

/** Parse an already-saved response; no transport and no approval mutation. */
export function interpretPreviewResponse(response:{status:number;body:unknown},request:Omit<ReturnType<typeof buildPreviewReviewRequest>,'body'>,key:string){
  if (response.status !== 200) throw new Error(`Preview review HTTP ${Number.isInteger(response.status) ? response.status : 'error'}; attempt consumed, no automatic retry`);
  if (!object(response.body) || !Array.isArray(response.body.candidates)) throw new Error('Invalid preview review response; no automatic retry');
  // A completion marker is only meaningful for the candidate that supplied the judgment.
  const candidate=response.body.candidates.length===1?response.body.candidates[0]:undefined;
  const publicParts: string[] = [];
  const finishes: string[] = [];
  if (object(candidate)) {
    if (text(candidate.finishReason)) finishes.push(candidate.finishReason);
    if (object(candidate.content) && Array.isArray(candidate.content.parts)) for (const part of candidate.content.parts) {
      if (object(part) && !part.thought && typeof part.text === 'string') publicParts.push(part.text);
    }
  }
  const raw = publicParts.join('\n');
  if (key&&raw.includes(key)) throw new Error('Preview review response rejected for credential echo');
  const judgment = parsePreviewTeachingJudgment(raw);
  const evaluation = evaluatePreviewTeachingJudgment(judgment, request.input);
  if (finishes.length !== 1 || finishes[0] !== 'STOP') {
    evaluation.status = 'review_required'; evaluation.issues.push('incomplete_generation');
  }
  return { scope: 'semantic_review_not_final_acceptance' as const, version: request.version,
    requested_model: PREVIEW_REVIEW_MODEL,
    returned_model: text(response.body.modelVersion) && (!key||!response.body.modelVersion.includes(key)) ? response.body.modelVersion : null,
    video_sha256: request.video_sha256, input_sha256: request.input_sha256,
    instruction_sha256: request.instruction_sha256, request_sha256: request.request_sha256,
    media_transfer: request.media_transfer,
    generation_options: { maxOutputTokens: request.max_output_tokens, fps: 5, temperature: 0,
      ...(request.thinking_level?{thinkingLevel:request.thinking_level}:{}) },
    raw_public_judgment: raw, judgment,
    usage: response.body.usageMetadata, finish_reasons: finishes, requests_attempted: 1,
    ...evaluation };
}
