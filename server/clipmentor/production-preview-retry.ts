import { randomUUID } from 'node:crypto';
import type { ProductionTask } from './production-task';
import { parsePreviewTeachingJudgment, previewReviewRepairBlock } from './preview-review';
import {remainingProductionEffect} from './production-budget';
import { confirmedUnsubmittedGateway, uncertainPreviewSubmission } from './production-recovery';
import { PREVIEW_REVIEW_PROCESS_TIMEOUT_MS } from '../../shared/clipmentor-preview-deadline';
import {productionWorkDeadline} from './production-shared-clock';

// A single continuous review needs its own transport window even if production expired.
const reviewWindowMs = PREVIEW_REVIEW_PROCESS_TIMEOUT_MS + 60_000;

export function productionDeadline(task: ProductionTask) {
 const regular = productionWorkDeadline(task);
 const edit=task.endingEdit?{...task.endingEdit,reviewSubmitted:true}:task.editorDecisions?.staged;
 // Only a local copy check on a saved parent draft gets a fresh execution window.
 if(task.stage==='copy_review'&&edit?.reviewSubmitted&&edit.localCheckAt&&edit.revision===task.projectRevision
   &&task.input.humanBlueprintReview&&task.input.panelDelivery&&!task.input.panelDelivery.audience&&!task.blueprintApproval)
  return Math.max(regular,edit.localCheckAt+task.input.budget.maxElapsedMs);
 const retry = task.previewReviewRetry;
 return retry && task.stage === 'self_check' && task.completed.export?.artifact.renderId === retry.renderId
  ? Math.max(regular, retry.authorizedAt + reviewWindowMs) : regular;
}

function record(value:unknown):Record<string,unknown>|undefined{
 return value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : undefined;
}

function completedRejection(receipt:unknown){
 const row=record(receipt),result=record(row?.result),gate=record(row?.effective_review);
 const finish=result?.finish_reasons;
 if(row?.status==='completed'&&row.scope==='rendered_preview_continuous_review'&&row.full_film_accepted===false
  &&gate?.can_use_as_pass===false&&Array.isArray(finish)&&finish.length===1&&finish[0]==='STOP')return result;
}

export function isRetryablePreviewSchemaFailure(receipt:unknown):boolean{
 return !!completedRejection(receipt)&&previewReviewRepairBlock(receipt)==='preview_review_invalid_judgment_schema';
}

// Malformed counts do not authorize another charge. A single positive VIDEO entry rules out this failure.
function videoUsage(result:Record<string,unknown>|undefined){
 const usage=record(result?.usage);
 if(!usage)return 'unknown';
 const details=usage.promptTokensDetails;
 if(details===undefined)return 'missing';
 if(!Array.isArray(details))return 'unknown';
 for(const item of details){
  const part=record(item);
  if(typeof part?.modality!=='string')return 'unknown';
  if(part.modality!=='VIDEO')continue;
  if(typeof part.tokenCount!=='number'||!Number.isFinite(part.tokenCount))return 'unknown';
  if(part.tokenCount>0)return 'present';
 }
 return 'missing';
}

export function hasPreviewVideoTokens(receipt:Record<string,unknown>){
 return videoUsage(record(receipt.result))==='present';
}

function hasContentNegative(value:unknown):boolean{
 if(Array.isArray(value))return value.some(hasContentNegative);
 const row=record(value);
 if(!row)return false;
 return Object.entries(row).some(([key,v])=>{
  if(key==='issues'||key==='blockers')return Array.isArray(v)&&v.some(i=>typeof i==='string'&&/(?:^|:)not_supported$/u.test(i));
  if(key==='status'||key==='model_narrative'||key==='model_teaching'||key==='teaching_status')return v==='not_supported';
  return hasContentNegative(v);
 });
}

export function isRetryablePreviewMediaMissingFailure(receipt:unknown):boolean{
 const result=completedRejection(receipt);
 if(!result||videoUsage(result)!=='missing')return false;
 const transfer=record(result.media_transfer);
 const positiveBytes=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0;
 if(transfer?.mode!=='r2'||![transfer.confirmed_part_bytes,transfer.bytes].some(positiveBytes))return false;
 const issues=result.issues;
 if(!Array.isArray(issues)||!issues.some(i=>typeof i==='string'&&/(?:^|:)(?:insufficient_evidence|missing_front_back_evidence)$/u.test(i)))return false;
 const raw=typeof result.raw_public_judgment==='string'?parsePreviewTeachingJudgment(result.raw_public_judgment):undefined;
 return !hasContentNegative(raw)&&!hasContentNegative(result)&&!hasContentNegative(record(receipt)?.effective_review);
}

export function previewRetryKind(receipt:unknown){
 if(isRetryablePreviewSchemaFailure(receipt))return 'invalid_judgment_schema';
 if(isRetryablePreviewMediaMissingFailure(receipt))return 'upstream_media_missing';
}

function reviewEffects(task:ProductionTask){
 const prefix=`self_check:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:`;
 return Object.entries(task.effects).filter(([k,e])=>k.startsWith(prefix)&&['preview_review','review'].includes(e.kind));
}

// Recover the cause from the original saved effect even when the retry itself is checkpointed.
export function priorPreviewRetryKind(task:ProductionTask,operationId:string){
 const effect=reviewEffects(task).find(([,e])=>e.operationId===operationId)?.[1];
 return previewRetryKind(record(effect?.result)?.body);
}

export function chargedPreviewOffer(task:ProductionTask){
 const saved=task.completed.export?.artifact;
 if(task.stage!=='self_check'||task.status!=='blocked'||task.completed.self_check||!saved||saved.revision!==task.projectRevision
   ||typeof saved.videoSha256!=='string'||typeof saved.renderId!=='string'||remainingProductionEffect(task,'preview_review')<1)return;
 const existing=task.previewReviewRetry;
 if(existing?.renderId===saved.renderId&&(!existing.readOnly||Object.values(task.effects).some(e=>e.operationId===existing.operationId)))return;
 const effects=reviewEffects(task);
 const prior=effects.at(-1)?.[1];
 if(prior?.status!=='completed')return;
 const body=(prior.result as {body?:Record<string,unknown>}|undefined)?.body;
 const offer={priorOperationId:prior.operationId,videoSha256:saved.videoSha256,renderId:saved.renderId};
 if(body?.projectId!==task.projectId||body.operationId!==prior.operationId||body.videoSha256!==saved.videoSha256)return;
 // A completed automatic retry consumes the same opportunity as a paid manual retry.
 if(effects.slice(0,-1).some(([,e])=>previewRetryKind(record(e.result)?.body)))return;
 if(uncertainPreviewSubmission(body,prior.operationId,task.projectId,saved.videoSha256))
  return {...offer,kind:'uncertain_submission' as const};
 const kind=previewRetryKind(body);
 if(kind)return {...offer,kind};
}

export function authorizePreviewRetry(task: ProductionTask, request: Record<string, unknown>, videoSha256: string, now = Date.now()) {
 const saved = task.completed.export?.artifact;
 const existing=task.previewReviewRetry?.renderId===saved?.renderId?task.previewReviewRetry:undefined;
 if(task.stage!=='self_check'||task.status!=='blocked'||task.completed.self_check
  ||existing&&(request.priorOperationId!==existing.priorOperationId
   ||Object.values(task.effects).some(effect=>effect.operationId===existing.operationId))
  ||request.confirmed!==true||!saved||saved.revision!==task.projectRevision||typeof request.renderId!=='string'||request.renderId!==saved.renderId
  ||request.sequence!==task.sequence||!/^[a-f0-9]{64}$/.test(videoSha256)||request.videoSha256!==videoSha256
  ||typeof request.reason!=='string'||!request.reason.trim()||request.reason.length>500)
  throw Error('preview_retry_authority_mismatch');
 const previous=reviewEffects(task).at(-1)?.[1];
 const body=(previous?.result as {body?:Record<string,unknown>}|undefined)?.body;
 const interrupted=previous&&['reserved','failed'].includes(previous.status)&&previous.result===undefined;
 if(!previous||previous.operationId!==request.priorOperationId
  ||!interrupted&&(previous.status!=='completed'||!body||body.projectId!==task.projectId||body.operationId!==previous.operationId||body.videoSha256!==videoSha256
  ||body.scope!=='rendered_preview_continuous_review'||body.full_film_accepted!==false
  ||!(body.status==='failed'&&body.receipt_persisted===true
   ||body.status==='completed'&&(body.effective_review as {can_use_as_pass?:boolean}|undefined)?.can_use_as_pass===false
     &&previewReviewRepairBlock(body))))throw Error('preview_retry_receipt_not_reconciled');
 const paid=request.chargeConfirmed===true;
 if(paid){
  const offer=chargedPreviewOffer(task);
  if(!offer||offer.videoSha256!==videoSha256||offer.priorOperationId!==previous.operationId)throw Error('preview_retry_charge_not_allowed');
 }
 const mayReplace=!existing?.readOnly&&confirmedUnsubmittedGateway('preview_review',{body},previous.operationId,task.projectId);
 const next=structuredClone(task);
 next.previewReviewRetry={operationId:paid?randomUUID():existing?.operationId??randomUUID(),priorOperationId:previous.operationId,renderId:request.renderId,
  videoSha256,reason:request.reason.trim(),authorizedAt:now,...(paid?{chargeConfirmed:true as const}:mayReplace?{}:{readOnly:true as const})};
 next.status='queued';delete next.error;
 return next;
}

export function previewRetryReadback(task:ProductionTask,readback:Record<string,unknown>){
 const retry=task.previewReviewRetry;
 if(!retry||readback.projectId!==task.projectId||readback.operationId!==retry.priorOperationId||readback.videoSha256!==retry.videoSha256
  ||readback.scope!=='rendered_preview_continuous_review'||readback.full_film_accepted!==false)return 'stop';
 // A local timeout or a broken response says nothing about remote completion.
 // An uncertain submission requires separate billing consent and a matching persisted failure.
 if(readback.status==='failed'){
  if(retry.readOnly)return 'stop';
  if(retry.chargeConfirmed){
   const authorized=remainingProductionEffect(task,'preview_review')>0
    && uncertainPreviewSubmission(readback,retry.priorOperationId,task.projectId,retry.videoSha256);
   return authorized?'request':'stop';
  }
  return confirmedUnsubmittedGateway('preview_review',{body:readback},retry.priorOperationId,task.projectId)?'request':'stop';
 }
 if(readback.status!=='completed')return 'stop';
 if((readback.effective_review as {can_use_as_pass?:boolean}|undefined)?.can_use_as_pass===true||!previewReviewRepairBlock(readback))return 'reuse';
 if(retry.readOnly||!retry.chargeConfirmed||remainingProductionEffect(task,'preview_review')<1)return 'stop';
 const kind=previewRetryKind(readback);
 const previous=priorPreviewRetryKind(task,retry.priorOperationId);
 if(!kind||previous!==kind)return 'stop';
 return 'request';
}

export function unavailablePreviewReceiptReason(receipt:Record<string,unknown>){
 const transport=receipt.transport_diagnostic as {error_kind?:string;response_boundary?:string}|undefined;
 return transport?.error_kind==='curl_timeout'&&transport.response_boundary==='no_final_response_unattributed'
  ?'preview_review_timeout_unconfirmed':'preview_review_receipt_unavailable';
}
