import type {BaselineSource} from './teaching-baseline-source';
import type {SourceBreakdown} from '../../src/clipmentor/source-breakdown';
import {
 readCreatorChecks, hasBoundCreatorRejection, creatorReviewIssues, creatorSpokenSentences,
 creatorSpokenParts, creatorReviewWorksheet, type CreatorChecks, type SavedBoundaryEvidence, type BoundarySourceOption,
} from './production-creator-quality';
import {visualOnlyTeachingUnit} from '../../src/clipmentor/source-breakdown';
import {
 unlocatedTeachingRepair, assertTeachingDependencies, mainTeachingGroup, reviewFindingReason,
 currentGroupMaterial, type TeachingRepairScope,
} from './production-teaching-repair-scope';
import type {ProjectDoc} from '../../src/editor/types';
import {digestValue} from '../agent-runs/store-values';
import type {SpokenReadingSource} from './production-spoken-readback';
import {reviewReferenceResolver} from './review-references';
import {teachingWindowIntersection} from '../../src/clipmentor/teaching-layers';
import {supplementalWholeFilmFinding} from '../../shared/clipmentor-review-feedback';

export type Row = Record<string, unknown>;

export const row = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);

export const normalized = (value: unknown) => typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/gu, ' ') : '';

export const sameWords=(left:string,right:string)=>{
 const words=(value:string)=>normalized(value).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
 return words(left)===words(right);
};

const shortText = (value: unknown): value is string => typeof value === 'string' && !!normalized(value) && value.length <= 500;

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

type PointDecision={point_id:string;status:'ok'|'fix'|'unresolved';learner_takeaway:string;connection:string;question_quote:string;
 source_evidence_id:string;source_quote:string;visual_check?:string;omission_loss?:string;repair_owner?:'group_playback'};

export type Decision = {unit_id:string;status:'ok'|'fix'|'unresolved';source_role:string;takeaway:string;evidence_ids:string[];reason:string;point_checks?:PointDecision[]};

type FrozenTopicChecks={main_scope?:'pass'|'fail';closing_status?:'pass'|'fail'};

const closingStatusIssue='收尾处置与任务声明不符';

type WholeFilmCriterion={unit_id:string;point_id:string;field:'decision'|'claim_limit';evidence_id:string|null;decision_id?:string};

type WholeFilmDecision = {
 status:Decision['status'];main_point_id:string|null;focus:string;alternative:string|null;reason:string;
 evidence_id:string|null;source_quote:string|null;affected_unit_ids:string[];
 frozen_topic_checks?:FrozenTopicChecks;
 finding_kind?:'new_topic'|'confirmed_gap';
 baseline_criteria?:WholeFilmCriterion[];
};

type ConfirmedDecisionCheck={id:string;status:'covered'|'missing';unit_id?:string;point_id?:string;evidence_id?:string;reason:string};

export type BaselineReview = {feedback_scope:'none'|'copy'|'baseline';units:Decision[];whole_film?:WholeFilmDecision;narration_checks?:NarrationDecision[];
 whole_film_alternative?:WholeFilmDecision;
 spokenReadingSources?:SpokenReadingSource[];confirmed_teaching_checks?:ConfirmedDecisionCheck[];creator_checks?:CreatorChecks;affected_unit_ids?:string[]};

// A local edit can reopen balance only through the rejected narration it addresses.
export function locatedBalanceFinding(review:BaselineReview) {
 const balance=review.creator_checks?.film.find(check=>check.question==='balance'&&check.status==='fix');
 if(!balance)return;
 const tokens=new Set(balance.answer.match(/[A-Za-z0-9_-]+/g));
 const cited=review.narration_checks?.filter(check=>check.line_id&&tokens.has(check.line_id))??[];
 if(cited.length===1&&cited[0].status==='fix'&&cited[0].quote&&cited[0].baseline_criterion)
  return {unitId:cited[0].unit_id,lineId:cited[0].line_id!,reason:balance.answer};
}

export function balanceForRecheck(scope:TeachingRepairScope|undefined,retainedWhole:WholeFilmDecision|undefined){
 if(scope?.stage!=='copy_review'||scope.balance||scope.mainArbitration)return;
 const whole=scope.review.whole_film;
 const balance=scope.review.creator_checks?.film.find(check=>check.question==='balance'&&check.status==='fix');
 if(scope.priorCopy&&!retainedWhole&&balance&&whole&&wholeFilmIssue(whole)
  &&whole.affected_unit_ids.length&&whole.affected_unit_ids.every(id=>scope.reviewUnits.includes(id)))
  return {reason:balance.answer,contextUnits:whole.affected_unit_ids};
 const finding=locatedBalanceFinding(scope.review);
 return finding&&scope.reviewUnits.includes(finding.unitId)?finding:undefined;
}

export function confirmedTeachingIssue(review:Pick<BaselineReview,'confirmed_teaching_checks'>) {
 return review.confirmed_teaching_checks?.filter(check=>check.status==='missing')
  .map(check=>check.id+' '+check.reason).join('；')||undefined;
}

export function repeatsTeachingAction(method:string|undefined,evidence:readonly string[],answer:string){
 return [method,...evidence].some(input=>typeof input==='string'&&sameWords(input,answer));
}

export function declaredClosingIssues(source:BaselineSource){
 const topics=source.frozenTopics;
 if(!topics)return [];
 if(source.sourceClosing.factOnly){
  return topics.closingFactConflict?['source_closing_status_changed 收尾分类与任务声明的弱促单事实不符']:[];
 }
 if(!topics.closingTailSegmentIds.length)return ['最后一个教学组的原片回放须覆盖已登记的收尾证据并到达片尾'];
 if(topics.misplacedClosingNote)return ['source_closing_note_binding_changed 收尾注记须绑定实际收尾段'];
 if(!topics.closingSegmentId)return ['收尾须登记：'+topics.closing];
 if(topics.duplicateClosingNote)return ['source_closing_note_duplicate 收尾待核注记只保留在证据段 '+topics.closingSegmentId+'，保留原片播放和教学点'];
 return [];
}

export function teachingDirectionGroups(feedback:string|undefined){
 // Only force a rewind on an affirmative rejection. The read-only verifier still reads the full feedback.
 const instruction=(feedback??'').replace(/“[^”]*”|「[^」]*」|『[^』]*』|【[^】]*】|"[^"]*"/gu,' ')
  .replace(/(不是说|没说|不认为)\s*[，,：:]\s*/gu,'$1').replaceAll('而是','；');
 const rejection=/^(?:我(?:觉得|认为)\s*)?(?:(?:这[版个]|第\s*(\d+|[一二三四五六七八九十])\s*组)\s*的?\s*)?(?:(?:教学|讲解|选题)\s*)?(?:方向\s*(?:错了|是错的)|教错了)$/u;
 return (instruction.match(/[^。！？；，,.!?;\n]+[？?]?/gu)??[]).flatMap(clause=>{
  const match=rejection.exec(clause.trim());
  if(!match)return [];
  if(!match[1])return [0];
  const number=/^\d+$/u.test(match[1])?Number(match[1]):'一二三四五六七八九十'.indexOf(match[1])+1;
  return [number>0?number:-1];
 });
}

function reviewedPoints(value:unknown,unit:BaselineSource['units'][number],source:BaselineSource,
 playback?:{line_id?:string;answer:string},groupReason?:string):PointDecision[]{
 if(!Array.isArray(value)||value.length!==unit.points.length)throw Error('teaching_baseline_point_review_incomplete');
 const legacyShared=playback&&typeof groupReason==='string'&&reviewFindingReason(groupReason)===reviewFindingReason(playback.answer)
  &&value.filter(entry=>row(entry)&&entry.status!=='ok').length===1;
 return unit.points.map(point=>{
  const entries=value.filter(entry=>row(entry)&&entry.point_id===point.point_id);
  const entry=entries[0];
  if(entries.length!==1||!['ok','fix','unresolved'].includes(entry.status)
   ||![entry.learner_takeaway,entry.connection].every(shortText)
   ||!exactExcerpt(entry.question_quote,point.teaching_question))throw Error('teaching_baseline_point_quote_invalid');
  const evidence=source.evidence.find(item=>item.id===entry.source_evidence_id&&point.teaching_basis?.evidence_ids.includes(item.id));
  if(entry.status==='ok'||entry.source_evidence_id||entry.source_quote){
   if(!evidence||!exactExcerpt(entry.source_quote,evidence.text))
    throw Error('teaching_baseline_point_source_quote_invalid');
  }
  if(entry.status==='ok'&&unit.coverage.some(coverage=>coverage.point_id===point.point_id&&coverage.treatment==='visual_only')
   &&(evidence?.kind!=='visible_action'||!shortText(entry.visual_check)||!shortText(entry.omission_loss)))
    throw Error('teaching_baseline_visual_only_incomplete');
  const {repair_owner:owner,...judgment}=entry as PointDecision;
  const samePicture=playback&&entry.status==='fix'&&(playback.line_id
   ?source.narrationTargets?.some(target=>target.unit_id===unit.unit_id&&target.point_id===point.point_id
    &&target.lines.some(line=>line.line_id===playback.line_id))
   :unit.coverage.some(item=>item.point_id===point.point_id&&item.treatment==='visual_only'));
  if(owner!==undefined&&(owner!=='group_playback'||!samePicture))throw Error('teaching_baseline_picture_return_unbound');
  const answer:PointDecision={...judgment,...(samePicture&&(owner||legacyShared||reviewFindingReason(judgment.connection)===reviewFindingReason(playback.answer))
   ?{repair_owner:'group_playback'}:{})};
  if(answer.status==='ok'&&evidence&&repeatsTeachingAction(point.teaching_basis?.method,
   evidence.kind==='visible_action'?[answer.source_quote,evidence.text]:[],answer.connection))
   return {...answer,status:'fix',connection:'审核回答只重复原片动作，缺买家的具体判断。'};
  return answer;
 });
}

function readFrozenTopicChecks(value:unknown,reviewClosing:boolean):FrozenTopicChecks|undefined {
 const mainScope=row(value)&&(value.main_scope==='pass'||value.main_scope==='fail')?value.main_scope:undefined;
 const historical:FrozenTopicChecks|undefined=mainScope?{main_scope:mainScope}:undefined;
 if(!reviewClosing)return historical;
 if(!row(value)||(value.closing_status!=='pass'&&value.closing_status!=='fail'))throw Error('teaching_frozen_topic_verdict_invalid');
 return {...historical,closing_status:value.closing_status};
}

export function readWholeFilmDecision(value:unknown,source:BaselineSource,requireDeclaredScope=false):WholeFilmDecision {
 const invalid=()=>Error('teaching_whole_film_review_invalid');
 const judgment=(text:unknown):text is string=>shortText(text)&&(text.match(/[\p{L}\p{N}]/gu)?.length??0)>=4;
 if(!row(value)||(value.status!=='ok'&&value.status!=='fix'&&value.status!=='unresolved')
  ||!judgment(value.focus)||!judgment(value.reason)||sameWords(value.focus,value.reason)
  ||!Array.isArray(value.affected_unit_ids)||new Set(value.affected_unit_ids).size!==value.affected_unit_ids.length
  ||!value.affected_unit_ids.every(id=>source.units.some(unit=>unit.unit_id===id)))throw invalid();
 const {status,main_point_id,focus,reason,evidence_id,source_quote,affected_unit_ids}=value;
 if(status!=='ok'&&!affected_unit_ids.length)throw Error(unlocatedTeachingRepair);
 if(status==='ok'&&affected_unit_ids.length)throw invalid();
 const owner=typeof main_point_id==='string'?mainTeachingGroup(source.units.filter(unit=>
  unit.points.some(point=>point.point_id===main_point_id&&point.role==='primary')),main_point_id):undefined;
 const mainUnit=owner&&source.units.find(unit=>unit.unit_id===owner.unitId);
 const main=mainUnit?.points.find(point=>point.point_id===main_point_id);
 if((main_point_id!==null||status==='ok')&&!main)throw invalid();
 if((status==='ok'||(source.confirmedGroups||source.confirmedDecisions?.length)&&value.finding_kind==='new_topic')&&declaredClosingIssues(source).length)
  throw Error('teaching_source_closing_invalid');
 const evidence=source.evidence.find(entry=>entry.id===evidence_id);
 if(status!=='unresolved'||evidence_id!==null||source_quote!==null){
  if(!evidence||!exactExcerpt(source_quote,evidence.text))throw invalid();
  if(status==='ok'&&!main?.teaching_basis?.evidence_ids.includes(evidence.id))throw invalid();
 }
 const declared=source.confirmedDecisions?.length&&(requireDeclaredScope||value.finding_kind!==undefined);
 const criteria=(source.confirmedGroups||declared)&&status!=='ok'?readWholeFilmCriteria(value,source):undefined;
 const checks=source.frozenTopics||source.sourceClosingRegistration?readFrozenTopicChecks(value.frozen_topic_checks,!source.sourceClosing.factOnly):undefined;
 if(source.confirmedGroups&&checks?.closing_status==='fail'){
  const closingUnit=source.frozenTopics?.closingUnitId??source.units.at(-1)?.unit_id;
  if(!criteria?.baseline_criteria?.some(anchor=>anchor.unit_id===closingUnit))
   throw Error('teaching_whole_film_confirmed_criterion_invalid');
 }
 const alternative=value.alternative??null;
 if(alternative===null){
  if(status!=='ok'||checks?.closing_status==='fail'||!(source.confirmedGroups?.length||source.confirmedDecisions?.length))throw invalid();
 }else if(!judgment(alternative)||sameWords(focus,alternative)||sameWords(alternative,reason))throw invalid();
 const result:WholeFilmDecision={status,main_point_id:main?.point_id??null,focus,alternative,reason,evidence_id:evidence?.id??null,
  source_quote:typeof source_quote==='string'?source_quote:null,affected_unit_ids,...criteria,...(checks?{frozen_topic_checks:checks}:{})};
 if(status!=='ok'||!checks)return result;
 const affected=new Set<string>();
 if(checks.closing_status==='fail'){
  const closingUnit=source.frozenTopics?.closingUnitId??source.units.at(-1)?.unit_id;
  if(closingUnit)affected.add(closingUnit);
 }
 return affected.size?{...result,status:'fix',affected_unit_ids:[...affected]}:result;
}

function readWholeFilmCriteria(value:Row,source:BaselineSource):Pick<WholeFilmDecision,'finding_kind'|'baseline_criteria'>{
 const invalid=()=>Error('teaching_whole_film_confirmed_criterion_invalid');
 const {finding_kind,baseline_criteria,affected_unit_ids,evidence_id,status}=value;
 if(finding_kind==='new_topic'&&status==='fix'&&baseline_criteria===undefined)return {finding_kind};
 if(finding_kind!=='confirmed_gap'||!Array.isArray(baseline_criteria)||!Array.isArray(affected_unit_ids)
  ||baseline_criteria.length!==affected_unit_ids.length)throw invalid();
 const anchors=affected_unit_ids.map(unitId=>{
  const matches=baseline_criteria.filter(entry=>row(entry)&&entry.unit_id===unitId);
  const anchor=matches[0];
  if(matches.length!==1||(anchor.field!=='decision'&&anchor.field!=='claim_limit')
   ||(status==='fix'&&anchor.evidence_id==null))throw invalid();
  const group=source.confirmedGroups?.find(group=>group.id===unitId);
  const frozen=group?.points.find(point=>point.id===anchor.point_id&&point.treatment!=='omit');
  const unit=source.units.find(unit=>unit.unit_id===unitId);
  const point=unit?.points.find(point=>point.point_id===anchor.point_id);
  const linkedEvidence=anchor.evidence_id===null||(typeof anchor.evidence_id==='string'
   &&point?.teaching_basis?.evidence_ids.includes(anchor.evidence_id)&&source.evidence.some(item=>item.id===anchor.evidence_id));
  if(!source.confirmedGroups){
   const decisionId=unit?.teaching_selection?.creator_quality?.confirmed_decision_id;
   if(typeof anchor.decision_id!=='string'||anchor.decision_id!==decisionId
    ||!source.confirmedDecisions?.some(decision=>decision.confirmedDecisionId===decisionId)
    ||!point||!unit?.coverage.some(coverage=>coverage.point_id===point.point_id&&['explain','visual_only'].includes(coverage.treatment))
    ||!linkedEvidence||anchor.field==='claim_limit'&&!point.teaching_basis?.claim_limit)throw invalid();
   return {unit_id:unitId,point_id:point.point_id,field:anchor.field,evidence_id:anchor.evidence_id,decision_id:decisionId} as WholeFilmCriterion;
  }
  if(!frozen||!point||normalized(point.teaching_question)!==normalized(frozen.question)||
   (anchor.field==='decision'&&normalized(group?.decision)!==normalized(unit?.teaching_selection?.decision))||
   !unit?.coverage.some(coverage=>coverage.point_id===point.point_id&&coverage.treatment===frozen.treatment)
   ||(anchor.field==='claim_limit'&&(!frozen.boundary||frozen.boundary!==point.teaching_basis?.claim_limit))
   ||!linkedEvidence)throw invalid();
  return {unit_id:unitId,point_id:point.point_id,field:anchor.field,evidence_id:anchor.evidence_id} as WholeFilmCriterion;
 });
 if(evidence_id!==null&&!anchors.some(anchor=>anchor.evidence_id===evidence_id))throw invalid();
 return {finding_kind,baseline_criteria:anchors};
}

export function wholeFilmIssue(whole:WholeFilmDecision|undefined){
 if(!whole||whole.status==='ok')return;
 if(supplementalWholeFilmFinding(whole))return;
 const issues=[];
 if(whole.frozen_topic_checks?.closing_status==='fail')issues.push(closingStatusIssue);
 return issues.length?issues.join('。'):whole.reason;
}

function selectedTeachingReferences(value: unknown, source: BaselineSource) {
 if(!row(value)||value.reference_protocol!=='selection-v1')return value;
 const resolver=reviewReferenceResolver();
 const fill=(entry:Row,field:string,location:string,material:string,id:unknown,text:string|undefined)=>{
  if(entry[field]!==undefined||text===undefined)resolver.missing(location+'.'+field,material,entry[field]??id);
  return text;
 };
 const units=Array.isArray(value.units)?value.units.map((entry:unknown)=>{
  if(!row(entry)||!Array.isArray(entry.point_checks))return entry;
  const unit=source.units.find(item=>item.unit_id===entry.unit_id);
  return {...entry,point_checks:entry.point_checks.map((check:unknown)=>{
   if(!row(check))return check;
   const point=unit?.points.find(item=>item.point_id===check.point_id);
   const location='units.'+String(entry.unit_id)+'.points.'+String(check.point_id);
   const evidence=source.evidence.find(item=>item.id===check.source_evidence_id&&point?.teaching_basis?.evidence_ids.includes(item.id));
   return {...check,question_quote:fill(check,'question_quote',location,'current_teaching_point',check.point_id,point?.teaching_question),
    ...(check.status==='ok'||check.source_evidence_id!=null||check.source_quote!==undefined
     ?{source_quote:fill(check,'source_quote',location,'evidence_selected_for_this_point',check.source_evidence_id,evidence?.text)}:{})};
  })};
 }):value.units;
 const whole=row(value.whole_film)?value.whole_film:undefined;
 const whole_film=whole&&{...whole,source_quote:whole.status==='unresolved'&&whole.evidence_id===null&&whole.source_quote===undefined?null:
  fill(whole,'source_quote','whole_film','original_source_evidence',whole.evidence_id,source.evidence.find(item=>item.id===whole.evidence_id)?.text)};
 const narration_checks=Array.isArray(value.narration_checks)?value.narration_checks.map((entry:unknown)=>{
  if(!row(entry))return entry;
  const target=source.narrationTargets?.find(item=>item.unit_id===entry.unit_id&&item.point_id===entry.point_id);
  const basis=source.units.find(item=>item.unit_id===entry.unit_id)?.points.find(item=>item.point_id===entry.point_id)?.teaching_basis;
  const location='narration_checks.'+String(entry.unit_id)+'.'+String(entry.point_id);
  const criterion=row(entry.baseline_criterion)?entry.baseline_criterion:undefined;
  const field=criterion?.field;
  const criterionText=field==='method'||field==='connection'||field==='claim_limit'?basis?.[field]:undefined;
  const line=target?.lines.find(item=>item.line_id===entry.line_id);
  return {...entry,...(criterion?{baseline_criterion:{...criterion,
   quote:fill(criterion,'quote',location+'.baseline_criterion','current_teaching_basis',field,criterionText)}}:{}),
   ...(entry.status==='ok'||entry.line_id!=null||entry.quote!==undefined
    ?{quote:fill(entry,'quote',location,'selected_point_current_narration',entry.line_id,line?.narration)}:{})};
 }):value.narration_checks;
 resolver.assert();
 return {...value,units,whole_film,narration_checks};
}

export function readConfirmedTeachingChecks(raw:unknown,source:BaselineSource,requireDeclaredScope=false):ConfirmedDecisionCheck[]|undefined {
 const decisions=source.confirmedDecisions;
 if(!decisions?.length)return;
 if(!Array.isArray(raw)||raw.length!==decisions.length)throw Error('confirmed_teaching_checks_missing');
 return decisions.map(decision=>{
  const matches=raw.filter(entry=>row(entry)&&entry.id===decision.confirmedDecisionId);
  const check=matches[0];
  const invalid=()=>Error('confirmed_teaching_check_invalid:'+decision.confirmedDecisionId);
  if(matches.length!==1||!shortText(check.reason)||!['covered','missing'].includes(check.status))throw invalid();
  if(check.status==='missing')return {id:check.id,status:check.status,reason:check.reason};
  const unit=source.units.find(unit=>unit.unit_id===check.unit_id);
  if(requireDeclaredScope&&unit?.teaching_selection?.creator_quality?.confirmed_decision_id!==decision.confirmedDecisionId)throw invalid();
  const point=unit?.points.find(point=>point.point_id===check.point_id&&unit.coverage.some(coverage=>
   coverage.point_id===point.point_id&&['explain','visual_only'].includes(coverage.treatment)));
  if(!point?.teaching_basis?.evidence_ids.includes(check.evidence_id)||!source.evidence.some(e=>e.id===check.evidence_id))throw invalid();
  return {id:check.id,status:check.status,unit_id:check.unit_id,point_id:check.point_id,evidence_id:check.evidence_id,reason:check.reason};
 });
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

export function validateTeachingBaselineReview(input: unknown, source: BaselineSource, requireNarrationCriterion=true,visualReview=false,requireDeclaredScope=false,frames:readonly SubmittedTeachingFrame[]=[],savedEvidence?: SavedBoundaryEvidence,awaitsFilmArbitration=false): BaselineReview {
 if(row(input)&&!Array.isArray(input.units)&&['fix','unresolved'].includes(String(input.status)))throw Error('teaching_baseline_review_invalid: '+unlocatedTeachingRepair);
 if(row(input)&&row(input.whole_film)&&['fix','unresolved'].includes(String(input.whole_film.status))
  &&(!Array.isArray(input.whole_film.affected_unit_ids)||!input.whole_film.affected_unit_ids.length))
  throw Error('teaching_whole_film_review_invalid: '+unlocatedTeachingRepair);
 const value=selectedTeachingReferences(input,source);
 const invalid = () => Error('teaching_baseline_review_invalid');
 if (!row(value) || !Array.isArray(value.units) || value.units.length !== source.units.length) throw invalid();
 const hasFeedback=!!source.feedback;
 let requiresBaseline=false;
 if(hasFeedback){
  if(Object.hasOwn(value,'feedback_requires_baseline')){
   if(typeof value.feedback_requires_baseline!=='boolean')throw invalid();
   requiresBaseline=value.feedback_requires_baseline;
  }else{
   // Read completed reviews produced before the host owned feedback_scope.
   if(value.feedback_scope!=='copy'&&value.feedback_scope!=='baseline')throw invalid();
   requiresBaseline=value.feedback_scope==='baseline';
  }
 }
 const decisions = value.units;
 const confirmed=readConfirmedTeachingChecks(value.confirmed_teaching_checks,source,requireDeclaredScope);
 const whole_film=source.pointReview&&!(awaitsFilmArbitration&&value.whole_film===undefined)
  ?readWholeFilmDecision(value.whole_film,source,requireDeclaredScope):undefined;
 const layerChecks=source.creatorWorksheet?.threeLayers?readCreatorChecks(value.creator_checks,source.creatorWorksheet,boundarySourceOptions(source,frames),false,savedEvidence):undefined;
 if(source.copyEvidence&&layerChecks){
  const requirements=source.requirements.flatMap(item=>typeof item==='string'?[item]:row(item)&&typeof item.quote==='string'?[item.quote]:[]);
  const directions=[source.task,source.objective,source.feedback?.text,...Object.values(source.endingRequest??{}),...requirements]
   .filter((text):text is string=>typeof text==='string');
  for(const group of layerChecks.groups){
   const comparison=group.checks.find(check=>check.pending_for==='category_comparison');
   if(!comparison)continue;
   const material=[...source.copyEvidence.delivery,...(source.creatorWorksheet?.copy?.find(g=>g.unit_id===group.unit_id)?.lines.map(l=>l.narration)??[]),
    ...directions];
   if(!comparison.comparison_quote||!material.some(text=>exactExcerpt(comparison.comparison_quote,text)))
    throw Error('teaching_comparison_requires_spoken_or_delivery_reference');
  }
 }
 const legacyChecks={...(whole_film?{whole_film}:{}),...(confirmed?{confirmed_teaching_checks:confirmed}:{}),...(source.narrationTargets?.length
  ?{narration_checks:checkedNarration(value.narration_checks,source.narrationTargets,requireNarrationCriterion?source.units:undefined,layerChecks)}:{})};
 const units = source.units.map(unit => {
  const matches = decisions.filter(entry => row(entry) && entry.unit_id === unit.unit_id);
  const entry = matches[0];
  if (matches.length !== 1 || !['ok','fix','unresolved'].includes(entry.status) || ![entry.source_role,entry.takeaway,entry.reason].every(shortText)
   || !Array.isArray(entry.evidence_ids) || entry.evidence_ids.length > 8 || new Set(entry.evidence_ids).size !== entry.evidence_ids.length) throw invalid();
  const overlaps = ([start,end]:readonly [number,number],[a,b]:readonly [number,number]) =>
   start === end ? a <= start && start < b : start < b && a < end;
  const replay=unit.segments.filter(segment=>unit.explanation_segments.includes(segment.id));
  const covered=unit.points.filter(point=>unit.coverage.some(item=>item.point_id===point.point_id&&item.treatment!=='omit'));
  const belongsToUnit=(id:unknown)=>{
   const evidence=source.evidence.find(item=>item.id===id);
   if(!evidence)return false;
   if(unit.source_ranges.some(range=>overlaps(evidence.range,range)))return true;
   return replay.some(segment=>overlaps(evidence.range,segment.range)
    &&(segment.visible.includes(evidence.id)||segment.claims.includes(evidence.id))
    &&covered.some(point=>point.segment_ids.includes(segment.id)&&point.teaching_basis?.evidence_ids.includes(evidence.id)));
  };
  if(!entry.evidence_ids.every(belongsToUnit))throw invalid();
  if (entry.status === 'ok' && (!entry.evidence_ids.length || !unit.points.some(point => point.role === 'primary'
   && unit.coverage.some(coverage => coverage.point_id === point.point_id && ['explain','visual_only'].includes(coverage.treatment))))) throw invalid();
  const {unit_id,status,source_role,takeaway,evidence_ids,reason} = entry;
  const playback=layerChecks?.groups.find(group=>group.unit_id===unit_id)?.checks.find(check=>check.picture_repair==='group_playback');
  const points=source.pointReview?reviewedPoints(entry.point_checks,unit,source,playback,reason):undefined;
  const issue=points?.find(point=>point.status==='fix')??points?.find(point=>point.status==='unresolved');
  // At final narration review, a bare group verdict cannot turn a new
  // narration demand into a baseline repair. Whole-film findings stay separate.
  if(requireNarrationCriterion&&source.narrationTargets?.length&&status!=='ok'&&!issue)
   throw Error('teaching_final_narration_unit_finding_unbound');
  return {unit_id,status:issue?.status==='fix'?'fix':status==='ok'?issue?.status??'ok':status,source_role,takeaway,evidence_ids,
   // The point connection explains what the source shows. For a selection
   // rejection the group reason explains what the current choice got wrong.
   reason:issue&&(source.narrationTargets?.length||status==='ok')?`${issue.point_id} ${issue.connection}`:reason,
   ...(points?{point_checks:points}:{})} as Decision;
 });
 const hasBaselineIssue=wholeFilmIssue(whole_film)||confirmedTeachingIssue(legacyChecks)
  ||units.some(unit=>unit.status!=='ok');
 const hasNarrationIssue=legacyChecks.narration_checks?.some(check=>check.status!=='ok');
 let creatorChecks:CreatorChecks|undefined;
 if(source.creatorWorksheet){
  try{
   creatorChecks=layerChecks??readCreatorChecks(value.creator_checks,source.creatorWorksheet,undefined,!!hasBaselineIssue);
   corroborateCreatorConclusion(creatorChecks,legacyChecks.narration_checks,visualReview||source.creatorWorksheet.layerVersion?source.creatorWorksheet:undefined);
  }catch(error){
   // A malformed supplemental worksheet must never replace a usable rejection.
   if(!hasBaselineIssue&&!hasNarrationIssue){
    if(hasBoundCreatorRejection(value.creator_checks,source.creatorWorksheet))throw Error('creator_incomplete_review_with_rejection');
    throw error;
   }
  }
 }
 const affected=value.affected_unit_ids;
 if(affected!==undefined&&(!Array.isArray(affected)||new Set(affected).size!==affected.length
  ||affected.some(id=>!source.units.some(unit=>unit.unit_id===id))))throw Error(unlocatedTeachingRepair);
 const wholeFilmResult={...legacyChecks,...(creatorChecks?{creator_checks:creatorChecks}:{}),
  ...(affected?.length?{affected_unit_ids:affected as string[]}:{})};
 if(source.pointReview&&!source.rebuilding){
  const groups=teachingDirectionGroups(source.feedback?.text);
  if(groups.length){
   const targets=source.feedback?.rejectedUnitIds??[];
   const forceAll=groups.includes(0)&&units.every(unit=>unit.status==='ok');
   const rejected=units.map(unit=>unit.status==='ok'&&(forceAll||targets.includes(unit.unit_id))
    ?{...unit,status:'fix' as const,reason:'用户已明确退回教学方向，须重做选题基线。'}:unit);
   const invalidBinding=!groups.includes(0)&&source.feedback?.rejectedUnitIds!==undefined
    &&(!targets.length||targets.some(id=>!units.some(unit=>unit.unit_id===id)));
   if(invalidBinding||rejected.every(unit=>unit.status==='ok'))throw Error('teaching_baseline_feedback_scope_unresolved');
   return {feedback_scope:'baseline',units:rejected,...wholeFilmResult};
  }
 }
 if (requiresBaseline && !source.rebuilding && !hasBaselineIssue){
  if(wholeFilmResult.narration_checks?.some(check=>check.status!=='ok')||creatorReviewIssues(creatorChecks).length)
   return {feedback_scope:'copy',units,...wholeFilmResult};
  throw invalid();
 }
 const feedback_scope=!hasFeedback?'none':hasBaselineIssue||source.rebuilding?'baseline':'copy';
 return {feedback_scope,units,...wholeFilmResult};
}

export function reviewTargetSource(source:BaselineSource,scope:TeachingRepairScope){
 const belongs=(unit:{unit_id:string})=>scope.reviewUnits.includes(unit.unit_id);
 const units=source.units.filter(belongs);
 const retainedDecisions=scope.review.confirmed_teaching_checks?.filter(check=>check.status==='covered'
  &&check.unit_id&&!scope.reviewUnits.includes(check.unit_id))??[];
 const confirmedDecisions=source.confirmedDecisions?.filter(decision=>source.creatorWorksheet?.layerVersion==='three-layers-v2'
  ?units.some(unit=>unit.teaching_selection?.creator_quality?.confirmed_decision_id===decision.confirmedDecisionId)
  :!retainedDecisions.some(check=>check.id===decision.confirmedDecisionId));
 const approvedGroups=source.approvedPictures?.groups.filter(group=>units.some(
  unit=>unit.teaching_selection?.creator_quality?.confirmed_decision_id===group.confirmedDecisionId));
 return {...source,units,confirmedDecisions,invitationPicture:undefined,endingRequest:undefined,confirmedEndingSpeech:undefined,
  approvedPictures:approvedGroups?.length&&source.approvedPictures?{...source.approvedPictures,groups:approvedGroups}:undefined,
  narrationTargets:source.narrationTargets?.filter(belongs),firstGlanceWriting:source.firstGlanceWriting?.filter(belongs),
  revisitPlans:source.revisitPlans?.filter(belongs),selectionRationale:source.selectionRationale?.filter(belongs),
  selection:source.selection&&{...source.selection,timingRisks:source.selection.timingRisks?.filter(belongs)},
  creatorWorksheet:source.creatorWorksheet&&{...source.creatorWorksheet,
   endings:undefined,bookendScreenText:undefined,groups:source.creatorWorksheet.groups.filter(belongs),copy:source.creatorWorksheet.copy?.filter(belongs),
   picture_evidence:source.creatorWorksheet.picture_evidence?.filter(belongs)}};
}

export function retainedWholeFilm(source:BaselineSource,scope:TeachingRepairScope,project?:ProjectDoc){
 if(scope.mainArbitration)return;
 const previous=scope.review.whole_film;
 if(scope.groupPlayback&&scope.groupPlayback.mainPointId!==previous?.main_point_id)return;
 if(scope.balance&&previous?.status!=='ok')return;
 if(previous&&previous.status!=='ok'&&source.creatorWorksheet?.layerVersion==='three-layers-v2'
  &&previous.affected_unit_ids.some(id=>!scope.reviewUnits.includes(id)))return previous;
 if(previous?.status!=='ok')return;
 const owner=previous.main_point_id&&mainTeachingGroup(source.units,previous.main_point_id);
 const main=owner&&source.units.find(unit=>unit.unit_id===owner.unitId);
 if(main&&(project||scope.editable.includes(main.unit_id))){
  const before=scope.groups.find(group=>group.id===main.unit_id);
  const current=project&&currentGroupMaterial(project,undefined,main.unit_id)[0];
  if(!before||!current||before.selection!==current.selection||before.playbackSelection!==current.playbackSelection
   ||scope.stage==='copy_review'&&(before.content!==current.content||before.evidenceContent!==current.evidenceContent))return;
 }
 try{
  if(readWholeFilmDecision(previous,source).status==='ok')return previous;
 }catch{/* A changed main point or its source requires a fresh bound verdict. */}
}

export function readScopedMainProposal(value:unknown,source:BaselineSource,retainedPoint:string,requireDeclaredScope:boolean){
 const decision=readWholeFilmDecision(value,source,requireDeclaredScope);
 if(!decision.main_point_id||decision.main_point_id===retainedPoint||decision.status==='unresolved')
  throw Error('teaching_whole_film_review_invalid');
 return decision;
}

export function mergeTargetReview(raw:unknown,source:BaselineSource,target:BaselineSource,scope:TeachingRepairScope,freshFrames:number,requireDeclaredScope=false,project?:ProjectDoc){
 if(!row(raw))throw Error(unlocatedTeachingRepair);
 const retainedPoint=scope.groupPlayback?.mainPointId??scope.review.whole_film?.main_point_id;
 const differentMain=retainedPoint&&!scope.mainArbitration&&row(raw.whole_film)
  &&typeof raw.whole_film.main_point_id==='string'&&raw.whole_film.main_point_id!==retainedPoint;
 const proposed=raw.whole_film_alternative??(differentMain?raw.whole_film:undefined);
 let alternative:WholeFilmDecision|undefined;
 if(proposed!==undefined){
  if(!retainedPoint||scope.mainArbitration||differentMain&&raw.whole_film_alternative!==undefined)
   throw Error('teaching_whole_film_review_invalid');
  const resolved=selectedTeachingReferences({reference_protocol:raw.reference_protocol,whole_film:proposed},source) as Row;
  alternative=readScopedMainProposal(resolved.whole_film,source,retainedPoint,requireDeclaredScope);
 }else if(retainedPoint&&!scope.mainArbitration&&scope.review.whole_film_alternative){
  // Reviewing a group does not dispose of an earlier film proposal.
  try{alternative=readScopedMainProposal(scope.review.whole_film_alternative,source,retainedPoint,requireDeclaredScope);}
  catch{/* The proposal needs current source evidence to stay eligible. */}
 }
 const retainedWhole=retainedWholeFilm(source,scope,project);
 const heldFilm=retainedWhole&&retainedWhole.status!=='ok'?retainedWhole:undefined;
 const affected=Array.isArray(raw.affected_unit_ids)
  ?raw.affected_unit_ids.filter(id=>!heldFilm?.affected_unit_ids.includes(id)):undefined;
 if(affected)assertTeachingDependencies(scope.groups.map(group=>group.id),scope.reviewUnits,affected);
 let submitted:Row={...raw,...(differentMain||heldFilm?{whole_film:undefined}:{}),...(affected?{affected_unit_ids:affected}:{})};
 const submittedWhole=submitted.whole_film;
 if(!retainedWhole&&source.pointReview&&!row(submittedWhole)&&!alternative)throw Error(unlocatedTeachingRepair);
 if(row(submittedWhole)&&submittedWhole.status!=='ok'&&(!Array.isArray(submittedWhole.affected_unit_ids)||!submittedWhole.affected_unit_ids.length
  ||submittedWhole.affected_unit_ids.some(id=>!scope.reviewUnits.includes(id)&&!scope.balance?.contextUnits.includes(id))))
  throw Error(unlocatedTeachingRepair);
 if(scope.balance){
  const whole=submittedWhole,previous=scope.review.whole_film!;
  const checks=raw.creator_checks;
  let film=row(checks)?checks.film:undefined;
  if(row(checks)&&row(film)&&Object.keys(film).length===1&&row(film.balance)&&!Object.hasOwn(film.balance,'question')){
   film=[{...film.balance,question:'balance'}];
   submitted={...submitted,creator_checks:{...checks,film}};
  }
  if(!Array.isArray(film)||film.length!==1||!row(film[0])||film[0].question!=='balance')
   throw Error('整片主次需要本版独立裁决。');
  if(retainedWhole?.status==='ok'){
   if(whole!==undefined)throw Error('整片选题已经通过，本轮只核对主次。');
  }else if(row(whole)){
   if(film[0].status!==whole.status||whole.main_point_id!==previous.main_point_id
    ||whole.frozen_topic_checks!==undefined&&digestValue(whole.frozen_topic_checks)!==digestValue(previous.frozen_topic_checks))
    throw Error('主讲点和片尾判断已冻结。');
   submitted={...submitted,whole_film:{...whole,frozen_topic_checks:previous.frozen_topic_checks}};
  }else if(!alternative)throw Error('主讲点和片尾判断已冻结。');
 }
 const fresh=selectedTeachingReferences(submitted,target) as Row;
 if(requireDeclaredScope&&row(fresh.whole_film)&&fresh.whole_film.status!=='ok')
  readWholeFilmDecision(fresh.whole_film,source,true);
 const active=(entry:{unit_id:string})=>scope.reviewUnits.includes(entry.unit_id);
 const exactGroups=(entries:unknown)=>{
  if(!Array.isArray(entries)||entries.some(entry=>!row(entry)||typeof entry.unit_id!=='string'||!active({unit_id:entry.unit_id})))
   throw Error(unlocatedTeachingRepair);
  return entries as Array<Row&{unit_id:string}>;
 };
 const creator=source.creatorWorksheet?scope.review.creator_checks:undefined;
 const questions=source.creatorWorksheet?.questions;
 const retainedFrames=scope.frames.filter(frame=>!scope.reviewUnits.includes(frame.unit));
 const priorCreatorGroups=creator?.groups.filter(group=>!active(group)).map(group=>{
  const checks=group.checks.flatMap(check=>{
   if(!questions?.[check.question])return [];
   if(check.frame_index===undefined)return [check];
   const previous=scope.frames[check.frame_index-1];
   const index=retainedFrames.indexOf(previous);
   if(index<0||previous.unit!==group.unit_id)throw Error(unlocatedTeachingRepair);
   return [{...check,frame_index:freshFrames+index+1}];
  });
  return {unit_id:group.unit_id,analogy:group.analogy,checks,...(group.spoken_edits?{spoken_edits:group.spoken_edits}:{}),...(source.narrationTargets?{conclusion_line_id:group.conclusion_line_id}:{})};
 });
 let creatorChecks:unknown;
 if(creator){
  if(!row(fresh.creator_checks))throw Error('creator_review_criteria_invalid');
  const groups=exactGroups(fresh.creator_checks.groups);
  if(groups.some(group=>row(group)&&Array.isArray(group.checks)&&group.checks.some(check=>row(check)
   &&typeof check.frame_index==='number'&&check.frame_index>freshFrames)))throw Error('scoped_review_frame_outside_submission');
  let film:unknown[]=creator.film.filter(check=>questions?.[check.question]);
  if(scope.mainArbitration||scope.balance||balanceForRecheck(scope,retainedWhole)){
   const answers=fresh.creator_checks.film;
   if(!Array.isArray(answers)||answers.length!==1||!row(answers[0])||answers[0].question!=='balance')
    throw Error('creator_review_criteria_invalid');
   film=film.map(check=>row(check)&&check.question==='balance'?answers[0]:check);
  }
  creatorChecks={...fresh.creator_checks,film,
   groups:[...groups,...(priorCreatorGroups??[])]};
 }
 const confirmed=target.confirmedDecisions?.length
  ?[...readConfirmedTeachingChecks(fresh.confirmed_teaching_checks,target,requireDeclaredScope)!,
   ...(scope.review.confirmed_teaching_checks??[]).filter(check=>source.creatorWorksheet?.layerVersion==='three-layers-v2'
    ?!target.confirmedDecisions?.some(decision=>decision.confirmedDecisionId===check.id)
    :check.status==='covered'&&check.unit_id&&!scope.reviewUnits.includes(check.unit_id))]
  :scope.review.confirmed_teaching_checks;
 const {reference_protocol:_protocol,whole_film_alternative:_rawAlternative,...material}=fresh;
 const whole=retainedWhole&&(!row(fresh.whole_film)||fresh.whole_film.status==='ok')?retainedWhole:fresh.whole_film;
 return {...material,whole_film:whole,...(alternative?{whole_film_alternative:alternative}:{}),
  units:[...exactGroups(fresh.units),...scope.review.units.filter(unit=>!active(unit))],
  ...(source.narrationTargets?{narration_checks:[...exactGroups(fresh.narration_checks??[]),
   ...(scope.review.narration_checks??[]).filter(check=>!active(check))]}:{}),
  confirmed_teaching_checks:confirmed,...(creatorChecks?{creator_checks:creatorChecks}:{})};
}

export function parseTeachingBaselineText(text:string):unknown {
 try{return JSON.parse(text.trim().replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/,'$1'));}
 catch{throw Error('teaching_baseline_review_invalid');}
}
