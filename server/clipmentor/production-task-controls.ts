import {reviewMessages} from '../../shared/clipmentor-review-feedback';
import type {
  EntryPreconditions, ProductionTask, TaskStore,
} from './production-types';
import type {BlueprintReviewRecord} from './production-panel-review';
import {
 latestPanelProductionTask,productionTaskStore,saveProductionCheckpoint,
} from './production-task-store';
import type {ProjectDoc} from '../../src/editor/types';
import {getStoredEntry,isStoredProjectDeleted} from '../plugins/project-store';
import {runProjectMigrations} from '../../src/persist/migrations';
import {revisionOf} from '../../src/agent/external-edit-session';
import {digestValue} from '../agent-runs/store-values';
import {agentRuntimeKey} from '../../src/persist/agentRuntimeStore';
import {currentAgentSessionGeneration} from '../../src/persist/agentSessionGeneration';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {assertFinalPreviewEvidence} from './production-preview-facts';
import {matchingSharedPreviewProblem} from './production-shared-review';
import {productionDeliverables} from './production-deliverables';
import {feedbackProjectDigest,matchesExportedPreviewProject,sharedContentFeedbackLocked} from './production-feedback';
import {sha256File} from '../../shared/node-content-hash';
import {verifyProductionOutput} from './production-format';
import {resolveUploadFile,isSafeUploadName} from '../media-dir';
import {panelBlueprintRequirementsDigest,productionReviewRequirements} from './production-review-requirements';
import type {BlueprintOpinionRecord} from './production-blueprint-opinions';
import {
 updateProductionRepair,withoutPendingBlueprintFeedback,resetBlueprintRepair,
} from './production-repair-state';
import {withoutProductionStages,manualBlueprintRepairCount} from './production-task-transition';
import {isPanelBlueprintDraft} from './production-stage-policy';

export function publishFinalBlueprintRequest(task:ProductionTask,now:number){
 if(!isPanelBlueprintDraft(task)||task.blueprintRequests?.final||task.blueprintRequests?.direction&&!task.blueprintRequests.direction.adopted)return;
 task.blueprintRequests={...task.blueprintRequests,final:{offeredAt:now}};
}

function panelAuthorCheckBound(task:ProductionTask,revision:string,requirementsDigest:string,
 artifact=task.completed.blueprint?.artifact){
 return task.projectRevision===revision&&artifact?.revision===revision
  &&typeof artifact.author_self_check_source_digest==='string'&&/^[a-f0-9]{64}$/.test(artifact.author_self_check_source_digest)
  &&typeof artifact.teaching_baseline_digest==='string'&&/^[a-f0-9]{64}$/.test(artifact.teaching_baseline_digest)
  &&artifact.requirementsDigest===requirementsDigest
  &&(!task.input.doneCriteria?.length||artifact.sourceCriteriaDigest===digestValue(task.input.doneCriteria));
}

export function panelAuthorCheckMatches(task:ProductionTask,revision:string,requirementsDigest:string,artifact=task.completed.blueprint?.artifact){
 return artifact?.authorSelfCheck==='passed'&&panelAuthorCheckBound(task,revision,requirementsDigest,artifact);
}

/** Requalify a saved unchecked draft only when its original execution is still authorized. */
export async function requeuePanelAuthorCheck(task:ProductionTask){
 const revision=task.projectRevision;
 if(!isPanelBlueprintDraft(task)||task.productionChild||task.productionChildren?.length
  ||task.status!=='awaiting_blueprint'||task.stage!=='copy_review'||!revision||task.completed.blueprint?.artifact.revision!==revision
  ||Date.now()>=task.createdAt+task.input.budget.maxElapsedMs||task.attempts.model>=task.input.budget.model)return false;
 if((await latestPanelProductionTask(task.projectId))?.taskId!==task.taskId)return false;
 const policy=await productionReviewRequirements(task.projectId);
 const requirementsDigest=panelBlueprintRequirementsDigest(policy);
 if(panelAuthorCheckMatches(task,revision,requirementsDigest))return false;
 const key='project:'+task.projectId,project=await getStoredEntry(key);
 const doc=project.found?runProjectMigrations(project.value)?.doc:undefined;
 if(!doc||revisionOf(doc)!==revision||doc.clipMentorAnalysis?.source.asset_id!==task.input.sourceAssetId)return false;
 const {handoffKey}=await import('./handoff');
 const policyKey=handoffKey(task.projectId),policyEntry=await getStoredEntry(policyKey);
 if((policyEntry.found&&digestValue(policyEntry.value)!==digestValue(policy))
  ||(await productionReviewRequirements(task.projectId))?.digest!==policy?.digest)return false;
 const guards=[{key,digest:digestValue(project.value)},{key:policyKey,digest:policyEntry.found?digestValue(policyEntry.value):null}];
 const pending=task.repairContext?.activeRepair?.pending_blueprint_feedback;
 if(pending)return pending.revision===revision&&(await queueDraftBlueprintFeedback(task,revision,pending.text,productionTaskStore,guards,pending.unitIds,task.blueprintOpinions))==='queued';
 const next={...structuredClone(task),status:'queued' as const};
 delete next.error;
 delete next.completed.copy_review;
 await saveProductionControl(task,next,productionTaskStore,guards);
 Object.assign(task,next);
 return true;
}

export function blueprintFeedbackBudgetExhausted(task:ProductionTask){
 return task.attempts.model>=task.input.budget.model||Date.now()>=task.createdAt+task.input.budget.maxElapsedMs;
}

async function saveBlueprintFeedback(task:ProductionTask,revision:string,text:string,dispatch:boolean,store:TaskStore,guards?:EntryPreconditions,unitIds?:string[],opinions?:BlueprintOpinionRecord){
 let next=structuredClone(task);
 next.blueprintFeedback=text;
 next.blueprintOpinions=opinions;
 next.blueprintFeedbackEpoch=(task.blueprintFeedbackEpoch??0)+1;
 // Clear optional fields explicitly so the live task matches the saved checkpoint on launch.
 next.blueprintFeedbackSummary=undefined;
 if(next.repairContext&&(dispatch||task.blueprintFeedback!==text||task.blueprintFeedbackRevision!==revision)){
  next.repairContext=resetBlueprintRepair(next.repairContext);
 }
 if(dispatch){
  if(next.blueprintRequests)delete next.blueprintRequests.final;
  const previous=task.completed.blueprint?.artifact;
  if(previous?.revision===revision&&task.status==='awaiting_blueprint'){
   next.previousBlueprintTeaching={revision,
    selection:typeof previous.teachingSelectionDigest==='string'?previous.teachingSelectionDigest:undefined,
    narration:typeof previous.teachingNarrationDigest==='string'?previous.teachingNarrationDigest:undefined};
  }
  next.error=undefined;
  next.focusedBlueprintIssues=undefined;
  next.focusedAuthorChecks=undefined;
  next.repairContext=withoutPendingBlueprintFeedback(next.repairContext);
  next.projectRevision=revision;
  next.blueprintFeedbackRevision=revision;
  next.blueprintFeedbackUnitIds=unitIds;
  next.stage='blueprint';
  next.status='queued';
  next.repairs++;
  if(task.input.budget.routine)next.manualBlueprintRepairs=manualBlueprintRepairCount(task)+1;
  next.blueprintFeedbackRepair=next.repairs;
  next=withoutProductionStages(next,'blueprint');
  next.editPublication=undefined;
 }else{
  next.repairContext=updateProductionRepair(next.repairContext,{activeRepair:{pending_blueprint_feedback:{text,revision,...(unitIds?{unitIds}:{})}}});
 }
 if(guards)await saveProductionControl(task,next,store,guards,undefined,task.sequence);
 else await saveProductionCheckpoint(store,next);
 Object.assign(task,next);
}

export async function resolveHumanBlueprint(task:ProductionTask,displayedRevision:unknown,savedRevision:string|undefined,feedback:unknown,
 store=productionTaskStore,guards?:EntryPreconditions,unitIds?:string[],review?:BlueprintReviewRecord,opinions?:BlueprintOpinionRecord){
 if(!task.input.humanBlueprintReview||task.status!=='awaiting_blueprint'||task.stage!=='copy_review')throw new Error('蓝图当前不在待确认状态');
 if(typeof displayedRevision!=='string'||displayedRevision!==task.projectRevision||displayedRevision!==savedRevision
  ||task.completed.copy_review?.artifact.revision!==displayedRevision
  ||task.completed.copy_review.artifact.authorSelfCheck!=='passed'
  ||(task.completed.copy_review.artifact.gate as {allowed?:boolean}|undefined)?.allowed!==true)throw new Error('蓝图版本已变化，请重新打开审片板');
 if(feedback!==undefined){
  if(typeof feedback!=='string'||!feedback.trim()||feedback.length>8000)throw new Error('请输入有效的蓝图修改意见');
  if(blueprintFeedbackBudgetExhausted(task))throw new Error('本次制作已达到资源上限');
  await saveBlueprintFeedback(task,displayedRevision,feedback.trim(),true,store,guards,unitIds,opinions);
  return task;
 }
 if(task.input.panelDelivery&&!task.input.panelDelivery.audience)throw new Error('dual_delivery_execution_requires_variant_selection');
 const next=structuredClone(task);
 next.blueprintFeedback=undefined;
 next.blueprintOpinions=undefined;
 next.blueprintFeedbackRevision=undefined;
 next.blueprintFeedbackUnitIds=undefined;
 if(task.input.budget.routine&&task.blueprintFeedbackRepair)next.manualBlueprintRepairs=manualBlueprintRepairCount(task);
 next.blueprintFeedbackRepair=undefined;
 next.blueprintFeedbackSummary=undefined;
 if(review)next.blueprintReview=review;
 next.stage='audio';
 next.status='queued';
 if(guards)await saveProductionControl(task,next,store,guards);
 else await saveProductionCheckpoint(store,next);
 Object.assign(task,next);
 return task;
}
/** Publish the revision request before dispatch. A cold worker can claim the same queue. */
export function acceptsDraftBlueprintFeedback(task:ProductionTask,revision:string){
 return task.input.humanBlueprintReview&&['blueprint','copy_review'].includes(task.stage)
  &&(task.status==='blocked'||task.status==='awaiting_blueprint'
    &&(isPanelBlueprintDraft(task)||revision!==task.projectRevision||!task.completed.copy_review));
}

export async function queueDraftBlueprintFeedback(task:ProductionTask,revision:string,feedback:unknown,store=productionTaskStore,
 guards?:EntryPreconditions,unitIds?:string[],opinions?:BlueprintOpinionRecord){
 if(!acceptsDraftBlueprintFeedback(task,revision)
  ||typeof revision!=='string'||!revision.trim()
  ||typeof feedback!=='string'||!feedback.trim()||feedback.length>8000)throw Error('蓝图当前不能接收修改意见');
 const text=feedback.trim(),pending=task.repairContext?.activeRepair?.pending_blueprint_feedback;
 if(task.blueprintFeedbackRevision===revision&&task.blueprintFeedback===text
  &&digestValue(task.blueprintFeedbackUnitIds??[])===digestValue(unitIds??[])&&task.blueprintOpinions?.token===opinions?.token&&!pending)return 'already_dispatched';
 const exhausted=blueprintFeedbackBudgetExhausted(task);
 const savedOnly=exhausted||!!task.blueprintApproval;
 await saveBlueprintFeedback(task,revision,text,!savedOnly,store,guards,unitIds,opinions);
 return exhausted?'limit':savedOnly?'saved':'queued';
}

/** Control intents keep the preview they were based on, but may merge a
 * concurrently published immutable shared-body marker. Never overwrite another
 * worker's effects, counters, feedback or acceptance with an old control clone. */
export async function saveProductionControl(base:ProductionTask,next:ProductionTask,store:TaskStore,guards?:EntryPreconditions,expectedDoc?:ProjectDoc,expectedSequence?:number){
 const {productionParentControlGuards}=await import('./production-output-authority');
 const bindParent=!!base.input.panelDelivery?.audience&&next.status!=='cancelled';
 let parentGuards=bindParent?await productionParentControlGuards(base):[];
 const subject=(task:ProductionTask)=>{
  const {updatedAt:_at,sequence:_sequence,sharedProduction:_shared,...rest}=task;
  return digestValue(rest);
 };
 const feedbackKind=!base.feedbackUsed&&next.feedbackUsed?next.repairContext?.activeRepair?.final_feedback?.kind:undefined;
 let contention:unknown=new Error('agent_runtime_precondition_changed');
 for(let attempt=0;attempt<3;attempt++){
  const key=agentRuntimeKey(base.projectId,await currentAgentSessionGeneration(base.projectId)),entry=await getStoredEntry(key);
  if(!entry.found){
   if(expectedSequence!==undefined)throw Error('production_control_subject_changed');
   await saveProductionCheckpoint(store,next,[...(guards??[]),...parentGuards]);
   return;
  }
  const current=await productionTaskStore.load(base.projectId,base.taskId);
  if((expectedSequence!==undefined&&current.sequence!==expectedSequence)||subject(current)!==subject(base))throw Error('production_control_subject_changed');
  if(sharedContentFeedbackLocked(current,feedbackKind))throw Error(reviewMessages.sharedContentFeedbackLocked);
  const a=base.sharedProduction,b=current.sharedProduction;
  if(a&&b&&(a.projectId!==b.projectId||a.taskId!==b.taskId||a.prepared&&b.prepared&&(a.endFrame!==b.endFrame||a.digest!==b.digest)))throw Error('shared_producer_binding_changed');
  const marker=b?.prepared?b:a?.prepared?a:b??a;
  if(marker)next.sharedProduction=structuredClone(marker);
  if(base.status==='awaiting_review'&&next.status==='completed'&&await sharedPreviewDeliveryHeld(current))
   throw Error('preview_shared_body_requires_reconciliation');
  const conditions=[...(guards??[]),...parentGuards,{key,digest:digestValue(entry.value)}];
  if(expectedDoc){
   const project=await getStoredEntry('project:'+base.projectId),doc=project.found?runProjectMigrations(project.value)?.doc:null;
   if(!doc||feedbackProjectDigest(doc)!==feedbackProjectDigest(expectedDoc))throw Error('feedback_project_changed');
   conditions.push({key:'project:'+base.projectId,digest:digestValue(project.value)});
  }
  next.sequence=current.sequence;
  next.updatedAt=current.updatedAt;
  try{
   await saveProductionCheckpoint(store,next,conditions);
   return;
  }
  catch(error){
   if(!(error instanceof Error)||!error.message.includes('agent_runtime_precondition_changed'))throw error;
   // Only a runtime checkpoint contest can be merged. Changed project or
   // requirements guards still reject the original control immediately.
   for(const guard of conditions.filter(guard=>guard.key!==key&&!parentGuards.some(parent=>parent.key===guard.key))){
    const current=await getStoredEntry(guard.key);
    if((current.found?digestValue(current.value):null)!==guard.digest){
     const doc=expectedDoc&&guard.key==='project:'+base.projectId&&current.found?runProjectMigrations(current.value)?.doc:null;
     if(!doc||feedbackProjectDigest(doc)!==feedbackProjectDigest(expectedDoc!))throw error;
    }
   }
   const refreshed=bindParent?await productionParentControlGuards(base):[];
   const sessions=parentGuards.filter(guard=>guard.key.startsWith('agent-session-generation:'));
   if(sessions.some(session=>refreshed.find(guard=>guard.key===session.key)?.digest!==session.digest))throw error;
   parentGuards=refreshed;
   contention=error;
  }
 }
 throw contention;
}

export async function sharedPreviewDeliveryHeld(task:ProductionTask){
 const sibling=task.sharedProduction;
 if(!task.blueprintApproval||!sibling?.prepared)return false;
 try{return matchingSharedPreviewProblem(task,await productionTaskStore.load(sibling.projectId,sibling.taskId));}
 catch(error){
  if(await isStoredProjectDeleted(sibling.projectId))return false;
  throw error;
 }
}

export async function productionFeedback(task:ProductionTask,feedback:unknown,store=productionTaskStore,doc?:ProjectDoc){
 if(task.status!=='awaiting_review'||task.feedbackUsed)throw new Error('One consolidated local feedback is allowed after preview');
 if(!doc)throw new Error('feedback_saved_project_required');
 const {bindProductionFeedback}=await import('./production-feedback');
 const bound=await bindProductionFeedback(task,doc,feedback);
 const next=structuredClone(task);
 next.feedback=bound.text;
 next.feedbackUsed=true;
 next.repairContext={activeRepair:{final_feedback:bound}};
 next.stage=bound.kind==='execution'?'edit':'blueprint';
 next.status='queued';
 next.projectRevision=bound.saved_revision;
 const snapshot=withoutProductionStages(next,next.stage);
 await saveProductionControl(task,snapshot,store,undefined,doc);
 Object.assign(task,snapshot);
 return task;
}
export async function acceptProductionTask(task:ProductionTask,languageConfirmed:boolean,store=productionTaskStore,
 visual?:{digest?:unknown;confirmed?:unknown;renderId?:unknown;wholePreviewConfirmed?:unknown;watched?:unknown}){
 if(task.status!=='awaiting_review'||languageConfirmed!==true)throw new Error('Final reviewer must confirm Malay delivery suitability');
 const next=structuredClone(task);
 let entryPreconditions:EntryPreconditions;
 if(task.input.panelDelivery){
  const renderId=task.completed.export?.artifact.renderId;
  if(visual?.watched!==true||typeof renderId!=='string'||visual.renderId!==renderId)throw Error('preview_acceptance_binding_required');
  next.finalAcceptance={renderId,watched:true,malayReviewed:true,confirmedAt:Date.now()};
  const saved=await loadOfflineStoredProject(task.projectId),src=task.completed.self_check?.artifact.preview;
  const name=typeof src==='string'&&src.startsWith('/media/uploads/')?src.slice('/media/uploads/'.length):'';
  const file=isSafeUploadName(name)?resolveUploadFile(name):null;
  if(!saved||!file)throw Error('final_output_evidence_missing_or_stale');
  await verifyProductionOutput(file);
  if(!matchesExportedPreviewProject(task.completed.export?.artifact,saved))throw Error('final_output_evidence_missing_or_stale');
  const projectEntry=await getStoredEntry('project:'+task.projectId),normalized=projectEntry.found?runProjectMigrations(projectEntry.value)?.doc:null;
  if(!normalized||revisionOf(normalized)!==saved.revision)throw Error('final_output_evidence_missing_or_stale');
  entryPreconditions=[{key:'project:'+task.projectId,digest:digestValue(projectEntry.value)}];
  // The receipt binds the exported revision. The current document was checked
  // separately above and is fenced through the acceptance write.
  assertFinalPreviewEvidence(task,task.projectRevision??'',await sha256File(file));
  await productionDeliverables(saved.doc,undefined,task.completed.export?.at,task.input.panelDelivery);
 }
 const {readHandoffPolicy}=await import('./handoff');
 const {boundVisualCriteria}=await import('./visual-done-criteria');
 const policy=await readHandoffPolicy(task.projectId);
 const requirements=policy??task.blueprintApproval?.requirements??null;
 if(entryPreconditions){
  const entry=await getStoredEntry('clipmentor-handoff:'+task.projectId);
  if((entry.found?digestValue(entry.value):null)!==(policy?digestValue(policy):null))throw Error('final_requirements_changed');
  entryPreconditions.push({key:'clipmentor-handoff:'+task.projectId,digest:entry.found?digestValue(entry.value):null});
  if(requirements){
   const digest=digestValue(requirements.brief.doneCriteria),checked=task.completed.self_check?.artifact.requirementsDigest;
   if(task.completed.copy_review?.artifact.requirementsDigest!==digest||checked!==undefined&&checked!==digest)throw Error('final_requirements_changed');
  }
 }
 const criteria=boundVisualCriteria(requirements);
 const confirmed=visual?.wholePreviewConfirmed===true?criteria?.entries.map(({criterion})=>criterion.id):visual?.confirmed;
 if(task.completed.self_check?.artifact.visualCriteriaDigest!==criteria?.digest
  ||criteria&&(visual?.digest!==criteria.digest||!Array.isArray(confirmed)
   ||confirmed.length!==criteria.entries.length||!criteria.entries.every(({criterion})=>confirmed.includes(criterion.id))))
  throw Error('请对照成片逐项核对画面要求');
 if(criteria){
  const renderId=task.completed.export?.artifact.renderId;
  if(typeof renderId!=='string'||!renderId||visual?.renderId!==renderId)throw Error('请核对当前成片版本');
  next.visualAcceptance={criteriaDigest:criteria.digest,renderId,confirmedIds:visual?.wholePreviewConfirmed===true?[]:criteria.entries.map(({criterion})=>criterion.id),...(visual?.wholePreviewConfirmed===true?{scope:'whole_preview' as const}:{})};
 }
 next.status='completed';
 await saveProductionControl(task,next,store,entryPreconditions);
 Object.assign(task,next);
 return task;
}
