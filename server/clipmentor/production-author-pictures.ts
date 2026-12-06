import type {UserContent} from 'ai';
import {isDeepStrictEqual} from 'node:util';
import type {ProjectDoc} from '../../src/editor/types';
import {picturePhaseLineIds} from '../../src/clipmentor/blueprint-picture-notices';
import {isSourceBreakdown} from '../../src/clipmentor/source-breakdown';
import {COPY_REVIEW_IMAGE_LIMIT} from '../../shared/clipmentor-copy-review';
import {blueprintSourceSample} from './blueprint-review-board';
import {movingWindowFrameBounds} from './blueprint-review-board-human-context';
import {prepareTeachingEdit,teachingEditAllowedFields,teachingEditMaterial} from './production-teaching-edits';

type Fields=Record<string,unknown>;
type Window=[number,number];
type WriteTargets=Parameters<typeof teachingEditMaterial>[1];
export type AuthorPicturePairing='text'|'images';

function object(value:unknown):Fields|undefined {
 return value&&typeof value==='object'&&!Array.isArray(value)?value as Fields:undefined;
}

function sourceWindow(value:unknown,allowStill=false):Window|undefined {
 return Array.isArray(value)&&value.length===2&&value.every(n=>typeof n==='number'&&Number.isFinite(n))
  &&value[0]>=0&&(value[0]<value[1]||allowStill&&value[0]===value[1])?value as Window:undefined;
}

interface PictureOffer {
 unit_id:string;
 point_ids:string[];
 segment_id:string;
 phase_index?:number;
 line_ids?:string[];
 evidence_ids:string[];
 source_range_seconds:Window;
}
interface WindowChoice {
 selection:number;
 kind:'current'|'alternative';
 source_range_seconds:Window;
}
interface PictureCard extends PictureOffer {
 current:WindowChoice;
 alternative?:WindowChoice;
 frames:Array<{frame:number;seconds:number;roles:string[]}>;
}
interface SelectedWindow {
 unit_id:unknown;
 phase_index:unknown;
 choice:unknown;
 reason:unknown;
 range:Window;
 line_id?:unknown;
}

function evidenceOffers(doc:ProjectDoc,unitIds?:readonly string[],targets?:WriteTargets):Array<{unitId:string;offers:PictureOffer[]}> {
 const analysis=doc.clipMentorAnalysis;
 const ledger=analysis?.source_breakdown;
 if(!analysis||!ledger)return [];
 const scoped=targets?teachingEditMaterial(doc,targets):undefined;
 return ledger.units.filter(unit=>!unitIds||unitIds.includes(unit.unit_id)).map(unit=>{
  const evidence=ledger.segments.flatMap(segment=>{
   if(!unit.explanation_segment_ids.includes(segment.segment_id))return [];
   const pointIds=unit.coverage.filter(entry=>entry.treatment==='explain'&&ledger.points.some(point=>
    point.point_id===entry.point_id&&point.segment_ids.includes(segment.segment_id))).map(entry=>entry.point_id);
   if(!pointIds.length||segment.source_range_seconds[1]>analysis.source.duration_seconds)return [];
   return [{unit_id:unit.unit_id,point_ids:pointIds,segment_id:segment.segment_id,source_range_seconds:segment.source_range_seconds,
    evidence_ids:segment.visible_evidence_ids}];
  });
  const material=scoped?.find(item=>item.unit_id===unit.unit_id);
  if(!targets)return {unitId:unit.unit_id,offers:evidence};
  const offers=material?.in_playback_order.flatMap((phase):PictureOffer[]=>{
   if(phase.mode!=='explanation'||!material.targets.some(target=>target.action==='set_picture_plan'
    ?target.phaseIndex===phase.phase_index:phase.line_ids.includes(target.lineId)))return [];
   const range=sourceWindow(phase.source_range_seconds);
   const linePoints=material.narration.filter(line=>phase.line_ids.includes(String(line.id)))
    .flatMap(line=>Array.isArray(line.point_ids)?line.point_ids:[]);
   const registered=range&&evidence.find(item=>item.source_range_seconds[0]<=range[0]&&range[1]<=item.source_range_seconds[1]
    &&item.point_ids.some(point=>linePoints.includes(point)));
   return range&&registered?[{...registered,source_range_seconds:range,phase_index:phase.phase_index,line_ids:phase.line_ids}]:[];
  })??[];
  return {unitId:unit.unit_id,offers};
 });
}

const instruction='按组和教学点选择。对应句有配对清单时，为它的首个讲解阶段选窗口。'
 +'在 phases 的该讲解阶段填 window_choice；选择备选时同阶段填非空 window_reason，说清它对观众有什么帮助。'
 +'省略该阶段 source_range_seconds/source_seconds 和对应新口播句的 source_seconds，由宿主填回。'
 +'同一句其他阶段和同组其他证据沿用现有工具格式。'
 +'只看相应组窗。配对帧是原片样本，连续动作需看原片。没有清单的组继续从已登记证据取材。';

/** Sample the bounds of a registered window and give the author a later entry to inspect. */
export async function prepareAuthorPictures(doc:ProjectDoc,mode:AuthorPicturePairing,signal:AbortSignal,
 unitIds?:readonly string[],targets?:WriteTargets){
 const groups=evidenceOffers(doc,unitIds,targets);
 const source=doc.clipMentorAnalysis?.source;
 if(!source)return;
 const cards:PictureCard[]=[];
 const frameSet=new Set<number>();
 const offersByGroup=groups.map(group=>group.offers);
 const offers=offersByGroup.flatMap(group=>group.map((offer,index)=>({offer,index}))).sort((a,b)=>a.index-b.index);
 for(const {offer} of offers){
  const [start,end]=offer.source_range_seconds;
  const {first,last}=movingWindowFrameBounds(offer.source_range_seconds,source.fps);
  if(first/source.fps>=end)continue;
  const midpoint=Math.floor((first+last)/2);
  const registeredFrames=doc.clipMentorAnalysis?.evidence.flatMap(entry=>{
   const time=entry.time_seconds;
   if(!offer.evidence_ids.includes(entry.evidence_id)||typeof time!=='number')return [];
   const frame=Math.round(time*source.fps);
   return first<frame&&frame<last?[frame]:[];
  })??[];
  const next=registeredFrames.sort((a,b)=>Math.abs(a-midpoint)-Math.abs(b-midpoint))[0]??midpoint;
  const indices=[...new Set([first,next,last])];
  if(new Set([...frameSet,...indices]).size>COPY_REVIEW_IMAGE_LIMIT)continue;
  indices.forEach(frame=>frameSet.add(frame));
  const current:WindowChoice={selection:cards.length*2+1,kind:'current',source_range_seconds:[start,end]};
  const laterWindow:Window=[next/source.fps,end];
  const scopedTarget=targets?.find(target=>target.action==='set_picture_plan'&&target.unitId===offer.unit_id
   &&target.phaseIndex===offer.phase_index);
  const alternateAvailable=next>first&&next<last&&(!scopedTarget||!('failure' in prepareTeachingEdit(doc,{
   action:'set_picture_plan',id:scopedTarget.unitId,record:{phase_index:offer.phase_index,source_range_seconds:laterWindow},
  },[scopedTarget])));
  const alternative=alternateAvailable?{selection:current.selection+1,kind:'alternative' as const,
   source_range_seconds:laterWindow}:undefined;
  cards.push({...offer,current,alternative,frames:indices.map(frame=>({frame,seconds:frame/source.fps,
   roles:[...(frame===first?['current_entry']:[]),...(alternative&&frame===next?['alternative_entry_to_check']:[]),
    ...(frame===last?['window_end']:[])]}))});
 }
 const sampled=frameSet.size?await blueprintSourceSample(doc,[...frameSet].sort((a,b)=>a-b),signal).catch(error=>{
  signal.throwIfAborted();
  if((error as NodeJS.ErrnoException).code==='ENOSPC')throw error;
  return undefined;
 }):undefined;
 const ready=sampled?cards:[];
 // Shared context is byte-identical across experiment arms. Images follow matching labels.
 const context={instruction:targets
  ?'只改点名位置。有备选的画面阶段提交 phase_index、window_choice 和 window_reason；其他位置按当前工具显示的字段提交。配对帧只支持判断取样画面。'
  :instruction,groups:groups.map(({unitId})=>({unit_id:unitId,
  windows:ready.filter(card=>card.unit_id===unitId).map(card=>({...card,frames:card.frames.map(frame=>({
   ...frame,sha256:sampled!.pictures.get(frame.frame)!.sha256}))})),
  ...(!ready.some(card=>card.unit_id===unitId)?{status:'没有可提供的配对帧，使用本组已登记的证据。'}:{})}))};
 const attachments:Exclude<UserContent,string>=[];
 if(sampled){
  for(const [frame,picture] of sampled.pictures){
   attachments.push({type:'text',text:JSON.stringify({source_frame:frame,seconds:frame/source.fps,
    windows:ready.filter(card=>card.frames.some(view=>view.frame===frame)).map(card=>({unit_id:card.unit_id,
     current:card.current.selection,alternative:card.alternative?.selection,
     roles:card.frames.find(view=>view.frame===frame)!.roles}))})});
   if(mode==='images')attachments.push({type:'image',image:new Uint8Array(picture.bytes),mediaType:'image/jpeg'});
  }
 }
 const audit={mode,context,metrics:{sampledFrames:sampled?.pictures.size??0,pictureCount:mode==='images'?sampled?.pictures.size??0:0,
  encodedBytes:mode==='images'?sampled?.encodedBytes??0:0,localElapsedMs:sampled?.elapsedMs??0,cacheHits:sampled?.cacheHits??0}};
 return {
  content(data:Fields):UserContent {
   const main=JSON.stringify({...data,picturePairing:context});
   return attachments.length?[{type:'text',text:main},...attachments]:main;
  },
  audit,
  evidenceWriteChangesChoices(args:Fields,current:ProjectDoc):boolean {
   const ledger=args.record,analysis=current.clipMentorAnalysis;
   if(!ready.length||args.action!=='set_source_breakdown'||!analysis||!isSourceBreakdown(ledger))return false;
   const units=[...new Set(ready.map(card=>card.unit_id))];
   const proposed={...current,clipMentorAnalysis:{...analysis,source_breakdown:ledger}};
   return !isDeepStrictEqual(evidenceOffers(doc,units),evidenceOffers(proposed,units));
  },
  localChoices(unitId:string,phaseIndex:number){
   const card=ready.find(card=>card.unit_id===unitId&&card.phase_index===phaseIndex);
   return card?.alternative?[card.alternative.selection]:undefined;
  },
  resolve(args:Fields,current:ProjectDoc,committed:SelectedWindow[]=[]):{args:Fields;failure?:Fields;selections?:SelectedWindow[]} {
   const group=ready.filter(card=>card.unit_id===args.id);
   const reject=(code:string,description:string,location='组 '+String(args.id),
    phase?:typeof group)=>({args,failure:{
    code:'picture_pairing_'+code,error:description,location,
    allowed_fields:targets?teachingEditAllowedFields(args.action,phase?.flatMap(card=>card.alternative?[card.alternative.selection]:[]))
     :['record.plan.phases[].mode','record.plan.phases[].line_id','record.plan.phases[].picture',
       'record.plan.phases[].window_choice','record.plan.phases[].window_reason'],
    allowed_choices:phase
     ?phase.flatMap(card=>card.alternative?[card.alternative.selection]:[])
     :group.flatMap(card=>[card.current.selection,...(card.alternative?[card.alternative.selection]:[])])}});
   if(args.action==='import'&&ready.length||args.action==='revise'&&args.collection==='blueprint'&&group.length)
    return reject('whole_blueprint','请用本组现行口播与画面保存入口写入，保留配对窗口。');
   if(!['set_copy_candidate','set_picture_plan','select_copy_lines'].includes(String(args.action)))return {args};
   const record=object(args.record);
   if(!record)return {args};
   const available=evidenceOffers(current,unitIds,targets).find(entry=>entry.unitId===args.id)?.offers??[];
   const sourceMatches=isDeepStrictEqual(current.clipMentorAnalysis?.source,source);
   const choose=(choice:unknown,reason:unknown,accept:(card:typeof ready[number])=>boolean)=>{
    const card=group.find(card=>accept(card)&&(card.current.selection===choice||card.alternative?.selection===choice));
    const option=card&&(card.current.selection===choice?card.current:card.alternative);
    if(!option||!sourceMatches||!available.some(item=>item.segment_id===card.segment_id
     &&item.phase_index===card.phase_index&&isDeepStrictEqual(item.source_range_seconds,card.source_range_seconds)
     &&isDeepStrictEqual(item.point_ids,card.point_ids)&&isDeepStrictEqual(item.line_ids,card.line_ids)
     &&isDeepStrictEqual(item.evidence_ids,card.evidence_ids)))return;
    if(option.kind==='alternative'&&(typeof reason!=='string'||!reason.trim()))return;
    return option.source_range_seconds;
   };
   if(targets&&args.action==='set_picture_plan'){
    const phase=group.filter(card=>card.phase_index===record.phase_index&&card.alternative);
    if(!phase.length)return {args};
    const location='组 '+String(args.id)+' 阶段 '+String(record.phase_index);
    if(record.source_range_seconds!==undefined)return reject('manual_range','本入口用 window_choice 选择窗口，请移除 source_range_seconds。',location,phase);
    const range=choose(record.window_choice,record.window_reason,card=>card.phase_index===record.phase_index
     &&card.alternative?.selection===record.window_choice);
    if(!range)return reject('selection','请用 window_choice 选择本组本阶段的有效窗口，并用 window_reason 说明理由。',location,phase);
    const {window_choice:choice,window_reason:reason,...rest}=record;
    return {args:{...args,record:{...rest,source_range_seconds:range}},selections:[{unit_id:args.id,phase_index:record.phase_index,choice,reason,range}]};
   }
   const plan=object(record.plan);
   if(!plan||!Array.isArray(plan.phases))return {args};
   const incoming=Array.isArray(record.lines)?record.lines:undefined;
   const unit=current.clipMentorAnalysis?.blueprint.find(unit=>unit.unit_id===args.id);
   const internal=object((unit as {internal_review?:unknown}|undefined)?.internal_review);
   const existing=object(internal?.[String(internal.current_script_candidate)])?.lines;
   const lines=(incoming??(Array.isArray(existing)?existing:[])).map(object);
   const phases=plan.phases.map(object);
   const selections:SelectedWindow[]=[];
   const needsChoice=new Set(lines.filter(line=>Array.isArray(line?.point_ids)
    &&group.some(card=>card.point_ids.some(id=>(line!.point_ids as unknown[]).includes(id)))).map(line=>line!.id));
   const selectedLines=new Set<unknown>();
   const entryIndex=(lineId:unknown)=>phases.findIndex(phase=>phase?.mode==='explanation'
    &&picturePhaseLineIds(phase).includes(String(lineId)));
   for(const [index,phase] of phases.entries()){
    if(!phase||phase.window_choice===undefined)continue;
    const line=lines.find(line=>line?.id===phase.line_id);
    const location='组 '+String(args.id)+' 阶段 '+(index+1);
    if(phase.mode!=='explanation'||!line||entryIndex(line.id)!==index||phase.source_range_seconds!==undefined||phase.source_seconds!==undefined
     ||phase.context_source_ranges!==undefined)
     return reject('phase','请在这句的首个讲解阶段填窗口选择和理由。后续画面用原格式另列。',location);
    const points=Array.isArray(line.point_ids)?line.point_ids:[];
    const range=choose(phase.window_choice,phase.window_reason,card=>card.phase_index===undefined
     &&card.point_ids.some(id=>points.includes(id)));
    if(!range)return reject('selection','请选仍有效的本组同教学点窗口，备选需说明理由。',location);
    const {window_choice:choice,window_reason:reason,...rest}=phase;
    phases[index]={...rest,source_range_seconds:range};
    selectedLines.add(line.id);
    selections.push({unit_id:args.id,phase_index:index+1,line_id:line.id,choice,reason,range});
   }
   if(incoming&&[...needsChoice].some(id=>!selectedLines.has(id)))
    return reject('required','有配对帧的讲解句须给首个讲解阶段选窗口。其后的阶段可继续使用已核证据。');
   const chosenLines=Array.isArray(record.line_ids)?record.line_ids:undefined;
   if(!incoming&&committed.some(selection=>{
    if(selection.unit_id!==args.id||selectedLines.has(selection.line_id)||chosenLines&&!chosenLines.includes(selection.line_id))return false;
    const entry=phases[entryIndex(selection.line_id)];
    return !entry||entry.context_source_ranges!==undefined
     ||!isDeepStrictEqual(entry.source_range_seconds??entry.source_seconds,selection.range);
   }))
    return reject('changed','该计划改动了已选窗口，请保留该句当前窗口或重新选择。');
   if(!selections.length)return {args};
   const revisedLines=lines.map(line=>{
    if(!line||!selectedLines.has(line.id))return line;
    const windows=phases.flatMap(phase=>{
     const range=phase&&picturePhaseLineIds(phase).includes(String(line.id))
      ?sourceWindow(phase.source_range_seconds??phase.source_seconds,true):undefined;
     return range?[range]:[];
    });
    return {...line,source_seconds:[Math.min(...windows.map(([start])=>start)),Math.max(...windows.map(([,end])=>end))]};
   });
   return {args:{...args,record:{...record,plan:{...plan,phases},...(incoming?{lines:revisedLines}:{})}},selections};
  },
 };
}

/** Retain only frame choices confirmed by the corresponding saved tool write. */
export function trackAuthorPictureSelections(enabled:boolean){
 const pendingPictureSelections=new Map<string,SelectedWindow[]>();
 let savedPictureSelections:SelectedWindow[]=[];
 function recordSaved(id:string,args:Record<string,unknown>,result:unknown){
  const next=pendingPictureSelections.get(id);
  pendingPictureSelections.delete(id);
  if(!enabled||!result||typeof result!=='object'||!('saved' in result)||result.saved!==true)return;
  const draft=args.record as {line_ids?:unknown[];plan?:{phases?:Array<Record<string,unknown>>}}|undefined;
  const activeLines=draft?.line_ids;
  if(args.action==='select_copy_lines'&&Array.isArray(activeLines))
   savedPictureSelections=savedPictureSelections.filter(selection=>selection.unit_id!==args.id||activeLines.includes(selection.line_id));
  if(draft?.plan?.phases)savedPictureSelections=savedPictureSelections.map(selection=>{
   if(selection.unit_id!==args.id||!selection.line_id)return selection;
   const index=draft.plan!.phases!.findIndex(phase=>phase.mode==='explanation'&&picturePhaseLineIds(phase).includes(String(selection.line_id)));
   return index<0?selection:{...selection,phase_index:index+1};
  });
  if(!next)return;
  savedPictureSelections=savedPictureSelections.filter(selection=>selection.unit_id!==args.id
   ||args.action!=='set_copy_candidate'&&!next.some(change=>change.line_id===selection.line_id));
  savedPictureSelections.push(...next);
 }
 return {
  get saved(){return savedPictureSelections;},
  propose:(id:string,selections:SelectedWindow[])=>{pendingPictureSelections.set(id,selections);},
  clearPending:()=>pendingPictureSelections.clear(),
  recordSaved,
 };
}
