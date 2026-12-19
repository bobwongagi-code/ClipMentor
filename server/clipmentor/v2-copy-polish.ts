import type {V2Blueprint, V2Generation, V2Group} from './v2-blueprint-generator';
import type {ValueRecord} from './v2-value-decisions';
import type {V2SourceDossier} from './v2-source-dossier';
import {requestV2Polish, V2JournalError, V2PayloadError, V2TransportError, type V2ModelRequest} from './v2-model-request';
import {logViewing} from './v2-viewing-trace';
import {checkCalloutEvidence} from './v2-callout-evidence';
import {sentenceThrough} from './v2-replay-end';
import {windowBudget} from './v2-viewing-evidence';
import {narrationWordsPerSecond, needsPicturePlan} from '../../shared/clipmentor-picture-capacity';

export const text = {type: 'STRING'} as const;
export const object = (properties: Record<string, unknown>) => ({type: 'OBJECT', properties, required: Object.keys(properties)});
export const list = (items: unknown, minItems: number, maxItems: number) => ({type: 'ARRAY', items, minItems, maxItems});

export type Schema = {
  type: string; enum?: readonly string[]; items?: Schema; minItems?: number; maxItems?: number;
  properties?: Record<string, Schema>; required?: string[];
};
export function assertShape(value: unknown, schema: Schema, path = '$'): void {
  if (schema.type === 'STRING' && typeof value === 'string' && value.trim() && (!schema.enum || schema.enum.includes(value))) return;
  if (schema.type === 'INTEGER' && Number.isSafeInteger(value)) return;
  if (schema.type === 'NUMBER' && typeof value === 'number' && Number.isFinite(value)) return;
  if (schema.type === 'ARRAY' && Array.isArray(value) && value.length >= schema.minItems! && value.length <= schema.maxItems!) {
    value.forEach((item, i) => assertShape(item, schema.items!, path + '[' + i + ']'));
    return;
  }
  if (schema.type === 'OBJECT' && value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === schema.required!.length) {
    const row = value as Record<string, unknown>;
    for (const [key, child] of Object.entries(schema.properties!)) assertShape(row[key], child, path + '.' + key);
    return;
  }
  throw new V2PayloadError('blueprint_schema:' + path);
}

const angles = ['pain_first','question_first','contrast_first','dont_do','result_lead'] as const;
type Angle = typeof angles[number];
const polishExamples: {angle:Angle; zh:string; ms:string}[] = [
  {angle:'pain_first',zh:'两手都空着，看不出能不能单手开伞。让另一只手一直提着袋子，拍到伞撑开。',
    ms:'Tangan kosong, susah nak tahu boleh buka payung sebelah tangan tak. Rakam sambil pegang beg sampai payung terbuka.'},
  {angle:'question_first',zh:'口红沾杯吗？喝之前先拍杯沿，喝完对准同一处找唇印。',
    ms:'Gincu melekat tak? Rakam bibir cawan dulu. Lepas minum, tengok tempat yang sama, ada kesan tak?'},
  {angle:'result_lead',zh:'一排盒子，几个一数就知道。拆箱到排好，一镜拍完。',
    ms:'Bila bekas dah berderet, senang nak kira berapa yang dapat. Rakam sekali jalan dari buka kotak sampai habis susun.'},
  {angle:'contrast_first',zh:'两把刨刀，同一根胡萝卜。两把各拉一下，看哪把能一趟削到头。',
    ms:'Dua pengupas, sebatang lobak yang sama. Rakam satu tarikan untuk setiap pengupas, tengok yang mana boleh kupas sampai hujung tanpa berhenti.'},
  {angle:'question_first',zh:'小风扇开到最大，旁边的人说话要提高嗓门吗？所以要保留开风扇前后的聊天原声。',
    ms:'Bila kipas dipasang paling laju, kawan sebelah kena kuatkan suara tak? Sebab tu biar bunyi asal masa sembang sebelum dan lepas buka kipas.'},
  {angle:'dont_do',zh:'别光拍自己扣背带，你已经熟手了。递给朋友，拍他能不能自己扣好。',
    ms:'Jangan tunjuk kita pasang tali beg je, kita dah biasa. Hulur pada kawan dan rakam sama ada dia boleh pasang sendiri.'},
];
export const examples = polishExamples.map(({zh,ms})=>({zh,ms}));

const instruction = '大马带货主编逐组精修，diagnosis 中文一句或 ok。先选 angle 再写口播，尽量错开，相邻不得相同，dont_do 全片最多一组。'
  + 'design_why_zh 卡片标题按 stage 写本片特色做法，8–14 字，最多20字，不复述口播。'
  + '口播讲改哪一拍、买家对比看清什么。“lebih yakin”等泛评换成具体判断，不能只留动作。'
  + '判断融入问句、痛点或结果，勿反复用 Baru (pembeli) nampak/ingat 或“这样买家就…”收尾，不必总提买家。'
  + '仅据本组原话原帧，遵守 visible_action、claim_boundary、fact_notes，已剔除的不写回。中文人称与绑定帧一致。'
  + '接触涂抹、材质、素颜、说话人不明不猜，个人体验不外推。先用大马同行口语，中文自然等义。'
  + '马来语按空格计词，safe_max_words 内优先精简或等长改写，不无故扩写，禁用破折号“—”。'
  + 'callout_labels 只标画面对象或状态变化，不重复口播与分页字幕。每组1–2条，每条2–5个马来语词、最多36字符，禁价格、折扣、功效或业绩数字。';

const row = object({group:{type:'INTEGER'}, diagnosis:text, angle:{...text,enum:angles}, design_why_zh:text,
  narration_ms:text, narration_zh:text, callout_labels:list(text,1,2)});
type Copy = Pick<V2Group,'design_why_zh'|'narration_ms'|'narration_zh'|'callout_labels'>;
type Output = Copy & {group:number; diagnosis:string; angle:Angle};
type Context = {
  reviewed:V2Blueprint; status:V2Generation['review']['status']; frozen:boolean; locked:number[];
  needsLabelReview:boolean; values:ValueRecord[]; dossier:V2SourceDossier;
  request:V2ModelRequest; signal:AbortSignal; allowRetry?:boolean;
  validate:(copy:V2Blueprint)=>{
    errors:string[]; fieldErrors:{group:number;field:'callout_labels'|'visual_emphasis'}[]; needsLabelReview:boolean;
  };
  acceptsPicture?:(copy:V2Blueprint)=>Promise<boolean>;
};

function copyInput({reviewed,dossier,values}:Context) {
  const groups = reviewed.groups.map((g,i)=>{
    const {stage,replay_window,frame_id,visible_action,claim_boundary,visual_emphasis,
      design_why_zh,narration_ms,narration_zh,callout_labels} = g;
    const [from,to] = replay_window;
    const sentences = dossier.sentences.filter(s=>g.sentence_ids.includes(s.id))
      .flatMap(s=>sentenceThrough(s,to,dossier.transcription.words,from)?.text ?? []);
    const fact_notes = values.flatMap(({choice})=>choice?.target_group===i+1 && choice.decision!=='dropped'
      ? [{explanation:choice.explanation}] : []);
    return {group:i+1,stage,replay_window,...windowBudget(replay_window),sentences,frame_id,visible_action,
      claim_boundary,visual_emphasis,design_why_zh,narration_ms,narration_zh,callout_labels,fact_notes};
  });
  return {groups,examples:polishExamples};
}

export async function polishCopy(context:Context):Promise<V2Blueprint> {
  const {reviewed,locked,signal} = context;
  const originals = reviewed.groups;
  const diagnoses:string[] = [];
  const selectedAngles:Angle[] = [];
  function keep(outcome:'failed'|'kept_review'|'skipped',reason:string) {
    logViewing({stage:'polish_result',outcome,reason,msEdits:[],zhEdits:[],diagnoses,angles:selectedAngles});
    return reviewed;
  }
  if (context.frozen) return keep('skipped','frozen_blueprint');
  if (context.status==='unavailable') return keep('skipped','review_unavailable');
  if (originals.every((_,i)=>locked.includes(i))) return keep('skipped','all_locked');
  const schema = object({groups:list({...row,propertyOrdering:row.required},originals.length,originals.length)});
  let phase = 'request';
  try {
    const input = copyInput(context);
    const raw = await requestV2Polish(context.request,instruction,input,schema,signal,context.allowRetry);
    phase = 'shape';
    assertShape(raw,schema as Schema);
    const {groups} = raw as {groups:Output[]};
    if (groups.some((g,i)=>g.group!==i+1)) return keep('kept_review','group_order');
    diagnoses.push(...groups.map(g=>g.diagnosis));
    selectedAngles.push(...groups.map(g=>g.angle));
    // Revalidation may snap windows. Only publish the four fields on the original reviewed skeleton.
    const merged = {...reviewed,groups:originals.map((original,i)=>{
      if (locked.includes(i)) return original;
      const {design_why_zh,narration_ms,narration_zh,callout_labels} = groups[i];
      return {...original,design_why_zh,narration_ms,narration_zh,callout_labels};
    })};
    phase = 'validation';
    let checked = context.validate(merged);
    const restored:string[] = [];
    const labelErrors = checked.fieldErrors.filter(e=>e.field==='callout_labels');
    const newReview = !context.needsLabelReview && checked.needsLabelReview;
    if (labelErrors.length===checked.errors.length && (labelErrors.length || newReview)) {
      for (const [i,g] of merged.groups.entries()) {
        if (locked.includes(i)) continue;
        // The validator reports numeric frame review at blueprint level. Locate only the affected groups.
        const needsFrame = newReview && g.callout_labels.some(label=>
          checkCalloutEvidence(label.normalize('NFKC'),input.groups[i].sentences,g.visible_action).kind==='review_frame');
        if (!needsFrame && !labelErrors.some(e=>e.group===i+1)) continue;
        g.callout_labels = originals[i].callout_labels;
        restored.push(`G${i+1}`);
      }
      if (restored.length) checked = context.validate(merged);
    }
    if (checked.errors.length) return keep('kept_review',checked.errors[0]);
    if (!context.needsLabelReview && checked.needsLabelReview) return keep('kept_review','label_review_required');
    for (const [i,g] of merged.groups.entries()) {
      if (g.narration_ms.includes('—') || g.narration_zh.includes('—')) return keep('kept_review',`dash:G${i+1}`);
      const seconds = g.narration_ms.trim().split(/\s+/u).length / narrationWordsPerSecond;
      if (needsPicturePlan(seconds,g.replay_window[1]-g.replay_window[0])) return keep('kept_review',`duration:G${i+1}`);
    }
    phase = 'visual';
    if (context.acceptsPicture && !await context.acceptsPicture(merged)) return keep('kept_review','visual_plan_rejected');
    const edits = (key:'narration_ms'|'narration_zh')=>merged.groups.flatMap((g,i)=>g[key]===originals[i][key]?[]:[i+1]);
    const reason = restored.length ? 'label_fallback:'+restored.join(',') : undefined;
    logViewing({stage:'polish_result',outcome:'applied',reason,msEdits:edits('narration_ms'),zhEdits:edits('narration_zh'),
      diagnoses,angles:selectedAngles});
    return merged;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof V2JournalError) throw error;
    if (phase==='request') return keep('failed',error instanceof V2TransportError ? error.reason : 'request_failed');
    return keep('kept_review',phase+'_failed');
  }
}
