import {V3_PROTOCOL_HASH,validBlueprintBinding} from '../../shared/clipmentor-blueprint-mode';
import type {
  EffectKind, EntryPreconditions, ProductionInput, ProductionTask,
  StageContext, StageWorker, TaskStore,
} from './production-types';
export type {
  BlueprintRepairPublication, EditPublication, EffectKind, EntryPreconditions, FrozenTeachingBrief,
  ProductionInput, ProductionStage, ProductionTask, StageContext, StageResult, StageWorker, TaskStore,
  TeachingAnalysisPublication,
} from './production-types';
import {isEndingRequests} from './production-ending-copy';
import {isCreatorConfirmedReference} from './production-creator-quality';
import {
 compactProductionCheckpoints,productionTaskStore,readLiveProductionCheckpoints,saveProductionCheckpoint,
} from './production-task-store';
import {pictureRepairFindings,blueprintRepairStopped,productionRecoveryProgress} from './production-decisions';
import {loadedProductionGeneration,supportsSpokenReview} from './production-generation';
import {getStoredEntry,withSerializedProjectStore} from '../plugins/project-store';
import {runProjectMigrations} from '../../src/persist/migrations';
import {revisionOf} from '../../src/agent/external-edit-session';
import {digestValue} from '../agent-runs/store-values';
import {randomUUID} from 'node:crypto';
import {createRun,flushRunPersistence,setRunStatus,pushRunEvent,recoverServerRun} from '../agent-runs/store';
import {currentAgentSessionGeneration} from '../../src/persist/agentSessionGeneration';
import {LLM_PROVIDER_PRESETS} from '../../shared/llm-providers';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {openingComparisonShape,parseProductionSourceCriteria} from '../../shared/clipmentor-handoff';
import {productionDeadline} from './production-preview-retry';
export {productionOpeningComparison} from './production-opening-policy';
import {firstSuspectedGateDefect} from './production-gate-probes';
import {withoutNarrationRepair,withoutReviewRepair} from './production-repair-state';
import {productionStageTransition,pictureRepairPause,withoutProductionStages,PRODUCTION_STAGES} from './production-task-transition';
import {recordProductionDecision} from './production-decision-log';
import {createProductionStageEffects} from './production-stage-effects';
export {productionRepairContext,PRODUCTION_STAGES,remainingContentRepairs} from './production-task-transition';
export {isPanelBlueprintDraft} from './production-stage-policy';
import {isPanelBlueprintDraft,operatorBlueprintPause} from './production-stage-policy';
import {saveProductionControl} from './production-task-controls';
export {
 acceptProductionTask,acceptsDraftBlueprintFeedback,blueprintFeedbackBudgetExhausted,
 panelAuthorCheckMatches,productionFeedback,publishFinalBlueprintRequest,
 queueDraftBlueprintFeedback,requeuePanelAuthorCheck,resolveHumanBlueprint,
 saveProductionControl,sharedPreviewDeliveryHeld,
} from './production-task-controls';

export async function structuralRepairPause(task:ProductionTask,issue:unknown,sourceHash?:string|null){
 if(!pictureRepairFindings(issue).length)return;
 if(sourceHash){
  const defect=await firstSuspectedGateDefect(sourceHash,issue);
  if(defect)return 'blueprint_repair_no_progress suspected_gate_defect 待维护侧核对 '+defect;
 }
 return pictureRepairPause(task,issue);
}

export function pendingBlueprintRepairPublication(task:ProductionTask){
 return task.blueprintRepairPublication??task.groupPlaybackPublication;
}

const pauseKey=(projectId:string)=>'clipmentor-blueprint-pause:'+projectId;
function pauseMarker(task:ProductionTask,value:unknown){
 const marker=value as {taskId?:unknown;id?:unknown;requirements?:unknown}|undefined;
 if(marker?.taskId===task.taskId&&typeof marker.id==='string'&&typeof marker.requirements==='string'
  &&marker.id!==task.operatorPauseAcknowledged)return {id:marker.id,requirements:marker.requirements};
}
function canPauseBlueprint(task:ProductionTask){
 return isPanelBlueprintDraft(task)&&!task.productionChildren?.length&&['analysis','blueprint','copy_review'].includes(task.stage);
}
export async function pendingBlueprintPause(task:ProductionTask){
 if(!canPauseBlueprint(task))return;
 return pauseMarker(task,(await getStoredEntry(pauseKey(task.projectId))).value);
}
export async function requestBlueprintPause(task:ProductionTask,requirements:string){
 if(!canPauseBlueprint(task)||!['queued','running'].includes(task.status))throw Error('当前没有正在生成的蓝图。');
 const key=pauseKey(task.projectId);
 await withSerializedProjectStore(async store=>{
  const value=(await store.readEntry(key)).value;
  if(!pauseMarker(task,value))await store.writeEntry(key,{taskId:task.taskId,id:randomUUID(),requirements});
 });
}

function replaceProductionSnapshot(task:ProductionTask,next:ProductionTask){
 for(const key of Object.keys(task))if(!Object.hasOwn(next,key))
  delete (task as unknown as Record<string,unknown>)[key];
 Object.assign(task,next);
}

export function invalidateReconciledProductionStages(task:ProductionTask,before:Pick<ProductionTask,'stage'|'repairs'>){
 const previous=PRODUCTION_STAGES.indexOf(before.stage),current=PRODUCTION_STAGES.indexOf(task.stage);
 if(current<previous||current===previous&&task.repairs>before.repairs)replaceProductionSnapshot(task,withoutProductionStages(task,task.stage));
}

const maxTechnicalRecoveries=3;
/** After the general repair window, continue only against a concrete and shrinking defect list. */

export function canRecordTechnicalRecovery(task:ProductionTask){
 return (task.technicalRecoveryEpochs?.length??0)<maxTechnicalRecoveries;
}
export function recordTechnicalRecovery(task:ProductionTask){
 if(!canRecordTechnicalRecovery(task))throw new Error('制作仍需技术处理');
 task.technicalRecoveryEpochs=[...(task.technicalRecoveryEpochs??[]),++task.repairs];
}

/** The counter remains a monotonic operation namespace. Only proven legacy technical transitions receive separate accounting. */
export function legacyTechnicalRecoveryEpochs(history:ProductionTask[],task:ProductionTask){
 const ordered=history.filter(row=>row.projectId===task.projectId&&row.taskId===task.taskId&&row.sequence<=task.sequence)
  .sort((a,b)=>a.sequence-b.sequence);
 const epochs=new Set<number>();
 for(let i=1;i<ordered.length;i++){
  const before=ordered[i-1],after=ordered[i];
  if(before.sequence+1!==after.sequence||before.status!=='blocked'||after.status!=='running'||before.stage!==after.stage
   ||before.repairs+1!==after.repairs||after.repairs>task.repairs||!after.projectRevision
   ||[...new Set([...Object.keys(before.attempts),...Object.keys(after.attempts)])].some(key=>{
    const kind=key as EffectKind;
    return (before.attempts[kind]??0)!==(after.attempts[kind]??0);
   }))continue;
  if((before.stage==='analysis'&&before.repairs===0&&before.attempts.model===1
    &&before.error?.includes('view_asset_frames: Exact video asset or item ID required')
    &&before.error.includes('read_clipmentor_analysis: storyboard_current_plan_unavailable'))
   ||(before.stage==='blueprint'&&before.error==='Error: copy_scope_incomplete'
    &&after.repairContext?.diagnostics?.blueprint_structure_issue==='copy_scope_incomplete')
   ||(before.stage==='blueprint'&&before.error?.includes('observe_clipmentor_source_video: Source observation failed; read the saved receipt, do not retry')
    &&before.attempts.observation===1&&after.repairContext?.activeRepair?.source_observation_recovery)){
   epochs.add(after.repairs);
  }
 }
 return [...epochs].sort((a,b)=>a-b);
}

export async function reconcileLegacyTechnicalRecoveries(task:ProductionTask){
 if(!task.input.humanBlueprintReview||task.status!=='blocked'
  ||!Array.isArray(task.repairContext?.diagnostics?.author_self_check))return;
 const stoppedForRepair=task.stage==='copy_review'&&task.error?.startsWith('Error: 已用完自动返修额度');
 const stoppedOnShape=task.stage==='blueprint'&&task.error?.startsWith('Error: picture_plan_');
 if(!stoppedForRepair&&!stoppedOnShape)return;
 const history=await readLiveProductionCheckpoints(task);
 const epochs=legacyTechnicalRecoveryEpochs(history,task);
 if(epochs.length)task.technicalRecoveryEpochs=[...new Set([...(task.technicalRecoveryEpochs??[]),...epochs])].sort((a,b)=>a-b);
}

// Vite can reload the service modules while a production request is awaiting
// a provider. Keep ownership until the original execution actually settles.
const productionProcess=process as typeof process & {clipMentorProductionExecutions?:Map<string,AbortController>};
const cancellations=productionProcess.clipMentorProductionExecutions??=new Map();
export function productionExecutionActive(projectId:string,id:string){
 return cancellations.has(`${projectId}:${id}`);
}
export function cancelActiveProductionTask(projectId:string,id:string){
 const controller=cancellations.get(`${projectId}:${id}`);
 if(controller)controller.abort(new Error('Production cancelled by user'));
 return !!controller;
}
export function validateProductionInput(v:ProductionInput){
 if(v&&!validBlueprintBinding(v))throw Error('blueprint_mode_invalid');
 if(!v||!/^[A-Za-z0-9_-]{1,160}$/.test(v.projectId)||!v.sourceAssetId||!v.product?.name?.trim()||typeof v.brief!=='string'||!v.brief.trim()||v.brief.length>32000)throw new Error('Invalid production input');
 if(v.doneCriteria!==undefined){
  if(!v.panelDelivery)throw Error('source_criteria_require_panel');
  parseProductionSourceCriteria(v.doneCriteria);
 }
 if(v.openingComparison!==undefined&&(!v.panelDelivery||!openingComparisonShape(v.openingComparison)))throw Error('Invalid opening comparison requirement');
 if(v.blueprintGeneration!==undefined){
  const generation=v.blueprintGeneration;
  if(!generation||v.panelDelivery?.blueprintQuality!=='v1'||generation.qualityRules!=='v1'
   ||generation.referenceRules!==undefined&&generation.referenceRules!=='registered-v1'
   ||!supportsSpokenReview(generation.spokenReview)
   ||generation.claimReview!==undefined&&generation.claimReview!=='source-claims-v1'
   ||generation.visualReview!==undefined&&generation.visualReview!=='candidate-frames-v1'
   ||generation.authorEvidence!==undefined&&generation.authorEvidence!=='scoped-source-v1'
   ||generation.analysisRegistration!==undefined&&generation.analysisRegistration!=='source-breakdown-v1'
   ||generation.revisitPolicy!==undefined&&generation.revisitPolicy!=='picture-phases-v1'
   ||generation.creatorRules!==undefined&&generation.creatorRules!=='creator-teaching-v1'&&generation.creatorRules!=='creator-teaching-v2'&&generation.creatorRules!=='creator-teaching-v3'
   ||generation.commit!==undefined&&(typeof generation.commit!=='string'||! /^[a-f0-9]{40}$/u.test(generation.commit))
   ||generation.trackedChanges!==undefined&&(!generation.commit||typeof generation.trackedChanges!=='boolean'))
   throw Error('Invalid blueprint generation metadata');
 }
 if(v.gatewayRecovery!==undefined&&!['bounded','none'].includes(v.gatewayRecovery))throw Error('Invalid gateway recovery policy');
 if(v.authorPicturePairing!==undefined&&(!['text','images'].includes(v.authorPicturePairing)||!v.budget?.firstPassOnly
  ||v.budget.maxRepairs!==0||!v.humanBlueprintReview||v.panelDelivery?.blueprintQuality!=='v1'
  ||v.panelDelivery.audience||v.blueprintGeneration?.revisitPolicy!=='picture-phases-v1'
  ||v.blueprintGeneration.visualReview!=='candidate-frames-v1'||v.blueprintGeneration.creatorRules!=='creator-teaching-v3'
  ||v.panelDelivery.creatorQuality!=='v1'
  ||v.authorBackend!==undefined||v.author?.apiMode!=='chat'))
  throw Error('Invalid author picture pairing scope');
 for(const config of [v.author,v.reviewer])if(!config?.model?.trim()||!LLM_PROVIDER_PRESETS.some(p=>p.id===config.provider)||!['responses','chat'].includes(config.apiMode))throw new Error('Explicit API author/reviewer configuration required');
 if(v.panelDelivery){
  const {productAssetId,productAssetHash,salesAssetId,ctaAssetId,ctaAssetHash}=v.panelDelivery;
  const ids=[v.sourceAssetId,productAssetId,ctaAssetId,...(salesAssetId===undefined?[]:[salesAssetId])];
  if(v.panelDelivery.audience!==undefined&&!['new_contact','existing_partner'].includes(v.panelDelivery.audience))throw Error('Invalid panel audience');
  if(!v.humanBlueprintReview||ids.some(id=>typeof id!=='string'||!id.trim())||new Set(ids).size!==ids.length
   ||(v.panelDelivery.bookends!==undefined&&v.panelDelivery.bookends!=='layered-v1')
   ||(v.panelDelivery.editorialPolicy!==undefined&&v.panelDelivery.editorialPolicy!=='exemplar-v1')
   ||(v.panelDelivery.selectionPolicy!==undefined&&(v.panelDelivery.selectionPolicy!=='v1'||v.panelDelivery.editorialPolicy!=='exemplar-v1'))
   ||(v.panelDelivery.firstGlanceWriting!==undefined&&(v.panelDelivery.firstGlanceWriting!==true||v.panelDelivery.selectionPolicy!=='v1'))
   ||(v.panelDelivery.blueprintQuality!==undefined&&(v.panelDelivery.blueprintQuality!=='v1'||v.panelDelivery.firstGlanceWriting!==true))
   ||(v.panelDelivery.creatorQuality!==undefined&&(v.panelDelivery.creatorQuality!=='v1'||v.panelDelivery.blueprintQuality!=='v1'))
   ||(v.panelDelivery.endingNarrationRequests!==undefined&&!isEndingRequests(v.panelDelivery.endingNarrationRequests))
   ||(v.panelDelivery.creatorReference!==undefined&&(!isCreatorConfirmedReference(v.panelDelivery.creatorReference)
    ||v.panelDelivery.creatorReference.salesSha256!==v.panelDelivery.salesAssetHash))
   ||(v.panelDelivery.partnerEnding!==undefined&&v.panelDelivery.partnerEnding!=='product_storyboard_pdf')
   ||((v.panelDelivery.salesEvidenceId!==undefined||v.panelDelivery.salesEvidenceSha256!==undefined)
    &&(v.panelDelivery.bookends!=='layered-v1'||typeof v.panelDelivery.salesEvidenceId!=='string'||!v.panelDelivery.salesEvidenceId.trim()
     ||![v.panelDelivery.salesEvidenceSha256,v.panelDelivery.salesAssetHash].every(hash=>typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash))))
   ||(salesAssetId===undefined&&(v.panelDelivery.salesAssetHash!==undefined||v.panelDelivery.salesEvidenceId!==undefined))
   ||productAssetHash===ctaAssetHash
   ||![productAssetHash,ctaAssetHash].every(hash=>typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash)))throw new Error('Invalid panel delivery bindings');
 }
 if(!v.budget||!Number.isSafeInteger(v.budget.maxElapsedMs)||v.budget.maxElapsedMs<1||v.budget.maxElapsedMs>86400000||!Number.isSafeInteger(v.budget.maxRepairs)||v.budget.maxRepairs<0||v.budget.maxRepairs>3)throw new Error('Explicit production budget required');
 if(v.budget.firstPassOnly!==undefined&&(v.budget.firstPassOnly!==true||v.budget.maxRepairs!==0
   ||!v.panelDelivery?.creatorQuality||v.panelDelivery.audience))throw new Error('Invalid first-pass production budget');
 if(v.budget.routine){
  for(const kind of ['model','review','observation','tts','render','preview_review'] as const){
   const normal=v.budget.routine[kind]??0;
   if(!Number.isSafeInteger(normal)||normal<0||normal>(v.budget[kind]??0))throw new Error(`Invalid routine ${kind} budget`);
  }
 }
 if(v.budget.tts>0&&(!v.voice?.provider?.trim()||!v.voice.voiceId?.trim()))throw new Error('Confirmed voice required for a nonzero TTS budget');
 if(v.budget.preview_review!==undefined&&(!Number.isSafeInteger(v.budget.preview_review)||v.budget.preview_review<0||v.budget.preview_review>1000))throw new Error('Invalid preview_review budget');
 for(const kind of ['model','review','observation','tts','render'] as const)if(!Number.isSafeInteger(v.budget[kind])||v.budget[kind]<0||v.budget[kind]>1000)throw new Error(`Invalid ${kind} budget`);
}
/** New batches freeze recovery authority once; a resumed old task never infers it from spare calls. */
export function freezeProductionInput(input:ProductionInput):ProductionInput{
 const frozen=structuredClone(input);
 if(frozen.blueprintMode==='v3'&&frozen.protocolHash===undefined)frozen.protocolHash=V3_PROTOCOL_HASH;
 const scope=frozen.panelDelivery;
 if(scope){
  if(scope.salesAssetId===null||typeof scope.salesAssetId==='string'&&!scope.salesAssetId.trim())delete scope.salesAssetId;
  if(scope.salesAssetHash===null||typeof scope.salesAssetHash==='string'&&!scope.salesAssetHash.trim())delete scope.salesAssetHash;
 }
 validateProductionInput(frozen);
 return {...frozen,gatewayRecovery:frozen.gatewayRecovery
  ??(frozen.budget.routine&&!scope?.audience?'bounded':'none')};
}
export async function createProductionTask(input:ProductionInput,store?:TaskStore):Promise<ProductionTask>{
 input=freezeProductionInput(input);
 const run=createRun({projectId:input.projectId,sessionGeneration:await currentAgentSessionGeneration(input.projectId),backend:input.authorBackend??'api',provider:input.author.provider,model:input.author.model,askOnly:false});
 await flushRunPersistence(run);
 const now=Date.now(),task:ProductionTask={version:1,taskId:run.id,projectId:input.projectId,input:structuredClone(input),stage:'analysis',status:'queued',createdAt:now,updatedAt:now,sequence:0,
  feedbackUsed:false,repairs:0,completed:{},effects:{},attempts:{model:0,review:0,observation:0,tts:0,render:0}};
 // Continuations supply their own first-checkpoint publication transaction.
 // For ordinary starts, reclaim an exact committed checkpoint before dispatch.
 if(store)await store.save(task);
 else await saveProductionCheckpoint(productionTaskStore,task);
 return task;
}
async function checkedHumanBlueprint(task:ProductionTask){
 const key='project:'+task.projectId;
 const stored=await getStoredEntry(key);
 const doc=stored.found?runProjectMigrations(stored.value)?.doc:null;
 if(!doc||revisionOf(doc)!==task.projectRevision||doc.clipMentorAnalysis?.source.asset_id!==task.input.sourceAssetId)
  throw Error('human_blueprint_narration_revision_changed');
 if(task.blueprintOpinions&&!task.repairContext?.activeRepair?.pending_blueprint_feedback){
  const {blueprintOpinionDifferences}=await import('./production-blueprint-opinions');
  task.blueprintOpinions.differences=blueprintOpinionDifferences(task.blueprintOpinions,doc);
 }
 return {doc,guard:{key,digest:digestValue(stored.value)}};
}
export class ProductionCheckpointSuperseded extends Error {}
async function withProductionExecution(task:ProductionTask,work:(controller:AbortController)=>Promise<ProductionTask>){
 if(!supportsSpokenReview(task.input.blueprintGeneration?.spokenReview))
  throw Error('Unsupported saved production spoken review contract');
 const key=`${task.projectId}:${task.taskId}`;
 if(cancellations.has(key))throw new Error('Production task already running');
 const controller=new AbortController();
 cancellations.set(key,controller);
 try{return await work(controller);}finally{cancellations.delete(key);}
}
/** Canonical business state is an immutable checkpoint in the existing run/artifact ledger. */
export async function advanceProductionTask(task:ProductionTask,worker:StageWorker,store=productionTaskStore,now=()=>Date.now()):Promise<ProductionTask>{
 return withProductionExecution(task,controller=>advanceWithinExecution(task,worker,store,now,controller));
}
type OnExportPublished=(task:ProductionTask,signal:AbortSignal)=>Promise<void>;
async function advanceWithinExecution(task:ProductionTask,worker:StageWorker,store:TaskStore,now:()=>number,abort:AbortController,onExport?:OnExportPublished){
 if(blueprintRepairStopped(task)||['completed','cancelled'].includes(task.status)
  ||['awaiting_blueprint','awaiting_review'].includes(task.status)&&!abort.signal.aborted)return task;
 const published=async()=>{
  if(task.blueprintApproval&&task.input.panelDelivery?.audience){
   const {publishedProductionParent}=await import('./production-output-authority');
   await publishedProductionParent(task);
  }
 };
 let safeCheckpoint=structuredClone(task);
 const restoreSafe=()=>replaceProductionSnapshot(task,structuredClone(safeCheckpoint));
 const save=async()=>{
  await saveProductionCheckpoint(store,task);
  safeCheckpoint=structuredClone(task);
 };
 const publishStage=async(extraGuards?:EntryPreconditions,next=task)=>{
  try{
   const {productionParentControlGuards}=await import('./production-output-authority');
   if(store===productionTaskStore)await compactProductionCheckpoints(task);
   const parentGuards=task.blueprintApproval&&task.input.panelDelivery?.audience?await productionParentControlGuards(task):undefined;
   const guards=extraGuards?.length?[...parentGuards??[],...extraGuards]:parentGuards;
   check();
   await saveProductionCheckpoint(store,next,guards);
   if(next!==task)replaceProductionSnapshot(task,next);
   safeCheckpoint=structuredClone(task);
  }
  catch(error){
   const saved=await store.load(task.projectId,task.taskId).catch(()=>undefined);
   if(saved)safeCheckpoint=structuredClone(saved);
   restoreSafe();
   throw error;
  }
 };
 const deadline=productionDeadline(task);
 const timer=setTimeout(()=>abort.abort(new Error('Production deadline exceeded')),Math.max(0,deadline-now()));
 const check=()=>{
  abort.signal.throwIfAborted();
  if(now()>=deadline)throw new Error('Production deadline exceeded');
 };
 const checkPause=async()=>{
  if(store===productionTaskStore&&await pendingBlueprintPause(task))throw Error(operatorBlueprintPause);
 };
 const restorePausedCheckpoint=async(revision:unknown)=>{
  restoreSafe();
  // The worker may have saved a draft before returning its next repair proposal.
  if(typeof revision==='string'&&revision!==task.projectRevision
   &&(await loadOfflineStoredProject(task.projectId))?.revision===revision)task.projectRevision=revision;
 };
 const stopBeforeRepair=async(revision:unknown):Promise<never>=>{
  await restorePausedCheckpoint(revision);
  throw Error(operatorBlueprintPause);
 };
 const effects=createProductionStageEffects(task,{
  check,checkPause,published,save,
  pendingOperatorPause:store===productionTaskStore?()=>pendingBlueprintPause(task):undefined,
 });
 const ctx:StageContext={signal:abort.signal,...effects,assertCurrent:async()=>{
  check();
  await published();
  check();
 },
 async checkpointEditPublication(publication){
  if(task.stage!=='edit'||publication.repairEpoch!==task.repairs||publication.feedbackUsed!==task.feedbackUsed
    ||task.projectRevision!==undefined&&publication.baseRevision!==task.projectRevision)
   throw Error('production_edit_publication_binding_mismatch');
  task.editPublication=structuredClone(publication);
  await publishStage();
 },
 };
 let exportNotified=false;
 const notifySavedExport=async()=>{
  if(!onExport||exportNotified||!task.completed.export)return;
  exportNotified=true;
  await onExport(task,abort.signal);
  const current=await store.load(task.projectId,task.taskId);
  const content=(v:ProductionTask)=>{
   const {sequence:_,updatedAt:__,sharedProduction:___,input,...rest}=v;
   return digestValue({...rest,input:{...input,author:{...input.author,origin:''},reviewer:{...input.reviewer,origin:''}}});
  };
  if(content(current)!==content(safeCheckpoint))throw new ProductionCheckpointSuperseded('production_checkpoint_superseded');
  // Keep local origin rebinding and pending in-memory counter migrations.
  task.sequence=current.sequence;
  task.updatedAt=current.updatedAt;
  if(current.sharedProduction)task.sharedProduction=structuredClone(current.sharedProduction);
  else delete task.sharedProduction;
  safeCheckpoint=structuredClone(current);
 };
 try{
  await checkPause();
  if(task.stage==='export'||task.stage==='self_check'){
   check();
   await notifySavedExport();
  }
  check();
  if(task.input.panelDelivery?.blueprintQuality==='v1'){
   const {creatorRules,claimReview:_loadedClaimReview,analysisRegistration:_loadedAnalysisRegistration,revisitPolicy:_loadedRevisitPolicy,spokenReview:_loadedSpokenReview,...generation}=await loadedProductionGeneration;
   check();
   await published();
   check();
   const history=task.executionGenerations??[];
   const started=history.length||task.attempts.model>0||task.repairs>0||task.status!=='queued';
   const analysisRegistration=task.input.blueprintGeneration?.analysisRegistration;
   const revisitPolicy=task.input.blueprintGeneration?.revisitPolicy;
   const spokenReview=task.input.blueprintGeneration?.spokenReview;
   task.executionGenerations=[...history,{...generation,...(task.input.blueprintGeneration?.claimReview?{claimReview:task.input.blueprintGeneration.claimReview}:{}),...(analysisRegistration?{analysisRegistration}:{}),
    ...(revisitPolicy?{revisitPolicy}:{}),...(spokenReview?{spokenReview}:{}),
    ...(task.input.panelDelivery.creatorQuality==='v1'?{creatorRules:task.input.blueprintGeneration?.creatorRules??'creator-teaching-v2',loadedCreatorRules:creatorRules}:{}),checkpoint:task.sequence+1,repairEpoch:task.repairs,
    stage:task.stage,kind:started?'resume':'start'}];
  }
  task.status='running';
  delete task.error;
  await save();
  for(let index=PRODUCTION_STAGES.indexOf(task.stage);index<PRODUCTION_STAGES.length;){
   check();
   await checkPause();
   await published();
   check();
   task.stage=PRODUCTION_STAGES[index]!;
   if(task.completed[task.stage]){
    index++;
    continue;
   }
   const result=await worker(task,ctx);
   check();
   await published();
   check();
   let pauseGuard:EntryPreconditions|undefined;
   if((result.pause||result.repair)&&store===productionTaskStore&&canPauseBlueprint(task)){
    const key=pauseKey(task.projectId),entry=await getStoredEntry(key);
    if(pauseMarker(task,entry.value))await stopBeforeRepair(result.artifact.revision);
    if(result.repair)pauseGuard=[{key,digest:entry.found?digestValue(entry.value):null}];
   }
   const issue=result.artifact.blueprint_structure_issue;
   let structuralPause:string|undefined;
   if(!result.pause&&result.repair==='blueprint'&&pictureRepairFindings(issue).length){
    const saved=store===productionTaskStore?await loadOfflineStoredProject(task.projectId):null;
    const source=saved?.doc.clipMentorAnalysis?.source;
    const revision=typeof result.artifact.revision==='string'?result.artifact.revision:task.projectRevision;
    structuralPause=await structuralRepairPause(task,issue,source?.asset_id===task.input.sourceAssetId&&saved?.revision===revision
     ?source.sourceContentHash:undefined);
   }
   const transition=productionStageTransition(task,result,structuralPause);
   switch(transition.kind){
    case 'stop':
     replaceProductionSnapshot(task,transition.task);
     throw Error(transition.reason);
    case 'repair':
     try{await publishStage(pauseGuard,transition.task);}
     catch(error){
      if(pauseGuard&&await pendingBlueprintPause(task))await stopBeforeRepair(result.artifact.revision);
      throw error;
     }
     index=PRODUCTION_STAGES.indexOf(task.stage);
     continue;
    case 'advance':
     task.projectRevision=transition.revision;
   }
   if(!result.artifact||Object.keys(result.artifact).length===0)throw new Error('Stage has no verified artifact');
   let humanApprovalRequired=false;
   let reviewGuards:EntryPreconditions|undefined;
   if(task.input.humanBlueprintReview&&task.stage==='copy_review'){
    if(!task.projectRevision||result.artifact.revision!==task.projectRevision
     ||result.artifact.authorSelfCheck!=='passed'||(result.artifact.gate as {allowed?:boolean}|undefined)?.allowed!==true
     ||task.input.panelDelivery&&result.artifact.panelDeliveryVerified!==true)
     throw new Error('human_blueprint_verified_receipts_missing');
    humanApprovalRequired=!task.blueprintApproval||task.blueprintApproval.digest!==result.artifact.blueprint_digest
     ||typeof task.blueprintApproval.requirementsDigest!=='string'||task.blueprintApproval.requirementsDigest!==result.artifact.requirementsDigest;
    if(humanApprovalRequired&&task.blueprintApproval?.requirementsDigest===result.artifact.requirementsDigest
     &&task.blueprintApproval?.teachingBrief?.confirmedGroups?.length){
     const {doc,guard}=await checkedHumanBlueprint(task);
     const {confirmedProductionRefinement}=await import('./production-output-authority');
     const approvalGuard=await confirmedProductionRefinement(task,doc);
     if(approvalGuard){
      humanApprovalRequired=false;
      reviewGuards=[guard,approvalGuard];
     }
    }
    if(humanApprovalRequired&&task.blueprintOpinions&&!task.repairContext?.activeRepair?.pending_blueprint_feedback){
     const {guard}=await checkedHumanBlueprint(task);
     reviewGuards=[guard];
    }
   }
   task.completed[task.stage]={at:now(),artifact:result.artifact};
   if(task.stage==='edit')delete task.editPublication;
   if(task.stage==='blueprint'){
    delete task.blueprintRepairPublication;
    delete task.groupPlaybackPublication;
   }
   if(task.stage==='analysis'){
    delete task.teachingAnalysisPublication;
    task.repairContext=withoutNarrationRepair(task.repairContext);
   }
   if(task.stage==='copy_review'&&(result.artifact.gate as {allowed?:boolean}|undefined)?.allowed===true&&task.repairContext){
    task.repairContext=withoutReviewRepair(task.repairContext);
   }
   if(humanApprovalRequired){
    if(isPanelBlueprintDraft(task)&&task.completed.blueprint)
     Object.assign(task.completed.blueprint.artifact,result.artifact);
    delete task.endingEdit;
    if(task.editorDecisions?.staged?.reviewSubmitted){
     delete task.editorDecisions.staged;
     delete task.editorDecisions.change;
    }
    task.status='awaiting_blueprint';
    await publishStage(reviewGuards);
    break;
   }
   await publishStage(reviewGuards);
   if(task.stage==='export')await notifySavedExport();
   index++;
  }
  if(task.status==='running'){
   task.status='awaiting_review';
   await publishStage();
  }
  if(abort.signal.aborted&&String(abort.signal.reason).includes('cancelled by user'))abort.signal.throwIfAborted();
 }catch(error){
  if(error instanceof ProductionCheckpointSuperseded)throw error;
  const pausedError='Error: '+operatorBlueprintPause;
  let message=String(error);
  if(message!==pausedError&&!abort.signal.aborted&&now()<deadline
   &&store===productionTaskStore&&await pendingBlueprintPause(task)){
   await restorePausedCheckpoint(task.projectRevision);
   message=pausedError;
  }
  task.status=abort.signal.aborted&&String(abort.signal.reason).includes('cancelled by user')?'cancelled':'blocked';
  task.error=message.slice(0,1600);
  try{await save();}
  catch(persistenceError){task.error=`${task.error}; checkpoint_write_failed: ${String(persistenceError).slice(0,500)}; last persisted checkpoint is authoritative, do not resubmit unknown effects`;}
 }
 finally{clearTimeout(timer);}
 const run=await recoverServerRun(task.projectId,task.taskId);
 if(run){
  run.error=task.error??null;
  pushRunEvent(run,'production-stage',{stage:task.stage,status:task.status,attempts:task.attempts,error:task.error});
  await setRunStatus(run,['awaiting_blueprint','awaiting_review'].includes(task.status)?'awaiting-user':task.status==='cancelled'?'cancelled':'failed');
 }
 return task;
}
/** Keep recoverable checkpoints within the same server job and ownership window. */
export async function runProductionWithRecovery(task:ProductionTask,worker:StageWorker,
 reconcile:(task:ProductionTask)=>Promise<void>,store=productionTaskStore,prepare?:(signal:AbortSignal)=>Promise<boolean>,onExport?:OnExportPublished){
 return withProductionExecution(task,async controller=>{
  const advance=()=>advanceWithinExecution(task,worker,store,Date.now,controller,onExport);
  let deadline=productionDeadline(task);
  const armDeadline=()=>setTimeout(()=>controller.abort(new Error('Production deadline exceeded')),Math.max(0,deadline-Date.now()));
  let timer=armDeadline();
  try{
  if(blueprintRepairStopped(task)||['completed','cancelled','awaiting_blueprint','awaiting_review'].includes(task.status))return task;
  if(prepare){
   try{
    const checkPreparation=()=>{
     if(Date.now()>=deadline&&!controller.signal.aborted)controller.abort(new Error('Production deadline exceeded'));
     controller.signal.throwIfAborted();
    };
    checkPreparation();
    const ready=await prepare(controller.signal);
    checkPreparation();
    if(!ready)return task;
    if(task.sharedProduction?.workStartedAt!==undefined&&productionDeadline(task)!==deadline){
     clearTimeout(timer);
     deadline=productionDeadline(task);
     timer=armDeadline();
    }
   }catch(error){
    if(!controller.signal.aborted)throw error;
    // Preparation may have failed before it replaced the dispatch snapshot.
    // A cancellation or deadline cannot use that snapshot to write a new state.
    const saved=await store.load(task.projectId,task.taskId);
    Object.assign(task,saved);
    if(['awaiting_blueprint','awaiting_review'].includes(task.status)&&!String(controller.signal.reason).includes('cancelled by user'))return task;
    return advance();
   }
  }
  await advance();
  while(!task.endingEdit&&!task.editorDecisions?.staged?.reviewSubmitted&&task.status==='blocked'&&!(store===productionTaskStore&&await pendingBlueprintPause(task))
   &&!(task.input.blueprintMode==='v3'&&task.stage==='blueprint')
   &&!task.input.budget.firstPassOnly&&!blueprintRepairStopped(task)){
   const from={stage:task.stage,repairs:task.repairs};
   const stop=(reason:'cancelled_or_expired'|'checkpoint_unpersisted'|'no_verified_progress')=>recordProductionDecision(task,{scope:'recovery',action:'stop',reason,fromStage:from.stage,fromEpoch:from.repairs});
   if(controller.signal.aborted||Date.now()>=productionDeadline(task)){
    await stop('cancelled_or_expired');
    return advance();
   }
   if(task.error?.includes('checkpoint_write_failed:')){
    await stop('checkpoint_unpersisted');
    return task;
   }
   const repaired=structuredClone(task);
   try{
     if(task.blueprintApproval&&task.input.panelDelivery?.audience){
      const {publishedProductionParent}=await import('./production-output-authority');
      await publishedProductionParent(task);
     }
     await reconcile(repaired);
    }catch(error){
    if(controller.signal.aborted)return advance();
    task.error=`${task.error??'Production blocked'}; recovery: ${String(error).slice(0,500)}`.slice(0,1600);
    await saveProductionCheckpoint(store,task);
    return controller.signal.aborted?advance():task;
   }
   if(controller.signal.aborted)return advance();
   if(blueprintRepairStopped(repaired)){
    Object.assign(task,repaired);
    await saveProductionCheckpoint(store,task);
    return task;
   }
   if(!productionRecoveryProgress(repaired,from,PRODUCTION_STAGES)){
    await stop('no_verified_progress');
    return task;
   }
   invalidateReconciledProductionStages(repaired,from);
   Object.assign(task,repaired);
   await advance();
  }
  return task;
  }finally{clearTimeout(timer);}
 });
}

export async function cancelProductionTask(task:ProductionTask,store=productionTaskStore){
 if(['completed','cancelled'].includes(task.status))throw new Error('Task is already terminal');
 if(cancelActiveProductionTask(task.projectId,task.taskId))return {taskId:task.taskId,status:'cancelling'};
 const next={...structuredClone(task),status:'cancelled' as const};
 await saveProductionControl(task,next,store);
 Object.assign(task,next);
 return task;
}
