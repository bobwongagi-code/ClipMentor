import {teachingMeaning,teachingUnitReview,pointForIndependentReview} from './teaching-baseline-rebuild';
export {unchangedWholeFilmTeaching,teachingRebuild,newlyChangedTeaching,unchangedRejectedTeaching,
 staleRebuiltTeaching} from './teaching-baseline-rebuild';
export type {TeachingRebuild} from './teaching-baseline-rebuild';
import {
 normalized, row, boundarySourceOptions, verifyTeachingReadbackPictures,
 readConfirmedTeachingChecks, readWholeFilmDecision, wholeFilmIssue, checkedNarration,
 corroborateCreatorConclusion, creatorPictureReview, waitingOnTeachingPicture, exactExcerpt,
 repeatsTeachingAction, sameWords, declaredClosingIssues, teachingDirectionGroups,
 confirmedTeachingIssue, validateTeachingBaselineReview, readScopedMainProposal, reviewTargetSource,
 retainedWholeFilm, balanceForRecheck, parseTeachingBaselineText, mergeTargetReview,
} from './teaching-baseline-validator';
import type {BaselineReview,NarrationDecision,Row} from './teaching-baseline-validator';
export {boundNarrationCriterion,checkedNarration,boundarySourceOptions,creatorPictureReview,
 waitingOnTeachingPicture,verifyTeachingReadbackPictures,locatedBalanceFinding,confirmedTeachingIssue,
 wholeFilmIssue,validateTeachingBaselineReview,reviewTargetSource,mergeTargetReview} from './teaching-baseline-validator';
export type {BaselineReview,NarrationDecision} from './teaching-baseline-validator';
import {blueprintClaimInstruction} from './production-blueprint-claim-review';
import {comparisonInstruction,earlierInstruction,earlierPlayback,sameGroupPlayback,evidenceRecheckTargets,mergeEvidenceRecheck} from './production-review-evidence';
import {spokenTeachingView} from './source-viewer-lesson';
import {teachingSourceEvidence} from '../../src/clipmentor/teaching-source-evidence';
export {teachingSourceEvidence} from '../../src/clipmentor/teaching-source-evidence';
import {teachingLayerQuestions,teachingWindowIntersection} from '../../src/clipmentor/teaching-layers';
import {inheritedEndingWords} from './production-ending-copy';
import {type SpokenReadingSource,readingSources,recoverReadingSources,spokenReviewGroups,spokenReaderDigest,readSpokenGroups,editorSpokenReadback,spokenTeachingComparison,spokenComparisonInstruction,editorialComparisonInstruction,replayEditingInstruction,groupReplayEditingInstruction,spokenEndingInstruction} from './production-spoken-readback';
import {usesCreatorRubric,usesThreeTeachingLayers,usesBoundTeachingWindows,usesReplayEditing} from './production-generation';

import {filmPriorityInstruction,creatorAnalogyEvidenceIssues,creatorBlueprintFacts,assertEditorMarkKinds,retainListenerCues,creatorNarrationRelationships,creatorRelationshipGaps,creatorRubricFindings,creatorReviewWorksheet,reviewWorksheetQuestions,readCreatorChecks,creatorReviewIssues,type SavedBoundaryEvidence} from './production-creator-quality';
import {productionWorkDeadline} from './production-shared-clock';
import type { ProjectDoc } from '../../src/editor/types';
import type { SourceBreakdown } from '../../src/clipmentor/source-breakdown';
import {isSourceBreakdown,copyLineSourceBinding,prepareSourceBreakdownWrite,breakdownPointEvidence,contiguousPlaybackRuns,currentRevisitPlan,originalPlaybackRanges} from '../../src/clipmentor/source-breakdown';
import { deliverySectionsFromDoc } from '../../src/clipmentor/delivery-sections';
import {picturePhaseLineIds} from '../../src/clipmentor/blueprint-picture-notices';
import { readBlueprint, teachingReplayRisks } from '../../src/clipmentor/blueprint-lint';
import { comparisonSelectionReview, firstGlanceWritingUnits, hasConciseFilmingChoice, teachingSelectionGaps } from '../../src/clipmentor/teaching-selection';

import teachingPurpose from '../../src/agent/skills/clipmentor/references/teaching-purpose.json';
import { currentAgentSessionGeneration } from '../../src/persist/agentSessionGeneration';
import { loadAgentRuntimeSidecar } from '../../src/persist/agentRuntimeStore';
import { createRun, flushRunPersistence } from '../agent-runs/store';
import { executeRun } from '../agent-runs/executor';
import { digestValue } from '../agent-runs/store-values';
import { authorInvitationPicture,authorSelfCheckMessage,authorSelfCheckReceiptText, authorSelfCheckText, selectAuthorSelfCheckReceipt } from './production-author-self-check';
import {failedFirstGlanceReceipt} from './production-decisions';
import type { ProductionTask, StageContext } from './production-types';
import type { UserContent } from 'ai';
import type { blueprintReviewPictures,blueprintSourceSample } from './blueprint-review-board';
import {scopedReviewFrames,type TeachingRepairScope} from './production-teaching-repair-scope';
import {submittedTeachingEdits} from './production-teaching-edits';

import {approvedSourcePictures,frozenTeachingTopics,sourceClosingPolicy} from './production-source-policy';
export {frozenTeachingTopics} from './production-source-policy';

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
const teachingReviewContext=(task:ProductionTask)=>({purpose:teachingPurpose,task:task.input.brief,feedback:teachingFeedback(task)});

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
export type PublishedNarrationDecision=NarrationDecision&{source_evidence_id:string;source_quote:string};

function narrationReviewSubject(task:ProductionTask,targets:NonNullable<BaselineSource['narrationTargets']>,teaching:string|undefined,
 requirementsDigest:string|undefined,{purpose,task:brief,feedback}=teachingReviewContext(task),timingRisks?:ReturnType<typeof teachingReplayRisks>,
 creatorWorksheet?:ReturnType<typeof creatorReviewWorksheet>,revisitPlans?:BaselineSource['revisitPlans']){
 return digestValue({targets,teaching,requirementsDigest,purpose,brief,feedback,sourceCriteria:task.input.doneCriteria,
  ...(timingRisks?{timingRisks}:{}),...(creatorWorksheet?{creatorWorksheet}:{}),
  ...(creatorWorksheet?.replayEditing&&task.input.blueprintGeneration?.spokenReview==='three-layers-v5'?{spokenReview:'three-layers-v5',readbackCriterion:firstListeningReadbackCriterion,registeredDecisionCriterion:registeredListeningDecision}:{}),...(revisitPlans?{revisitPlans}:{})});
}

export function panelNarrationPublication(doc:ProjectDoc,task:ProductionTask,digest:unknown,requirementsDigest:string,
 pictureReviewPending:readonly string[]=[]){
 const baseline=doc.clipMentorAnalysis?.source_breakdown;
 if(!baseline||typeof digest!=='string')throw Error('human_blueprint_narration_receipt_missing');
 const source=teachingBaselineSource(doc,task,[]);
 const targets=source.narrationTargets??finalNarrationTargets(doc,baseline,task.input.panelDelivery?.firstGlanceWriting===true,
  task.input.panelDelivery?.blueprintQuality==='v1',usesBoundTeachingWindows(task.input.blueprintGeneration?.spokenReview));
 const timingRisks=source.selection?.timingRisks??(task.input.panelDelivery?.selectionPolicy==='v1'?teachingReplayRisks(doc):undefined);
 const visualReview=task.input.blueprintGeneration?.visualReview==='candidate-frames-v1';
 if(usesCreatorRubric(task.input)&&creatorRubricFindings(doc,undefined,visualReview).length)throw Error('human_blueprint_creator_teaching_not_passed');
 const worksheet=source.creatorWorksheet;
 const relationships=creatorNarrationRelationships(source.confirmedDecisions);
 if(worksheet&&relationships.size&&creatorRelationshipGaps(creatorBlueprintFacts(doc),relationships).length)
  throw Error('human_blueprint_creator_teaching_not_passed');
 const narrationSubject=narrationReviewSubject(task,targets,confirmedTeachingDigest(doc),requirementsDigest,undefined,timingRisks,worksheet,source.revisitPlans);
 const receipt=Object.entries(task.effects).find(([key,effect])=>
  key.startsWith('copy_review:')&&key.endsWith(':teaching-baseline:'+digest)&&effect.kind==='model'&&effect.status==='completed'
  &&row(effect.result)&&effect.result.digest===digest&&effect.result.runId===effect.operationId
  &&effect.result.narrationSubject===narrationSubject)?.[1].result;
 if(!row(receipt)||!row(receipt.review))throw Error('human_blueprint_narration_receipt_missing');
 if(visualReview
  &&(!row(receipt.visualBinding)||receipt.visualBinding.revision!==task.projectRevision))
  throw Error('human_blueprint_picture_receipt_missing');
 const frames=row(receipt.visualBinding)&&Array.isArray(receipt.visualBinding.frames)?receipt.visualBinding.frames:[];
 const creatorChecks=worksheet?readCreatorChecks(receipt.review.creator_checks,worksheet,boundarySourceOptions(source,frames),false,{forUnit:()=>true,project:doc}):undefined;
 if(worksheet?.questions.teaching_readback)
  verifyTeachingReadbackPictures(creatorChecks,frames,worksheet.threeLayers,source.units);
 const reviewedUnits=receipt.review.units;
 const confirmed=readConfirmedTeachingChecks(receipt.review.confirmed_teaching_checks,source);
 const whole=readWholeFilmDecision(receipt.review.whole_film,source);
 if(!Array.isArray(reviewedUnits)||reviewedUnits.length!==baseline.units.length
  ||baseline.units.some(unit=>reviewedUnits.filter((answer:unknown)=>row(answer)&&answer.unit_id===unit.unit_id&&answer.status==='ok').length!==1)
  ||wholeFilmIssue(whole)||confirmed?.some(check=>check.status!=='covered'))
  throw Error('human_blueprint_teaching_not_passed');
 const answers=checkedNarration(targets.length?receipt.review.narration_checks:receipt.review.narration_checks??[],targets,undefined,worksheet?.threeLayers?creatorChecks:undefined);
 if(answers.some(answer=>answer.status!=='ok'))throw Error('human_blueprint_narration_not_passed');
 if(creatorChecks){
  corroborateCreatorConclusion(creatorChecks,answers,visualReview||worksheet?.layerVersion?worksheet:undefined);
  const picture=visualReview?creatorPictureReview(source.units,creatorChecks,frames):undefined;
  if(picture?.unlocatedFixes.length||picture?.pending.some(unit=>!pictureReviewPending.includes(unit)))
   throw Error('human_blueprint_picture_receipt_missing');
  if(creatorReviewIssues(creatorChecks,visualReview).some(issue=>!visualReview
   ||!(worksheet?.threeLayers?waitingOnTeachingPicture(issue,picture?.pending??[],creatorChecks)
     :picture?.pending.some(unit=>issue.key===unit+':picture_support'))))
   throw Error('human_blueprint_creator_teaching_not_passed');
 }
 const publishedAnswers:PublishedNarrationDecision[]=answers.map(answer=>{
  const unit=reviewedUnits.find((entry:unknown)=>row(entry)&&entry.unit_id===answer.unit_id);
  const point=Array.isArray(unit?.point_checks)?unit.point_checks.find((entry:unknown)=>row(entry)&&entry.point_id===answer.point_id):undefined;
  const pointEvidence=baseline.points.find(point=>point.point_id===answer.point_id)?.teaching_basis?.evidence_ids;
  const evidence=doc.clipMentorAnalysis!.evidence.find(entry=>entry.evidence_id===point?.source_evidence_id&&pointEvidence?.includes(entry.evidence_id));
  if(point?.status!=='ok'||!evidence||!exactExcerpt(point.source_quote,evidence.text))throw Error('human_blueprint_narration_source_unverified');
  return {...answer,source_evidence_id:evidence.evidence_id,source_quote:point.source_quote};
 });
 const selection=baseline.units.map(unit=>({
  unitId:unit.unit_id,...(unit.teaching_selection?{decision:unit.teaching_selection}:{}),
  topics:unit.coverage.filter(({treatment})=>treatment!=='omit').map(({point_id,treatment})=>{
   const point=baseline.points.find(entry=>entry.point_id===point_id);
   return {pointId:point_id,treatment,question:point?.teaching_question,method:point?.teaching_basis?.method,connection:point?.teaching_basis?.connection,
    ...(worksheet?.threeLayers&&point?.teaching_basis?.category_comparison?{comparison:point.teaching_basis.category_comparison}:{})};
  }),
 }));
 return {independentNarrationAnswers:publishedAnswers,teachingSelectionDigest:digestValue(selection),
  ...(creatorChecks?{creatorTeachingReviewDigest:digestValue(creatorChecks),
   ...(row(receipt.executionGeneration)?{executionGeneration:receipt.executionGeneration}:{})}:{}),
  teachingNarrationDigest:digestValue(targets.map(target=>[target.unit_id,target.point_id,target.lines.map(line=>line.narration)]))};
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
export const rejectsTeachingDirection=(feedback:string|undefined)=>teachingDirectionGroups(feedback).length>0;

/** Grade the sealed first reading when it is available at copy review. */
const registeredListeningDecision = '有本组登记的教学决定时，按该决定核对口播，拍摄说明供画面项核对。其余组按 filming_choice 和 first_glance 核对。';
const firstListeningReadbackCriterion = teachingLayerQuestions.teaching_readback
  + '有口播的教学组，听者在封存的首次复述中用自己的话说出下一条改什么了吗？指出首次复述中的决定及支撑它的本组马来语原句。逐一核对听者归于口播的拍法。漏教选定的决定，或原句另教了超出本组教学问题的拍法，第二层判 fix，定位到原句并说明会让达人多做或少做什么。目标听出来仍不能抵销误教。用法示范要从首读复述中听出达人准备怎样示范、自己的观众能跟着试什么。只说选短镜、同框或位置清楚，仍缺用法，定位到原句判 fix。已听懂示范与用处，无需复述剪排步骤。其他组按各自的教学决定判。逐项用首次复述及现行原句核对：两种价值只听出一种，写明缺的那一项；画面可以证明给到了构图。只有原句能证明口播教了怎样选角度，单张结果图也不能证明发生过转动。听者自己的延伸不扣分。拆解片的画面安排只说明如何展示；原片有依据且本组确实选来教的手法可以讲。编辑不得从第一层画面或第三层事实边界补出决定。纯画面组单列画面可学的内容。';

export function baselineReviewInput(source:BaselineSource,gradeFirstListening=false){
 const {referenceBinding:_reference,evidenceBinding:_evidence,copyEvidence:_copyEvidence,narrationTargets,frozenTopics:_advice,...input}=source;
 const scope=source.confirmedDecisions?.length&&_advice&&'guidance' in _advice
  ?_advice.guidance?.map(({category,text,confirmedDecisionId})=>({category,text,confirmedDecisionId})):undefined;
 const worksheet=input.creatorWorksheet;
 const reviewerWorksheet=worksheet?.threeLayers?{...worksheet,
  questions:{...worksheet.questions,...(source.copyEvidence?{picture_support:comparisonInstruction}:{}),
   ...(gradeFirstListening?{
   picture_support:(source.copyEvidence?comparisonInstruction:worksheet.questions.picture_support)+'对照当句实配的入点与关键帧。已有绑定且画面明确不符，判 fix 并点名该句和帧；缺实配画面，或取样不足以确认所述过程，记待核。已听懂的决定如果只是配错画面，返修定位在画面。',
   teaching_readback:firstListeningReadbackCriterion}:{})},
  film:undefined,groups:worksheet.groups.map(group=>({
  unit_id:group.unit_id,layers:gradeFirstListening&&group.layers?{...group.layers,decision:group.next_decision}:group.layers,analogy:group.analogy&&{
    evidence_ids:group.analogy.evidence_ids,strength:group.analogy.strength,dimension:group.analogy.dimension,
    payoff:group.analogy.payoff,why:group.analogy.why,mistake:group.analogy.mistake,limit:group.analogy.limit,
  },
 }))}:worksheet;
 // Keep the original shot choice available to picture review. A registered spoken
 // decision already has an owner and must not compete with it in narrationTargets.
 const registeredIds=new Set(scope?.filter(item=>item.category==='teaching_decision').map(item=>item.confirmedDecisionId).filter(Boolean));
 const registeredUnits=new Set(input.units.filter(unit=>registeredIds.has(unit.teaching_selection?.creator_quality?.confirmed_decision_id)).map(unit=>unit.unit_id));
 const spokenTargets=gradeFirstListening && registeredUnits.size ? narrationTargets?.map(target=>{
  if(!registeredUnits.has(target.unit_id))return target;
  const {filming_choice:_pictureChoice,...spoken}=target;
  return spoken;
 }):narrationTargets;
 const material={...(spokenTargets?.length?{narrationTargets:spokenTargets}:{}),...input,...(worksheet?.threeLayers?{creatorWorksheet:reviewerWorksheet}:{}),...(scope?.length?{registeredTeachingScope:scope}:{})};
 return input.pointReview?{...material,units:input.units.map(unit=>{
  const selection=unit.teaching_selection;
  const {creator_quality:_worksheet,...teachingSelection}=selection??{};
  const confirmedDecisionId=_worksheet?.confirmed_decision_id;
  return {...unit,...(selection?{teaching_selection:teachingSelection}:{}),
   ...(input.confirmedDecisions?.some(decision=>decision.confirmedDecisionId===confirmedDecisionId)?{confirmedDecisionId}:{}),
   points:unit.points.map(pointForIndependentReview)};
 })}:material;
}

const reviewInstructions = (opening:string,feedbackInstructions:string,feedbackOutput:string) => `${opening}先从任务要求、按原片时间排列的动作与原话候选判断原作者在做什么，再看 units 的作者基线。逐组判：是否保留了该段承担的原片功能、观众想判断的具体问题、原作者让这个信息可见或可听的手法、拿掉本组后达人会少学的做法。动作顺序、泛泛形容或作者备注不够。开场与衔接可承担核心任务，按本片证据判断，不套固定顺序或组数。机器听写与画面只支持各自能确认的关系；不据此证明成交、配方功效或人群适用，也不要求把资料所有卖点写进片。未知不影响当前有依据的选题时，保留该边界。引用必须是本组可回读的 source evidence ID，不能把听写当人工听审。${feedbackInstructions}
按 sourceClosing 核对原片收尾与选题处置。
仅输出 JSON {${feedbackOutput}units:[{unit_id,status:"ok"|"fix"|"unresolved",source_role,takeaway,evidence_ids:[...],reason}]}。每组恰好一条，ok 必须引用证据。禁止改稿或调用工具。`;

const pointInstructions=' 每组再填 point_checks，每个 point_id 恰好一条 {point_id,status,learner_takeaway,connection,question_quote,source_evidence_id,source_quote}。question_quote 逐字引本点问题；source_quote 逐字引本点登记的原话或可见动作，缺可靠证据时标 unresolved。用本点原片证据核对作者的卖点、买家顾虑和拍法。按 purpose 作答。learner_takeaway 写达人拍同类内容时会改的具体决定，connection 写原作者的这个选择让观众多得到哪一项判断依据。只说能看到、能比较、能认出，没说明具体依据时同样判 fix。选题或答案只复述动作时，即使换了词或问题带「为什么」，也判 fix。只列功能、混淆原片促单与达人CTA、照搬别片形式同样判 fix。机器听写按来源核，只支持原作者说法，画面独立判断。若 visual_only，另填 visual_check、omission_loss 并引用可见动作，解释画面怎样承载及撤掉讲解会损失什么。';
const wholeFilmInstructions=' 在逐组判断前，从全片原话候选和画面证据独立找最有解释力的教学主线及一个合理备选。比较两条主线各自会让达人改哪个决定，说明为何选这条、放弃备选会少教什么，以及前后各组怎样服务主线。核对有无漏掉会改变买家判断的内容。不要把多段相似演示当多个购买理由，也不要因为强证据更容易截图就让辅助点变主线。另在同一 JSON 增加 whole_film:{status,main_point_id,focus,alternative,reason,evidence_id,source_quote,affected_unit_ids}。各项简洁具体。ok 时 main_point_id 是实际承载主线的主讲重点，evidence_id 属于该点，affected_unit_ids 为空。整片重点选错、排序影响理解或有重要遗漏，即使各组单独成立也标 fix，引用能说明问题的全片原证据，可来自未选中的段落。证据决定当前关键结论却无法核清，标 unresolved；仅当无可引用证据时 evidence_id 和 source_quote 均填 null。fix 或 unresolved 要列出受影响的现行组 ID，主线未成立时 main_point_id 可为 null。';
export function baselineInstructions(source:BaselineSource,legacyReceipt=false,requireNarrationCriterion=true,selection=false,gradeFirstListening=false){
 const firstGlanceReceipt=selection&&source.narrationTargets?.some(target=>target.first_glance!==undefined)
  ? ',first_glance_checks:{explanation,hook?,hook_line_id?}' : '';
 const pointOutput=selection?pointInstructions.replace('question_quote,source_evidence_id,source_quote','source_evidence_id')
  .replace('question_quote 逐字引本点问题；source_quote 逐字引本点登记的原话或可见动作','source_evidence_id 选择本点登记的原话或可见动作证据编号'):pointInstructions;
 const declaredScope=selection&&!source.confirmedGroups&&source.confirmedDecisions?.length;
 const wholeFilm=source.confirmedGroups
  ?' 编辑已确认 confirmedGroups，只核对现行组是否兑现。输出 whole_film:{status,main_point_id,focus,alternative,reason,evidence_id,source_quote,affected_unit_ids}。ok 时引用主讲点自己的原片证据，affected_unit_ids 为空。新增方向只记在 alternative，注明未采用。fix 或 unresolved 必须是已确认决定漏讲或事实边界违背，填 finding_kind:"confirmed_gap"，每个受影响组填 baseline_criteria:[{unit_id,point_id,field:"decision"或"claim_limit",evidence_id}]。每组选择本点已登记原片证据，总评 evidence_id 也须在其中。无法核清填 unresolved，没有可引证据时 evidence_id 和 source_quote 均填 null。当前事实问题不能记成新选题。'
  :declaredScope
   ?' 按 registeredTeachingScope 核对现行片是否兑现已确认决定及事实边界。material_suggestion 和 temporarily_unused 只作备选，不要求补讲。沿用 whole_film:{status,main_point_id,focus,alternative,reason,evidence_id,source_quote,affected_unit_ids}。范围外的方向记入 alternative，不因它退回。若仅需记录这一项建议，可写 fix 并填 finding_kind:"new_topic"。确有已确认决定漏讲或事实越界，填 finding_kind:"confirmed_gap"；每个受影响组提交 baseline_criteria:[{unit_id,point_id,decision_id,field:"decision"或"claim_limit",evidence_id}]，decision_id 从本组确认决定选择，evidence_id 选本点证据。无法核清填 unresolved；没有证据时填 evidence_id 和 source_quote 均填 null。ok 的 evidence_id 选现行主讲点的证据，affected_unit_ids 为空。'
   :wholeFilmInstructions;
 const wholeFilmOutput=selection?wholeFilm.replace(',source_quote,',',')
  .replace('evidence_id 和 source_quote 均填 null','evidence_id 填 null')
  +((source.confirmedGroups||declaredScope)?' 已确认范围内，总评 ok 且没有备选时，alternative 填 null。':''):wholeFilm;
 const feedbackInstructions=legacyReceipt
  ?'若有 feedback 原话，区分仅改措辞/版式与选题、功能或购买理由错误；后者标 baseline。首次收到要求改变选题的意见（rebuilding=false）时列出需重做的组；已经重选点（rebuilding=true）才核对各组是否兑现。原话中还有其他要求时一并保留，勿改写用户范围。'
  :source.feedback?'按 feedback 原话判断是否必须重做选题、功能或购买理由；须重做时将 feedback_requires_baseline 填 true，并列出有原片依据的退回项。仅改措辞或版式填 false。rebuilding=true 时核对已重选的教学能否兑现意见；保留其中其他要求。':'';
 const feedbackOutput=legacyReceipt?'feedback_scope:"none"|"copy"|"baseline",':source.feedback?'feedback_requires_baseline:true|false,':'';
 const opening=source.narrationTargets?.length
  ?'先独立阅读输入首部的 narrationTargets，判断实际口播能教达人改变哪个拍摄决定。再核对选题与原片依据。'
  :'只读核验教学选题，不审稿。'
   +(selection&&source.selection&&source.pointReview&&!source.narrationTargets&&!source.confirmedGroups&&!declaredScope
    ?comparisonSelectionReview+'在同一份 whole_film 回执集中列出会改变买家判断的遗漏，标出受影响组和最关键的原片证据。单个选点的证据纠正写入对应 point_checks。单纯可补充的角度按备选处理。'
    :'');

 return reviewInstructions(opening,feedbackInstructions,feedbackOutput)+(source.pointReview?wholeFilmOutput+(source.sourceClosing.factOnly?'':'收尾处置与 sourceClosing 不一致判 fix，证据决定结论且无法核清则判 unresolved。')+pointOutput:'')

 +(source.revisitPlans?.some(plan=>plan.cuts.length)?' 看 revisitPlans 中每个实际回跳。结合现行口播和画面核对观众回来找什么、为什么值得看。purpose 只交代作者意图。':'')
 +(source.frozenTopics?' 核对实际讲解对象、引用和原片能支持的结论。仅因换窗、增加原先未选的镜头或发现另一处可以讲，不得退回。新增方向留在 alternative；只有现行方案的证据错误或真正漏讲才返回 fix，并指明实际内容和依据。':'')
 +(source.sourceClosing.factOnly?' 任务声明已记录原片弱促单事实。缺少重复注记、回放或讲解无需退回。若实际选题把弱促单升格或补写确定推荐，按内容判 fix，引用出错内容和原片依据。'
 :source.frozenTopics?' whole_film.frozen_topic_checks 填 {closing_status:"pass"|"fail"}。按 sourceClosing 核对实际收尾、证据和处置。总评在 reason 中说明具体问题。'
 :source.sourceClosingRegistration?' whole_film 必须含 frozen_topic_checks:{main_scope:"pass",closing_status:"pass"|"fail"}。main_scope 由原有整片评审负责。closing_status 复核 sourceClosing 的档位、原片依据和实际处置。':'')
 +(source.selection?`${declaredScope?' 按确认范围核对买家为何想试、比较或跟着操作。':' 先从全片证据独立判断哪里支持想试、比较或跟着操作，再核对教学选点。'}盘点和选组文字是待核陈述。selection.gaps、角色和备选都是审阅提示，依据是实际选点、原片和稿件。仅有一层、缺备选或资料填写不全时，沿用现行判据。${declaredScope?'若漏了本轮教学确实依赖的判断':'若确实漏掉会改变买家判断的内容'}，或两组实质重复，引用原片并说明损失。合组核对真实先后，每句引用本句供给的一个或多个实际窗口。把推断的动机、观众反应或功效当事实时，基线写进 point_checks 的 fix，口播写进 narration_checks 的 fix 并引用该句。编辑实看时点是回看线索。仅在当前结论依赖无法核实的证据时判 unresolved。selection.timingRisks 是逐句估计。若缺处置，引用相关句并指出待实测的声画风险。估算、单纯短窗或处置字段缺失不决定通过状态。`:'')
 +(source.selectionQuestions?(selection&&!source.narrationTargets?.length
  ?' 按 selectionQuestions 核对买家关心的事、原片给出的依据和达人下一条能借用的决定。只有本组选题明确要比较同类时才核对同类参照。原作者的字幕或原话按所说内容归属，区分原作者陈述、它留下的好奇和画面能支持的结论。退回时在组的 reason 写明现行选题具体哪里错或漏、改哪一处以及原片依据；point_checks.connection 写原片实际让观众多判断什么。若可用拍法和事实边界均成立，另一种表达或讲法放建议，逐句措辞和实配画面留给成稿。'
  :' 按 selectionQuestions 检验选题。在既有 point_checks 中指出与品类做法不同的地方、产品特性和原片位置，再说一项达人自己能做且值得先改的决定。缺少品类参照时按现有证据写出限度，逐句马来语和播放时的画面留给成稿三问。'):'')
 +(source.firstGlanceWriting?.length
  ?source.narrationTargets?.length
   ?'first_glance 是整组的写作目标。对每条 narration_checks，只按当前点承担的部分检查它的口播，不要求一句或一点重复整组。另填 first_glance_checks:{explanation:"ok"|"fix"|"unresolved"}。目标有 hook_curiosity 时另填 hook，同样三档，单独检查具体好奇及其原片依据。hook 为 ok 时在 first_glance_checks 内选择本点的 hook_line_id。它可与讲解的 line_id 不同。当前点只承担钩子时，讲解核对这个开场安排怎样让人想继续看。逐个报部位或动作却漏掉效果时，指出这个点少了的结论。画面能交代的细节留给画面。已兑现的选择只按有证据的事实边界退回。'
   :'核对 firstGlanceWriting 是否按本组原片证据说明她怎么拍、达人当场明白什么。若教原片钩子，另核它引起的具体好奇。只按已有证据和教学问题裁决。'
  :'')
 +(source.strictQuality&&source.narrationTargets?.length?
  ` 合起来读同组实际稿件，包括辅助点的口播。${gradeFirstListening&&source.confirmedDecisions?.length?registeredListeningDecision:'先用 filming_choice 和 first_glance 核对这一组实际教到什么，'}再核辅助句有无抢走主线、复述画面或把同一意义说多遍。只在回执中引用实际稿件和本片证据。`:'')
 +(source.narrationTargets?.length?` 按同一个 purpose 审现行口播。${source.creatorWorksheet?'先核对同组标为结论的句子。实际成立时，两份检查引用同一句。':''}顶层另填 narration_checks，每个 narrationTargets 项恰好一条 {unit_id,point_id,status,reason,decision?,viewer_basis?,line_id?${selection?'':',quote?'}${firstGlanceReceipt}}。${firstGlanceReceipt?' 每个带 first_glance 的目标都必须返回嵌套的 first_glance_checks.explanation，fix 或 unresolved 也不能省略。只有该目标带 hook_curiosity 才填 hook；仅 hook=ok 时填该点真实的 hook_line_id。输出前核对 narration_checks 的每一条，不要把这些状态只写进 reason。':''}先只读马来语实际口播，答达人下条片能改变哪个具体拍摄决定，并${selection?'选择能让他领会该决定的现行句子编号':'逐字引用能让他领会该决定的某句'}。再对照原片依据、本点选题和已登记的选题取舍 selectionRationale（如有），看口播是否传递了为什么这样拍、买家因此多了什么判断依据。证据准确但只能复述画面、能看到或能比较，仍判 fix；基线里有取舍而口播没交代时，理由写明“基线有、口播没有”及丢失的内容。${source.creatorWorksheet?.threeLayers?'属于选镜决定的缺口，同时落在本组 teaching_readback 和点名的原句。':'该缺口只登记在 narration_checks。'}标题、字幕、画面说明、基线本身和作者自答不能补分。status=ok 必须给具体 decision、viewer_basis（观众多得到的判断依据）、真实 line_id${selection?'':' 和逐字 quote'}。引文要实际支撑决定和判断依据。缺口写 fix，无法判断写 unresolved，均不得依赖总评通过。`
  +(requireNarrationCriterion?` 每条 fix 或 unresolved 必须另填 baseline_criterion:{field:"method"|"connection"|"claim_limit"${selection?'':',quote:当前组当前点 teaching_basis 对应字段的完整原文'}}。reason 写明引用的判据和现行口播在哪一点不符。只按已经核定的判断和边界裁决。想加的细节或新标准仅作审阅建议，不能用来退回。必须拍到的内容不因此变成必须逐项念到的内容。引用 claim_limit 时，还须给出现行口播中受该边界影响的 line_id${selection?'':' 和逐字 quote'}。实质漏讲而没有可引句子时，说明缺失的内容。逐组基线退回须有对应的 point_checks 问题，口播问题留在 narration_checks。`:''):'');
}

export function teachingBaselineDigest(source:BaselineSource,legacyReceipt=false,requireNarrationCriterion=true) {
 return digestValue({source,instructions:baselineInstructions(source,legacyReceipt,requireNarrationCriterion)});
}

function teachingSelectionQualification(task:ProductionTask,source:BaselineSource,requirementsDigest:string|undefined,selection:string){
 return digestValue({selection,...(task.repairContext?.history?.teaching_main_arbitration?{
  mainArbitration:task.repairContext.history?.teaching_main_arbitration,
 }:{}),...(source.creatorWorksheet?{creatorWorksheet:source.creatorWorksheet}:{}),
  requirementsDigest,requirements:source.requirements,reference:source.referenceBinding,
  task:source.task,objective:source.objective,purpose:source.purpose,feedback:source.feedback,closing:source.sourceClosing});
}

function savedTeachingSelection(task:ProductionTask,source:BaselineSource,matches:(result:Row)=>boolean){
 const saved=Object.entries(task.effects).findLast(([key,effect])=>key.startsWith('blueprint:')&&effect.kind==='model'&&effect.status==='completed'
  &&row(effect.result)&&matches(effect.result)&&effect.result.runId===effect.operationId
  &&typeof effect.result.digest==='string'&&key.endsWith(':teaching-baseline:'+effect.result.digest))?.[1].result;
 if(row(saved)&&typeof saved.digest==='string'&&typeof saved.runId==='string'){
  const review=validateTeachingBaselineReview(saved.review,source);
  if(review.whole_film?.main_point_id&&row(saved.review)&&saved.review.whole_film_alternative!==undefined){
   try{review.whole_film_alternative=readScopedMainProposal(saved.review.whole_film_alternative,source,review.whole_film.main_point_id,false);}
   catch{/* A proposal that no longer binds remains only in its original receipt. */}
  }
  if(!wholeFilmIssue(review.whole_film)&&!confirmedTeachingIssue(review)&&!creatorReviewIssues(review.creator_checks).length
   &&review.units.every(unit=>unit.status==='ok'))return {digest:saved.digest,review,operationId:saved.runId};
 }
}

export function approvedTeachingSelection(task:ProductionTask,source:BaselineSource,requirementsDigest:string|undefined,selection:string){
 const qualification=teachingSelectionQualification(task,source,requirementsDigest,selection);
 return savedTeachingSelection(task,source,result=>result.qualification===qualification);
}

/** The writing stage can alter the current picture plan without rebinding the selection it actually used. */
export function blueprintTeachingSelection(task:ProductionTask,source:BaselineSource,revision:string){
 const artifact=task.completed?.blueprint?.artifact;
 if(artifact?.revision!==revision||typeof artifact.teaching_baseline_digest!=='string')return;
 const bound=artifact.teaching_main_point as {operationId:string}|undefined;
 return savedTeachingSelection(task,source,result=>result.digest===artifact.teaching_baseline_digest
  &&typeof result.qualification==='string'&&(!bound||result.runId===bound.operationId));
}

function withoutScreenProjection(source:BaselineSource):BaselineSource|undefined {
 const worksheet=source.creatorWorksheet;
 if(!worksheet||!worksheet.bookendScreenText&&!worksheet.copy?.some(group=>group.screenText))return;
 const {bookendScreenText:_,...rest}=worksheet;
 return {...source,creatorWorksheet:{...rest,copy:worksheet.copy?.map(({screenText:__,...group})=>group)}};
}

export async function checkTeachingBaseline(task:ProductionTask,stage:StageContext,source:BaselineSource,requirementsDigest?:string,qualifiedSelection?:string,
 visuals?:{revision:string;frames:Awaited<ReturnType<typeof blueprintReviewPictures>>;loadUnits?:(ids:readonly string[])=>ReturnType<typeof blueprintReviewPictures>;sampleEarlier?:(frames:number[])=>ReturnType<typeof blueprintSourceSample>},repairScope?:TeachingRepairScope,project?:ProjectDoc) {
 const copyOnlyRepair=task.stage==='blueprint'&&repairScope?.stage==='copy_review';
 const scope=copyOnlyRepair?undefined:repairScope;
 const modelSource=scope?reviewTargetSource(source,scope):source;
 const narrationSubject=source.narrationTargets?narrationReviewSubject(task,source.narrationTargets,source.evidenceBinding,requirementsDigest,source,source.selection?.timingRisks,source.creatorWorksheet,source.revisitPlans):undefined;
 const priorReviews=Object.entries(task.effects).filter(([id,effect])=>effect.kind==='model'&&id.includes(':teaching-baseline:'));
 const epoch=`${task.stage}:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:teaching-baseline:`;
 const retryEffect=task.stage==='copy_review'&&task.technicalRecoveryEpochs?.includes(task.repairs)
  ?failedFirstGlanceReceipt(task,task.repairs-1):undefined;
 const receiptRetry=retryEffect?.[0];
 const creatorRetry=task.repairContext?.activeRepair?.creator_receipt_retry;
 const skipCreator=creatorRetry&&creatorRetry.revision===task.projectRevision&&creatorRetry.epoch===task.repairs-1
  &&creatorRetry.effect?.startsWith(`${task.stage}:`)?creatorRetry.effect:undefined;
 const eligibleReviews=priorReviews.filter(([id,effect])=>id!==receiptRetry
  &&!(id===skipCreator&&effect.status==='failed'&&effect.error==='Error: creator_review_criteria_invalid'));
 const retainedWhole=scope?retainedWholeFilm(source,scope,project):undefined;
 const balance=balanceForRecheck(scope,retainedWhole);
 const scopeDigest=(base:string)=>scope?digestValue({base,reviewUnits:scope.reviewUnits,retainedOperation:scope.operationId,
  ...(scope.mainArbitration?{mainArbitration:task.repairContext?.history?.teaching_main_arbitration}:{}),...(scope.groupPlayback?{groupPlayback:scope.groupPlayback.mainPointId}:{}),
  ...(!scope.mainArbitration&&scope.review.whole_film?.status==='ok'&&!retainedWhole?{mainPresentationChanged:true}:{}),
  ...(balance?{balanceRecheck:balance}:{}),...(scope.balance?{currentFilmBalance:source.creatorWorksheet?.film?.balance}:{})}):base;
 const baselineDigest=scopeDigest(teachingBaselineDigest(source));
 const {approvedPictures,...beforePictureComparison}=source;
 const previousBaselineDigest=approvedPictures?scopeDigest(teachingBaselineDigest(beforePictureComparison)):undefined;
 const frameManifest=visuals?.frames.map(({base64:_,...frame},i)=>({...frame,index:i+1}));
 const currentVisualBinding=visuals?{revision:visuals.revision,frames:scope?scopedReviewFrames(scope.frames,frameManifest??[],scope):frameManifest,baselineDigest,
  ...(scope?{retainedOperation:scope.operationId,reviewedUnits:scope.reviewUnits}:{})}:undefined;
 const readArchivedVisual=([key,effect]:[string,ProductionTask['effects'][string]])=>{
  const saved=effect.status==='completed'?effect.result:effect.submission;
  if(!visuals||!row(saved)||!row(saved.visualBinding)||saved.visualBinding.revision!==visuals.revision
   ||(saved.visualBinding.baselineDigest!==baselineDigest&&saved.visualBinding.baselineDigest!==previousBaselineDigest)
   ||typeof saved.visualBinding.baselineDigest!=='string'||saved.narrationSubject!==narrationSubject
   ||!Array.isArray(saved.visualBinding.frames)||effect.status==='completed'&&saved.runId!==effect.operationId
   ||!key.endsWith(':teaching-baseline:'+digestValue({baselineDigest:saved.visualBinding.baselineDigest,narrationSubject,visualBinding:saved.visualBinding})))return;
  return saved.visualBinding as unknown as NonNullable<typeof currentVisualBinding>;
 };
 const archivedVisual=visuals&&eligibleReviews.flatMap(entry=>{
  const [key,effect]=entry;
  const binding=effect.status==='completed'||key.startsWith(epoch)?readArchivedVisual(entry):undefined;
  return binding?[binding]:[];
 });
 const visualBinding=archivedVisual?.find(binding=>binding.baselineDigest===baselineDigest)??archivedVisual?.[0]??currentVisualBinding;
 const reviewDigest=(baselineDigest:string)=>narrationSubject||visualBinding
  ?digestValue({baselineDigest,narrationSubject,...(visualBinding?{visualBinding}:{})}):baselineDigest;
 const currentDigest=reviewDigest(visualBinding?.baselineDigest??baselineDigest);
 const effectsFor=(digest:string)=>eligibleReviews.filter(([id])=>id.endsWith(':teaching-baseline:'+digest));
 const current={digest:currentDigest,requireCriterion:true,effects:effectsFor(currentDigest)};
 // Keep each previously submitted review on its original digest and response contract.
 const legacy=priorReviews.length&&!scope?[false,true].flatMap(feedbackScope=>{
  const digest=reviewDigest(teachingBaselineDigest(source,feedbackScope,false));
  return digest===currentDigest?[]:[{digest,requireCriterion:false,effects:effectsFor(digest)}];
 }):[];
 const previousDigest=!visuals&&previousBaselineDigest?reviewDigest(previousBaselineDigest):undefined;
 const versions=[current,...(previousDigest?[{digest:previousDigest,requireCriterion:true,effects:effectsFor(previousDigest)}]:[]),...legacy];
 if(retryEffect&&!(visuals?readArchivedVisual(retryEffect):versions.some(version=>
  retryEffect[0].endsWith(':teaching-baseline:'+version.digest))))
  throw Error('teaching_baseline_recovery_subject_changed');
 // A pre-change verdict is reusable only against the identical manuscript, frame manifest and requirements.
 const {copyEvidence,...legacyEvidenceSource}=source;
 // A new source option does not reopen an independent verdict by itself. A maintenance
 // continuation names the signed parent and the exact unresolved line, as in the saved submission.
 const requested=task.stage==='copy_review'?task.repairContext?.activeRepair?.evidence_recheck:undefined;
 const selected=requested===undefined?undefined:row(requested)&&typeof requested.previousReview==='string'
  &&Array.isArray(requested.recheckItems)&&requested.recheckItems.length===1&&row(requested.recheckItems[0])
  &&requested.recheckItems[0].question==='evidence_boundary'&&typeof requested.recheckItems[0].unit_id==='string'
  &&typeof requested.recheckItems[0].line_id==='string'?requested:undefined;
 if(requested!==undefined&&!selected)throw Error('teaching_evidence_recheck_scope_invalid');
 const matchesRequest=(submission:unknown)=>!!selected&&row(submission)&&Array.isArray(submission.recheckItems)&&submission.previousReview===selected.previousReview
  &&digestValue(submission.recheckItems)===digestValue(selected?.recheckItems);
 if(selected)for(const [,effect] of current.effects){
  const record=effect.status==='completed'?effect.result:effect.submission;
  if(matchesRequest(record))continue;
  // Completed legacy effects kept the parent but not the list of amended items.
  // Recover the scope from the original bound model reply, never from the merged verdict.
  if(effect.status==='completed'&&row(record)&&record.previousReview===selected.previousReview
   &&record.runId===effect.operationId&&record.digest===currentDigest&&record.recheckItems===undefined){
   const {runs}=await loadAgentRuntimeSidecar(task.projectId);
   const run=selectAuthorSelfCheckReceipt(runs,task,effect.operationId,currentDigest,task.createdAt,false)?.run;
   const raw=run&&authorSelfCheckReceiptText(run);
   const reply=raw?.verified?parseTeachingBaselineText(raw.text):undefined;
   if(row(reply)&&Array.isArray(reply.items)&&reply.items.every(row)){
    const items=reply.items.map(({unit_id,question,line_id})=>({unit_id,question,line_id}));
    if(matchesRequest({previousReview:record.previousReview,recheckItems:items}))continue;
   }
  }
  throw Error('teaching_evidence_recheck_scope_invalid');
 }
 const findPriorEvidenceReview=(previous:BaselineSource,previouslyHadEarlier:boolean)=>{
  if(!currentVisualBinding||!copyEvidence)return;
  const base=scopeDigest(teachingBaselineDigest(previous));
  if(base===baselineDigest)return;
  const binding={...currentVisualBinding,baselineDigest:base};
  const digest=digestValue({baselineDigest:base,narrationSubject,visualBinding:binding});
  const effect=effectsFor(digest).find(([,entry])=>entry.status==='completed')?.[1];
  const result=effect?.result;
  if(!effect||!row(result)||result.runId!==effect.operationId||result.digest!==digest
   ||result.narrationSubject!==narrationSubject||digestValue(result.visualBinding)!==digestValue(binding))return;
  const review=validateTeachingBaselineReview(result.review,previous,true,true,false,binding.frames,{forUnit:()=>true,project});
  const eligible=previouslyHadEarlier?copyEvidence.earlier:sameGroupPlayback(copyEvidence.earlier);
  const targets=evidenceRecheckTargets(review,eligible).filter(t=>!previouslyHadEarlier||
   (selected?.previousReview===result.runId&&matchesRequest({previousReview:result.runId,recheckItems:[t]})
    &&t.line_id&&copyEvidence.earlier[t.unit_id]?.[t.line_id]?.some(ref=>ref.source_unit)));
  if(row(result.review)&&Array.isArray(result.review.spokenReadingSources))
   review.spokenReadingSources=result.review.spokenReadingSources as SpokenReadingSource[];
  return {parent:result,review,targets,digest,operationId:effect.operationId,previouslyHadEarlier};
 };
 const old=copyEvidence&&!copyEvidence.claimReview&&priorReviews.length&&!current.effects.some(([,effect])=>effect.status==='completed')
  ?findPriorEvidenceReview({...source,copyEvidence:{...copyEvidence,earlier:sameGroupPlayback(copyEvidence.earlier)}},true)
   ??(!scope&&!selected?findPriorEvidenceReview(legacyEvidenceSource,false):undefined)
  :undefined;
 const targets=old?.targets??[];
 const amendment=old&&targets.length?old:undefined;
 if(selected&&!current.effects.length&&!amendment)throw Error('teaching_evidence_recheck_scope_invalid');
 if(old&&!targets.length&&!current.effects.length){
  return {digest:old.digest,review:old.review,operationId:old.operationId,reviewFrames:currentVisualBinding?.frames};
 }
 const {digest,requireCriterion,effects}=versions.find(version=>version.effects.some(([,effect])=>effect.status==='completed'))
  ??versions.find(version=>version.effects.length)??current;
 const qualification=task.stage==='blueprint'&&qualifiedSelection&&!narrationSubject
  ?teachingSelectionQualification(task,source,requirementsDigest,qualifiedSelection):undefined;
 if(qualification&&qualifiedSelection&&(!scope||scope.balance&&!scope.editable.length)&&(!effects.length||copyOnlyRepair)){
  const previous=approvedTeachingSelection(task,source,requirementsDigest,qualifiedSelection);
  if(previous&&previous.operationId!==scope?.operationId)return {...previous,reviewFrames:undefined};
 }
 if(copyOnlyRepair)throw Error('teaching_selection_review_contract_changed');
 const epochReviews=priorReviews.filter(([id])=>id.startsWith(epoch));
 if(!amendment&&(source.frozenTopics||visuals)&&!effects.length&&epochReviews.length){
  // A completed review bound to the exact preceding input can be replaced once
  // by the current coverage. An unfinished or unrelated submission keeps its original authority.
  const previous=task.stage==='copy_review'&&!scope&&epochReviews.length===1?withoutScreenProjection(source):undefined;
  const [savedKey,record]=epochReviews[0];
  const savedReview=record.result;
  const oldBase=previous&&scopeDigest(teachingBaselineDigest(previous));
  const oldSubject=previous?.narrationTargets?narrationReviewSubject(task,previous.narrationTargets,previous.evidenceBinding,
   requirementsDigest,previous,previous.selection?.timingRisks,previous.creatorWorksheet,previous.revisitPlans):undefined;
  const oldVisual=currentVisualBinding&&{...currentVisualBinding,baselineDigest:oldBase};
  const oldDigest=oldSubject||oldVisual?digestValue({baselineDigest:oldBase,narrationSubject:oldSubject,
   ...(oldVisual?{visualBinding:oldVisual}:{})}):oldBase;
  if(!previous||record.status!=='completed'||!row(savedReview)||savedReview.runId!==record.operationId
   ||savedReview.digest!==oldDigest||savedReview.narrationSubject!==oldSubject||!savedKey.endsWith(':'+oldDigest)
   ||digestValue(savedReview.visualBinding??null)!==digestValue(oldVisual??null))
   throw Error('teaching_selection_review_contract_changed');
 }
 const bind=(runId:string,review:BaselineReview,executionGeneration?:NonNullable<ProductionTask['executionGenerations']>[number])=>({digest,runId,review,...(executionGeneration?{executionGeneration}:{}),...(qualification?{qualification}:{}),...(amendment?{previousReview:amendment.parent.runId,recheckItems:targets}:{}),...(narrationSubject?{narrationSubject}:{})});
 const key = 'teaching-baseline:'+digest;
 const saved = effects.find(([,effect])=>effect.status==='completed')?.[1];
 const readVisualBinding=(value:unknown)=>{
  if(visualBinding&&(!row(value)||digestValue(value.visualBinding)!==digestValue(visualBinding)))
   throw Error('teaching_baseline_picture_binding_changed');
 };
 const read = (value:unknown,operationId:string) => {
  if (!row(value) || value.digest!==digest || value.runId!==operationId) throw Error('teaching_baseline_receipt_binding_mismatch');
  readVisualBinding(value);
  const review=validateBoundReview(value.review,false,{forUnit:()=>true,project});
  // Only the host writes these links after validating a model verdict.
  const sources=row(value.review)?value.review.spokenReadingSources:undefined;
  if(Array.isArray(sources))review.spokenReadingSources=sources.filter((item):item is SpokenReadingSource=>
   row(item)&&typeof item.unit_id==='string'&&typeof item.effectKey==='string'&&Number.isSafeInteger(item.ordinal));
  else if(source.creatorWorksheet?.threeLayers&&!scope){
   const reviewKey=priorReviews.find(([,effect])=>effect.operationId===operationId)?.[0];
   review.spokenReadingSources=recoverReadingSources(task,reviewKey,spokenReviewGroups(source.creatorWorksheet,true));
  }
  return review;
 };
 const validateBoundReview=(value:unknown,requireDeclaredScope=false,savedEvidence?: SavedBoundaryEvidence)=>{
  const retainedPoint=scope?.groupPlayback?.mainPointId??scope?.review.whole_film?.main_point_id;
  const alternative=scope&&!scope.mainArbitration&&retainedPoint&&row(value)&&value.whole_film_alternative!==undefined
   ?readScopedMainProposal(value.whole_film_alternative,source,retainedPoint,requireDeclaredScope):undefined;
  const review=validateTeachingBaselineReview(value,source,requireCriterion,!!visuals,requireDeclaredScope,visualBinding?.frames,savedEvidence,!!alternative);
  if(alternative)review.whole_film_alternative=alternative;
  if(source.creatorWorksheet?.questions.teaching_readback)
   verifyTeachingReadbackPictures(review.creator_checks,visualBinding?.frames,source.creatorWorksheet.threeLayers,source.units);
  return review;
 };
 const validateOriginal=(value:unknown,requireDeclaredScope=false)=>{
  if(amendment){
   const merged=mergeEvidenceRecheck(amendment.review,amendment.targets,value,
    new Map(source.creatorWorksheet?.copy?.map(g=>[g.unit_id,g.conclusion])),amendment.previouslyHadEarlier?copyEvidence?.earlier:undefined);
   return validateBoundReview(merged,false,
    {forUnit:unit=>!amendment.targets.some(target=>target.unit_id===unit&&target.question==='evidence_boundary'),project,
     amendment:{prior:amendment.review.creator_checks,targets:amendment.targets,crossGroup:amendment.previouslyHadEarlier}});
  }
  if(modelSource.creatorWorksheet?.replayEditing)assertEditorMarkKinds(value);
  return validateBoundReview(scope
  ?mergeTargetReview(value,source,modelSource,scope,visualBinding?.frames?.filter(frame=>scope.reviewUnits.includes(frame.unit)).length??0,requireDeclaredScope,project)
  :value,requireDeclaredScope&&!scope,scope?{forUnit:unit=>!scope.reviewUnits.includes(unit),project}:undefined);
 };
 const declaredSubmission=!!modelSource.confirmedDecisions?.length&&!modelSource.confirmedGroups;
 const readOriginal=async(operationId:string)=>{
  const {runs}=await loadAgentRuntimeSidecar(task.projectId);
  const run=selectAuthorSelfCheckReceipt(runs,task,operationId,digest,task.createdAt,false)?.run;
  if(!run)throw Error('teaching_baseline_recovery_run_unverified');
  const {text,verified}=authorSelfCheckReceiptText(run);
  if(!verified)throw Error('teaching_baseline_recovery_text_unverified');
  const submitted=Object.values(task.effects).find(effect=>effect.operationId===operationId)?.submission;
  return validateOriginal(parseTeachingBaselineText(text),row(submitted)&&submitted.declaredTeachingScope===true);
 };
 if(saved){
  try{return {digest,review:read(saved.result,saved.operationId),reviewFrames:visualBinding?.frames,operationId:saved.operationId};}
  catch(error){
   const receipt=saved.result;
   if(!(error instanceof Error)||error.message!=='teaching_whole_film_review_invalid'||!row(receipt)||!row(receipt.review)
    ||!row(receipt.review.whole_film)||receipt.review.whole_film.status!=='fix'
    ||receipt.review.whole_film.evidence_id!==null||receipt.review.whole_film.source_quote!==null)throw error;
   const checks=readConfirmedTeachingChecks(receipt.review.confirmed_teaching_checks,source);
   const omission=confirmedTeachingIssue({confirmed_teaching_checks:checks});
   if(!omission||omission!==receipt.review.whole_film.reason)throw error;
   // Older hosts promoted this unresolved verdict to a malformed fix. Recover the exact review, never infer it.
   const review=await readOriginal(saved.operationId);
   if(review.whole_film?.status!=='unresolved'||confirmedTeachingIssue(review)!==omission)throw error;
   return {digest,review,reviewFrames:visualBinding?.frames,operationId:saved.operationId};
  }
 }
 if (effects.length && !stage.hasEffect?.('model',key)) throw Error('teaching_baseline_prior_attempt_unresolved');
 let runId:string|undefined;
 const worksheet=modelSource.creatorWorksheet;
 const selectionQuestions=worksheet&&!worksheet.copy?reviewWorksheetQuestions(worksheet):undefined;
 const selectionWorksheetInstruction=selectionQuestions
  ?((!scope||scope.balance)&&!source.confirmedGroups?.length&&!source.confirmedDecisions?.length?filmPriorityInstruction:'')+` creatorWorksheet 是选题计划与范例判断。这里只审选题。creator_checks={groups:[{unit_id,checks:[{question,status,answer}],analogy:{status,answer,evidence_id?}}],suggestions?:string[]}。组题只填 ${selectionQuestions.group.join('、')}，每题一次。片级${scope?'沿用原判':`在 film 填 ${selectionQuestions.film.join('、')}，每题一次`}。按原片证据说明具体拍摄决定。片头只核计划与登记数字。成稿题没有输入，留给成稿阶段。类比通过选 worksheet 对应组的 analogy.evidence_ids。额外方向只作建议。`
  :undefined;
 const groupsToHear=!amendment&&modelSource.blindSpoken?spokenReviewGroups(worksheet,!scope):[];
 const heard=groupsToHear.length?await readSpokenGroups(task,stage,groupsToHear):undefined;
 const withReadingSources=(review:BaselineReview)=>{
  if(amendment&&row(amendment.parent.review))return {...review,spokenReadingSources:amendment.parent.review.spokenReadingSources as SpokenReadingSource[]|undefined};
  if(!worksheet?.threeLayers||!modelSource.blindSpoken)return review;
  if(worksheet.replayEditing&&heard)retainListenerCues(review.creator_checks,worksheet,heard);
  let previous=scope?.review.spokenReadingSources;
  if(scope&&!previous){
   const priorKey=priorReviews.find(([,effect])=>effect.operationId===scope.operationId)?.[0];
   const copy=source.creatorWorksheet?.copy?.flatMap(({unit_id})=>{
    const group=scope.groups.find(group=>group.id===unit_id);
    return group?[{unit_id,narrated:!!group.lines.length,lines:group.lines.flatMap(line=>typeof line.text==='string'?[{narration:line.text}]:[])}]:[];
   });
   previous=recoverReadingSources(task,priorKey,spokenReviewGroups({...source.creatorWorksheet,copy},true));
  }
  const retained=scope&&previous?previous.filter(source=>!scope.reviewUnits.includes(source.unit_id)):[];
  const fresh=heard?readingSources(groupsToHear,epoch.replace(/teaching-baseline:$/u,'blind-spoken:')+spokenReaderDigest(groupsToHear,task.input.blueprintGeneration?.spokenReview))
   .flatMap(item=>{
    const group=worksheet.copy?.find(group=>group.unit_id===item.unit_id);
    if(!group)return [];
    const cues=heard.find(reading=>reading.unit_id===item.unit_id)?.protectedSpans?.map(({line,...span})=>({
     lineId:group.lines[line-1].id,...span,
    }));
    return [{...item,...(cues?.length?{cues}:{})}];
   }):[];
  return {...review,spokenReadingSources:[...retained,...fresh]};
 };
 const teachingComparison=(heard||worksheet?.threeLayers)?spokenTeachingComparison((worksheet?.copy??[]).filter(group=>group.narrated||worksheet?.threeLayers).map(group=>({...group,
  decision:modelSource.units.find(unit=>unit.unit_id===group.unit_id)?.teaching_selection?.creator_quality?.confirmed_decision_id})),heard??[],modelSource.approvedPictures?.groups,worksheet?.threeLayers,modelSource.confirmedDecisions?.filter(decision=>decision.category==='teaching_decision')):undefined;
 const lineSources=amendment?boundarySourceOptions(source,visualBinding?.frames):boundarySourceOptions(modelSource,visuals?.frames);
 const spokenReadback=heard?.map(reading=>editorSpokenReadback(reading,
  lineSources?.find(group=>group.unit_id===reading.unit_id)?.lines,task.input.blueprintGeneration?.spokenReview));
 const gradeFirstListening=!!heard&&task.input.blueprintGeneration?.spokenReview==='three-layers-v5';
 const modelInput={...baselineReviewInput(modelSource,gradeFirstListening),...(modelSource.copyEvidence?{deliverySpeech:modelSource.copyEvidence.delivery}:{}),...(lineSources?{lineSources}:{}),...(spokenReadback?{spokenReadback}:{}),...(teachingComparison?{teachingComparison}:{}),
  ...(worksheet?.threeLayers?{approvedPictures:undefined}:{})};
 const changedLocations=scope?submittedTeachingEdits(task.completed.blueprint?.artifact,visuals?.revision,scope.reviewUnits):[];
 const reviewInput=scope?{...modelInput,retainedGroupIds:scope.groups.map(group=>group.id).filter(id=>!scope.reviewUnits.includes(id)),
  ...(scope.mainArbitration?{mainTeachingArbitration:task.repairContext?.history?.teaching_main_arbitration,
   instructionForMainTeaching:'按现行实际选题重新裁定整片主讲和主次，核对短承接和仅播画面。整片通用题只返回新判 balance，其他题沿用。'}:{}),
  ...(scope.groupPlayback?{groupPlayback:{mainPointId:scope.groupPlayback.mainPointId,
   instruction:'沿用已核定主讲。核对点名组的播放取舍及其承接。发现新问题时指出实际受影响的组。'}}:{}),
  ...(!scope.mainArbitration&&(scope.groupPlayback?.mainPointId??scope.review.whole_film?.main_point_id)
   ?{currentMainPoint:scope.groupPlayback?.mainPointId??scope.review.whole_film?.main_point_id}:{}),
  ...(scope.balance?{selectionBalance:{current:source.creatorWorksheet?.film?.balance,previousFinding:scope.balance.reason,
   mainPoint:scope.review.whole_film?.main_point_id,contextUnits:scope.balance.contextUnits,
   copyContext:source.creatorWorksheet?.copy,
   frozenGroups:source.units.map(unit=>({unit_id:unit.unit_id,points:unit.points.map(point=>({point_id:point.point_id,
    question:point.teaching_question,evidence_ids:point.teaching_basis?.evidence_ids}))}))}}:{}),
  ...(balance?{balanceRecheck:{...balance,copyContext:source.creatorWorksheet?.copy}}:{}),
  ...(changedLocations.length?{changedLocations}:{}),
  ...(wholeFilmIssue(scope.review.whole_film)&&!retainedWhole?{wholeFilmFinding:scope.review.whole_film}:{}),
  ...(retainedWhole?{retainedMainPoint:retainedWhole.main_point_id,
   ...(retainedWhole.status!=='ok'?{retainedWholeNote:'整片仍有送审范围外的问题，沿用整片原判。本轮只判所列组，已有的片级退回不计为改动牵连。'}:{})}
   :source.pointReview?{wholeFilmBindingRequired:true}:{})}:modelInput;
 const poster=!amendment&&modelSource.invitationPicture?await authorSelfCheckMessage('这是商家确认的新建联海报。只对照实际片尾口播引用的条件和任务授权。原海报的其他字样不属于口播审核。',modelSource.invitationPicture,stage.signal):undefined;
 const editingInstructions=task.input.blueprintGeneration?.spokenReview==='three-layers-v5'?groupReplayEditingInstruction:replayEditingInstruction;
 const evidenceGroups=lineSources?.filter(group=>!amendment||targets.some(t=>t.unit_id===group.unit_id));
 const earlierFrames=[...new Set(evidenceGroups?.flatMap(g=>g.lines.flatMap(line=>
  (!amendment||targets.some(t=>t.unit_id===g.unit_id&&t.question==='evidence_boundary'&&t.line_id===line.line_id))?
   line.earlier?.map(option=>option.frame)??[]:[]))??[])];
 const sample=earlierFrames.length&&visuals?.sampleEarlier?await visuals.sampleEarlier(earlierFrames):undefined;
 if(earlierFrames.length&&visuals?.sampleEarlier&&sample?.pictures.size!==earlierFrames.length)throw Error('先前已播画面的原片未能核实');
 const evidenceInstructions='只复核 items 列出的组与题目。保留已经核对的教学、口播、片头和片尾。'+comparisonInstruction+earlierInstruction
  +(source.copyEvidence?.claimReview?blueprintClaimInstruction:'')
  +' 输入 earlier 的编号按每行从 1 开始。本行 choices 和 earlier 分别编号。若回指和当前动作同时成立，证据项同时交 source_choices（本组逐行逐自然句的当前选项编号二维数组）和 earlier_citations。若当前画面不支撑动作，判 fix 或 unresolved。'
  +'同组其他行只用于还原整组依据编号，不重新评判已核的内容。引用前组时指出回指的原话和前组原片；本句若转述原作者，同时核对所附的原声登记，只能证明她这样说过。'
  +'只输出 {"items":[...]}，每项保留给定的 unit_id、question、line_id，填写 status、answer。picture_support 另交原编号 frame_index。已核的主讲行由宿主保留。不得改其他结论。';
 const focusedInput=amendment?{items:targets.map(t=>({...t,previous:amendment.review.creator_checks!.groups.find(g=>g.unit_id===t.unit_id)?.checks.find(c=>c.question===t.question)?.answer})),
  copy:evidenceGroups?.map(g=>({...g,conclusion:source.creatorWorksheet?.copy?.find(c=>c.unit_id===g.unit_id)?.conclusion})),
  registeredEvidence:source.evidence.filter(item=>evidenceGroups?.some(group=>group.lines.some(line=>line.choices.some(choice=>'evidence_id' in choice&&choice.evidence_id===item.id)))),
  deliverySpeech:copyEvidence?.delivery,endingRequests:source.endingRequest,brief:source.task,objective:source.objective,feedback:source.feedback,requirements:source.requirements}:undefined;
 // A newly reviewable citation can belong to a group frozen by the previous scoped verdict.
 // Restore the submitted pixels and their original numbering before dispatch.
 let pictures=visuals?.frames.map((frame,i)=>({frame,index:i+1}))??[];
 if(amendment&&visualBinding?.frames){
  const ids=[...new Set(targets.map(t=>t.unit_id))];
  const expected=visualBinding.frames.filter(frame=>ids.includes(frame.unit));
  const supplied=scope&&ids.some(id=>!scope.reviewUnits.includes(id))
   ?await visuals?.loadUnits?.(ids):visuals?.frames.filter(frame=>ids.includes(frame.unit));
  if(!supplied||supplied.length!==expected.length)throw Error('teaching_baseline_picture_binding_changed');
  pictures=expected.map(({index,...manifest})=>{
   const match=supplied.find(({base64:_,...frame})=>digestValue(frame)===digestValue(manifest));
   if(!match)throw Error('teaching_baseline_picture_binding_changed');
   return {frame:match,index};
  });
 }
 const requestedNarration=amendment?source.narrationTargets?.filter(group=>targets.some(t=>t.unit_id===group.unit_id)):modelSource.narrationTargets;
 const pictureMessage:UserContent|undefined=visuals||poster?[
  {type:'text',text:(!amendment&&worksheet?.replayEditing?editingInstructions:'')+'先看本版实际画面和马来语口播。'+JSON.stringify(requestedNarration?.map(({unit_id,lines})=>({
   unit_id,lines:lines.map(({line_id,narration})=>({line_id,narration})),
  })))+'。每张图片紧跟本图的编号、所属组和原片位置。引用时对照该图的可见对象。'},
  ...pictures.flatMap(({frame,index})=>[
   {type:'text' as const,text:JSON.stringify({frame_index:index,unit_id:frame.unit,line_ids:frame.lineIds,row:frame.row,
    source_seconds:frame.seconds,window:frame.window,short_label:frame.shortLabel,...(frame.entryLineIds?{entry_line_ids:frame.entryLineIds}:{}),
    ...(frame.contextOnly?{context_only:'同组短标冲突。原帧只帮助读口播，画面判据待核。'}:{})})},
   {type:'image' as const,image:new Uint8Array(Buffer.from(frame.base64,'base64')),mediaType:'image/jpeg'},
  ]),
  ...Array.from(sample?.pictures??[]).flatMap(([frame,image])=>[
   {type:'text' as const,text:'先前已播的原片帧 '+frame+'，只能支持回指。'},
   {type:'image' as const,image:new Uint8Array(image.bytes),mediaType:'image/jpeg'},
  ]),
  ...(poster&&Array.isArray(poster.content)?poster.content:[]),
  {type:'text',text:JSON.stringify(focusedInput??reviewInput)},
 ]:undefined;
 const result = await stage.effect('model',key,async operationId => {
  if(!requireCriterion)throw Error('teaching_baseline_prior_attempt_unresolved');
  if(visualBinding&&digestValue(currentVisualBinding)!==digestValue(visualBinding))
   throw Error('teaching_baseline_picture_binding_changed');
  runId=operationId;
  const author=task.input.author,backend=task.input.authorBackend??'api';
  const run=createRun({id:operationId,userInputDigest:digest,projectId:task.projectId,sessionGeneration:await currentAgentSessionGeneration(task.projectId),
   backend,provider:author.provider,model:author.model,askOnly:true,context:{productionTaskId:task.taskId,stage:'teaching_baseline_check'}});
  await flushRunPersistence(run);
  let attempts=0;
  await executeRun(run,{backend,provider:author.provider,model:author.model,origin:author.origin,openAiApiMode:author.apiMode,
   cacheMode:'short',maxOutputTokens:source.creatorWorksheet?6500:4096,autonomousAcceptance:false,maxAcceptanceIterations:1,tools:[],
   ...(backend==='codex'?{localProductionCodex:true as const}:{}),instructions:amendment?evidenceInstructions:baselineInstructions(modelSource,false,true,true,gradeFirstListening)
    +(worksheet?.threeLayers?' 按 creatorWorksheet.questions 的顺序判。creator_checks={film:[{question,status,answer}],groups:[{unit_id,'+(worksheet.replayEditing?'spoken_edits:[{line,sentence,part?,words?,kind,reason}],':'')+'checks:[{question,status,answer,line_id?,frame_index?,picture_repair?}],analogy:{status,answer,evidence_id?},conclusion_line_id?}],suggestions?:string[]}。每组 checks 只交 picture_support、teaching_readback、evidence_boundary 三项。有口播时选本组实际 line_id 并在 answer 指明原片位置。纯画面组不填 line_id，用本组已播的原片解释它让观众看清什么，picture_support 选其实际 frame_index。'+(modelSource.copyEvidence?comparisonInstruction:'第一项选择本句实际配对的 frame_index，结合画面可见对象说明与常见拍法的差别和产品特性；若本句的原片画面清楚且唯一缺口是同类对照，第一项写 status=unresolved、pending_for="category_comparison" 并选实际帧；第二层仍按实际口播和配对画面判。')+'有口播的组，第二层按实际口播独立判断。纯画面组用本组实际附图说明观众能看清什么。画面本身不可核时不填此标记，分清选错画面和画面待核。画面判 fix 时，若必须新增、删除、重排镜头，或重新决定这一组是否需要口播，填 picture_repair="group_playback"，说明现有哪部分成立、缺哪一段。只移动现有镜头起止就能解决时省略此字段。 point_checks 判原片和教学选点。若某条 fix 只是同组这条重排退回，且画面项点名的口播行属于该教学点，可在该 point_check 加 repair_owner="group_playback"。独立的教学或原片证据问题省略该字段，照常写明依据。'
    +(gradeFirstListening?'第二项先按问卷核对封存复述和本组原句。':'第二项用自己的话复述一个值得先改、在自己片场能做的决定，对照实际入点。')+'只写“能理解”无效，若听者没学到决定就判 fix。第三项逐句核对事实依据，指出缺依据的原句。'+(gradeFirstListening?'无图或单帧不足以证明过程时，画面项待核，原句涉及的事实按现有证据判断。有口播的组，第二项只凭封存复述和原句判教学是否到达，不用图片补分或扣分。纯画面组不需要口播复述。':'无图或单帧无法判断过程时，第一和第二项不能判过。第二项若仅因缺图待核，填 pending_for="picture"；马来语本身含糊时单独判读，不填此标记。')+'每项 status 为 ok/fix/unresolved。片级回答 opening、balance、stage_visual；片尾另按口播授权判断。类比核实仍按本组 analogy.evidence_ids 选择，弱范例只供参考；全过的口播组选已讲清该决定的 conclusion_line_id。确认材料只比较具体度，新方向只作建议。':selectionWorksheetInstruction??(source.creatorWorksheet?' creatorWorksheet 是作者计划和匿名范例判断，二者均非证据。独立以达人视角答同一份问题。顶层 creator_checks={film:[{question,status,answer}],groups:[{unit_id,checks:[{question,status,answer}],analogy:{status,answer,evidence_id?},conclusion_line_id?}],suggestions?:string[]}。film 答 opening、balance，逐组答 decision、first_glance、omission_loss、next_decision、narration_why、still_focus。若 questions 有 stage_visual 则增入 film；有 evidence_boundary、copy_form、picture_support 则增入逐组。退回只可挂本表列出的条目，按现行稿或画面举例。弱锚点只供参考，差异本身不可作为退回理由。仅有参考区间提示时也不得退回。画面题按 picture_evidence 的阶段条与定格短标判读，术语和证据边界以现行马来语及原片为准。每题恰好一次，status 为 ok/fix/unresolved，answer 写当前材料中实际能学到什么或该题具体落空处，简短，不复述作者表。先看实际马来语及画面，报动作或缺可用取舍判 fix。本表本组所有必判项通过的口播组须选 creatorWorksheet.copy 的 conclusion 所对应的主讲句；只有该句真的解释拍法与作用才给通过。弱锚点或写稿对照的类比状态不影响结论句的选择。纯画面组在 copy_form 答不适用并说明原因，还是要检查该组的真实画面。类比通过须选本组 worksheet.analogy.evidence_ids 里的编号，用本片证据独立核对迁移与差异。分析预审还没有 copy，按本片证据检验选题与类比应用、按已登记成绩核对片头计划，实际分行和口播留到成稿阶段。现行路线之外的新方向只放 suggestions，最多三条。已有确认范围另填原有字段。':''))
    +(!worksheet?.threeLayers&&source.creatorWorksheet?.copy?.some(group=>group.required_relationship)
     ?' 对 copy 中有 required_relationship 的组，先读 conclusion 对应的马来语原句。可用同组相邻的马来语口播确定这句承接的镜头或指代。判断原句是否交代登记的关系。只提到了两样东西、只报动作，或者关系只见于回译、字幕、标题、画面说明或作者的答案，均将 creator_checks 的 narration_why 判 fix，并指出缺失的联系。无法核对判 unresolved。现有教学基线判据也有同一缺口时，在对应 narration_checks 引用那个判据；关系要求可以比教学基线更具体，不得为它编造基线引文。已有组、教学点和原片证据仍支持该决定时，保留已确认选题。允许不同句式。实际原片与证据边界照原规则核对。':'')
    +(modelSource.approvedPictures&&!heard?' approvedPictures 是同一原片的人工确认稿，按 confirmedDecisionId 对照。先用本版马来语口播和附图复述达人下条会怎么拍，再核对旧稿每组的读图用途；说清本版保住或丢掉的是哪个可用选择。只保住主题名称或关系关键词时，若买家少了原来能据此做的判断，在 next_decision 或 narration_why 定位到现行句子；画面和时机的问题写 picture_support，只引本版真实附图。没有该组附图，画面判 unresolved。允许有证据的不同措辞、镜头和节奏；建议项本身不作为退回理由。':'')
    +(modelSource.copyEvidence?earlierInstruction:'')+(modelSource.copyEvidence?.claimReview?blueprintClaimInstruction:'')
    +(lineSources?' 第三问 evidence_boundary 判 ok 时，按 lineSources 中本组的行顺序交 source_choices 二维数组，每行一个数组。逐行读 sentences，数组内每个句子对应一个整数，从 1 开始选本行 choices 中能支持该句的一项。多句可选同一项。整组证据通过时不用再写第三项的 line_id。有一处缺依据就判 fix，line_id 点名该行并说明哪句话无据；看不清可判 unresolved。这两种情况无需重复选依据。拍摄建议可引对应原片作示例，无须声称建议的动作已发生。纯画面组没有口播行。':'')
    +(!worksheet?.threeLayers&&modelSource.creatorWorksheet?.questions.teaching_readback&&!heard?' 逐组另答 teaching_readback，和关系句、事实边界分开判。先只读本版马来语和实际附图，在 answer 复述她怎么拍、哪张图中哪个可见动作或对象让观众看懂什么、达人下条具体改哪一个镜头决定。再用 approvedPictures 中本组确认稿的画面、原句和事实边界核对具体程度。分别指出现行马来语哪一句教了这个取舍、哪张附图支撑它。能从画面猜出来的拍法不能补足口播中缺掉的教学判断；遮住备注后，若口播只指挥达人做动作，读不出原作者按什么条件选镜，在 teaching_readback 指出少教的选择；若选择已讲清，仅叙述人称不合适，留在 copy_form。把斜侧构图讲成转脸过程时，核对所引连续画面。仅靠看图就能读懂的辅助细节仍可由画面交代。只提主题、泛称动作或只有关系词，漏掉具体拍法时判 fix 并指出本组实际句子或窗口及少教的判断。没有实际图可支持复述时判 unresolved。允许达到同等教学用途的不同措辞和同源画面。此项是独立读者判断，供用户抽查。':'')
    +(worksheet?.questions.evidence_boundary&&worksheet.copy
     ?' 逐组对照 screenText 的新增字幕和短标、播放计划的 short_label、现行口播、任务授权和原片证据。上屏文字扩写未经支持的功效、数量、收入或保证时，在现有 evidence_boundary 判 fix，有所属口播时定位 line_id，在 answer 引用新增文字。口播逐句核验照旧。':'')
    +(!scope&&worksheet?.bookendScreenText?.length
     ?' 在现有片级 stage_visual 对照 bookendScreenText 的新增字幕、短标和标题，扩写未经授权或无据的承诺时判 fix，在 answer 指出哪一段并引用原字。海报原图自带的字不属于本项。':'')
    +(heard&&!scope&&worksheet?.endings?.length?' film 另答 ending_speech。'+spokenEndingInstruction:'')
    +(heard?' whole_film.alternative 有备选时只填一条简短字符串，没有备选按现有约定填 null。片尾口播的授权问题在 ending_speech 核对，不改变整片教学选题。各组另答 teaching_readback。'+spokenComparisonInstruction+(task.input.blueprintGeneration?.spokenReview==='three-layers-v3'?editorialComparisonInstruction:worksheet?.replayEditing&&!pictureMessage?editingInstructions:'')+(worksheet?.threeLayers?' 只有复审明确纠正了封存复述中的某个理解，才在 teaching_readback 写 corrects_readback=true，选出依据的本组 line_id，并在 answer 用白话说明哪里理解不同和原句实际怎么说。只发现稿子比确认稿少教了一步，而首次读者也没听出这一步，属于意见一致。补充画面、措辞不同、退回稿件都不能单独算作纠正读者。 有 required_relationship 的组，关系需在本组马来语正文讲清；听到关系还须另判能否复述具体决定。':'')+' spokenReadback 是未见附图、原稿和作者问卷时封存的口播复述。以它为起点核对现行马来语和实际画面；有同源确认稿时对照具体拍摄选择。若听者只能照着用产品、没听懂达人怎样向观众示范，或只复述了拍摄命令、没讲出本组的用途，把缺口落到 teaching_readback 和本组原句。若复述有误可引本版口播原句说明；不得用后见的画面或确认稿代填听到的内容。先有可信拍摄选择，再独立判画面是否支持，尤其区分结果构图与实际运动。':'')
    +(source.confirmedDecisions?' confirmedDecisions 是本次编辑确认的教学决定。顶层 confirmed_teaching_checks 每项返回 {id:confirmedDecisionId,status:covered/missing,reason,unit_id?,point_id?,evidence_id?}。covered 要选择实际讲到该决定的现行点和本点的原片证据。只出现相关画面、属于同一商品，或者藏在备注中时标 missing。missing 说明切实漏掉的教学决定，不要求特定用词或旧窗口。':'')
    +' 引用协议 selection-v1：输出 reference_protocol:"selection-v1"。选已有 point_id、source_evidence_id、evidence_id、line_id 和 baseline_criterion.field。选题、逐点和口播判据不要输出 question_quote、source_quote、quote 或 baseline_criterion.quote。没有可引落点的实质遗漏仍可只说明缺失和相应判据。'
    +(visuals&&!worksheet?.threeLayers?' 先看对应附图与本版马来语，自己说明这组教哪一个拍摄决定、下条会改什么，再用作者说明核对证据。picture_support 的 ok 或 fix 都要同时填 JSON 字段 frame_index，选一张本组直接支持或反证的附图编号，使用整数。该条的结构为 {question:"picture_support",status:"ok"|"fix",answer:具体可见对象,frame_index:整数}。frame_index 与 answer 同级。注意入点是否已出现口播所讲的对象，示范镜头不能充当结果画面。缺图、静帧不足以确认切点时判 unresolved，依据只到实际能看到的画面。句数和措辞属于随稿表达意见，只在 copy_form 说明，不据此更改教学和画面判决。':'')
    +(scope?.mainArbitration?' 核对新安排能否支撑整片主讲。必须提交本版 whole_film，并在 creator_checks.film 只返回一条 balance，其他片级原判由宿主继承。只评输入 units，保留 retainedGroupIds。whole_film.affected_unit_ids 引用本轮 units 中受影响的实际组。未送审的相邻组只在顶层 affected_unit_ids 标明。':scope?.balance?' 本轮复审片级主次。以 selectionBalance.current 和冻结组的实际教学点与原片证据核对原退回是否解决。提交 creator_checks:{groups:[],film:[{question:"balance",status,answer}]}，如另有待审组才在 groups 填本组。片级仅答 balance。有 wholeFilmBindingRequired 时另交本次 whole_film（沿用主讲点，填写 focus、alternative、reason、evidence_id、affected_unit_ids），两处状态一致；已有 retainedMainPoint 时省略 whole_film。冻结的片尾判断由宿主沿用。整片组号只是上下文，退回可引用 contextUnits。仅对输入 units 内另行点名的组提交组判，若 units 为空，请输出 units:[] 和 creator_checks.groups:[]。':scope?' 本轮只裁决输入 units 中的组，禁止重复评判 retainedGroupIds。creator_checks 填 groups 和可选 suggestions。片级问卷沿用原判，只有输入带 balanceRecheck 时另填 film 数组，仅重判 balance 一题。结合当前全片口播与本组画面独立判断原问题是否解决。有 retainedMainPoint 且无新问题时省略 whole_film；有 wholeFilmBindingRequired 时必须复核 currentMainPoint 并提交本版 whole_film。发现有原片依据的其他主讲方向时，可按 whole_film 的结构另填 whole_film_alternative，由整片复核处理。whole_film.affected_unit_ids 只能列本轮 units 中的组。若修改会影响尚未复审的相邻组，只在顶层 affected_unit_ids 提出这些组号，等该组送审后再给结论。':' 只在某个局部修正会影响相邻组时，另填 affected_unit_ids 并使用受影响的实际组号。'),
   messages:[{role:'user',content:pictureMessage??JSON.stringify(focusedInput??reviewInput)}],
   host:{signal:stage.signal,maxTurns:1,deadlineAt:productionWorkDeadline(task),
    async beforeRequest(){if(attempts++!==0)throw Error('teaching_baseline_single_request');},
    async execute(){throw Error('teaching_baseline_read_only');}}});
  if(run.status!=='completed')throw Error(run.error??'teaching_baseline_check_failed');
  const value=parseTeachingBaselineText(authorSelfCheckText(run.events));
  return {...bind(operationId,withReadingSources(validateOriginal(value,declaredSubmission)),
   source.creatorWorksheet?task.executionGenerations?.at(-1):undefined),...(visualBinding?{visualBinding}:{})};
 },async operationId => {
  runId=operationId;
  return {...bind(operationId,withReadingSources(await readOriginal(operationId))),...(visualBinding?{visualBinding}:{})};
 },visualBinding||declaredSubmission?{...(visualBinding?{visualBinding,narrationSubject}:{}),
  ...(amendment?{previousReview:amendment.parent.runId,recheckItems:targets}:{}),
  ...(declaredSubmission?{declaredTeachingScope:true}:{})}:undefined);
 const id=runId??Object.entries(task.effects).find(([id])=>id.endsWith(':'+key))?.[1].operationId;
 if(!id)throw Error('teaching_baseline_receipt_binding_mismatch');
 return {digest,review:read(result,id),reviewFrames:visualBinding?.frames,operationId:id};
}
