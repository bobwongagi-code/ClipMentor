import {createHash} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {loadAgentArtifact,storeAgentArtifact} from '../../src/persist/agentRuntimeStore';
import {compactProductionTaskHistory,findArchivedProductionGatewayDecision} from './production-task-history';
import {recoverProductionGateway,type GatewayRecoveryDecision} from './production-recovery';
import type {openHeadlessEditor} from './headless-editor';
import type {ProductionTask,StageContext} from './production-types';

/** Use the existing artifact contract, including its 20-character ID bound. */
export function productionGatewayDecisionArtifact(task:ProductionTask,revision:string,kind:'review'|'preview_review'|'observation',
 decision:GatewayRecoveryDecision,remaining:number){
 const body=JSON.stringify({type:'clipmentor-gateway-recovery/v1',taskId:task.taskId,stage:task.stage,
  revision,decision,remaining,hardLimit:task.input.budget[kind]??0});
 const sha=createHash('sha256').update(body).digest('hex');
 return {version:1 as const,artifactId:'g_'+sha.slice(0,18),projectId:task.projectId,runId:task.taskId,
  kind:'checkpoint-source' as const,toolName:'clipmentor-gateway-recovery',body,bodySha256:sha,
  originalBytes:Buffer.byteLength(body),originalChars:body.length,createdAt:Date.now(),redacted:false,binaryOmitted:false};
}
/** Re-reading a live or losslessly archived decision is not another write.
 * Diagnostics retain the existing quota; they cannot crowd out task checkpoints. */
export async function persistProductionGatewayDecision(record:ReturnType<typeof productionGatewayDecisionArtifact>,
 deps:{store:typeof storeAgentArtifact;load:typeof loadAgentArtifact;archived?:typeof findArchivedProductionGatewayDecision;compact?:typeof compactProductionTaskHistory}=
 {store:storeAgentArtifact,load:loadAgentArtifact,archived:findArchivedProductionGatewayDecision,compact:compactProductionTaskHistory}){
 let envelope;try{envelope=JSON.parse(record.body);}catch{throw Error('gateway_recovery_decision_not_saved');}
 if(envelope?.type!=='clipmentor-gateway-recovery/v1'||envelope.taskId!==record.runId)throw Error('gateway_recovery_decision_not_saved');
 const matches=(existing:Awaited<ReturnType<typeof loadAgentArtifact>>)=>!!existing&&existing.projectId===record.projectId&&existing.runId===record.runId&&existing.kind===record.kind
  &&existing.toolName===record.toolName&&existing.bodySha256===record.bodySha256&&existing.body===record.body
  &&existing.originalBytes===record.originalBytes&&existing.originalChars===record.originalChars
  &&existing.redacted===record.redacted&&existing.binaryOmitted===record.binaryOmitted;
 const existing=await deps.load(record.projectId,record.artifactId)??await deps.archived?.(record);
 if(existing){if(!matches(existing))throw Error('gateway_recovery_decision_not_saved');return;}
 if(deps.compact)for(let batch=0;batch<64&&await deps.compact(record.projectId,record.runId);batch++){ /* existing lossless low-water mark */ }
 if(await deps.store(record))return;
 const saved=await deps.load(record.projectId,record.artifactId)??await deps.archived?.(record);
 if(!matches(saved??null))throw Error('gateway_recovery_decision_not_saved');
}
export function createProductionGatewayEffects(
 task:ProductionTask,stage:StageContext,editor:Awaited<ReturnType<typeof openHeadlessEditor>>,
){
 const recordGatewayDecision=(kind:'review'|'preview_review'|'observation',decision:GatewayRecoveryDecision)=>
  persistProductionGatewayDecision(productionGatewayDecisionArtifact(task,editor.revision,kind,decision,stage.remaining?.(kind)??0));
 const executeWithRecovery=(name:string,args:Record<string,unknown>,id:string)=>{
  const execute=(next:Record<string,unknown>)=>editor.execute(name,next,id);
  if(!task.input.humanBlueprintReview&&task.input.gatewayRecovery!=='bounded')return execute(args);
  const kind=name==='request_clipmentor_copy_review'?'review':name==='review_clipmentor_preview'?'preview_review':'observation';
  return recoverProductionGateway(name,args,task.projectId,next=>!stage.signal.aborted&&((stage.remaining?.(kind)??0)>0||stage.hasEffect?.(kind,next)===true),
   execute,ms=>sleep(ms,undefined,{signal:stage.signal}),task.input.budget.routine?(task.input.budget[kind]??0):2,{
    // Old explicitly bounded/no-retry batches are not migrated into automatic recovery.
    allowRetry:kind!=='observation'&&task.input.gatewayRecovery==='bounded'&&!task.input.budget.firstPassOnly,
    ...(name==='request_clipmentor_copy_review'?{}:{readOriginal:(operationId:string)=>
     name==='observe_clipmentor_source_video'
      ?editor.execute('read_clipmentor_source_video',{operationId},'gateway-read:'+operationId)
      :editor.execute('review_clipmentor_preview',{action:'read',operationId,videoSha256:args.videoSha256},'gateway-read:'+operationId)}),
    recordDecision:decision=>recordGatewayDecision(kind,decision),
   });
 };
 const operation=(scope:string)=>{
  const hash=createHash('sha256').update(
   `${task.taskId}:${task.stage}:${task.repairs}:${task.feedbackUsed}:${scope}`,
  ).digest('hex');
  return `${hash.slice(0,8)}-${hash.slice(8,12)}-4${hash.slice(13,16)}-8${hash.slice(17,20)}-${hash.slice(20,32)}`;
 };
 return {executeWithRecovery,operation,recordGatewayDecision};
}
