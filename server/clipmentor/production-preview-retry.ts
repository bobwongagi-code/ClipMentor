import { randomUUID } from 'node:crypto';
import type { ProductionTask } from './production-task';
import { previewReviewRepairBlock } from './preview-review';
import {remainingProductionEffect} from './production-budget';
import { confirmedUnsubmittedGateway, uncertainPreviewSubmission } from './production-recovery';
import { PREVIEW_REVIEW_PROCESS_TIMEOUT_MS } from '../../shared/clipmentor-preview-deadline';
import {productionWorkDeadline} from './production-shared-clock';

// A single continuous review needs its own transport window even if production expired.
const reviewWindowMs = PREVIEW_REVIEW_PROCESS_TIMEOUT_MS + 60_000;

export function productionDeadline(task: ProductionTask) {
 const regular = productionWorkDeadline(task);
 const edit=task.editorDecisions?.staged;
 // Only a local copy check on a saved parent draft gets a fresh execution window.
 if(task.stage==='copy_review'&&edit?.reviewSubmitted&&edit.localCheckAt&&edit.revision===task.projectRevision
   &&task.input.humanBlueprintReview&&task.input.panelDelivery&&!task.input.panelDelivery.audience&&!task.blueprintApproval)
  return Math.max(regular,edit.localCheckAt+task.input.budget.maxElapsedMs);
 const retry = task.previewReviewRetry;
 return retry && task.stage === 'self_check' && task.completed.export?.artifact.renderId === retry.renderId
  ? Math.max(regular, retry.authorizedAt + reviewWindowMs) : regular;
}

export function isRetryablePreviewSchemaFailure(receipt:unknown):boolean{
 if(!receipt||typeof receipt!=='object'||Array.isArray(receipt))return false;
 const row=receipt as Record<string,unknown>;
 const gate=row.effective_review as {can_use_as_pass?:boolean}|undefined;
 const finish=(row.result as {finish_reasons?:unknown}|undefined)?.finish_reasons;
 return row.status==='completed'&&row.scope==='rendered_preview_continuous_review'&&row.full_film_accepted===false
  &&gate?.can_use_as_pass===false&&previewReviewRepairBlock(row)==='preview_review_invalid_judgment_schema'
  &&Array.isArray(finish)&&finish.length===1&&finish[0]==='STOP';
}

export function chargedPreviewOffer(task:ProductionTask){
 const saved=task.completed.export?.artifact;
 if(task.stage!=='self_check'||task.status!=='blocked'||task.completed.self_check||!saved||saved.revision!==task.projectRevision
   ||typeof saved.videoSha256!=='string'||typeof saved.renderId!=='string'||remainingProductionEffect(task,'preview_review')<1)return;
 const existing=task.previewReviewRetry;
 if(existing?.renderId===saved.renderId&&(!existing.readOnly||Object.values(task.effects).some(e=>e.operationId===existing.operationId)))return;
 const prefix=`self_check:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:`;
 const prior=Object.entries(task.effects).filter(([k,e])=>k.startsWith(prefix)&&['preview_review','review'].includes(e.kind)).at(-1)?.[1];
 if(prior?.status!=='completed')return;
 const body=(prior.result as {body?:Record<string,unknown>}|undefined)?.body;
 const offer={priorOperationId:prior.operationId,videoSha256:saved.videoSha256,renderId:saved.renderId};
 if(uncertainPreviewSubmission(body,prior.operationId,task.projectId,saved.videoSha256))
  return {...offer,kind:'uncertain_submission' as const};
 if(body?.projectId===task.projectId&&body.operationId===prior.operationId&&body.videoSha256===saved.videoSha256
   &&isRetryablePreviewSchemaFailure(body))return {...offer,kind:'invalid_judgment_schema' as const};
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
 const prefix=`self_check:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:`;
 const previous=Object.entries(task.effects).filter(([key,effect])=>
  key.startsWith(prefix)&&['preview_review','review'].includes(effect.kind)).at(-1)?.[1];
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
 if(!retry.readOnly&&retry.chargeConfirmed&&remainingProductionEffect(task,'preview_review')>0
   &&isRetryablePreviewSchemaFailure(readback))return 'request';
 return 'stop';
}

export function unavailablePreviewReceiptReason(receipt:Record<string,unknown>){
 const transport=receipt.transport_diagnostic as {error_kind?:string;response_boundary?:string}|undefined;
 return transport?.error_kind==='curl_timeout'&&transport.response_boundary==='no_final_response_unattributed'
  ?'preview_review_timeout_unconfirmed':'preview_review_receipt_unavailable';
}
