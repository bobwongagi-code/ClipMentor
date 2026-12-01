import {randomUUID} from 'node:crypto';
import {sha256File} from '../../shared/node-content-hash';
import type {SourceVideoReceipt} from '../../shared/clipmentor-source-video';
import {copyReviewSubject} from '../../src/clipmentor/production-gate';
import type {ClipMentorAnalysis} from '../../src/clipmentor/analysis';
import {digestValue} from '../agent-runs/store-values';
import {isSafeUploadName,resolveUploadFile} from '../media-dir';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {productionWorkDeadline} from './production-shared-clock';
import {isPanelBlueprintDraft,type ProductionTask} from './production-task';
import {readSourceVideoReceipt,sourceVideoDependencies} from './source-video';
import {verifiedUnavailableSourceObservation} from './production-source-evidence';

type SavedProject=NonNullable<Awaited<ReturnType<typeof loadOfflineStoredProject>>>;

function localEvidenceNotes(value:unknown,analysis:ClipMentorAnalysis){
 const invalid=()=>Error('source_observation_continuation_local_evidence_invalid');
 if(!Array.isArray(value)||!value.length||value.length>8)throw invalid();
 const segments=new Set<string>();
 return value.map(note=>{
  const {segmentId,frameEvidenceId,sourceRangeSeconds,text}=note??{};
  if(typeof segmentId!=='string'||typeof frameEvidenceId!=='string'||typeof text!=='string'||!text.trim()||text.length>500
   ||!Array.isArray(sourceRangeSeconds)||sourceRangeSeconds.length!==2||!sourceRangeSeconds.every(Number.isFinite)||segments.has(segmentId))throw invalid();
  const [start,end]=sourceRangeSeconds;
  const breakdown=analysis.source_breakdown;
  const segment=breakdown?.segments.find(entry=>entry.segment_id===segmentId);
  const frame=analysis.evidence.find(entry=>entry.evidence_id===frameEvidenceId&&entry.kind==='source_frame');
  const observation=analysis.observations?.find(entry=>entry.observation_id===frame?.observation_id);
  if(!segment||!breakdown?.units.some(unit=>unit.explanation_segment_ids.includes(segmentId))
   ||start<segment.source_range_seconds[0]||end>segment.source_range_seconds[1]||start>=end
   ||frame?.call_status!=='succeeded'||typeof frame.time_seconds!=='number'||frame.time_seconds<start||frame.time_seconds>=end
   ||observation?.status!=='images_returned'||observation.source_hash!==analysis.source.sourceContentHash
   ||!observation.frame_evidence_ids.includes(frameEvidenceId))throw invalid();
  segments.add(segmentId);
  return {segmentId,evidence:{evidence_id:'local-visual-'+randomUUID(),kind:'visible_action' as const,
   text:text.trim(),status:'local_frame_sequence_check_not_independently_reviewed',source_range_seconds:[start,end] as [number,number],
   source_ids:[],supporting_evidence_ids:[frameEvidenceId],observation_id:observation.observation_id,
   observation_method:'local_original_frame_sequence',call_status:'succeeded' as const}};
 });
}

function stoppedBeforeIndependentReview(task:ProductionTask){
 return isPanelBlueprintDraft(task)&&task.stage==='blueprint'&&task.status==='blocked'
  &&!!task.completed.analysis&&!task.completed.blueprint&&!task.completed.copy_review&&task.attempts.review===0;
}

const observationEffects=(task:ProductionTask)=>Object.values(task.effects).filter(effect=>effect.kind==='observation');

async function boundSourceObservationDraft(task:ProductionTask,saved:SavedProject,priorOperationId:string){
 const effect=task.effects[`blueprint:initial:0:${priorOperationId}`];
 const prior=(effect?.result as {body?:{receipt?:SourceVideoReceipt}}|undefined)?.body?.receipt;
 const analysis=saved.doc.clipMentorAnalysis;
 const source=saved.doc.assets.find(asset=>asset.id===task.input.sourceAssetId);
 const looksLike502=(receipt:SourceVideoReceipt|undefined)=>receipt?.operationId===priorOperationId
  &&receipt.projectId===task.projectId&&receipt.status==='failed'&&receipt.phase==='gateway_request'
  &&receipt.upstream_http_status===502&&receipt.requestsAttempted===1&&receipt.receipt_persisted===true
  &&receipt.raw_response_available===false&&!receipt.result;
 if(effect?.kind!=='observation'||effect.status!=='completed'||effect.operationId!==priorOperationId||prior?.requestsSent!==1||prior.operationId!==priorOperationId
  ||!analysis||analysis.analysis_id!==`production:${task.taskId}`||analysis.source.asset_id!==source?.id||source?.kind!=='video'
  ||!source.sourceContentHash||source.sourceContentHash!==analysis.source.sourceContentHash)
  throw Error('source_observation_continuation_receipt_mismatch');
 const receipt=await readSourceVideoReceipt(priorOperationId,task.projectId,sourceVideoDependencies());
 if(receipt.status==='completed')throw Error('source_observation_continuation_original_result_available');
 const subject=await copyReviewSubject(saved.doc);
 const binding={revision:subject.revision,digest:subject.digest,units:subject.units.map(({unit_id,candidate_id})=>({unit_id,candidate_id}))};
 const name=source.src.startsWith('/media/uploads/')?source.src.slice('/media/uploads/'.length):'';
 const truncated=receipt.error==='source_observation_output_truncated'&&verifiedUnavailableSourceObservation(prior,receipt,
  {projectId:task.projectId,sourceHash:source.sourceContentHash,revision:analysis.revision});
 if(!(looksLike502(prior)&&looksLike502(receipt)||truncated)||receipt.source_hash!==source.sourceContentHash||prior.source_hash!==receipt.source_hash
  ||digestValue(prior?.subject)!==digestValue(binding)||digestValue(receipt.subject)!==digestValue(binding)
  ||analysis.revision!==subject.revision||!isSafeUploadName(name))
  throw Error('source_observation_continuation_draft_mismatch');
 return {analysis,receipt,name,truncated};
}

/** A bound saved draft stays viewable after its execution window expires. */
export async function readableSourceObservationDraft(task:ProductionTask,saved:SavedProject){
 if(!stoppedBeforeIndependentReview(task))return false;
 const effects=observationEffects(task);
 const continuation=task.sourceObservationContinuation;
 if(!effects.length||task.attempts.observation!==effects.length)return false;
 let operations:string[];
 if(!continuation&&observationDraftError(task.error)&&effects.length===1){
  operations=[effects[0].operationId];
 }else if(task.error==='Error: source_observation_continuation_repeated_502'&&continuation?.operationId
  &&continuation.priorOperationId!==continuation.operationId&&effects.length===2){
  operations=[continuation.priorOperationId,continuation.operationId];
 }else return false;
 return Promise.all(operations.map(id=>boundSourceObservationDraft(task,saved,id))).then(()=>true,()=>false);
}

const observationDraftError=(error:unknown)=>error==='Error: source_observation_failed_or_unknown'
 ||error==='Error: source_observation_output_truncated';

/** Bind a single explicit continuation to the draft behind an unavailable observation. */
export async function authorizeSourceObservationContinuation(task:ProductionTask,request:Record<string,unknown>,saved:SavedProject){
 const {sequence,revision,priorOperationId,reason,confirmed}=request;
 const useLocalEvidence=request.action==='continue_blueprint_with_local_evidence';
 const budget=task.input.budget;
 if(!stoppedBeforeIndependentReview(task)||!observationDraftError(task.error)
  ||task.attempts.observation!==1||!budget.firstPassOnly||budget.maxRepairs!==0
  ||task.repairs!==0||task.sourceObservationContinuation
  ||(!useLocalEvidence&&task.attempts.observation>=budget.observation)||(!useLocalEvidence&&request.localEvidence!==undefined)
  ||confirmed!==true||sequence!==task.sequence||revision!==saved.revision
  ||typeof priorOperationId!=='string'||typeof reason!=='string'||!reason.trim()||reason.length>500
  ||Date.now()>=productionWorkDeadline(task))throw Error('source_observation_continuation_not_available');
 if(observationEffects(task).length!==1)throw Error('source_observation_continuation_receipt_mismatch');
 const {analysis,receipt,name,truncated}=await boundSourceObservationDraft(task,saved,priorOperationId);
 if(truncated&&!useLocalEvidence)throw Error('source_observation_continuation_not_available');
 const file=resolveUploadFile(name);
 if(!file||await sha256File(file)!==receipt.source_hash)throw Error('source_observation_continuation_draft_mismatch');
 if(Date.now()>=productionWorkDeadline(task))throw Error('source_observation_continuation_not_available');
 const next=structuredClone(task);
 next.projectRevision=saved.revision;
 const authority={priorOperationId,analysisRevision:analysis.revision,reason:reason.trim()};
 next.sourceObservationContinuation=useLocalEvidence
  ?{...authority,localEvidence:localEvidenceNotes(request.localEvidence,analysis)}:{...authority,operationId:randomUUID()};
 next.status='queued';
 delete next.error;
 return next;
}
