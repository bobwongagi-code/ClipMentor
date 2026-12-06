import type {BaselineSource} from './production-teaching-baseline';
import type {ProjectDoc} from '../../src/editor/types';
import type {Row,Decision,BaselineReview} from './teaching-baseline-validator';
import {row,normalized,confirmedTeachingIssue,wholeFilmIssue} from './teaching-baseline-validator';
import {digestValue} from '../agent-runs/store-values';
import type {TeachingRepairScope} from './production-teaching-repair-scope';

export function teachingUnitReview(doc:ProjectDoc,unitId:string) {
 return (doc.clipMentorAnalysis?.blueprint.find(unit=>unit.unit_id===unitId) as {internal_review?:Row}|undefined)?.internal_review;
}

function teachingCopy(candidate:unknown) {
 const lines = row(candidate) && Array.isArray(candidate.lines) ? candidate.lines.filter(row) : [];
 const spoken=normalized(lines.map(line=>line.narration_ms).join(' '));
 const labels=lines.flatMap(line=>Array.isArray(line.labels)?line.labels.map(normalized).filter(Boolean):[]);
 return {spoken,voice:digestValue(spoken),text:digestValue({voice:spoken,labels})};
}

function currentTeachingMaterial(doc: ProjectDoc, unitId: string) {
 const internal=teachingUnitReview(doc,unitId);
 const candidateId = internal?.current_script_candidate, planId = internal?.current_picture_plan;
 const candidate = typeof candidateId === 'string' ? internal?.[candidateId] : undefined;
 const plan = typeof planId === 'string' ? internal?.[planId] : undefined;
 const pictures = row(plan) && Array.isArray(plan.phases) ? plan.phases.filter(row).map(phase => ({
  mode:phase.mode, range:phase.source_range_seconds,
  context:Array.isArray(phase.context_source_ranges) ? phase.context_source_ranges.filter(row).map(context => context.source_range_seconds) : [],
 })) : [];
 return {candidateId,planId,...teachingCopy(candidate),pictures:digestValue(pictures),hasCopy:row(candidate)&&row(plan)};
}

export function pointForIndependentReview(point:BaselineSource['units'][number]['points'][number]){
 if(!point.teaching_basis)return point;
 const {exemplar:_exemplar,difference:_difference,...basis}=point.teaching_basis;
 return {...point,teaching_basis:basis};
}

type PriorTeachingMaterial=Omit<ReturnType<typeof currentTeachingMaterial>,'spoken'|'voice'>&{voice?:string};

export type TeachingRebuild = {
 meaning?:'choices-v1';
 rejected:Array<{unitId:string;pointIds:string[];definition:string;evidence:string;status:Decision['status'];reason:string}>;
 affected:Array<{unitId:string;pointIds:string[]}>;
 prior:Record<string,PriorTeachingMaterial>;
 definitions:Record<string,string>;
 wholeFilm?:{definition:string;evidenceId:string|null;evidence:string;status:'fix'|'unresolved';reason:string;unitIds:string[]};
};

export function teachingMeaning(unit:BaselineSource['units'][number],meaning:TeachingRebuild['meaning']) {
 if(meaning==='choices-v1'){
  const points=unit.points.map(({point_id,buying_concern,teaching_question,role,importance,supports_point_id,teaching_basis})=>({
   point_id,buying_concern,teaching_question,role,importance,supports_point_id,
   ...(teaching_basis?{basis:{
    ...(teaching_basis.category_comparison?{comparison:normalized(teaching_basis.category_comparison)}:{}),selling_point:normalized(teaching_basis.selling_point),method:normalized(teaching_basis.method),
    connection:normalized(teaching_basis.connection),claim_limit:normalized(teaching_basis.claim_limit),
    evidence_ids:[...teaching_basis.evidence_ids].sort(),
   }}:{}),
  }));
  const selection=unit.teaching_selection;
  return digestValue({points,coverage:unit.coverage,decision:normalized(selection?.decision),
    ...(selection?.first_glance?{firstGlance:normalized(selection.first_glance)}:{}),
    ...(selection?.hook_curiosity?{hookCuriosity:{point:selection.hook_curiosity.point_id,question:normalized(selection.hook_curiosity.question)}}:{})});
 }
 const points=unit.points.map(input=>{
  const point=pointForIndependentReview(input);
  if(!point.teaching_basis)return point;
  const {evidence_ids:_ids,...basis}=point.teaching_basis;
  return {...point,filming_conditions:[],teaching_basis:basis};
 });
 return digestValue({points,coverage:unit.coverage,handoffs:unit.handoffs,original:unit.source_ranges,explanation:unit.explanation_segments,
  ...(unit.teaching_selection?{teachingSelection:unit.teaching_selection}:{})});
}

function evidenceDigest(source:BaselineSource,unit:BaselineSource['units'][number]) {
 const overlaps=(start:number,end:number)=>unit.source_ranges.some(([a,b])=>start===end?a<=start&&start<b:start<b&&a<end);
 const evidence=source.evidence.filter(entry=>overlaps(...entry.range)).map(({kind,range,text})=>digestValue({kind,range,text:normalized(text)}));
 const transcripts=source.transcripts.flatMap(transcript=>transcript.words.filter(word=>overlaps(word.start_seconds,word.end_seconds))
  .map(({start_seconds,end_seconds,text})=>digestValue({start_seconds,end_seconds,text:normalized(text)})));
 return digestValue({evidence:[...new Set(evidence)].sort(),transcripts:[...new Set(transcripts)].sort()});
}

function wholeTeachingMeaning(source:BaselineSource,meaning:TeachingRebuild['meaning']) {
 const selection=source.units.map(unit=>[unit.unit_id,teachingMeaning(unit,meaning)]);
 const unselected=source.selection?.unselectedBuyerRoles;
 const topics=source.frozenTopics;
 if(!topics||source.sourceClosing.factOnly)return digestValue(unselected?{selection,unselected}:selection);
 const closing=source.units.find(unit=>unit.unit_id===topics.closingUnitId);
 const endingNotes=closing?.segments.filter(segment=>topics.closingTailSegmentIds.includes(segment.id)).map(segment=>({
  range:segment.range,unknowns:[...new Set(segment.unknowns.map(normalized))].sort(),
 }));
 return digestValue({selection,closing:closing?.unit_id,endingNotes,...(unselected?{unselected}:{})});
}

function wholeTeachingEvidence(source:BaselineSource) {
 const evidence=source.evidence.map(({kind,range,text,status})=>digestValue({kind,range,text:normalized(text),status}));
 const transcripts=source.transcripts.flatMap(transcript=>transcript.words.map(({start_seconds,end_seconds,text})=>
  digestValue({start_seconds,end_seconds,text:normalized(text),status:transcript.status})));
 return digestValue({evidence:[...new Set(evidence)].sort(),transcripts:[...new Set(transcripts)].sort()});
}

export function unchangedWholeFilmTeaching(source:BaselineSource,rebuild:TeachingRebuild) {
 const finding=rebuild.wholeFilm;
 return !!finding&&finding.definition===wholeTeachingMeaning(source,rebuild.meaning)
  &&(finding.status==='fix'||finding.evidence===wholeTeachingEvidence(source));
}

export function teachingRebuild(source: BaselineSource, doc: ProjectDoc, review: BaselineReview, previous?:TeachingRebuild,
 selection?:{units:Decision[];whole?:string;confirmed?:string}):TeachingRebuild {
 const meaning=previous?previous.meaning:'choices-v1';
 const rejected=(selection?.units??review.units.filter(decision => decision.status !== 'ok')).map(decision => {
  const unit=source.units.find(item=>item.unit_id===decision.unit_id)!;
  return {unitId:unit.unit_id,pointIds:unit.points.map(point=>point.point_id),definition:teachingMeaning(unit,meaning),evidence:evidenceDigest(source,unit),status:decision.status,reason:decision.reason};
 });
 const whole=review.whole_film;
 const confirmedIssue=selection?selection.confirmed:confirmedTeachingIssue(review);
 const wholeIssue=selection?selection.whole:wholeFilmIssue(whole);
 const wholeFilm:TeachingRebuild['wholeFilm']=wholeIssue||confirmedIssue?{
  definition:wholeTeachingMeaning(source,meaning),evidenceId:wholeIssue?whole?.evidence_id??null:null,evidence:wholeTeachingEvidence(source),
  status:whole?.status==='unresolved'?'unresolved':'fix',reason:[wholeIssue,confirmedIssue].filter(Boolean).join('；'),
  unitIds:wholeIssue&&whole?.affected_unit_ids.length?whole.affected_unit_ids:[],
 }:whole?undefined:previous?.wholeFilm;
 return {
  ...(meaning?{meaning}:{}),
  prior:previous?.prior ?? Object.fromEntries(source.units.map(unit => {
   const {spoken:_spoken,...prior}=currentTeachingMaterial(doc,unit.unit_id);
   return [unit.unit_id,prior];
  })),
  definitions:previous?.definitions ?? Object.fromEntries(source.units.map(unit=>[unit.unit_id,teachingMeaning(unit,meaning)])),
  rejected, affected:[...new Map([...(previous?.affected??[]),...rejected].map(unit=>[unit.unitId,{unitId:unit.unitId,pointIds:unit.pointIds}])).values()],
  ...(wholeFilm?{wholeFilm}:{}),
 };
}

export function newlyChangedTeaching(before:BaselineSource,after:BaselineSource,doc:ProjectDoc,previous?:TeachingRebuild) {
 const changed=before.units.filter(unit=>!after.units.some(next=>teachingMeaning(unit,'choices-v1')===teachingMeaning(next,'choices-v1')&&next.unit_id===unit.unit_id));
 if(!changed.length)return previous;
 const findings:BaselineReview={feedback_scope:'none',units:changed.map(unit=>({unit_id:unit.unit_id,status:'unresolved',
  evidence_ids:[],reason:'Teaching definition changed.',source_role:'',takeaway:''}))};
 const next=teachingRebuild(before,doc,findings,previous);
 return {...next,rejected:previous?.rejected??[]};
}

function affectedTeachingUnit(unit:BaselineSource['units'][number],entry:TeachingRebuild['affected'][number]) {
 return unit.unit_id===entry.unitId||unit.points.some(point=>entry.pointIds.includes(point.point_id));
}

export function unchangedRejectedTeaching(source:BaselineSource, rebuild:TeachingRebuild, scope?:TeachingRepairScope) {
 return rebuild.rejected.filter(rejected => {
  const units=source.units.filter(unit=>scope?unit.unit_id===rejected.unitId:affectedTeachingUnit(unit,rejected));
  return !units.length||units.some(unit=>teachingMeaning(unit,rebuild.meaning)===rejected.definition
   &&(rejected.status==='fix'||evidenceDigest(source,unit)===rejected.evidence));
 });
}

export function staleRebuiltTeaching(source:BaselineSource, doc:ProjectDoc, rebuild:TeachingRebuild, scope?:TeachingRepairScope) {
 const units=scope?source.units.filter(unit=>scope.editable.includes(unit.unit_id)||scope.pendingDrafts?.includes(unit.unit_id)):source.units;
 const affectedUnit=(unit:BaselineSource['units'][number],entry:TeachingRebuild['affected'][number])=>
  scope?unit.unit_id===entry.unitId:affectedTeachingUnit(unit,entry);
 const current=new Map(units.map(unit=>[unit.unit_id,currentTeachingMaterial(doc,unit.unit_id)]));
 const byPredecessor=new Map(rebuild.affected.map(entry=>[entry.unitId,
  units.filter(unit=>affectedUnit(unit,entry)).map(unit=>current.get(unit.unit_id)!.spoken).filter(Boolean).join(' ')]));
 const containsCopy=(spoken:string,prior:string)=>prior ? (' '+spoken+' ').includes(' '+prior+' ') : !spoken;
 return units.filter(unit => {
  const affected=rebuild.affected.filter(entry=>affectedUnit(unit,entry));
  if(!affected.length&&rebuild.definitions[unit.unit_id]===teachingMeaning(unit,rebuild.meaning))return false;
  const now=current.get(unit.unit_id)!;
  if (!now.hasCopy) return true;
  const targets=new Set(affected.flatMap(entry=>entry.pointIds));
  const covered=unit.coverage.filter(point=>!targets.size||targets.has(point.point_id));
  const visualOnly=covered.some(point=>point.treatment==='visual_only')&&covered.every(point=>point.treatment!=='explain');
  const predecessors=new Set([unit.unit_id,...affected.map(entry=>entry.unitId)]);
  return [...predecessors].some(id=>{
   const before=rebuild.prior[id];
   if(!before?.hasCopy)return false;
   if(id===unit.unit_id&&(now.candidateId===before.candidateId||now.planId===before.planId))return true;
   if(visualOnly)return now.text===before.text&&now.pictures===before.pictures;
   // Compare with the saved script so appended copy and a split can be
   // distinguished from an actual rewrite. Older checkpoints have only text.
   const archived=typeof before.candidateId==='string'?teachingUnitReview(doc,id)?.[before.candidateId]:undefined;
   if(!row(archived))return true;
   const prior=teachingCopy(archived);
   if(prior.text!==before.text||before.voice!==undefined&&prior.voice!==before.voice)return true;
   return containsCopy(now.spoken,prior.spoken)
    ||!!prior.spoken&&containsCopy(byPredecessor.get(id)??'',prior.spoken);
  });
 }).map(unit=>unit.unit_id);
}
