/** Human-only reading context. No translation, matching judgment or review input. */
import type {readBlueprint} from '../../src/clipmentor/blueprint-lint';
import type {ReviewBoardRow} from './blueprint-review-board';
import {labelTranslationsShape} from '../../src/clipmentor/author-translations';
import {sourceFrameSeekMs} from '../../shared/source-frame-seek';
import type {SourceReviewView} from '../../shared/clipmentor-handoff';
import type {ClipMentorAnalysis} from '../../src/clipmentor/analysis';
type Data=ReturnType<typeof readBlueprint>;
export const object=(v:unknown):Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
export const array=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
export const string=(v:unknown)=>typeof v==='string'?v:'';
const range=(v:unknown):v is [number,number]=>Array.isArray(v)&&v.length===2&&v.every(n=>typeof n==='number'&&Number.isFinite(n))&&v[0]>=0&&v[1]>v[0];
export const overlaps=(a:[number,number],b:[number,number])=>a[0]===a[1]?b[0]<=a[0]&&a[0]<b[1]:b[0]===b[1]?a[0]<=b[0]&&b[0]<a[1]:a[0]<b[1]&&b[0]<a[1];
export function sourceSpeech(data:Data,rows:ReadonlyArray<Pick<ReviewBoardRow,'range'>>){
 return array(data.analysis.evidence).map(object).filter(e=>e.kind==='original_claim'&&string(e.text)&&range(e.source_range_seconds)
  && rows.some(r=>r.range&&overlaps(r.range,e.source_range_seconds as [number,number])))
  .sort((a,b)=>(a.source_range_seconds as number[])[0]-(b.source_range_seconds as number[])[0])
  .map(e=>({id:string(e.evidence_id),range:e.source_range_seconds as [number,number],ms:string(e.text),zh:string(e.meaning_zh).trim()}));
}
export function unitUnknowns(data:Data,id:string){
 const breakdown=object(data.analysis.source_breakdown),unit=array(breakdown.units).map(object).find(u=>u.unit_id===id);
 const ids=new Set([...array(unit?.original_segment_ids),...array(unit?.explanation_segment_ids)]);
 return [...new Set(array(breakdown.segments).map(object).filter(s=>ids.has(s.segment_id)).flatMap(s=>array(s.unknowns)).map(string).filter(Boolean))];
}
export function translatedLineLabels(raw:Record<string,unknown>){
 const labels=array(raw.labels).map(v=>typeof v==='string'?v:string(object(v).text)),given=raw.labels_zh;
 // Validate original positions before hiding empty text in the presentation.
 const invalid=(raw.labels!==undefined&&!Array.isArray(raw.labels))||labels.some(v=>!v.trim())||!labelTranslationsShape(given,labels);
 return{invalid,pairs:labels.map((ms,i)=>({ms,zh:invalid?'':string(Array.isArray(given)?given[i]:undefined).trim()})).filter(p=>p.ms.trim())};
}
export function translatedLabels(data:Data,lineId:string){
 return translatedLineLabels(data.lines.find(l=>l.id===lineId)?.raw??{});
}
export function v2TeachingFrame(analysis:ClipMentorAnalysis|undefined,unitId:string,[from,to]:[number,number]){
 if(analysis?.import_origin!=='blueprint_v2')return;
 const ids=new Set(analysis.points.filter(point=>point.unit_id===unitId).flatMap(point=>point.evidence_ids));
 const matches=analysis.evidence.filter(e=>ids.has(e.evidence_id)&&e.kind==='visible_action'
  &&e.observation_method==='source_frame_contact_sheet'&&e.call_status==='succeeded'
  &&e.source_ids.includes(analysis.source.asset_id));
 if(matches.length!==1)return;
 const {source_frame:frame,time_seconds:seconds}=matches[0];
 if(typeof frame==='number'&&Number.isSafeInteger(frame)&&frame>=0&&typeof seconds==='number'
  &&(from===to?seconds===from:seconds+1e-7>=from&&seconds<to))return {frame,seconds};
}
export function v3ReviewFrames(analysis:ClipMentorAnalysis|undefined,unitId:string,[from,to]:[number,number],
 fps:number,duration:number){
 if(analysis?.blueprintMode!=='v3')return;
 const unit=analysis.blueprint.find(u=>u.unit_id===unitId);
 const meta=object(object(unit).v2);
 const anchors=new Set([string(meta.frame_id),string(meta.secondary_frame_id)]);
 const pool=array(meta.windowFrames).map(object).flatMap(({id,seconds})=>
  typeof id==='string'&&id.trim()&&typeof seconds==='number'&&Number.isFinite(seconds)&&seconds>=from&&seconds<to
   ?[{id,seconds}]:[]).sort((a,b)=>a.seconds-b.seconds);
 const selected=[...anchors].flatMap(id=>pool.find(f=>f.id===id)??[]);
 const extras=pool.filter(f=>!anchors.has(f.id));
 const count=Math.min(4-selected.length,extras.length);
 for(let i=0;i<count;i++)selected.push(extras[Math.round(i*(extras.length-1)/Math.max(1,count-1))]);
 selected.sort((a,b)=>a.seconds-b.seconds);
 const last=Math.max(0,frameFloor(duration*fps-1));
 return selected.map(({seconds})=>({frame:Math.min(last,Math.max(0,Math.round(seconds*fps))),seconds}));
}
export const frameFloor=(value:number)=>
 Math.abs(value-Math.round(value))<=4*Number.EPSILON*Math.max(1,Math.abs(value))?Math.round(value):Math.floor(value);
export function movingWindowFrameBounds([from,to]:[number,number],fps:number){
 const first=Math.ceil(from*fps-1e-8);
 return {first,last:Math.max(first,frameFloor((to-1/fps)*fps))};
}
export function contextReviewFrame([from,to]:[number,number],fps:number,duration:number,hasLabel:boolean){
 if(from===to){
  const frame=Math.ceil(sourceFrameSeekMs(from*1000)*fps/1000-1e-8);
  return frame/fps<duration?frame:undefined;
 }
 const {first}=movingWindowFrameBounds([from,to],fps),middle=frameFloor((from+to)*fps/2);
 const frame=Math.min(Math.max(0,frameFloor(duration*fps-1)),hasLabel?Math.max(first,middle):first);
 return frame/fps<from-1e-8||frame/fps>=to?undefined:frame;
}
export function matchesRequiredReviewView(frame:Pick<ReviewBoardRow['frames'][number],'selection'|'seconds'>,view:SourceReviewView,fps:number){
 const selected=frame.selection;
 if(selected?.shortLabel?.zh!==view.labelZh||selected.shortLabel.ms!==view.labelMs||selected.end===undefined)return false;
 const [start,end]=view.range;
 if(selected.start<start||selected.end>end||frame.seconds<start||frame.seconds>=end)return false;
 return view.kind==='still'?selected.start===selected.end:selected.end-selected.start>=2/fps-1e-6;
}
export function matchingContextLabel(labels:readonly {ms:string;zh:string}[],purpose:unknown){
 const text=string(purpose);
 const matches=labels.filter(({zh,ms})=>(zh&&text.includes(zh))||text.includes(ms));
 return matches.length===1?matches[0]:undefined;
}
type ReviewFrame=ReviewBoardRow['frames'][number];
export function reviewFrameLabelConflicts(frames:readonly Pick<ReviewFrame,'key'|'seconds'|'selection'>[]){
 const conflicts=new Set<string>();
 const byFrame=new Map<string,typeof frames[number]>();
 const bySelection=new Map<string,typeof frames[number]>();
 for(const frame of frames){
  const selection=frame.selection, label=selection?.shortLabel;
  if(!selection||!label)continue;
  const key=JSON.stringify([selection.segmentId,selection.start]);
  for(const prior of [byFrame.get(frame.key),bySelection.get(key)]){
   const other=prior?.selection?.shortLabel;
   if(other&&(label.ms!==other.ms||label.zh!==other.zh))
    conflicts.add(`原片 ${prior.seconds.toFixed(2)} 秒（${prior.selection!.segmentId}）与 ${frame.seconds.toFixed(2)} 秒（${selection.segmentId}）的短标冲突：${other.zh||other.ms} / ${label.zh||label.ms}`);
  }
  byFrame.set(frame.key,frame);
  bySelection.set(key,frame);
 }
 return [...conflicts];
}

export function inspectReviewReplay(rows:readonly ReviewBoardRow[],requireImages=true){
 type View={row:ReviewBoardRow;index:number;frame:ReviewFrame};
 const conflicts=reviewFrameLabelConflicts(rows.flatMap(row=>row.replayFrames??row.frames));
 const first=rows[0];
 if(conflicts.length||!first||!rows.every(row=>row.stage_text===first.stage_text&&row.colors.join()===first.colors.join()
  &&!row.replayIncomplete&&(!row.replayFrames||row.frames.length===row.replayFrames.length)))return {views:[] as View[],conflicts};
 const views=new Map<string,View>();
 for(const row of rows)for(const [index,frame] of row.frames.entries()){
  const selection=frame.selection;
  if(!selection||requireImages&&!frame.jpeg)continue;
  const key=JSON.stringify([selection.segmentId,selection.start]);
  const prior=views.get(key),before=prior?.frame.selection?.shortLabel,after=selection.shortLabel;
  if(!prior||!before&&after)views.set(key,{row,index,frame});
 }
 const distinct=new Map<string,View>();
 for(const view of views.values()){
  const prior=distinct.get(view.frame.key);
  const a=prior?.frame.selection?.shortLabel,b=view.frame.selection?.shortLabel;
  if(!prior||!a&&b)distinct.set(view.frame.key,view);
 }
 const candidates=[...distinct.values()];
 const result=candidates.length<=8?candidates:candidates.filter(({frame})=>frame.selection?.shortLabel);
 const labels=result.flatMap(({frame})=>frame.selection?.shortLabel?[frame.selection.shortLabel.ms]:[]);
 return {views:new Set(labels).size>=2&&result.length<=8?result:[],conflicts:[] as string[]};
}
export function stageTranslations(data:Data,row:ReviewBoardRow){
 const selected=data.selectedPlans.find(p=>p.unit.unit_id===row.unit_id),plan=object(selected?.resolved?.operational??selected?.plan);
 const cues=object(plan.viewer_stage_cues??object(plan.execution_plan).viewer_stage_cues);
 return(row.stage==='original'?[object(cues.original)]:array(cues.revisit).map(object).filter(c=>array(c.line_ids).some(id=>row.line_ids.includes(string(id)))))
  .filter(c=>string(c.text)).map(c=>({ms:string(c.text),zh:string(c.zh)}));
}
