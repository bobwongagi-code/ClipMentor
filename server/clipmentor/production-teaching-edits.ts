import {creatorSpokenSentences,spokenEditFinding,spokenEditKey,spokenEditRange} from './production-creator-quality';
import {randomUUID} from 'node:crypto';
import type {ProjectDoc} from '../../src/editor/types';
import type {AgentToolSchema} from '../../src/agent/tool-schema';
import {currentPicturePhases,picturePhaseLineIds} from '../../src/clipmentor/blueprint-picture-notices';
import {checkSourceBreakdown,groupedPlaybackRelations,PicturePlanIssue,registerGroupedPlayback} from '../../src/clipmentor/source-breakdown';
import {segmentWords} from '../../src/captions/segmenter';
import {CAPTION_MAX_CHARS_PER_LINE} from '../../src/captions/types';
import {digestValue} from '../agent-runs/store-values';
import type {TeachingRepairScope} from './production-teaching-repair-scope';

const tool = 'revise_clipmentor_analysis';
const copy = 'set_copy_candidate';
const picture = 'set_picture_plan';
type RecordFields = Record<string,unknown>;
const row = (value:unknown):value is RecordFields => !!value && typeof value==='object' && !Array.isArray(value);
const text = (value:unknown):value is string => typeof value==='string' && !!value.trim();
const range = (value:unknown):value is [number,number] => Array.isArray(value) && value.length===2
 && value.every(seconds=>typeof seconds==='number' && Number.isFinite(seconds)) && value[0]>=0 && value[1]>=value[0];
const same = (before:unknown,after:unknown) => digestValue(before)===digestValue(after);
const rootFields = ['action','id','record'];
function teachingEditRecord(action: unknown, position?: string | number, choices?: number[]) {
 const lineId = {type:'string', ...(typeof position==='string'?{enum:[position]}:{})};
 const phaseIndex = {type:'integer', ...(typeof position==='number'?{enum:[position]}:{})};
 if(action===copy) {
  return {
   properties:{line_id:lineId,narration_ms:{type:'string',minLength:1},zh:{type:'string',minLength:1}},
   required:['line_id','narration_ms','zh'],
  };
 }
 if(choices?.length) {
  return {
   properties:{phase_index:phaseIndex,window_choice:{type:'integer',enum:choices},window_reason:{type:'string',minLength:1}},
   required:['phase_index','window_choice','window_reason'],
  };
 }
 return {
  properties:{phase_index:phaseIndex,source_range_seconds:{type:'array',items:{type:'number'},minItems:2,maxItems:2}},
  required:['phase_index','source_range_seconds'],
 };
}

export function teachingEditAllowedFields(action: unknown, choices?: number[]) {
 return [...rootFields, ...Object.keys(teachingEditRecord(action, undefined, choices).properties).map(key=>'record.'+key)];
}

type PictureChoices = (unitId:string, phaseIndex:number)=>number[]|undefined;
const repairStop = 'production_teaching_write_no_progress';
export const teachingWriteStopped = (error:string|undefined) => error?.startsWith('Error: '+repairStop+' ')===true;

type SpokenPart = {sentence:number;text:string;editable:boolean};
type SpokenNote = Parameters<typeof spokenEditKey>[1];
type Target = {unitId:string;location:string} & ({action:typeof copy;lineId:string;spokenParts?:SpokenPart[]}|{action:typeof picture;phaseIndex:number});
type WriteFailure = {error:string;code:string;location:string;scope_location?:string;fields?:string[];allowed_fields?:string[]};
type FailureReceipt = {key:string;stage:string;revision:string;request:RecordFields;failure:WriteFailure};
export type TeachingWriteFailures = {epoch:number;feedbackUsed:boolean;first:FailureReceipt[];second?:FailureReceipt};

export function currentTeachingGroup(doc:ProjectDoc,id:string){
 const analysis=doc.clipMentorAnalysis;
 const unit=analysis?.blueprint.find(entry=>entry.unit_id===id);
 const registered=analysis?.source_breakdown?.units.find(entry=>entry.unit_id===id);
 const internal=(unit as {internal_review?:unknown}|undefined)?.internal_review;
 if(!analysis||!unit||!registered||!row(internal))return;
 const candidateId=internal.current_script_candidate,planId=internal.current_picture_plan;
 if(!text(candidateId)||!text(planId))return;
 const candidate=internal[candidateId],plan=internal[planId];
 if(!row(candidate)||!Array.isArray(candidate.lines)||!candidate.lines.every(row)||!row(plan))return;
 const {phases,locations,legacy,issues}=currentPicturePhases(plan,undefined,id,analysis.source.fps,analysis.source.duration_seconds);
 if(legacy||issues.length)return;
 return {analysis,unit,registered,internal,candidateId,planId,lines:candidate.lines as RecordFields[],plan,phases,locations};
}

function reportedCuts(phases:RecordFields[],lines:RecordFields[],unitId:string){
 return groupedPlaybackRelations(phases,lines.map(line=>String(line.id)),unitId)?.backwardCuts
  .map(cut=>({...cut,phase_index:cut.phase_index+1}))??[];
}

// Read positions against the copy the reader actually heard, including after a resumed edit.
type SpeechRange={sentence:number;start:number;end:number};
function scopedSpeechParts(sentences:string[],ranges:SpeechRange[],editableInside:boolean) {
 const result:SpokenPart[]=[];
 for(const [index,sentence] of sentences.entries()){
  let cursor=0;
  const add=(start:number,end:number,editable:boolean)=>{
   const text=sentence.slice(start,end).trim();
   if(text)result.push({sentence:index+1,text,editable});
  };
  const cuts=ranges.filter(range=>range.sentence===index+1).sort((a,b)=>a.start-b.start);
  for(const cut of cuts){
   if(cut.end<=cursor)continue;
   add(cursor,Math.max(cursor,cut.start),!editableInside);
   add(Math.max(cursor,cut.start),cut.end,editableInside);
   cursor=cut.end;
  }
  add(cursor,sentence.length,!editableInside);
 }
 return result;
}

function repeatEditParts(narration:string,notes:readonly SpokenNote[]) {
 const sentences=creatorSpokenSentences(narration);
 const ranges:SpeechRange[]=[];
 for(const note of notes){
  const sentence=sentences[note.sentence-1];
  if(!sentence)return;
  const [start,end]=spokenEditRange(sentence,note);
  if(sentence.slice(start,end)!==note.quote)return;
  ranges.push({sentence:note.sentence,start,end});
 }
 return scopedSpeechParts(sentences,ranges,true);
}

function keepListenerCues(narration:string,cues:SpeechRange[],rejectedQuotes:readonly (string|undefined)[]) {
 const fixes:Array<{start:number;end:number}>=[];
 for(const quote of rejectedQuotes){
  if(!quote)return;
  const start=narration.indexOf(quote);
  if(start<0||start!==narration.lastIndexOf(quote))return; // A repeated excerpt cannot locate one specific defect.
  fixes.push({start,end:start+quote.length});
 }
 const sentences=creatorSpokenSentences(narration);
 let cursor=0;
 const sentenceStarts=sentences.map(sentence=>{
  const start=narration.indexOf(sentence,cursor);
  cursor=start+sentence.length;
  return start;
 });
 const retained=cues.filter(cue=>{
  const at=sentenceStarts[cue.sentence-1];
  return at!==undefined&&cue.start>=0&&cue.end>cue.start&&cue.end<=sentences[cue.sentence-1].length
   &&!fixes.some(fix=>at+cue.start<fix.end&&at+cue.end>fix.start);
 });
 return retained.length?scopedSpeechParts(sentences,retained,false):undefined;
}

function preservesUnmarkedSpeech(parts:SpokenPart[],narration:string) {
 const tokenize=(value:string)=>Array.from(value.matchAll(/[\p{L}\p{M}\p{N}]+|[^\s]/gu),match=>({
  word:match[0],joined:match.index>0&&!/\s/u.test(value[match.index-1]),
 }));
 const before=parts.flatMap((part,i)=>{
  const previous=parts[i-1],next=parts[i+1];
  const afterCut=previous?.editable&&previous.sentence===part.sentence;
  const beforeCut=next?.editable&&next.sentence===part.sentence;
  const tokens=tokenize(part.text);
  return tokens.map(({word,joined},j)=>{
   // Only punctuation at the cut can move, e.g. finishing a retained clause with a full stop.
   const atCut=(afterCut&&j===0)||(beforeCut&&j===tokens.length-1);
   return {word,joined,editable:part.editable||atCut&&/^[.,;:!?，。；：！？]$/u.test(word),
    capitalize:afterCut&&j===(/^[,;:，；：]$/u.test(tokens[0].word)?1:0)};
  });
 });
 const after=tokenize(narration);
 let cursor=0;
 for(let start=0;start<before.length;){
  if(before[start].editable){start++;continue;}
  let end=start+1;
  while(end<before.length&&!before[end].editable)end++;
  const locked=before.slice(start,end);
  const matches=(at:number)=>locked.every(({word,joined,capitalize},j)=>{
   const next=after[at+j];
   return next&&(j===0||joined===next.joined)
    &&(word===next.word||capitalize&&word.replace(/^\p{Ll}/u,letter=>letter.toUpperCase())===next.word);
  });
  let at=cursor;
  if(end===before.length)at=after.length-locked.length;
  else if(start>0)while(at<=after.length-locked.length&&!matches(at))at++;
  if(at<cursor||!matches(at))return false;
  cursor=at+locked.length;
  start=end;
 }
 return true;
}

/** Locate only from the original receipt's structured sentence or frame binding. */
export function teachingEditTargets(scope:TeachingRepairScope,doc:ProjectDoc):Target[]|undefined {
 if(scope.stage!=='copy_review'||!scope.editable.length)return;
 const hasFinding=(id:string,reason:string)=>scope.findings.some(entry=>entry.unitId===id&&!entry.spokenEditKey&&entry.reason===reason);
 const relevantPicture=(id:string)=>scope.review.creator_checks?.groups.find(entry=>entry.unit_id===id)
  ?.checks.find(check=>check.question==='picture_support'&&check.status==='fix'
   &&hasFinding(id,check.answer));
 const relevantNarration=(id:string)=>scope.review.narration_checks?.filter(check=>check.unit_id===id&&check.status!=='ok'
  &&hasFinding(id,check.reason))??[];
 const conclusionFinding=(id:string)=>scope.review.creator_checks?.groups.find(entry=>entry.unit_id===id)
  ?.checks.find(check=>check.question==='narration_why'&&check.status==='fix'
   &&hasFinding(id,check.answer));
 const layerFixes=(id:string)=>scope.review.creator_checks?.groups.find(group=>group.unit_id===id)?.checks.filter(check=>
  check.status==='fix'&&check.line_id&&(check.question==='teaching_readback'||check.question==='evidence_boundary')
  &&hasFinding(id,check.answer))??[];
 const repeats=new Map<string,SpokenNote[]>();
 for(const finding of scope.findings){
  if(!finding.spokenEditKey)continue;
  const notes=scope.review.creator_checks?.groups.find(group=>group.unit_id===finding.unitId)?.spoken_edits;
  const note=notes?.find(entry=>entry.kind==='repeat'&&spokenEditKey(finding.unitId,entry)===finding.spokenEditKey
   &&spokenEditFinding(entry)===finding.reason);
  if(!note)return [];
  repeats.set(finding.unitId,[...repeats.get(finding.unitId)??[],note]);
 }
 const local=scope.editable.some(id=>relevantPicture(id)||relevantNarration(id).length||conclusionFinding(id)||layerFixes(id).length||repeats.has(id));
 if(!local)return;
 const targets:Target[]=[];
 for(const id of scope.editable){
  const current=currentTeachingGroup(doc,id);
  if(!current)return [];
  const location='第 '+(scope.groups.findIndex(entry=>entry.id===id)+1)+' 组 '+id;
  const verdict=scope.review.creator_checks?.groups.find(entry=>entry.unit_id===id);
  const finding=relevantPicture(id);
  const narration=relevantNarration(id),layers=layerFixes(id),conclusion=conclusionFinding(id);
  const fullLineFixes=new Set([...narration.map(check=>check.line_id),...layers.map(check=>check.line_id),
   ...(conclusion?[current.plan.creator_conclusion_line_id]:[])]);
  const repeatNotes=repeats.get(id)??[];
  const ids=new Set([...fullLineFixes,...repeatNotes.map(note=>note.line_id)]);
  const hasCopy=ids.size>0;
  if(hasCopy){
   for(const lineId of ids){
    if(!text(lineId)||current.lines.filter(line=>line.id===lineId).length!==1)return [];
    const target={unitId:id,action:copy,lineId,location:location+' '+lineId} as const;
    const reviewed=scope.groups.find(entry=>entry.id===id)?.lines.find(line=>line.id===lineId)?.text;
    if(fullLineFixes.has(lineId)){
     const cues=scope.review.spokenReadingSources?.find(entry=>entry.unit_id===id)?.cues?.filter(cue=>cue.lineId===lineId);
     if(reviewed&&cues?.length){
      const lineFindings=narration.filter(check=>check.line_id===lineId);
      const judgments=[...layers.filter(check=>check.line_id===lineId),
       ...(conclusion&&current.plan.creator_conclusion_line_id===lineId?[conclusion]:[])];
      // A line-level judgment with no matching, located narration finding remains editable.
      if(lineFindings.length&&judgments.every(check=>lineFindings.some(finding=>finding.reason===check.answer))){
       const spokenParts=keepListenerCues(reviewed,cues,lineFindings.map(finding=>finding.quote));
       if(spokenParts){targets.push({...target,spokenParts});continue;}
      }
     }
     targets.push(target);continue;
    }
    const spokenParts=reviewed&&repeatEditParts(reviewed,repeatNotes.filter(note=>note.line_id===lineId));
    if(!spokenParts)return [];
    targets.push({...target,spokenParts});
   }
   if(!finding)continue;
  }
  if(!finding?.frame_index||!hasCopy&&verdict?.checks.some(check=>check.status!=='ok'&&check!==finding
   &&hasFinding(id,check.answer)))return [];
  if(!Array.isArray(current.plan.phases))return []; // Historical nested plans remain readable.
  const frame=scope.frames.find(entry=>entry.index===finding.frame_index&&entry.unit===id);
  if(!frame)return [];
  const matches=current.phases.flatMap((phase,index)=>
   same(phase.source_range_seconds??phase.source_seconds,frame.window)
    && same(picturePhaseLineIds(phase),frame.lineIds)?[index]:[]);
  const indexed=matches.find(index=>frame.row===id+'/'+index);
  const index=indexed??(matches.length===1?matches[0]:undefined);
  if(index===undefined)return [];
  targets.push({unitId:id,action:picture,phaseIndex:index+1,location:location+' '+current.locations[index]});
 }
 return targets;
}

export function teachingEditMaterial(doc:ProjectDoc,targets:Target[],decisionFor?:(id:string)=>string|undefined){
 return [...new Set(targets.map(target=>target.unitId))].map(id=>{
  const current=currentTeachingGroup(doc,id)!;
  const points=current.analysis.source_breakdown!.points.filter(point=>current.registered.coverage.some(entry=>entry.point_id===point.point_id));
  const segments=current.analysis.source_breakdown!.segments.filter(segment=>
   current.registered.original_segment_ids.includes(segment.segment_id)||current.registered.explanation_segment_ids.includes(segment.segment_id)
   ||points.some(point=>point.segment_ids.includes(segment.segment_id)));
  return {unit_id:id,targets:targets.filter(target=>target.unitId===id),decision:decisionFor?.(id)??current.registered.teaching_selection?.decision,
   relation_line:current.plan.creator_conclusion_line_id,narration:current.lines,
   in_playback_order:current.phases.map((phase,index)=>({phase_index:index+1,mode:phase.mode,line_ids:picturePhaseLineIds(phase),
    source_range_seconds:phase.source_range_seconds??phase.source_seconds,picture:phase.picture})),
   revisit_purpose:current.registered.revisit_purpose,
   revisits:reportedCuts(current.phases,current.lines,id),
   registered_evidence:points.map(point=>({point_id:point.point_id,segments:point.segment_ids,teaching_basis:point.teaching_basis})),
   registered_windows:segments.map(({segment_id,source_range_seconds})=>({segment_id,source_range_seconds}))};
 });
}

export function teachingEditSchema(schema:AgentToolSchema,targets:Target[],pictureChoices?:PictureChoices):AgentToolSchema {
 if(schema.name!==tool)return schema;
 return {...schema,description:'只改本轮点名的一行口播或一个现有画面窗口。目标给出 spokenParts 时，保留 editable 为 false 的文字及顺序，只删改其余部分。整行都被点名时可改写为有用的非空口播。宿主继承原画面、证据和未修改内容。',
  input_schema:{type:'object',additionalProperties:false,required:rootFields,properties:{
   action:{type:'string',enum:[...new Set(targets.map(target=>target.action))]},
   id:{type:'string',enum:[...new Set(targets.map(target=>target.unitId))]},record:{type:'object'}},
   oneOf:targets.map(target=>{
    const choices=target.action===picture?pictureChoices?.(target.unitId,target.phaseIndex):undefined;
    const id=target.action===copy?target.lineId:target.phaseIndex;
    return {properties:{action:{const:target.action},id:{const:target.unitId},
     record:{type:'object',additionalProperties:false,...teachingEditRecord(target.action,id,choices)}}};
   })}};
}

/** Validate before the canonical tool validator so rejected writes still get normal tool receipts. */
export function resolveTeachingEdit(submission:unknown,targets:Target[],doc:ProjectDoc,brief:string,pictureChoices?:PictureChoices){
 const input=row(submission)?submission:{};
 const action=input.action, record=row(input.record)?input.record:{};
 const isCopy=action===copy;
 const field=isCopy?'line_id':'phase_index';
 const positionLabel=record[field];
 const location='组 '+(text(input.id)?input.id:'未选择')+' '+(text(positionLabel)||typeof positionLabel==='number'?positionLabel:'未选择');
 const unitTargets=targets.filter(target=>target.unitId===input.id);
 const operationTargets=unitTargets.filter(target=>target.action===action);
 const matches=(value:unknown)=>operationTargets.find(target=>(target.action===copy?target.lineId:target.phaseIndex)===value);
 const position=matches(record[field]);
 const alias=record[isCopy?'lineId':'phaseIndex'];
 const explicit=(value:unknown)=>isCopy?text(value):Number.isInteger(value);
 const located=position??(!explicit(positionLabel)?matches(alias):undefined)
  ??(!explicit(positionLabel)&&!explicit(alias)&&operationTargets.length===1?operationTargets[0]:undefined);
 const scopeLocation=located?.location;
 const choices=located?.action===picture?pictureChoices?.(located.unitId,located.phaseIndex):undefined;
 const allowed=Object.keys(teachingEditRecord(action,undefined,position?undefined:choices).properties);
 const failure=(code:string,error:string,fields?:string[])=>({args:input,failure:{
  code,error,location:position?.location??location,...(fields?{fields}:{}),
  ...(scopeLocation?{scope_location:scopeLocation}:{}),allowed_fields:teachingEditAllowedFields(action,choices),
 } satisfies WriteFailure});
 if(action!==copy&&action!==picture)return failure('operation','只可使用本轮清单所列的口播或画面局部操作。');
 const extras=[...Object.keys(input).filter(key=>!rootFields.includes(key)),
  ...Object.keys(record).filter(key=>!allowed.includes(key)).map(key=>'record.'+key)];
 if(extras.length)return failure('extra_fields','局部写入包含多余字段：'+extras.join('、'),extras);
 if(!position)return failure('frozen_location',location+' 不在本轮可写清单。',[field]);
 if(isCopy&&(!text(record.narration_ms)||!text(record.zh)))
  return failure('copy_text','请提交非空马来语口播与中文大意。',['record.narration_ms','record.zh']);
 if(!isCopy&&!range(record.source_range_seconds))
  return choices?.length
   ?failure('window_shape','请用 window_choice 选择已登记的窗口。',['record.window_choice'])
   :failure('window_shape','请提交有效的开始和结束秒数。',['record.source_range_seconds']);
 return {args:{...input,expectedRevision:doc.clipMentorAnalysis!.revision,
  actor:{operator:'task_operator',executor:'production_host',instruction:brief,identity:'local_declared_not_authenticated'},
  reason:'按独立审核点名修改 '+position.location}};
}

function pictureContent(plan:RecordFields){
 const {status:_status,review_status:_review,production_allowed:_allowed,base_analysis_revision:_revision,
  script_candidate_id:_candidate,selected_narration:_copy,...content}=plan;
 return content;
}

function withoutCopyText(line:RecordFields){
 const {narration_ms:_narration,zh:_zh,caption_lines:_captions,...rest}=line;
 return rest;
}

export function teachingCaptionLines(narration:string){
 // Keep spoken counts and their Malay units together when the host paginates a draft.
 const words=narration.trim().replace(/\s+/gu,' ').match(/(?<!\S)\d[\d.,]*[kKmM]?\s+(?:unit|tontonan|ringgit)\b[^\s]*|\S+/giu)??[];
 if(!words.length)return [];
 const starts=segmentWords(words.map(text=>({text})),{maxCharsPerLine:CAPTION_MAX_CHARS_PER_LINE*2,wordsPerPage:10});
 return starts.map((start,index)=>words.slice(start,starts[index+1]).join(' '));
}

export function prepareTeachingEdit(before:ProjectDoc,args:RecordFields,targets:Target[],pictureChoices?:PictureChoices){
 const record=args.record as RecordFields;
 const target=targets.find(entry=>entry.unitId===args.id&&entry.action===args.action
  && (entry.action===copy?entry.lineId===record.line_id:entry.phaseIndex===record.phase_index))!;
 const current=currentTeachingGroup(before,target.unitId)!;
 const choices=target.action===picture?pictureChoices?.(target.unitId,target.phaseIndex):undefined;
 const fail=(code:string,error:string)=>({failure:{
  code,error,location:target.location,allowed_fields:teachingEditAllowedFields(target.action,choices),
 } satisfies WriteFailure});
 const lines=structuredClone(current.lines);
 const plan=structuredClone(current.plan);
 let change:RecordFields;
 if(target.action===copy){
  const line=lines.find(entry=>entry.id===target.lineId)!;
  const narration=(record.narration_ms as string).trim(),zh=(record.zh as string).trim();
  if(typeof line.narration_ms==='string'&&line.narration_ms.trim().replace(/\s+/gu,' ')===narration.replace(/\s+/gu,' '))
   return fail('unchanged','点名句的马来语口播没有改动。');
  if(target.spokenParts&&!preservesUnmarkedSpeech(target.spokenParts,narration))
   return fail('frozen_speech','保留本行标为不可改的原文及顺序，改写审核点名的文字。');
  const prior={narration_ms:line.narration_ms,zh:line.zh,caption_lines:line.caption_lines};
  const changed={narration_ms:narration,zh,caption_lines:teachingCaptionLines(narration)};
  Object.assign(line,changed);
  if(Array.isArray(plan.lines)&&plan.lines.some(entry=>row(entry)&&('narration_ms' in entry||'caption_lines' in entry)))
   plan.lines=plan.lines.map(entry=>row(entry)&&entry.id===target.lineId?{...entry,...changed}:entry);
  change={unit_id:target.unitId,location:target.location,line_id:target.lineId,before:prior,
   after:changed};
 }else{
  const phases=plan.phases as RecordFields[];
  const phase=phases[target.phaseIndex-1],key=Object.hasOwn(phase,'source_range_seconds')?'source_range_seconds':'source_seconds';
  const old=phase[key] as [number,number],next=record.source_range_seconds as [number,number];
  if(same(old,next))return fail('unchanged','点名窗口没有改动。');
  if((old[0]===old[1])!==(next[0]===next[1]))
   return fail('window_kind','请保留现有原速或定格类型。');
  phase[key]=next;
  change={unit_id:target.unitId,location:target.location,phase_index:target.phaseIndex,before:old,after:next,line_ids:picturePhaseLineIds(phase)};
  if(phase.mode==='original'&&row(plan.original_playback)&&plan.original_playback.mode==='selected_cuts'){
   plan.original_playback.ranges=phases.filter(entry=>entry.mode==='original').map(entry=>entry.source_range_seconds??entry.source_seconds);
  }
 }
 // Derive the same playback indexes as the existing save. Text-only edits must
 // also preserve the old indexes, including on older saved projects.
 const expectedPlayback=structuredClone(current.registered);
 const expectedPlan=structuredClone(plan);
 const inheritedPicture=(value:RecordFields)=>{
  const content=pictureContent(value);
  if(Array.isArray(content.lines)&&content.lines.some(entry=>row(entry)&&('narration_ms' in entry||'caption_lines' in entry)))
   content.lines=content.lines.map(entry=>row(entry)?withoutCopyText(entry):entry);
  return content;
 };
 try{registerGroupedPlayback(expectedPlayback,expectedPlan,{lines});}
 catch(error){
  if(error instanceof PicturePlanIssue)return fail(error.code,'现有画面窗口无法按原顺序绑定：'+error.targets.join('、'));
  throw error;
 }
 if(target.action===copy&&(!same(expectedPlayback,current.registered)||!same(inheritedPicture(expectedPlan),inheritedPicture(current.plan))))
  return fail('legacy_playback','当前稿的播放索引需要单独核对，无法仅改口播。');
 if(target.action===picture){
  const analysis=current.analysis;
  const source=analysis.source_breakdown!;
  const check={...before,clipMentorAnalysis:{...analysis,
   blueprint:analysis.blueprint.map(unit=>unit===current.unit?{...unit,internal_review:{...current.internal,[current.planId]:expectedPlan}}:unit),
   source_breakdown:{...source,units:source.units.map(unit=>unit===current.registered?expectedPlayback:unit)}}};
  const issue=checkSourceBreakdown(check).issues.find(issue=>
   issue.id===target.unitId&&(issue.code.startsWith('picture_plan_')||issue.code==='copy_picture_outside_explanation'
    ||issue.code==='original_playback_out_of_bounds')
   ||issue.code==='original_segment_outside_playback'&&current.registered.original_segment_ids.includes(issue.id));
  if(issue)return fail(issue.code,'点名窗口与已登记证据或播放顺序冲突。');
 }
 const {selected_narration:_mirror,...savedPlan}=plan;
 const plan_id='picture_plan_'+randomUUID();
 const line_guidance=current.unit.line_guidance;
 const write={...args,record:target.action===copy
  ?{source_candidate_id:current.candidateId,candidate_id:'script_candidate_'+randomUUID(),lines,plan_id,plan:savedPlan,line_guidance}
  :{script_candidate_id:current.candidateId,plan_id,plan:savedPlan,line_guidance}};
 const assertWrite=(after:ProjectDoc)=>{
  const saved=currentTeachingGroup(after,target.unitId);
  if(!saved||!same(saved.lines,lines)||!same(pictureContent(saved.plan),pictureContent(expectedPlan))
   ||!same(saved.registered,expectedPlayback)||saved.unit.line_guidance!==line_guidance)
   throw Error(target.location+' 的组内改动超出点名位置。');
 };
 if(target.action===picture){
  const {phases}=currentPicturePhases(expectedPlan,undefined,target.unitId,current.analysis.source.fps);
  change.backward_cuts=reportedCuts(phases,lines,target.unitId);
 }
 return {write,assertWrite,change};
}

export function submittedTeachingEdits(artifact:RecordFields|undefined,revision:string|undefined,reviewUnits:readonly string[]){
 if(!artifact||artifact.revision!==revision||!row(artifact.teaching_edit)||!Array.isArray(artifact.teaching_edit.changes))return [];
 return artifact.teaching_edit.changes.filter(row).flatMap(change=>
  typeof change.unit_id==='string'&&reviewUnits.includes(change.unit_id)
   ?[{unit_id:change.unit_id,...(text(change.line_id)?{line_id:change.line_id}:{phase_index:change.phase_index})}]:[]);
}

export function uneditedTeachingTargets(targets:Target[],changes:RecordFields[]){
 return targets.filter(target=>!changes.some(change=>change.unit_id===target.unitId
  && (target.action===copy?change.line_id===target.lineId:change.phase_index===target.phaseIndex)));
}

/** Keep the first failure and terminal pair on the existing task checkpoint. */
export function recordTeachingWriteFailure(history:TeachingWriteFailures|undefined,epoch:number,feedbackUsed:boolean,
 stage:string,revision:string,request:RecordFields,result:unknown){
 if(!row(result)||!text(result.error))return;
 const offendingFields=Array.isArray(result.fields)?result.fields.filter(text):[];
 const record=row(request.record)?request.record:{};
 const {actor:_actor,reason:_reason,expectedRevision:_revision,...submitted}=request;
 // Extra aliases are the same contract violation. Legitimate distinct
 // locations still have separate attempts.
 const position=record.line_id??record.phase_index;
 const location=text(result.location)?result.location:'组 '+(text(request.id)?request.id:'未选择')+' '+(text(position)||typeof position==='number'?position:'未选择');
 const code=text(result.code)?result.code:result.error;
 const first=history?.epoch===epoch&&history.feedbackUsed===feedbackUsed?history.first:[];
 const key=JSON.stringify([request.action??null,(code==='extra_fields'&&text(result.scope_location))?result.scope_location:location,
  code,code==='extra_fields'?[]:offendingFields.sort()]);
 const permitted=Array.isArray(result.allowed_fields)?result.allowed_fields.filter(text):teachingEditAllowedFields(request.action);
 const entry={key,stage,revision,request:submitted,failure:{error:result.error,code,location,
  ...(offendingFields.length?{fields:offendingFields}:{}),allowed_fields:permitted}};
 const repeat=first.find(saved=>saved.key===key);
 return repeat?{epoch,feedbackUsed,first,second:entry}:{epoch,feedbackUsed,first:[...first,entry]};
}

export function stopTeachingWrite(history:TeachingWriteFailures){
 const failure=history.second?.failure;
 return failure?new Error(repairStop+' '+failure.location+' 同一写入错误第二次出现：'+failure.error):undefined;
}
