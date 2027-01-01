import {invalidV3TimingOrCamera} from './v2-copy-claims';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import spec from './protocol-v3.8.json' with {type:'json'};
import type {V2Window} from './v2-source-sentences';
import type {V2Group,V2Stage} from './v2-blueprint-generator';

export type CutPlan={conventional_trap:string;core_move:string;closing_cta_kind:'none'|'plain'|'crafted';
  selected_clips:Array<{id:string;stage:V2Stage;window:V2Window;cut_intent:string}>;
  dropped_clips:Array<{window:V2Window;topic:string;drop_reason:string}>};
export type Segment={segment_id:string;filming_shift:string;viewer_doubt_cleared:string;
  narration_ms:string;frame_id:string;secondary_frame_id:string;callout_labels:string[];
  visual_emphasis:{technique:V2Group['visual_emphasis']['technique'];focus_note:string}};
export type Mentor={segments:Segment[]};
export type Final=Mentor & {
  segment_audit:Array<{segment_id:string;main_frame_check:string;secondary_frame_check:string;continuity_and_cuts_check:string;
    p0_action_and_occlusion_check:string;has_conflict:boolean;conflict_note:string}>;
  fact_edits:Array<{segment_id:string;field:string;before:string;after:string;reason:string}>;
  uncertainties:Array<{segment_id:string;field:string;claim:string;reason:string}>};
export type Coordinate={id:string;seconds:number;clip_s:number};
export type Clip={id:string;window:V2Window;coordinates:Coordinate[]};
export type Part={text:string}|{inlineData:{mimeType:string;data:string}};
export const hashBody=(data:string|Buffer)=>createHash('sha256').update(data).digest('hex');
export const protocolHash=hashBody(JSON.stringify(spec,null,2)+'\n');
export const requestModel=spec.models[0];
export function encodeRequest(i:1|2|3,input:unknown,media:Part[]) {
  return JSON.stringify({systemInstruction:{parts:[{text:spec.instructions[i]}]},
    contents:[{role:'user',parts:[{text:JSON.stringify(input)},...media]}],generationConfig:{
      responseMimeType:'application/json',responseSchema:spec.schemas[i],temperature:[0,.1,.55,.1][i],
      maxOutputTokens:[0,8192,12288,20480][i],thinkingConfig:spec.thinkingByStep[i]}});
}

type Shape={type:string;properties?:Record<string,Shape>;items?:Shape;enum?:string[];minItems?:number;maxItems?:number};
function validate(shape:Shape,value:unknown,key='root') {
  const invalid=()=>Error('v3_schema_invalid:'+key);
  switch(shape.type) {
    case 'OBJECT': {
      if(!value||typeof value!=='object'||Array.isArray(value))throw invalid();
      const entries=Object.entries(shape.properties!);
      if(Object.keys(value).length!==entries.length)throw invalid();
      for(const [k,child] of entries)validate(child,(value as Record<string,unknown>)[k],k);
      return;
    }
    case 'ARRAY':
      if(!Array.isArray(value)||value.length<(shape.minItems??0)||value.length>(shape.maxItems??Infinity))throw invalid();
      for(const item of value)validate(shape.items!,item,key);
      return;
    case 'STRING':
      if(typeof value!=='string'||(!value.trim()&&!['after','conflict_note'].includes(key))||
        (shape.enum&&!shape.enum.includes(value)))throw invalid();
      return;
    case 'NUMBER': if(!Number.isFinite(value))throw invalid(); return;
    case 'BOOLEAN': if(typeof value!=='boolean')throw invalid(); return;
    default:throw invalid();
  }
}
export function checkPlan(value:unknown,duration:number) {
  validate(spec.schemas[1] as unknown as Shape,value);
  // Leave the raw response intact. Persist the clamped end so replay sees the same window.
  const plan = structuredClone(value as CutPlan);
  const clips=plan.selected_clips;
  if(clips[0].stage!=='hook'&&clips[0].stage!=='pain_or_hook')throw Error('v3_opening_stage');
  if(clips.slice(0,-1).some(c=>c.stage==='advanced_cta')||
    (plan.closing_cta_kind==='crafted')!==(clips.at(-1)?.stage==='advanced_cta'))throw Error('v3_closing_cta');
  const all = [...clips, ...plan.dropped_clips];
  for (const {window} of all) {
    const [a, b] = window;
    const atEnd = b >= duration - 1e-6 && b <= duration + 1e-6;
    if (a < 0 || Number(a.toFixed(3)) !== a || b > duration + 0.001 || (!atEnd && Number(b.toFixed(3)) !== b))
      throw Error('v3_window_bounds');
    window[1] = Math.min(b, duration);
    if (!(a < window[1])) throw Error('v3_window_bounds');
  }
  const ordered=[...all].sort((x,y)=>x.window[0]-y.window[0]);
  if(ordered.some((c,i)=>i>0&&c.window[0]<ordered[i-1].window[1]))throw Error('v3_window_overlap');
  plan.selected_clips.forEach((c,i)=>{
    const [a]=c.window;
    if(c.id!==`P${i+1}`||Array.from(c.cut_intent).length>35||a<(plan.selected_clips[i-1]?.window[1]??0))throw Error('v3_invalid_selection');
  });
  for(const text of [plan.core_move,plan.conventional_trap,...plan.selected_clips.map(c=>c.cut_intent)]) {
    if(invalidV3TimingOrCamera(text))throw Error('v3_camera_or_seconds');
  }
  return plan;
}

function checkedSegments(doc:Mentor,clips:Clip[]) {
  if(doc.segments.length!==clips.length)throw Error('v3_segment_count');
  doc.segments.forEach((s,i)=>{
    const {id,window:[a,b],coordinates}=clips[i];
    const unique=(key:string)=>coordinates.filter(f=>f.id===key&&f.seconds>=a&&f.seconds<b).length===1;
    if(s.segment_id!==id||!unique(s.frame_id))throw Error('v3_coordinate');
    if(s.secondary_frame_id===s.frame_id||!unique(s.secondary_frame_id))throw Error('v3_secondary_outside');
    const focus=s.visual_emphasis.focus_note;
    if([...focus].length>15||!/[㐀-鿿]/u.test(focus)||/F\d+/iu.test(focus))throw Error('v3_focus');
    if(s.callout_labels.some(l=>!/^\S+(?:\s+\S+){1,4}$/u.test(l.trim())))throw Error('v3_labels');
    for(const text of [s.filming_shift,s.viewer_doubt_cleared,s.narration_ms,...s.callout_labels,focus]) {
      if(invalidV3TimingOrCamera(text))throw Error('v3_camera_or_seconds');
    }
  });
}
export function checkMentor(value:unknown,clips:Clip[]) {
  validate(spec.schemas[2] as unknown as Shape,value);
  const doc=value as Mentor;
  checkedSegments(doc,clips);
  return doc;
}
function fields(s:Segment):Record<string,string> {
  const {visual_emphasis,callout_labels,...rest}=s;
  return {...rest,technique:visual_emphasis.technique,'visual_emphasis.focus_note':visual_emphasis.focus_note,
    ...Object.fromEntries(callout_labels.map((label,i)=>[`callout_labels[${i}]`,label]))};
}
const visualField = /^(?:secondary_frame_id|frame_id|visual_emphasis(?:\.|$)|technique$|focus_note$|callout_labels(?:\[|$))/iu;
const visualClaim = /视觉|遮挡|不可辨|看不清|画面|镜头|切镜|硬切|连拍|景别|机位|物性|触感|洁净|前史|主帧|备帧|帧号/u;

export function checkFinal(value:unknown,mentor:Mentor,clips:Clip[]) {
  validate(spec.schemas[3] as unknown as Shape,value);
  const final=value as Final;
  checkedSegments(final,clips);
  // Speech ambiguities are review notes. Never route a visual defect through this channel.
  for (const {segment_id, field, claim, reason} of final.uncertainties) {
    if (!clips.some(c => c.id === segment_id) || visualField.test(field.trim()) || visualClaim.test(claim)
      || visualClaim.test(reason)) throw Error('v3_audit_invalid');
  }
  if(final.segment_audit.length!==clips.length||final.segment_audit.some((a,i)=>
    a.segment_id!==clips[i].id||[...a.secondary_frame_check].length>50||a.has_conflict&&!a.conflict_note.trim()))throw Error('v3_audit_invalid');
  const replay=mentor.segments.map(fields);
  for(const {segment_id,field,before,after} of final.fact_edits) {
    const group=replay.find(g=>g.segment_id===segment_id);
    const text=group?.[field];
    if(!group||!text||before===after||!text.includes(before)||text.indexOf(before)!==text.lastIndexOf(before))
      throw Error('v3_edit_not_unique');
    group[field]=text.replace(before,()=>after);
  }
  if(!isDeepStrictEqual(replay,final.segments.map(fields)))throw Error('v3_undeclared_rewrite');
  return final;
}
