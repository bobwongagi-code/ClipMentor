import type {BaselineSource} from './teaching-baseline-source';
import {visualOnlyTeachingUnit, type SourceBreakdown} from '../../src/clipmentor/source-breakdown';
import {
 creatorSpokenSentences, creatorSpokenParts, type creatorReviewWorksheet, type CreatorChecks, type BoundarySourceOption,
} from './production-creator-quality';
import {teachingWindowIntersection} from '../../src/clipmentor/teaching-layers';

export type Row = Record<string, unknown>;

export const row = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);

export const normalized = (value: unknown) => typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/gu, ' ') : '';

export const sameWords=(left:string,right:string)=>{
 const words=(value:string)=>normalized(value).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
 return words(left)===words(right);
};

export const shortText = (value: unknown): value is string => typeof value === 'string' && !!normalized(value) && value.length <= 500;

export function exactExcerpt(quote:unknown,source:string):quote is string {
 if(typeof quote!=='string')return false;
 const excerpt=normalized(quote),material=normalized(source);
 return (excerpt.match(/[\p{L}\p{N}]/gu)?.length??0)>=4
  &&(excerpt===material||quote.length<=500&&material.includes(excerpt));
}

export type PublishedNarrationDecision=NarrationDecision&{source_evidence_id:string;source_quote:string};

export type NarrationDecision={
 unit_id:string;point_id:string;status:'ok'|'fix'|'unresolved';reason:string;
 decision?:string;viewer_basis?:string;line_id?:string;quote?:string;
 baseline_criterion?:{field:'method'|'connection'|'claim_limit';quote:string};
 first_glance_checks?:{explanation:'ok'|'fix'|'unresolved';hook?:'ok'|'fix'|'unresolved';hook_line_id?:string};
};

export function boundNarrationCriterion(criterion:unknown,basis:SourceBreakdown['points'][number]['teaching_basis']):NarrationDecision['baseline_criterion']{
 if(!basis||!row(criterion)||(criterion.field!=='method'&&criterion.field!=='connection'&&criterion.field!=='claim_limit')
  ||typeof criterion.quote!=='string'||!criterion.quote.trim())return;
 const {field}=criterion;
 if(normalized(criterion.quote)===normalized(basis[field]))return {field,quote:basis[field]};
}

export function checkedNarration(value:unknown,targets:NonNullable<BaselineSource['narrationTargets']>,
 confirmedUnits?:BaselineSource['units'],layerChecks?:CreatorChecks):NarrationDecision[]{
 const invalid=()=>Error('teaching_final_narration_receipt_invalid');
 if(!Array.isArray(value)||value.length!==targets.length)throw invalid();
 return targets.map(target=>{
  const matches=value.filter(entry=>row(entry)&&entry.unit_id===target.unit_id&&entry.point_id===target.point_id);
  const entry=matches[0];
  if(matches.length!==1||!shortText(entry.reason)||!['ok','fix','unresolved'].includes(entry.status))throw invalid();
  const result:NarrationDecision={unit_id:target.unit_id,point_id:target.point_id,status:entry.status,reason:entry.reason};
  if(target.first_glance!==undefined){
   const verdict=(value:unknown):value is 'ok'|'fix'|'unresolved'=>value==='ok'||value==='fix'||value==='unresolved';
   const checks=entry.first_glance_checks;
   if(!target.first_glance||!row(checks)||!verdict(checks.explanation)
    ||(target.hook_curiosity?!verdict(checks.hook):checks.hook!==undefined)
    ||(checks.hook==='ok'?!target.lines.some(line=>line.line_id===checks.hook_line_id):checks.hook_line_id!==undefined)
    ||entry.status==='ok'&&(checks.explanation!=='ok'||target.hook_curiosity&&checks.hook!=='ok'))
    throw Error('teaching_first_glance_checks_invalid');
   // The listener can understand the visible relationship and still miss a confirmed editing decision.
   const missedDecision=entry.status==='fix'&&entry.line_id&&layerChecks?.groups.find(group=>group.unit_id===target.unit_id)
    ?.checks.some(check=>check.question==='teaching_readback'&&check.status==='fix'&&check.line_id===entry.line_id);
   if(!missedDecision&&entry.status!=='ok'&&checks.explanation==='ok'&&(!target.hook_curiosity||checks.hook==='ok')
    &&(!row(entry.baseline_criterion)||entry.baseline_criterion.field!=='claim_limit'))
    throw Error('teaching_first_glance_checks_invalid');
   result.first_glance_checks={explanation:checks.explanation,...(verdict(checks.hook)?{hook:checks.hook}:{}),
    ...(checks.hook==='ok'&&typeof checks.hook_line_id==='string'?{hook_line_id:checks.hook_line_id}:{})};
  }

  if(confirmedUnits&&entry.status!=='ok'){
   const basis=confirmedUnits.find(unit=>unit.unit_id===target.unit_id)?.points.find(point=>point.point_id===target.point_id)?.teaching_basis;
   const criterion=boundNarrationCriterion(entry.baseline_criterion,basis);
   if(!criterion)throw Error('teaching_final_narration_baseline_criterion_invalid');
   result.baseline_criterion=criterion;
  }
  if(entry.status!=='ok'&&!entry.line_id&&!entry.quote){
   if(result.baseline_criterion?.field==='claim_limit')throw invalid();
   return result;
  }
  const line=target.lines.find(item=>item.line_id===entry.line_id);
  if(!line||!exactExcerpt(entry.quote,line.narration)
   ||(entry.status==='ok'&&(!shortText(entry.decision)||!shortText(entry.viewer_basis))))throw invalid();
  return {...result,line_id:line.line_id,quote:entry.quote,
   ...(shortText(entry.decision)?{decision:entry.decision}:{}),...(shortText(entry.viewer_basis)?{viewer_basis:entry.viewer_basis}:{})};
 });
}

export type SubmittedTeachingFrame={unit:string;seconds?:number;contextOnly?:true;lineIds?:readonly string[];entryLineIds?:readonly string[];sha256?:string;window?:readonly [number,number]};

function illustratesSelectedLine(frame:SubmittedTeachingFrame|undefined,unit:string,check:{line_id?:string}){
 return frame?.unit===unit&&!frame.contextOnly&&(!check.line_id||frame.lineIds?.includes(check.line_id));
}

// Choices stay local to a spoken line. A partial review may renumber the submitted images,
// but keeps the order of the passed group's own frames and registered source evidence.
export function boundarySourceOptions(source:BaselineSource,frames:readonly SubmittedTeachingFrame[]=[]){
 if(source.creatorWorksheet?.layerVersion!=='three-layers-v2')return;
 const registered=new Map(source.evidence.map(item=>[item.id,item]));
 return source.creatorWorksheet.copy?.map(group=>{
  const targets=source.narrationTargets?.filter(target=>target.unit_id===group.unit_id)??[];
  const points=source.units.find(unit=>unit.unit_id===group.unit_id)?.points;
  return {unit_id:group.unit_id,lines:group.lines.map(line=>{
   const choices:BoundarySourceOption[]=[];
   const seen=new Set<string>();
   for(const target of targets){
    const bound=target.lines.find(item=>item.line_id===line.id);
    const evidenceIds=points?.find(point=>point.point_id===target.point_id)?.teaching_basis?.evidence_ids;
    if(!bound||!evidenceIds)continue;
    for(const evidence_id of evidenceIds){
     const item=registered.get(evidence_id);
     if(!item)continue;
     // Speech can come from another moment. Visual evidence can only support the actual bound slices.
     const windows=item.kind==='original_claim'?[item.range]:bound.source_windows??[];
     for(const window of windows){
      const range=teachingWindowIntersection(item.range,window);
      if(!range)continue;
      const key=JSON.stringify([evidence_id,range]);
      if(seen.has(key))continue;
      seen.add(key);
      choices.push({evidence_id,kind:item.kind==='original_claim'?'original_claim':'picture',range});
     }
    }
   }
   frames.forEach((frame,index)=>{
    if(illustratesSelectedLine(frame,group.unit_id,{line_id:line.id})&&typeof frame.seconds==='number'&&Number.isFinite(frame.seconds))
     choices.push({frame_index:index+1,kind:'picture',range:[frame.seconds,frame.seconds]});
   });
   const sentences=creatorSpokenSentences(line.narration);
   const clauses=source.creatorWorksheet?.replayEditing?Object.fromEntries(sentences.flatMap((sentence,index)=>{
    const parts=creatorSpokenParts(sentence);
    return parts.length>1?[[index+1,parts]]:[];
   })):undefined;
   const earlier=source.copyEvidence?.earlier[group.unit_id]?.[line.id];
   const claimSource=source.copyEvidence?.claimReview?{
    sourceHash:source.source.sourceContentHash!,
    frames:frames.flatMap((f,i)=>illustratesSelectedLine(f,group.unit_id,{line_id:line.id})&&f.sha256&&typeof f.seconds==='number'
     ?[{frame_index:i+1,sha256:f.sha256,seconds:f.seconds,window:f.window,entry:!!f.entryLineIds?.includes(line.id)}]:[]),
    originalClaims:choices.flatMap(choice=>{
     const item='evidence_id' in choice&&registered.get(choice.evidence_id);
     return item&&choice.kind==='original_claim'?[{id:item.id,text:item.text,range:choice.range}]:[];
    }),
   }:undefined;
   return {line_id:line.id,sentences,choices,...(claimSource?{claimSource}:{}),...(earlier?.length?{earlier}:{}),...(clauses&&Object.keys(clauses).length?{clauses}:{})};
  })};
 });
}

export function creatorPictureReview(units:readonly {unit_id:string;coverage?:SourceBreakdown['units'][number]['coverage']}[],checks:CreatorChecks|undefined,
 frames:readonly SubmittedTeachingFrame[]=[]){
 const pending:string[]=[],unlocatedFixes:{unitId:string;reason:string}[]=[];
 const attached=new Set(frames.map(frame=>frame.unit));
 const contextOnly=new Set(frames.filter(frame=>frame.contextOnly).map(frame=>frame.unit));
 for(const {unit_id:unitId,coverage} of units){
  if(contextOnly.has(unitId)){
   pending.push(unitId);
   continue;
  }
  const group=checks?.groups.find(group=>group.unit_id===unitId);
  const verdict=group?.checks.find(check=>check.question==='picture_support');
  const waiting=group?.checks.some(check=>check.question==='teaching_readback'&&check.status==='unresolved'&&check.pending_for==='picture');
  if(waiting&&(verdict?.status==='ok'||verdict?.pending_for==='category_comparison')){
   pending.push(unitId);
   continue;
  }
  if(verdict&&(verdict.status!=='unresolved'||verdict.pending_for==='category_comparison')&&verdict.frame_index!==undefined
   &&illustratesTeachingPicture(frames[verdict.frame_index-1],unitId,verdict,coverage&&visualOnlyTeachingUnit({coverage})))continue;
  if(verdict?.status==='fix'&&attached.has(unitId))unlocatedFixes.push({unitId,reason:verdict.answer});
  else pending.push(unitId);
 }
 return {pending,unlocatedFixes};
}

export function waitingOnTeachingPicture(issue:{key:string},pending:readonly string[],checks:CreatorChecks|undefined){
 return pending.some(id=>checks?.groups.find(group=>group.unit_id===id)?.checks.some(check=>
  issue.key===id+':'+check.question&&(check.question==='picture_support'&&check.pending_for!=='category_comparison'
   ||check.question==='teaching_readback'&&check.pending_for==='picture')));
}

const pendingTeachingPicture='本组画面待核，尚不能确认拍摄决定与口播当时所见一致。';

function illustratesTeachingPicture(frame:SubmittedTeachingFrame|undefined,unitId:string,check:{line_id?:string},visualOnly?:boolean){
 return visualOnly?frame?.unit===unitId&&!frame.contextOnly&&!frame.lineIds?.length&&!check.line_id
  :illustratesSelectedLine(frame,unitId,check);
}

export function verifyTeachingReadbackPictures(checks:CreatorChecks|undefined,frames:readonly SubmittedTeachingFrame[]=[],threeLayers=false,
 units:readonly Pick<SourceBreakdown['units'][number],'unit_id'|'coverage'>[]=[]){
 const illustrated=new Set(frames.filter(frame=>!frame.contextOnly).map(frame=>frame.unit));
 for(const group of checks?.groups??[]){
  const readback=group.checks.find(check=>check.question==='teaching_readback');
  const picture=group.checks.find(check=>check.question==='picture_support');
  const visualOnly=visualOnlyTeachingUnit(units.find(unit=>unit.unit_id===group.unit_id));
  if(threeLayers && readback?.status==='ok' && (!frames.some(frame=>illustratesTeachingPicture(frame,group.unit_id,readback,visualOnly))
    || !picture || (picture.status==='unresolved'&&picture.pending_for!=='category_comparison')
    ||frames.some(frame=>frame.unit===group.unit_id&&frame.contextOnly)
    ||!illustratesTeachingPicture(frames[(picture.frame_index??0)-1],group.unit_id,picture,visualOnly))){
   delete readback.corrects_readback;
   readback.status='unresolved';
   readback.answer=pendingTeachingPicture;
   readback.pending_for='picture';
  }else if(readback?.status==='ok'&&!illustrated.has(group.unit_id)){
   delete readback.corrects_readback;
   readback.status='unresolved';
   readback.answer='本组没有可核的送审画面，无法确认画面与复述对应。';
  }
 }
}

export function corroborateCreatorConclusion(checks:CreatorChecks,answers:NarrationDecision[]|undefined,
 visualWorksheet?:ReturnType<typeof creatorReviewWorksheet>){
 if(!answers)return;
 for(const group of checks.groups){
  const current=answers.filter(answer=>answer.unit_id===group.unit_id);
  const expected=visualWorksheet?.copy?.find(entry=>entry.unit_id===group.unit_id);
  if(visualWorksheet?.layerVersion==='three-layers-v2'){
   if(!expected?.narrated)continue;
   // Keep the reader's reason and the precise sentence from the independent point judgment.
   // A claim limit and a missed shooting decision can fail independently in the same group.
   for(const check of group.checks){
    if(check.question!=='evidence_boundary'&&check.question!=='teaching_readback')continue;
    const findings=current.filter(item=>item.status!=='ok'&&item.line_id&&item.baseline_criterion&&
     (check.question==='evidence_boundary'?item.baseline_criterion.field==='claim_limit':
      item.line_id===expected.conclusion&&item.baseline_criterion.field!=='claim_limit'));
    const finding=findings.find(item=>item.status==='fix')??findings[0];
    if(finding&&(check.status==='ok'||check.status==='unresolved'&&finding.status==='fix')){
     check.status=finding.status;
     check.answer=finding.reason;
     check.line_id=finding.line_id;
     delete check.pending_for;
     delete check.corrects_readback;
     delete check.source_choices;
     delete check.source_locations;
     delete check.earlier_citations;
    }
   }
   const readback=group.checks.find(item=>item.question==='teaching_readback');
   if(readback?.status==='ok'&&current.every(item=>item.status==='ok')
    &&(!expected.conclusion||group.conclusion_line_id!==expected.conclusion
     ||!current.some(item=>item.line_id===expected.conclusion))){
    readback.status='unresolved';
    readback.answer='独审引用的口播与本组现行结论句不一致，需要核对读到的是哪一句。';
    delete readback.corrects_readback;
   }
   continue;
  }
  if(group.analogy.status!=='ok'&&!group.analogy.reference_only||group.checks.some(check=>check.status!=='ok'
    &&(!visualWorksheet||(check.question!=='copy_form'&&check.question!=='picture_support'))))continue;
  // A failed visual or form criterion makes the secondary line selector optional.
  // The independent narration receipt still has to pass on the expected line.
  const pictureOrFormFailed=group.checks.some(check=>check.status!=='ok'
   &&(check.question==='picture_support'||check.question==='copy_form'));
  const line=group.conclusion_line_id??(pictureOrFormFailed?expected?.conclusion:undefined);
  if((line||expected?.narrated)&&(
    expected?.narrated&&expected.conclusion!==line
    ||!current.some(answer=>answer.line_id===line&&answer.status==='ok'))){
   const criterion=group.checks.find(check=>check.question===(visualWorksheet?.threeLayers?'teaching_readback':'narration_why'))!;
   delete criterion.corrects_readback;
   criterion.status='fix';
   criterion.answer='当前标为结论的句子没有通过对应口播的独立核对。请选出实际讲清取舍与作用的句子。';
  }
 }
}
