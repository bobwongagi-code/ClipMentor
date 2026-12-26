import {
 blueprintFindingKeys,blueprintFindings,pictureRepairCoverage,pictureRepairFindings,repeatedPictureRepair,
} from './production-decisions';
import {previewAlignmentFindingKeys,previewAlignmentRepairPause,previewReviewRepairBlock} from './preview-review';
import {sharedPreviewReviewPause} from './production-shared-review';
import {remainingProductionEffect} from './production-budget';
import type {ProductionStage,ProductionTask,StageResult} from './production-types';
import {productionRepairRecord,readProductionRepairContext,updateProductionRepair,withoutNarrationRepair,
 type ProductionRepairContext} from './production-repair-state';

function lastAttemptedPictureIssue(context:ProductionRepairContext|undefined){
 const history=context?.history;
 return history&&Object.hasOwn(history,'last_picture_repair_issue')
  ?history.last_picture_repair_issue:context?.diagnostics?.blueprint_structure_issue;
}

/** A new repair replaces its stage diagnostics and carries forward only live obligations and attempt history. */
export function productionRepairContext(previous:ProductionRepairContext|undefined,artifact:Record<string,unknown>){
 const current=readProductionRepairContext(artifact);
 const active=current.activeRepair, prior=previous?.activeRepair;
 const history=current.history, priorHistory=previous?.history;
 const pending=active?.repair??prior?.pending_review_repair??prior?.repair;
 const issue=current.diagnostics?.blueprint_structure_issue;
 const last=lastAttemptedPictureIssue(previous);
 const coverage=[...new Set([
  ...(priorHistory?.picture_repair_coverage??[]),...pictureRepairCoverage(last),...pictureRepairCoverage(issue),
 ])];
 const pictureIssue=pictureRepairFindings(issue).length?issue:last;
 const previewFindings=previewAlignmentFindingKeys(current.diagnostics?.receipt);
 const priorPreviewFindings=previewFindings.length?previewFindings:priorHistory?.preview_alignment_findings;
 const creatorSeen=history?.creator_quality_seen??priorHistory?.creator_quality_seen;
 const arbitration=history?.teaching_main_arbitration??priorHistory?.teaching_main_arbitration;
 const playback=history?.teaching_playback_replan??priorHistory?.teaching_playback_replan;
 const rebuild=active?.teaching_rebuild??prior?.teaching_rebuild;
 const scope=active?.teaching_repair_scope??prior?.teaching_repair_scope;
 const narrationDigest=active?.narration_repair_digest??prior?.narration_repair_digest;
 const finalFeedback=active?.final_feedback??prior?.final_feedback;
 const nextHistory={
  ...(creatorSeen?{creator_quality_seen:creatorSeen}:{}),
  ...(priorPreviewFindings?{preview_alignment_findings:priorPreviewFindings}:{}),
  ...(coverage.length?{picture_repair_coverage:coverage}:{}),
  ...(pictureIssue?{last_picture_repair_issue:pictureIssue}:{}),
  ...(arbitration?{teaching_main_arbitration:arbitration}:{}),
  ...(playback?{teaching_playback_replan:playback}:{}),
 };
 const nextActive={
  ...(prior?.audio_picture_repair?{audio_picture_repair:prior.audio_picture_repair}:{}),
  ...(pending?{pending_review_repair:pending}:{}),
  ...(rebuild?{teaching_rebuild:rebuild}:{}),
  ...(scope?{teaching_repair_scope:scope}:{}),
  ...(narrationDigest?{
   narration_repair_digest:narrationDigest,
   narration_repair_findings:active?.narration_repair_findings??prior?.narration_repair_findings,
   narration_repair_scope:active?.narration_repair_scope??prior?.narration_repair_scope,
  }:{}),
  ...(finalFeedback?{final_feedback:finalFeedback}:{}),
 };
 return updateProductionRepair(current,{
  ...(Object.keys(nextActive).length?{activeRepair:nextActive}:{}),
  ...(Object.keys(nextHistory).length?{history:nextHistory}:{}),
  ...(creatorSeen?{diagnostics:{
   creator_quality_findings:current.diagnostics?.creator_quality_findings??previous?.diagnostics?.creator_quality_findings,
  }}:{}),
 });
}

function rejectedRepairContext(previous:ProductionRepairContext|undefined,artifact:Record<string,unknown>){
 // A rejected proposal can explain the stop. Its reserved repair choices did not run.
 const {teaching_repair_scope:_scope,teaching_main_arbitration:_main,teaching_playback_replan:_playback,
  creator_quality_seen:_seen,narration_repair_digest:_digest,narration_repair_scope:_narrationScope,...diagnostics}=artifact;
 return readProductionRepairContext({
  ...(previous&&productionRepairRecord(previous)),
  ...diagnostics,
  ...(pictureRepairFindings(artifact.blueprint_structure_issue).length
   ?{last_picture_repair_issue:lastAttemptedPictureIssue(previous)??null}:{}),
 });
}

export const PRODUCTION_STAGES=['analysis','blueprint','copy_review','audio','edit','export','self_check'] as const satisfies readonly ProductionStage[];

export function withoutProductionStages(task:ProductionTask,stage:ProductionStage){
 const next={...task,completed:{...task.completed}};
 for(const invalidated of PRODUCTION_STAGES.slice(PRODUCTION_STAGES.indexOf(stage)))delete next.completed[invalidated];
 if(PRODUCTION_STAGES.indexOf(stage)<=PRODUCTION_STAGES.indexOf('edit')){
  delete next.editPublication;
  delete next.directorPlanSummary;
 }
 if(stage==='analysis')delete next.teachingAnalysisPublication;
 if(stage==='analysis'||stage==='blueprint'){
  delete next.blueprintRepairPublication;
  delete next.groupPlaybackPublication;
 }
 return next;
}

export function manualBlueprintRepairCount(task:ProductionTask){
 if(task.manualBlueprintRepairs!==undefined)return task.manualBlueprintRepairs;
 // Older checkpoints can prove their most recently dispatched human edit, not every saved opinion.
 const epoch=task.blueprintFeedbackRepair;
 return epoch!==undefined&&Number.isSafeInteger(epoch)&&epoch>0&&epoch<=task.repairs&&!task.technicalRecoveryEpochs?.includes(epoch)?1:0;
}

export function remainingContentRepairs(task:ProductionTask){
 if(task.input.budget.firstPassOnly)return 0;
 const technical=new Set(task.technicalRecoveryEpochs?.filter(epoch=>Number.isSafeInteger(epoch)&&epoch>0&&epoch<=task.repairs));
 const manual=task.input.budget.routine?manualBlueprintRepairCount(task):0;
 const content=task.repairs-technical.size;
 if(!Number.isSafeInteger(manual)||manual<0||manual>content)return 0;
 return Math.max(0,task.input.budget.maxRepairs-(content-manual));
}

export function focusedBlueprintRepair(task:ProductionTask,issue:unknown){
 if(!task.input.humanBlueprintReview||typeof issue!=='string'||!issue.startsWith('blueprint_stage_incomplete:')
  ||task.attempts.model>=task.input.budget.model)return undefined;
 const rows=blueprintFindings(issue);
 if(!rows.length||rows.some(row=>!(['picture_plan_group_explanation_missing','picture_plan_revisits_mismatch','picture_plan_original_order_mismatch'].includes(row.code)
    ||task.input.panelDelivery&&row.id==='delivery'&&['opening_product_image','opening_sales_attribution_unconfirmed','new_contact_cta_image','existing_partner_storyboard','existing_partner_product_image','existing_partner_pdf_binding','existing_partner_composition_invalid'].includes(row.code))))return undefined;
 const keys=[...new Set(rows.flatMap(blueprintFindingKeys))].sort();
 const previous=task.focusedBlueprintIssues;
 if(previous&&(keys.length>=previous.length||keys.some(key=>!previous.includes(key))))return undefined;
 return keys;
}

export function focusedAuthorRepair(task:ProductionTask,checks:unknown){
 if(!task.input.humanBlueprintReview||!task.sourceEvidenceRecoveryOperation||!Array.isArray(checks)||!checks.length
  ||task.attempts.model>=task.input.budget.model||checks.some(check=>!['S1','S2','S5','S6','S7'].includes(check?.id)
   ||!['fix','unresolved'].includes(check.status)))return undefined;
 const ids=[...new Set(checks.map(check=>String(check.id)))].sort();
 const previous=task.focusedAuthorChecks;
 if(previous&&(ids.length>=previous.length||ids.some(id=>!previous.includes(id))))return undefined;
 return ids;
}

export function focusedIndependentRepair(task:ProductionTask,repair:unknown){
 const result=repair as {status?:string;review_approved?:boolean;units?:Array<{unit_id?:string}>;delivery_checks?:Array<{verdict?:string}>}|undefined;
 if(!task.input.humanBlueprintReview||result?.status!=='bound'||result.review_approved!==false
  ||!Array.isArray(result.units)||!result.units.length||result.units.some(unit=>typeof unit.unit_id!=='string')
  ||result.delivery_checks?.some(check=>check.verdict!=='pass')
  ||task.attempts.model>=task.input.budget.model||task.attempts.review>=task.input.budget.review)return undefined;
 const ids=[...new Set(result.units.map(unit=>unit.unit_id!))].sort();
 const previous=task.focusedIndependentUnits;
 if(previous&&(ids.length>=previous.length||ids.some(id=>!previous.includes(id))))return undefined;
 return ids;
}

export function pictureRepairPause(task:ProductionTask,issue:unknown){
 return repeatedPictureRepair(lastAttemptedPictureIssue(task.repairContext),
  issue,task.repairContext?.history?.picture_repair_coverage??[]);
}

type ProductionStageTransition=
 |{kind:'advance';revision:string|undefined}
 |{kind:'stop';reason:string;task:ProductionTask}
 |{kind:'repair';task:ProductionTask};

function focusedRepair(task:ProductionTask,artifact:StageResult['artifact']){
 const picture=focusedBlueprintRepair(task,artifact.blueprint_structure_issue);
 if(picture)return {focusedBlueprintIssues:picture};
 const author=focusedAuthorRepair(task,artifact.author_self_check);
 if(author)return {focusedAuthorChecks:author};
 const independent=focusedIndependentRepair(task,artifact.repair);
 if(independent)return {focusedIndependentUnits:independent};
}

function exhaustedRepairReason(artifact:StageResult['artifact']){
 const check=(artifact.author_self_check as {reason?:string;teaching_units?:Array<{
  status:string;unit_id:string;reason:string;
 }>}[]|undefined)?.[0];
 const teachingIssue=check?.teaching_units?.find(unit=>unit.status!=='ok');
 const selfCheck=teachingIssue?teachingIssue.unit_id+' '+teachingIssue.reason:check?.reason;
 const creatorIssues=artifact.creator_quality_findings as Array<{reason?:string}>|undefined;
 const detail=selfCheck??artifact.teaching_baseline_issue??artifact.blueprint_structure_issue??creatorIssues?.[0]?.reason;
 return `已用完自动返修额度${typeof detail==='string'?`。未解决：${detail.slice(0,360)}`:''}`;
}

/** The caller commits the full repair snapshot with the pause guard from the same read. */
export function productionStageTransition(
 task:Readonly<ProductionTask>,result:Readonly<StageResult>,structuralPause?:string,
):ProductionStageTransition{
 const {artifact,repair}=result;
 const revision=typeof artifact.revision==='string'?artifact.revision:task.projectRevision;
 const stop=(reason:string):ProductionStageTransition=>({kind:'stop',reason,task:{
  ...task,projectRevision:revision,repairContext:rejectedRepairContext(task.repairContext,artifact),
 }});
 if(result.pause)return stop(result.pause);
 if(!repair)return {kind:'advance',revision};

 let pause=structuralPause;
 if(task.stage==='self_check'){
  const sharedPause=sharedPreviewReviewPause(task,artifact.receipt);
  const scope=artifact.final_feedback as {authority?:string}|undefined;
  const targetedEnding=sharedPause==='preview_shared_ending_requires_local_repair'&&scope?.authority==='bound_preview_ending_review';
  pause=(targetedEnding?undefined:sharedPause)
   ??previewAlignmentRepairPause(task.repairContext?.history?.preview_alignment_findings,artifact.receipt)
   ??previewReviewRepairBlock(artifact.receipt);
 }
 const executionError=artifact.execution_validation_error;
 if(task.stage==='edit'&&typeof executionError==='string'&&executionError===task.repairContext?.diagnostics?.execution_validation_error)
  pause='execution_mapping_repair_no_progress 待维护侧核对 '+executionError;
 if(pause)return stop(pause);
 if(task.editorDecisions?.staged?.reviewSubmitted)return stop('本次编辑原句复审仍需修改。');
 const budget=task.input.budget;
 if(budget.routine){
  if(remainingProductionEffect(task,'model')<=0)return stop('model budget exhausted');
  if(task.stage==='copy_review'&&artifact.repair&&remainingProductionEffect(task,'review')<=0)
   return stop('review budget exhausted');
  if(repair==='edit'&&remainingProductionEffect(task,'render')<=0)return stop('render budget exhausted');
 }

 if(budget.firstPassOnly)return stop(exhaustedRepairReason(artifact));
 const focused=remainingContentRepairs(task)===0;
 const continuation=focused&&!budget.routine&&repair==='blueprint'?focusedRepair(task,artifact):undefined;
 if(focused&&!continuation)return stop(exhaustedRepairReason(artifact));

 let repairContext:ProductionTask['repairContext']=productionRepairContext(task.repairContext,artifact);
 if(repair==='analysis'&&(artifact.teaching_main_arbitration||artifact.teaching_playback_replan))
  repairContext=withoutNarrationRepair(repairContext);
 const next={...task,...continuation,projectRevision:revision,stage:repair,repairs:task.repairs+1,repairContext};
 return {kind:'repair',task:withoutProductionStages(next,repair)};
}
