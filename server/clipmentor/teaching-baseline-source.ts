import type {ProjectDoc} from '../../src/editor/types';
import {digestValue} from '../agent-runs/store-values';
import {deliverySectionsFromDoc} from '../../src/clipmentor/delivery-sections';
import {teachingMeaning,teachingUnitReview} from './teaching-baseline-rebuild';
import type {TeachingRepairScope} from './production-teaching-repair-scope';
import {prepareSourceBreakdownWrite,isSourceBreakdown,currentRevisitPlan,copyLineSourceBinding,breakdownPointEvidence,originalPlaybackRanges,contiguousPlaybackRuns} from '../../src/clipmentor/source-breakdown';
import {teachingSourceEvidence} from '../../src/clipmentor/teaching-source-evidence';
import {creatorAnalogyEvidenceIssues,creatorReviewWorksheet,creatorNarrationRelationships} from './production-creator-quality';
import type {ProductionTask} from './production-types';
import {spokenTeachingView} from './source-viewer-lesson';
import {frozenTeachingTopics,sourceClosingPolicy,approvedSourcePictures} from './production-source-policy';
import {usesCreatorRubric,usesThreeTeachingLayers,usesBoundTeachingWindows,usesReplayEditing} from './production-generation';
import {authorInvitationPicture} from './production-invitation-picture';
import {teachingLayerQuestions,teachingWindowIntersection} from '../../src/clipmentor/teaching-layers';
import {inheritedEndingWords} from './production-ending-copy';
import {firstGlanceWritingUnits,teachingSelectionGaps,hasConciseFilmingChoice} from '../../src/clipmentor/teaching-selection';
import {earlierPlayback} from './production-review-evidence';
import {teachingReplayRisks,readBlueprint} from '../../src/clipmentor/blueprint-lint';
import type {SourceBreakdown} from '../../src/clipmentor/source-breakdown';
import {row,repeatsTeachingAction,sameWords,normalized,declaredClosingIssues,type Row} from './teaching-baseline-validator';
import {picturePhaseLineIds} from '../../src/clipmentor/blueprint-picture-notices';
import teachingPurpose from '../../src/agent/skills/clipmentor/references/teaching-purpose.json';

function unitDefinition(breakdown: SourceBreakdown, unit: SourceBreakdown['units'][number], spoken?:ReturnType<typeof spokenTeachingView>) {
 const pointIds = new Set(unit.coverage.map(point => point.point_id));
 const points = breakdown.points.filter(point => pointIds.has(point.point_id)).map(point=>spoken?.pointFor(unit,point)??point).map(({change_reason:_reason,...point}) => ({
  ...point, buying_concern:normalized(point.buying_concern), teaching_question:normalized(point.teaching_question),
  filming_conditions:point.filming_conditions.map(normalized),
 }));
 const segmentIds = new Set([...unit.original_segment_ids, ...unit.explanation_segment_ids, ...points.flatMap(point => point.segment_ids)]);
 return {
  unit_id:unit.unit_id, points,
  ...(unit.teaching_selection?{teaching_selection:unit.teaching_selection}:{}),
  source_ranges:originalPlaybackRanges(breakdown,unit),
  segments:breakdown.segments.filter(segment => segmentIds.has(segment.segment_id)).map(segment => ({
   id:segment.segment_id, range:segment.source_range_seconds, visible:segment.visible_evidence_ids, claims:segment.claim_evidence_ids, unknowns:segment.unknowns,
  })),
  coverage:unit.coverage.map(({reason:_reason,...coverage}) => coverage),
  explanation_segments:unit.explanation_segment_ids,
  handoffs:unit.revisits.map(({from_segment_id,to_segment_id}) => ({from_segment_id,to_segment_id})),
 };
}

export function retireTeachingDrafts(doc:ProjectDoc):ProjectDoc {
 const analysis=doc.clipMentorAnalysis,baseline=analysis?.source_breakdown;
 if(!analysis||!baseline)return doc;
 const active=new Set(baseline.units.map(unit=>unit.unit_id));
 const blueprint=analysis.blueprint.map(unit=>{
  if(active.has(unit.unit_id))return unit;
  const internal=(unit as {internal_review?:Row}).internal_review;
  if(!internal)return unit;
  const {current_script_candidate:_copy,current_picture_plan:_picture,...history}=internal;
  return {...unit,internal_review:history};
 });
 const next={...doc,clipMentorAnalysis:{...analysis,blueprint}};
 if(digestValue(deliverySectionsFromDoc(next))!==digestValue(deliverySectionsFromDoc(doc)))
  throw Error('teaching_regroup_must_preserve_delivery_unit');
 return next;
}

/** Prevent analysis writes through both explicit candidate tools and generic append/revise. */
export function teachingDraftPointersDigest(doc: ProjectDoc) {
 return digestValue(doc.clipMentorAnalysis?.blueprint.flatMap(unit => {
  const internal = (unit as {internal_review?:Row}).internal_review;
  const candidates=Object.fromEntries(Object.entries(internal??{}).filter(([key])=>/^(?:script_candidate_|picture_plan_|current_script_candidate$|current_picture_plan$)/u.test(key)));
  return Object.keys(candidates).length? [{unit:unit.unit_id,candidates}] : [];
 }).sort((a,b) => a.unit.localeCompare(b.unit)) ?? []);
}

export function teachingDefinitionDigest(doc:ProjectDoc) {
 const baseline=doc.clipMentorAnalysis?.source_breakdown;
 const closing=baseline?.source_closing;
 const segment=closing&&baseline.segments.find(item=>item.segment_id===closing.segment_id);
 const inventory=baseline?.segments.flatMap(segment=>segment.inventory?[segment]:[]);
 return digestValue(baseline&&{scope:baseline.review_scope,units:baseline.units.map(unit=>unitDefinition(baseline,unit)),
  ...(inventory?.length?{inventory}:{}),...(baseline.unselected_buyer_roles?{unselectedBuyerRoles:baseline.unselected_buyer_roles}:{}),
  ...(closing?{closing,segment}:{})});
}

function boundTeachingEvidence(doc:ProjectDoc,includeInventory:boolean){
 const analysis=doc.clipMentorAnalysis;
 const baseline=analysis?.source_breakdown;
 const closing=baseline?.source_closing&&baseline.segments.find(segment=>segment.segment_id===baseline.source_closing?.segment_id);
 const pending=[...new Set([...(baseline?.points.flatMap(point=>point.teaching_basis?.evidence_ids??[])??[]),
  ...(includeInventory?baseline?.segments.flatMap(segment=>segment.inventory?[...segment.visible_evidence_ids,...segment.claim_evidence_ids,...segment.interpretation_evidence_ids]:[])??[]:[]),
  ...(closing?[...closing.visible_evidence_ids,...closing.claim_evidence_ids,...closing.interpretation_evidence_ids]:[])])];
 const linked=new Set(pending),byId=new Map(analysis?.evidence.map(item=>[item.evidence_id,item]));
 for(const id of pending)for(const support of byId.get(id)?.supporting_evidence_ids??[]){
  if(!linked.has(support)){linked.add(support);pending.push(support);}
 }
 const evidence=analysis?.evidence.filter(item=>linked.has(item.evidence_id))
  .sort((a,b)=>a.evidence_id.localeCompare(b.evidence_id));
 const sources=new Set(evidence?.flatMap(item=>item.source_ids)),observationIds=new Set(evidence?.map(item=>item.observation_id));
 const observations=analysis?.observations?.filter(item=>observationIds.has(item.observation_id))
  .sort((a,b)=>a.observation_id.localeCompare(b.observation_id));
 const transcripts=analysis?.transcripts.filter(item=>sources.has(item.source_id)).sort((a,b)=>a.source_id.localeCompare(b.source_id));
 const transcription=analysis?.source_transcription;
 return {source:analysis?.source,evidence,
  ...(observations?.length?{observations}:{}),...(transcripts?.length?{transcripts}:{}),
  ...(transcription&&sources.has(transcription.operation_id)?{transcription}:{})};
}

/** Keep the identity of published teaching and the exact reviewed material. */
export function confirmedTeachingDigest(doc:ProjectDoc){
 return digestValue({definition:teachingDefinitionDigest(doc),...boundTeachingEvidence(doc,true)});
}

/** Authority to write copy follows decisions and source evidence; edit windows have their own checks. */
export function qualifiedTeachingDigest(doc:ProjectDoc){
 const baseline=doc.clipMentorAnalysis?.source_breakdown;
 return digestValue({
  units:baseline?.units.map(unit=>[unit.unit_id,teachingMeaning(unitDefinition(baseline,unit),'choices-v1')]),
  scope:baseline?.review_scope,closing:baseline?.source_closing,...boundTeachingEvidence(doc,false),
 });
}

const teachingFeedback=(task:ProductionTask)=>task.blueprintFeedback?{text:task.blueprintFeedback,revision:task.blueprintFeedbackRevision,
 ...(task.blueprintFeedbackUnitIds?{rejectedUnitIds:task.blueprintFeedbackUnitIds}:{})}:null;

export const teachingReviewContext=(task:ProductionTask)=>({purpose:teachingPurpose,task:task.input.brief,feedback:teachingFeedback(task)});

export function analogyEvidenceWriteFailure<T>(doc:ProjectDoc,record:unknown,requireRevisitPurpose:boolean,
 evidenceChoices:(ids:readonly string[])=>T[],scope?:Pick<TeachingRepairScope,'editable'>) {
  const analysis=doc.clipMentorAnalysis;
  const proposed=prepareSourceBreakdownWrite(record,requireRevisitPurpose);
  if(!analysis||proposed.issues.length||!isSourceBreakdown(proposed.record))return;
  const evidence=new Set(teachingSourceEvidence(analysis).map(item=>item.id));
  const issues=creatorAnalogyEvidenceIssues(proposed.record,evidence)
   .filter(issue=>!scope||scope.editable.includes(issue.unit_id));
  if(issues.length)return {error:'Resolve breakdown source/reference issues before saving',
   blocking_issues:issues.map(issue=>({id:issue.unit_id,code:'analogy_evidence_outside_unit',
    field:'teaching_selection.creator_quality.analogy.evidence_ids',
    rejected:evidenceChoices(issue.rejected),choices:evidenceChoices(issue.allowed)})),
   next_step:'从对应组的 choices 选择支持该组类比的可见或原话证据。若没有可选项，先核对该组覆盖点和片段的证据。'};
 }

export function teachingBaselineSource(doc: ProjectDoc, task: ProductionTask, requirements:readonly unknown[], objective?:string,referenceBinding?:string) {
 const storedDoc=doc;
 const spoken=task.stage==='copy_review'?spokenTeachingView(doc,task):undefined;
 if(spoken)doc=spoken.doc;
 const analysis = doc.clipMentorAnalysis, baseline = analysis?.source_breakdown;
 if (!analysis?.source.sourceContentHash || !baseline?.units.length || baseline.review_scope?.kind !== 'full_source')
  throw Error('teaching_baseline_not_ready');
 const evidence=teachingSourceEvidence(analysis);
 // Use the complete source evidence, even if the proposed selection overlooked it.
 const transcripts = analysis.transcripts.filter(entry => entry.words.length).map(({source_id,status,words}) => ({source_id,status,words}));
 const topics=frozenTeachingTopics(doc,task);
 const confirmedDecisions=topics&&'guidance' in topics?topics.guidance?.filter(item=>item.confirmedDecisionId):undefined;
 const sourceClosing=sourceClosingPolicy(topics,doc);
 // The review board renders the registered teaching groups in blueprint order.
 const closingBlueprint=topics&&!sourceClosing.factOnly
  ?analysis.blueprint.findLast(entry=>baseline.units.some(unit=>unit.unit_id===entry.unit_id)):undefined;
 const closingUnit=closingBlueprint&&baseline.units.find(unit=>unit.unit_id===closingBlueprint.unit_id);
 const closingTails=topics&&closingUnit
  ?closingEvidenceSegments(baseline,closingUnit,analysis.source,topics.closingEvidenceRange):[];
 const closingSegment=topics&&closingTails.find(segment=>hasClosingNote(segment.unknowns,topics.closing));
 const reviewNarration=task.stage==='copy_review'&&task.input.panelDelivery?.editorialPolicy==='exemplar-v1';
 const approvedPictures=reviewNarration&&confirmedDecisions?.length?approvedSourcePictures(doc,task):undefined;
 const spokenRule=task.input.blueprintGeneration?.spokenReview;
 const blindSpoken=reviewNarration&&usesCreatorRubric(task.input)&&!!spokenRule;
 const threeLayers=blindSpoken&&usesThreeTeachingLayers(spokenRule);
 const compareConfirmedTeaching=blindSpoken||task.input.blueprintGeneration?.visualReview==='candidate-frames-v1'
  &&!!approvedPictures?.groups.some(group=>group.phases.some(phase=>phase.narration));
 const invitation=blindSpoken?authorInvitationPicture({delivery_sections:deliverySectionsFromDoc(doc)},task.input.panelDelivery):undefined;
 const requireFirstGlance=task.input.panelDelivery?.firstGlanceWriting===true;
 const strictQuality=task.input.panelDelivery?.blueprintQuality==='v1';
 const revisitPlans=reviewNarration?baseline.units.flatMap(unit=>{
  if(unit.revisit_purpose===undefined)return [];
  const plan=currentRevisitPlan(unit,analysis.blueprint.find(group=>group.unit_id===unit.unit_id));
  return plan?[{unit_id:unit.unit_id,...plan}]:[];
 }):[];
 const selectionRationale=reviewNarration?baseline.units.flatMap(unit=>unit.coverage.flatMap(coverage=>
  coverage.reason?.trim()&&baseline.points.some(point=>point.point_id===coverage.point_id&&point.role==='primary')
   ?[{unit_id:unit.unit_id,point_id:coverage.point_id,reason:coverage.reason}]:[])):[];
 return {
  source:analysis.source, evidence, transcripts, product:analysis.product,
  ...teachingReviewContext(task),objective,requirements,sourceClosing,
  ...(task.input.sourceClosingRegistration?{sourceClosingRegistration:true as const}:{}),
  scope:baseline.review_scope, units:baseline.units.map(unit => unitDefinition(baseline,unit,spoken)),
  ...(confirmedDecisions?.length?{confirmedDecisions}:{}),
  ...(usesCreatorRubric(task.input)&&usesThreeTeachingLayers(spokenRule)&&!reviewNarration?{selectionQuestions:teachingLayerQuestions}:{}),
  ...(blindSpoken?{blindSpoken:true as const,endingRequest:task.input.panelDelivery?.endingNarrationRequests,
   confirmedEndingSpeech:inheritedEndingWords(doc,task.input),...(invitation?{invitationPicture:invitation}:{})}:{}),
  ...(approvedPictures?{approvedPictures}:{}),
  ...(topics&&'reviewGroupCount' in topics&&topics.reviewGroupCount!==undefined?{reviewGroupCount:topics.reviewGroupCount}:{}),
  ...(task.blueprintApproval?.teachingBrief?.confirmedGroups?.length
   ?{confirmedGroups:task.blueprintApproval.teachingBrief.confirmedGroups}:{}),
  ...(referenceBinding?{referenceBinding}:{}),
  rebuilding:!!task.repairContext?.activeRepair?.teaching_rebuild,
  ...(task.input.panelDelivery?.editorialPolicy==='exemplar-v1'?{pointReview:true as const,evidenceBinding:confirmedTeachingDigest(storedDoc)}:{}),
  ...(requireFirstGlance?{firstGlanceWriting:firstGlanceWritingUnits(baseline,strictQuality)}:{}),
  ...(strictQuality?{strictQuality:true as const}:{}),
  ...(task.input.panelDelivery?.creatorQuality==='v1'?{creatorWorksheet:creatorReviewWorksheet(doc,reviewNarration,new Set(evidence.map(item=>item.id)),
   task.input.openingComparison?.results,creatorNarrationRelationships(confirmedDecisions),usesCreatorRubric(task.input),
   task.input.panelDelivery.creatorReference?.originalSha256===analysis.source.sourceContentHash,compareConfirmedTeaching,blindSpoken,usesCreatorRubric(task.input)&&usesBoundTeachingWindows(spokenRule)?'three-layers-v2':threeLayers,usesReplayEditing(spokenRule))}:{}),
  ...(reviewNarration&&usesBoundTeachingWindows(spokenRule)&&usesCreatorRubric(task.input)?{copyEvidence:{
   ...(task.input.blueprintGeneration?.claimReview?{claimReview:task.input.blueprintGeneration.claimReview}:{}),
   earlier:earlierPlayback(storedDoc),delivery:deliverySectionsFromDoc(doc).map(section=>section.line.narration_ms),
  }}:{}),
  ...(reviewNarration?{narrationTargets:finalNarrationTargets(doc,baseline,requireFirstGlance,strictQuality,usesBoundTeachingWindows(spokenRule)),...(selectionRationale.length?{selectionRationale}:{})}:{}),
  ...(revisitPlans.length?{revisitPlans}:{}),
  ...(task.input.panelDelivery?.selectionPolicy==='v1'?{selection:{
   inventory:baseline.segments.filter(segment=>segment.inventory),
   unselectedBuyerRoles:baseline.unselected_buyer_roles??{},
   gaps:teachingSelectionGaps(baseline,analysis.source.duration_seconds,analysis.source.fps),
   ...(reviewNarration?{timingRisks:teachingReplayRisks(doc)}:{}),
  }}:{}),
  ...(topics?{frozenTopics:{...topics,closingUnitId:closingUnit?.unit_id??null,closingSegmentId:closingSegment?.segment_id??null,
   misplacedClosingNote:!sourceClosing.factOnly&&!closingSegment&&baseline.segments.some(segment=>hasClosingNote(segment.unknowns,topics.closing)),
   ...(sourceClosing.factOnly&&baseline.source_closing&&baseline.source_closing.status!==topics.closingStatus
    ?{closingFactConflict:true as const}:{}),
   ...(closingSegment&&baseline.segments.some(segment=>segment!==closingSegment&&hasClosingNote(segment.unknowns,topics.closing))
    ?{duplicateClosingNote:true as const}:{}),
   closingTailSegmentIds:closingTails.map(segment=>segment.segment_id)}}:{}),
 };
}

export type BaselineSource = ReturnType<typeof teachingBaselineSource>;

type NarrationLineEvidence={line_id:string;narration:string;source_windows?:Array<[number,number]>};

export function finalNarrationTargets(doc:ProjectDoc,baseline:SourceBreakdown,requireFirstGlance=false,strictQuality=false,includeSourceWindow=false) {
 const plans=includeSourceWindow?readBlueprint(doc).selectedPlans:undefined;
 return baseline.units.flatMap(unit=>{
  const internal=teachingUnitReview(doc,unit.unit_id);
  const phases=plans?.find(item=>item.unit.unit_id===unit.unit_id)?.resolved?.phases;
  const candidateId=typeof internal?.current_script_candidate==='string'?internal.current_script_candidate:null;
  const candidate=candidateId?internal?.[candidateId]:undefined;
  const lines=row(candidate)&&Array.isArray(candidate.lines)?candidate.lines.filter(row):[];
  const brief=unit.teaching_selection;
  return unit.coverage.filter(c=>c.treatment==='explain').flatMap(coverage=>{
   const point=baseline.points.find(item=>item.point_id===coverage.point_id&&(strictQuality||item.role==='primary'));
   if(!point)return [];
   return [{unit_id:unit.unit_id,point_id:point.point_id,candidate_id:candidateId,
    ...(requireFirstGlance&&point.role==='primary'?{first_glance:brief?.first_glance??'',
     ...(strictQuality?{filming_choice:brief?.decision??''}:{}),
     ...(brief?.hook_curiosity?.point_id===point.point_id?{hook_curiosity:brief.hook_curiosity.question}:{})}:{}),
    lines:lines.flatMap((line):NarrationLineEvidence[]=>{
     if(typeof line.id!=='string'||typeof line.narration_ms!=='string'||!Array.isArray(line.point_ids)||!line.point_ids.includes(point.point_id))return [];
     const spoken={line_id:line.id,narration:line.narration_ms};
     if(!includeSourceWindow)return [spoken];
     const plan={phases:phases??[]};
     const binding=copyLineSourceBinding(baseline,unit,line,plan);
     const shown=plan.phases.filter(phase=>phase.mode!=='original'&&picturePhaseLineIds(phase).includes(spoken.line_id));
     const source_windows=binding?.evidence_source_ranges.filter(item=>point.segment_ids.includes(item.segment_id))
      .flatMap(item=>shown.flatMap(phase=>{
       const range=phase.source_range_seconds??phase.source_seconds;
       if(!Array.isArray(range)||range.length!==2||!range.every(Number.isFinite))return [];
       const overlap=teachingWindowIntersection(item.source_range_seconds,range as [number,number]);
       return overlap?[overlap]:[];
      }))??[];
     return [{...spoken,source_windows}];
    })}];
  });
 });
}

function hasClosingNote(notes:readonly string[],required:string){
 // A registered decision may be followed by a separate explanatory clause.
 // A quotation, instruction or negation containing the words is not a decision.
 return notes.some(note=>{
  const text=note.trim();
  return text===required||text.startsWith(required)&&/^[；;。.!！\n]/u.test(text.slice(required.length));
 });
}

/** Separate the note's evidence anchor from continuity of the last original playback. */
function closingPlayback(windows:Array<[number,number]>,source:{duration_seconds:number;fps:number},[first,last]:readonly [number,number]){
 const playback=contiguousPlaybackRuns(windows,1e-6).at(-1);
 return playback&&playback[0]<=first&&playback[1]>=last&&playback[1]<=source.duration_seconds
  &&source.duration_seconds-playback[1]<=1/source.fps+1e-6?playback:undefined;
}

function closingEvidenceSegments(baseline:SourceBreakdown,unit:SourceBreakdown['units'][number],
 source:{duration_seconds:number;fps:number},[first,last]:readonly [number,number]){
 const playback=closingPlayback(originalPlaybackRanges(baseline,unit),source,[first,last]);
 if(!playback)return [];
 const linked=baseline.segments.filter(segment=>unit.original_segment_ids.includes(segment.segment_id))
  .sort((a,b)=>a.source_range_seconds[0]-b.source_range_seconds[0]);
 let covered=first;
 for(const {source_range_seconds:[start,end]} of linked){
  if(start>covered+1e-6)break;
  covered=Math.max(covered,end);
 }
 if(covered+1e-6<playback[1])return [];
 return linked.filter(({source_range_seconds:[start,end]})=>Math.min(end,last)-Math.max(start,first)>1e-6);
}

export function interruptedClosingPlanUnit(doc:ProjectDoc,source:BaselineSource){
 const topics=source.frozenTopics,unitId=topics?.closingUnitId;
 if(!topics||!unitId)return;
 const resolved=readBlueprint(doc).selectedPlans.find(plan=>plan.unit.unit_id===unitId)?.resolved;
 if(!resolved||resolved.legacy||resolved.issues.length)return;
 const last=resolved.phases.findLastIndex(phase=>phase.mode==='original');
 const interrupt=resolved.phases.slice(0,last).findLastIndex(phase=>phase.mode!=='original');
 // The phase resolver already verified the source ranges.
 const windows=resolved.phases.slice(interrupt+1,last+1).map(phase=>(phase.source_range_seconds??phase.source_seconds) as [number,number]);
 if(!closingPlayback(windows,source.source,topics.closingEvidenceRange))return unitId;
}

export function teachingPointGaps(source:BaselineSource,doc:ProjectDoc){
 if(!source.pointReview)return [];
 const breakdown=doc.clipMentorAnalysis!.source_breakdown!;
 if(source.sourceClosingRegistration&&!source.frozenTopics&&!source.sourceClosing.decision)
  return ['原片收尾未登记。请在选题基线 source_closing 绑定实际片尾，分清已确认促单、待核线索和无促单。'];
 const evidenceById=new Map(source.evidence.map(entry=>[entry.id,entry]));
 const points=breakdown.points.flatMap(point=>{
  const basis=point.teaching_basis,linked=breakdownPointEvidence(breakdown,point.point_id);
  const ranges=breakdown.segments.filter(segment=>point.segment_ids.includes(segment.segment_id)).map(segment=>segment.source_range_seconds);
  const covered=breakdown.units.flatMap(unit=>unit.coverage.filter(entry=>entry.point_id===point.point_id));
  if(!covered.length)return [point.point_id+' 缺少教学覆盖'];
  const selected=(basis?.evidence_ids??[]).flatMap(id=>{
   const evidence=evidenceById.get(id);
   return evidence&&linked.includes(id)&&ranges.some(([from,to])=>
    evidence.range[0]===evidence.range[1]?from<=evidence.range[0]&&evidence.range[0]<to:evidence.range[0]<to&&from<evidence.range[1])
    ?[evidence]:[];
  });
  if(!basis||!selected.length||selected.length!==basis.evidence_ids.length)
   return [point.point_id+' 缺教学依据或本点原片证据'];
  if(repeatsTeachingAction(basis.method,selected.filter(e=>e.kind==='visible_action').map(e=>e.text),basis.connection)
   ||[basis.selling_point,point.buying_concern].some(input=>sameWords(input,basis.connection)))
   return [point.point_id+' 作用栏只重复原片动作、卖点或顾虑，缺买家的具体判断'];
  if(covered.some(entry=>entry.treatment==='visual_only'&&!normalized(entry.reason)))
   return [point.point_id+' 缺纯画面承载理由'];
  return [];
 });
 const missing=(source.firstGlanceWriting??[]).filter(group=>!group.first_glance)
  .map(group=>group.unit_id+' 缺一眼效果。用一句白话写出她怎么拍，以及达人马上能明白什么。');
 const wrongHook=(source.firstGlanceWriting??[]).filter(group=>group.invalid_hook_point)
  .map(group=>group.unit_id+' 原片钩子所指教学点缺少本组主讲口播。');
 const incompleteBriefs=(source.firstGlanceWriting??[]).flatMap(group=>{
  if(group.filming_choice===undefined)return [];
  if(!hasConciseFilmingChoice(group.filming_choice))return [group.unit_id+' 需要 20 字以内的具体拍法。'];
  if(!group.omission_loss?.trim())return [group.unit_id+' 需要说明放弃该选择会少学什么。'];
  if(sameWords(group.filming_choice,group.first_glance??''))return [group.unit_id+' 一眼效果重复了拍法，缺少具体判断。'];
  return [];
 });
 const groupCountIssue=source.reviewGroupCount!==undefined&&source.units.length!==source.reviewGroupCount
  ?['本任务确认了 '+source.reviewGroupCount+' 组教学，现有 '+source.units.length+' 组，请回到选题检查取舍。']:[];
 return [...points,...missing,...wrongHook,...incompleteBriefs,...groupCountIssue,...declaredClosingIssues(source)];
}

export function writingSelectionDigest(doc:ProjectDoc,creatorQuality:boolean){
 const selection=qualifiedTeachingDigest(doc);
 const baseline=doc.clipMentorAnalysis?.source_breakdown;
 return creatorQuality?digestValue({selection,film:baseline?.creator_quality,groups:baseline?.units.map(unit=>unit.teaching_selection?.creator_quality)}):selection;
}
