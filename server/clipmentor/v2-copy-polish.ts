import type {V2Blueprint, V2Group} from './v2-blueprint-generator';
import type {ValueRecord} from './v2-value-decisions';
import type {V2SourceDossier} from './v2-source-dossier';
import {runStageStructuredCall, requestV2Polish, V2JournalError, V2PayloadError, V2TransportError, type V2ModelRequest} from './v2-model-request';
import {logViewing} from './v2-viewing-trace';
import {sentenceThrough} from './v2-replay-end';
import {windowBudget,narrationWords} from './v2-viewing-evidence';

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
    && Object.keys(value).every(k=>Object.hasOwn(schema.properties!,k))) {
    const row = value as Record<string, unknown>;
    for (const [key, child] of Object.entries(schema.properties!)) {
      if (!Object.hasOwn(row,key) && !schema.required?.includes(key)) continue;
      assertShape(row[key], child, path + '.' + key);
    }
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

export const styleAnchor='用 Tak nampak macam menjual，避开 iklan keras；用 Tengok ni，避开 Berdasarkan analisis。';
const instruction = '大马同行口语，diagnosis中文或ok。先选 angle 再写口播，相邻不得相同，dont_do 全片最多一组。'
  + 'design_why_zh 卡片标题按stage写特色做法，8–14 字，限20字，不复述口播。'
  + '口播讲改哪一拍、买家看清什么。lebih yakin等泛评换成具体判断，不能只留动作。勿反复用Baru nampak收尾。' + styleAnchor
  + 'advanced_cta 保留自然引导点击购买入口/小黄车的教学，勿删成闲聊或虚构原片图标。'
  + '仅据本组原话原帧，守claim_boundary、fact_notes，删除项不写回。不猜接触、材质、素颜、说话人，不外推。中文等义。'
  + '按空格计词，限min_words至safe_max_words，禁破折号。'
  + '短标只标可见对象或变化，不重复口播与字幕。每组1–2条，每条2–5马来语词、≤36字符，禁价格折扣功效业绩。';

const row = object({group:{type:'INTEGER'}, diagnosis:text, angle:{...text,enum:angles}, design_why_zh:text,
  narration_ms:text, narration_zh:text, callout_labels:list(text,1,2)});
type Copy = Pick<V2Group,'design_why_zh'|'narration_ms'|'narration_zh'|'callout_labels'>;
type Output = Copy & {group:number; diagnosis:string; angle:Angle};
type LabelChecks = {labelErrors:ReadonlyMap<number,string>; labelReviewGroups:ReadonlySet<number>};
type Checked=LabelChecks & {copyErrors:Map<number,string>;blueprint:V2Blueprint};
type Context<T extends Checked> = {
  reviewed:V2Blueprint; frozen:boolean; locked:number[];
  draftLabels:LabelChecks; values:ValueRecord[]; dossier:V2SourceDossier;
  request:V2ModelRequest; signal:AbortSignal; allowRetry?:boolean;
  validate:(copy:V2Blueprint)=>T;
  acceptsPicture?:(copy:V2Blueprint)=>Promise<boolean>;
};

function copyInput({reviewed,dossier,values}:Context<Checked>) {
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

type PolishResult<T>={checked?:T;unpolished:number[]};
export async function polishCopy<T extends Checked>(context:Context<T>):Promise<PolishResult<T>> {
  const {reviewed,locked,signal,draftLabels}=context;
  const originals=reviewed.groups;
  const eligible=originals.flatMap((_,i)=>locked.includes(i)?[]:[i+1]);
  const schema=object({groups:list({...row,propertyOrdering:row.required},originals.length,originals.length)});
  function keep(outcome:'failed'|'kept_review'|'skipped',reason:string,groups:Output[]=[]) {
    logViewing({stage:'polish_result',outcome,reason,msEdits:[],zhEdits:[],
      diagnoses:groups.map(g=>g.diagnosis),angles:groups.map(g=>g.angle)});
    return {unpolished:outcome==='skipped'?[]:eligible};
  }
  if (context.frozen) return keep('skipped','frozen_blueprint');
  if (!eligible.length) return keep('skipped','all_locked');
  const input=copyInput(context);
  let phase='request';
  try {
    return await runStageStructuredCall('polish',context.request,signal,async (send,decline)=>{
      phase='request';
      const raw=await requestV2Polish(send,instruction,input,schema,signal,context.allowRetry);
      phase='shape';
      assertShape(raw,schema as Schema);
      const {groups}=raw as {groups:Output[]};
      if (groups.some((g,i)=>g.group!==i+1)) {
        decline('group_order');
        return keep('kept_review','group_order');
      }
      // Keep the original source choices. A rejected row cannot undo a healthy neighbour.
      const merged={...reviewed,groups:originals.map((original,i)=>{
        if (locked.includes(i)) return original;
        const {design_why_zh,narration_ms,narration_zh,callout_labels}=groups[i];
        return {...original,design_why_zh,narration_ms,narration_zh,callout_labels};
      })};
      phase='validation';
      const checked=context.validate(merged);
      const rejected=new Map<number,string>();
      const restored:string[]=[];
      let mild=0;
      for (const n of eligible) {
        const g=merged.groups[n-1];
        const labelError=checked.labelErrors.get(n);
        if (labelError || checked.labelReviewGroups.has(n) && !draftLabels.labelReviewGroups.has(n)) {
          g.callout_labels=originals[n-1].callout_labels;
          restored.push(`G${n}`);
        }
        const {window_seconds,safe_max_words}=input.groups[n-1];
        const words=narrationWords(g.narration_ms);
        const error=checked.copyErrors.get(n);
        if (labelError && !draftLabels.labelErrors.has(n)) rejected.set(n,labelError);
        else if (g.narration_ms.includes('—') || g.narration_zh.includes('—')) rejected.set(n,`dash:G${n}`);
        else if (error) rejected.set(n,error);
        else if (words>safe_max_words) {
          rejected.set(n,`words:G${n}`);
          // Allow a short-window miss in the routing decision, never waive the actual picture budget.
          if (window_seconds<10 && words<=safe_max_words+2) mild++;
        }
        if (rejected.has(n)) merged.groups[n-1]=originals[n-1];
      }
      if (rejected.size*2>eligible.length && !(mild===1 && rejected.size===1)) decline('low_adoption');
      if (rejected.size===eligible.length) return keep('kept_review',[...rejected.values()][0],groups);
      const final=restored.length || rejected.size ? context.validate(merged) : checked;
      phase='visual';
      if (context.acceptsPicture && !await context.acceptsPicture(final.blueprint)) {
        decline('visual_plan_rejected');
        return keep('kept_review','visual_plan_rejected',groups);
      }
      const edits=(key:'narration_ms'|'narration_zh')=>merged.groups.flatMap((g,i)=>g[key]===originals[i][key]?[]:[i+1]);
      const reason=[...rejected.values()][0] ?? (restored.length?'label_fallback:'+restored.join(','):undefined);
      logViewing({stage:'polish_result',outcome:'applied',reason,msEdits:edits('narration_ms'),zhEdits:edits('narration_zh'),
        diagnoses:groups.map(g=>g.diagnosis),angles:groups.map(g=>g.angle)});
      return {checked:final,unpolished:[...rejected.keys()]};
    },result=>!result.unpolished.length?'accepted':result.unpolished.length===eligible.length?'rejected':'partial');
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof V2JournalError) throw error;
    if (phase==='request') return keep('failed',error instanceof V2TransportError ? error.reason : 'request_failed');
    return keep('kept_review',phase+'_failed');
  }
}
