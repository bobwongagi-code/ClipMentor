import type {SourceVideoReceipt,SourceVideoRequest,SourceVideoTask} from '../../shared/clipmentor-source-video';
import {invalidateChangedReviews,isClipMentorAnalysis} from '../../src/clipmentor/analysis';
import {copyReviewSubject,copyTeachingPacketFromDoc} from '../../src/clipmentor/production-gate';
import {copyPreparationReady} from '../../src/clipmentor/source-breakdown';
import type {ProjectDoc} from '../../src/editor/types';
import {digestValue} from '../agent-runs/store-values';
import type {openHeadlessEditor} from './headless-editor';
import type {createProductionGatewayEffects} from './production-gateway-effects';
import type {productionLocalSpeech} from './production-local-speech';
import {prepareProductionBlueprint,productionBlueprintReadiness} from './production-readiness';
import {
 completedSourceEvidenceOperations,importProductionSourceEvidence,productionReviewObservation,
 productionSourceObservationAllowed,verifiedUnavailableSourceObservation,
} from './production-source-evidence';
import type {ProductionTask,StageResult} from './production-types';
import {readSourceVideoReceipt,recoverSourceVideoReceipt,sourceVideoDependencies} from './source-video';

type Editor=Awaited<ReturnType<typeof openHeadlessEditor>>;
type GatewayEffects=ReturnType<typeof createProductionGatewayEffects>;
type SourceAnalysis=NonNullable<ProjectDoc['clipMentorAnalysis']>;

export async function mergedSourceEvidence(
 task:ProductionTask,before:SourceAnalysis,savedAudit?:SourceAnalysis['audit'],
){
 let next=before;
 for(const id of completedSourceEvidenceOperations(task)){
  const receipt=await readSourceVideoReceipt(id,task.projectId,sourceVideoDependencies());
  const at=savedAudit?.find(entry=>entry.action==='import_source_video_evidence'&&entry.target_id===id&&entry.revision===next.revision+1)?.at;
  if(savedAudit&&at===undefined)continue;
  next=importProductionSourceEvidence(next,receipt,task.projectId,at)??next;
 }
 return next===before?undefined:next;
}

export async function saveSourceEvidence(task:ProductionTask,editor:Editor,next:ProjectDoc['clipMentorAnalysis']|null){
 if(!next)return false;
 await invalidateChangedReviews(next);
 const withEvidence={...editor.getDoc(),clipMentorAnalysis:next};
 if(!isClipMentorAnalysis(next)||!copyPreparationReady(withEvidence))
  throw new Error('source_evidence_import_did_not_validate');
 editor.context.commands.applyDoc(withEvidence);
 await editor.commit();
 task.projectRevision=editor.revision;
 return true;
}

export async function resumeSourceObservation(
 task:ProductionTask,editor:Editor,panelDraft:boolean,
 continuation:NonNullable<ProductionTask['sourceObservationContinuation']>,executeWithRecovery:GatewayEffects['executeWithRecovery'],
):Promise<StageResult>{
 const doc=editor.getDoc(),analysis=doc.clipMentorAnalysis!;
 if(!panelDraft||!task.input.budget.firstPassOnly||task.input.budget.maxRepairs!==0||task.repairs!==0
  ||!task.projectRevision||analysis.revision!==continuation.analysisRevision)
  throw Error('source_observation_continuation_draft_mismatch');
 if(continuation.localEvidence){
  const next=structuredClone(analysis);
  for(const {segmentId,evidence} of continuation.localEvidence){
   const segment=next.source_breakdown?.segments.find(item=>item.segment_id===segmentId);
   if(!segment||next.evidence.some(item=>item.evidence_id===evidence.evidence_id))throw Error('source_observation_continuation_local_evidence_invalid');
   next.evidence.push(evidence);
   segment.visible_evidence_ids.push(evidence.evidence_id);
  }
  next.revision++;
  next.audit.push({revision:next.revision,action:'attach_local_visual_evidence',target_id:continuation.priorOperationId,
   actor:{operator:'task_operator',executor:'production_host',instruction:'attach authorized local original-frame observations',identity:'local_declared_not_authenticated'},
   at:Date.now(),reason:continuation.reason});
  await prepareProductionBlueprint({...doc,clipMentorAnalysis:next});
  // The ordinary project commit also saves the untouched pre-evidence draft as a version.
  await saveSourceEvidence(task,editor,next);
  return {artifact:{revision:editor.revision,analysisRevision:next.revision,
   priorSourceObservationOperation:continuation.priorOperationId,
   localSourceEvidenceIds:continuation.localEvidence.map(({evidence})=>evidence.evidence_id),semantic_quality:'not_certified_by_structure'}};
 }
 const {subject}=await prepareProductionBlueprint(doc);
 const result=await executeWithRecovery('observe_clipmentor_source_video',{
  operationId:continuation.operationId,maxRequests:1,expectedRevision:analysis.revision,
 },'source-observation-continuation') as {ok?:boolean;current_binding?:string;receipt?:SourceVideoReceipt};
 if(result.ok!==true||result.current_binding!=='current')
  throw Error(result.receipt?.upstream_http_status===502?'source_observation_continuation_repeated_502':'source_observation_continuation_failed');
 const receipt=await readSourceVideoReceipt(continuation.operationId,task.projectId,sourceVideoDependencies());
 if(receipt.status!=='completed'||receipt.result?.validation.status!=='valid'||receipt.result.source_hash!==analysis.source.sourceContentHash
  ||receipt.subject.revision!==subject.revision||receipt.subject.digest!==subject.digest)
  throw Error('source_observation_continuation_result_unverified');
 // Import neutral evidence before the normal copy-review stage, so it can
 // review the saved draft without returning it to the author.
 await saveSourceEvidence(task,editor,importProductionSourceEvidence(analysis,receipt,task.projectId));
 return {artifact:{revision:editor.revision,analysisRevision:editor.getDoc().clipMentorAnalysis!.revision,
  blueprintReadiness:await productionBlueprintReadiness(editor.getDoc(),task.input.voice),sourceObservationOperation:receipt.operationId,
  semantic_quality:'not_certified_by_structure'}};
}

export async function prepareSourceObservation(
 task:ProductionTask,editor:Editor,panelDraft:boolean,sourceHash:string|null,
 localSpeech:Awaited<ReturnType<typeof productionLocalSpeech>>|undefined,executeWithRecovery:GatewayEffects['executeWithRecovery'],
){
 // A cold worker can see the settled effect before the next stage checkpoint.
 // Restore the no-dispatch fence from the original durable receipt.
 async function recoverUnavailableObservation(value:unknown,expectedOperation:unknown):Promise<string|undefined>{
  const receipt=(value as {receipt?:SourceVideoReceipt}|undefined)?.receipt;
  if(!panelDraft||!receipt||receipt.operationId!==expectedOperation||receipt.status!=='failed')return;
  const saved=await readSourceVideoReceipt(receipt.operationId,task.projectId,sourceVideoDependencies()).catch(()=>null);
  if(!verifiedUnavailableSourceObservation(receipt,saved,{projectId:task.projectId,sourceHash,revision:editor.getDoc().clipMentorAnalysis!.revision}))return;
  task.sourceObservationUnavailableOperation=receipt.operationId;
  return receipt.operationId;
 }
 if(panelDraft&&!task.sourceObservationUnavailableOperation){
  for(const effect of Object.values(task.effects)){
   if(effect.kind==='observation'&&effect.status==='completed'&&await recoverUnavailableObservation((effect.result as {body?:unknown}|undefined)?.body,effect.operationId))break;
  }
 }
 const requestObservation=async(args:Record<string,unknown>,id:string)=>{
  if(task.sourceObservationUnavailableOperation)return {status:'source_observation_unavailable',
   operationId:task.sourceObservationUnavailableOperation,observation_submitted:false,local_speech:localSpeech};
  const result=await executeWithRecovery('observe_clipmentor_source_video',args,id);
  const unavailable=await recoverUnavailableObservation(result,args.operationId);
  if(!unavailable)return result;
  return {status:'source_observation_unavailable',operationId:unavailable,local_speech:localSpeech,
   instruction:'保留原观察失败回执。继续用本地抽帧和机器听写候选完成蓝图。未知内容留空或收窄；不要再次提交连续观察。',production_approved:false};
 };
 return requestObservation;
}

export async function sourceObservationForAuthor({
 task,doc,findPrevious,allowRecovery,requestObservation,operation,
}:{
 task:ProductionTask;doc:ProjectDoc;findPrevious:boolean;allowRecovery:boolean;
 requestObservation:Awaited<ReturnType<typeof prepareSourceObservation>>;operation:GatewayEffects['operation'];
}){
 const a=doc.clipMentorAnalysis!;
 const evidenceTask=productionReviewObservation(doc,task);
 let priorSourceOperation:string|undefined;
 let currentSourceOperation:string|undefined;
 if(findPrevious){
  const dependencies=sourceVideoDependencies();
  for(const effect of Object.values(task.effects).reverse()){
   if(effect.kind!=='observation'||effect.status!=='completed')continue;
   const receipt=await readSourceVideoReceipt(effect.operationId,task.projectId,dependencies).catch(()=>null);
   if(receipt?.result?.validation.status==='valid'&&receipt.source_hash===a.source.sourceContentHash){
    priorSourceOperation??=receipt.operationId;
    if(evidenceTask&&receipt.subject.revision===a.revision&&receipt.subject.digest===a.production_copy_review?.content_digest
     &&digestValue(receipt.observation_task??null)===digestValue(evidenceTask)){
     currentSourceOperation=receipt.operationId;break;
    }
   }
  }
 }
 const recoveryTask=allowRecovery&&task.stage==='blueprint'&&!task.sourceObservationUnavailableOperation?(task.repairContext?.activeRepair?.source_observation_recovery
  ??(!currentSourceOperation&&productionSourceObservationAllowed(task)?evidenceTask:undefined)):undefined;
 let recoveredSourceOperation:string|undefined=currentSourceOperation;
 if(recoveryTask){
  const observed=await requestObservation({
   operationId:operation('source-boundary-context-recovery'),maxRequests:1,expectedRevision:a.revision,
   observationTask:recoveryTask,
  },'source-boundary-context-recovery') as {ok?:boolean;operationId?:string;current_binding?:string;error?:string;receipt?:SourceVideoReceipt};
  if(observed.ok===true&&observed.current_binding==='current'&&observed.operationId){
   recoveredSourceOperation=observed.operationId;
  }else if(observed.receipt?.validation?.issues.length===1
   &&observed.receipt.validation.issues[0]?.code==='missing_task_observation'){
   const asset=doc.assets.find(item=>item.id===a.source.asset_id);
   const subject=await copyReviewSubject(doc);
   if(!asset||!a.source.sourceContentHash||asset.sourceContentHash!==a.source.sourceContentHash)
    throw new Error('source_recovery_asset_binding_mismatch');
   const request:SourceVideoRequest={operationId:observed.receipt.operationId,maxRequests:1,projectId:task.projectId,authorRunId:task.taskId,
    source:{src:asset.src,hash:a.source.sourceContentHash,fps:a.source.fps,duration:a.source.duration_seconds},
    subject:{revision:subject.revision,digest:subject.digest,units:subject.units.map(({unit_id,candidate_id})=>({unit_id,candidate_id}))},
    packet:await copyTeachingPacketFromDoc(doc),observationTask:recoveryTask as SourceVideoTask};
   const revalidated=await recoverSourceVideoReceipt(request,undefined,sourceVideoDependencies());
   if(revalidated.validation?.status!=='valid'||!revalidated.result)throw new Error('source_recovery_validation_failed');
   recoveredSourceOperation=revalidated.operationId;
  }else if(!task.sourceObservationUnavailableOperation)throw new Error(`原片观察仍未取得有效回执（${observed.receipt?.error??observed.error??'unknown'}）`);
 }
 if(recoveredSourceOperation){
  const savedObservation=await readSourceVideoReceipt(recoveredSourceOperation,task.projectId,sourceVideoDependencies());
  if(savedObservation?.result?.validation.status!=='valid'||savedObservation.source_hash!==a.source.sourceContentHash
   ||savedObservation.subject.revision!==a.revision)throw new Error('source_observation_saved_binding_mismatch');
 }
 return {priorSourceOperation,recoveredSourceOperation};
}
