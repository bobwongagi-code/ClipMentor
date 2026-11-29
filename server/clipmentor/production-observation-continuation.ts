import {randomUUID} from 'node:crypto';
import {sha256File} from '../../shared/node-content-hash';
import type {SourceVideoReceipt} from '../../shared/clipmentor-source-video';
import {copyReviewSubject} from '../../src/clipmentor/production-gate';
import {digestValue} from '../agent-runs/store-values';
import {isSafeUploadName,resolveUploadFile} from '../media-dir';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {productionWorkDeadline} from './production-shared-clock';
import {isPanelBlueprintDraft,type ProductionTask} from './production-task';
import {readSourceVideoReceipt,sourceVideoDependencies} from './source-video';

/** Authorize one observation on the exact draft that the failed request already inspected. */
export async function authorizeSourceObservationContinuation(task:ProductionTask,request:Record<string,unknown>,
 saved:NonNullable<Awaited<ReturnType<typeof loadOfflineStoredProject>>>){
 const {sequence,revision,priorOperationId,reason,confirmed}=request;
 const budget=task.input.budget;
 if(!isPanelBlueprintDraft(task)||task.stage!=='blueprint'||task.status!=='blocked'
  ||!budget.firstPassOnly||budget.maxRepairs!==0||task.repairs!==0||task.sourceObservationContinuation
  ||task.error!=='Error: source_observation_failed_or_unknown'||!task.completed.analysis||task.completed.blueprint||task.completed.copy_review
  ||task.attempts.observation!==1||task.attempts.observation>=budget.observation||task.attempts.review!==0
  ||confirmed!==true||sequence!==task.sequence||revision!==saved.revision
  ||typeof priorOperationId!=='string'||typeof reason!=='string'||!reason.trim()||reason.length>500
  ||Date.now()>=productionWorkDeadline(task))throw Error('source_observation_continuation_not_available');
 const effect=task.effects[`blueprint:initial:0:${priorOperationId}`];
 const prior=(effect?.result as {body?:{receipt?:SourceVideoReceipt}}|undefined)?.body?.receipt;
 const analysis=saved.doc.clipMentorAnalysis;
 const source=saved.doc.assets.find(asset=>asset.id===task.input.sourceAssetId);
 const looksLike502=(receipt:SourceVideoReceipt|undefined)=>receipt?.operationId===priorOperationId
  &&receipt.projectId===task.projectId&&receipt.status==='failed'&&receipt.phase==='gateway_request'
  &&receipt.upstream_http_status===502&&receipt.requestsAttempted===1&&receipt.receipt_persisted===true
  &&receipt.raw_response_available===false&&!receipt.result;
 if(effect?.kind!=='observation'||effect.status!=='completed'||effect.operationId!==priorOperationId||prior?.requestsSent!==1||!looksLike502(prior)
  ||!analysis||analysis.analysis_id!==`production:${task.taskId}`||analysis.source.asset_id!==source?.id||source?.kind!=='video'
  ||!source.sourceContentHash||source.sourceContentHash!==analysis.source.sourceContentHash
  ||Object.values(task.effects).filter(entry=>entry.kind==='observation').length!==1)
  throw Error('source_observation_continuation_receipt_mismatch');
 const receipt=await readSourceVideoReceipt(priorOperationId,task.projectId,sourceVideoDependencies());
 if(receipt.status==='completed')throw Error('source_observation_continuation_original_result_available');
 const subject=await copyReviewSubject(saved.doc);
 const binding={revision:subject.revision,digest:subject.digest,units:subject.units.map(({unit_id,candidate_id})=>({unit_id,candidate_id}))};
 const name=source.src.startsWith('/media/uploads/')?source.src.slice('/media/uploads/'.length):'';
 const file=isSafeUploadName(name)?resolveUploadFile(name):undefined;
 if(!looksLike502(receipt)||receipt.source_hash!==source.sourceContentHash||prior?.source_hash!==receipt.source_hash
  ||digestValue(prior?.subject)!==digestValue(binding)||digestValue(receipt.subject)!==digestValue(binding)
  ||analysis.revision!==subject.revision||!file||await sha256File(file)!==receipt.source_hash)
  throw Error('source_observation_continuation_draft_mismatch');
 if(Date.now()>=productionWorkDeadline(task))throw Error('source_observation_continuation_not_available');
 const next=structuredClone(task);
 next.projectRevision=saved.revision;
 next.sourceObservationContinuation={operationId:randomUUID(),priorOperationId,analysisRevision:analysis.revision,reason:reason.trim()};
 next.status='queued';
 delete next.error;
 return next;
}
