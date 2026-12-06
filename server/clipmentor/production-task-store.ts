import {createHash,randomUUID} from 'node:crypto';
import {loadAgentArtifact,loadAgentRuntimeSidecar,storeAgentArtifact} from '../../src/persist/agentRuntimeStore';
import {digestValue} from '../agent-runs/store-values';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {
 compactProductionTaskHistory,decodePublishedProductionCheckpoint,loadPublishedProductionCheckpoint,
 newestProductionCheckpoints,orderedProductionCheckpointRecords,productionTaskRecord,
} from './production-task-history';
import type {EntryPreconditions,ProductionTask,TaskStore} from './production-types';

function isInterruptedReviewCheckpoint(task:ProductionTask){
 return task.status==='blocked'&&task.stage==='copy_review'
  &&task.error==='Error: production_project_changed; reconcile the saved project before resuming';
}
/** A same-sequence stale writer cannot hide a settled outcome already bound to the saved project. */
export function isSettledSiblingReview(stale:ProductionTask,settled:ProductionTask,revision:string,digest:string,verdict:string){
 if(!isInterruptedReviewCheckpoint(stale)||settled.status!=='blocked'||settled.stage!==stale.stage
  ||settled.taskId!==stale.taskId||settled.projectId!==stale.projectId||settled.sequence!==stale.sequence
  ||settled.repairs!==stale.repairs||settled.projectRevision!==revision
  ||settled.blueprintFeedback!==stale.blueprintFeedback
  ||JSON.stringify(settled.input)!==JSON.stringify(stale.input)||JSON.stringify(settled.attempts)!==JSON.stringify(stale.attempts)
  ||JSON.stringify(settled.completed)!==JSON.stringify(stale.completed))return false;
 const changed=Object.entries(stale.effects).filter(([key,effect])=>JSON.stringify(settled.effects[key])!==JSON.stringify(effect));
 if(changed.length!==1||Object.keys(settled.effects).length!==Object.keys(stale.effects).length)return false;
 const [key,before]=changed[0],after=settled.effects[key];
 if(!key.startsWith(`copy_review:${stale.feedbackUsed?'feedback':'initial'}:${stale.repairs}:`)
  ||before.kind!=='review'||before.status!=='reserved'||after?.kind!=='review'||after.status!=='completed'||after.operationId!==before.operationId)return false;
 const result=after.result as {status?:number;body?:{operationId?:string;receipt?:{content_digest?:string;verdict?:string}}}|undefined;
 return result?.status===200&&result.body?.operationId===after.operationId
  &&result.body.receipt?.content_digest===digest&&result.body.receipt.verdict===verdict;
}

export async function saveProductionCheckpoint(store:TaskStore,task:ProductionTask,guards?:EntryPreconditions){
 const previousSequence=task.sequence;
 try{await store.save(task,guards);}
 catch(error){
  // A write can commit before the caller receives its acknowledgement.
  // Match the full new checkpoint, including the sequence assigned by the writer.
  if(task.sequence===previousSequence+1){
   const saved=await store.load(task.projectId,task.taskId).catch(()=>undefined);
   if(saved?.sequence===task.sequence&&digestValue(productionTaskRecord(saved))===digestValue(JSON.parse(JSON.stringify(productionTaskRecord(task)))))return;
  }
  throw error;
 }
}
export async function compactProductionCheckpoints(task:ProductionTask){
 for(let batch=0;batch<64&&await compactProductionTaskHistory(task.projectId,task.taskId);batch++){ /* bounded, lossless compaction to the existing low-water mark */ }
}
export const productionTaskStore:TaskStore={
 async save(task,entryPreconditions){
  await compactProductionCheckpoints(task);
  task.updatedAt=Math.max(Date.now(),task.updatedAt+1);
  task.sequence++;
  const body=JSON.stringify({type:'clipmentor-production-task/v1',task:productionTaskRecord(task)});
  const ok=await storeAgentArtifact({version:1,artifactId:`p_${randomUUID().replaceAll('-','').slice(0,18)}`,projectId:task.projectId,runId:task.taskId,
   kind:'checkpoint-source',toolName:'clipmentor-production-task',body,bodySha256:createHash('sha256').update(body).digest('hex'),
   originalBytes:Buffer.byteLength(body),originalChars:body.length,createdAt:task.updatedAt,redacted:false,binaryOmitted:false},entryPreconditions);
  if(!ok)throw new Error('Production checkpoint could not be persisted');
 },
 async load(projectId,id){
  const sidecar=await loadAgentRuntimeSidecar(projectId);
  const records=orderedProductionCheckpointRecords(sidecar.artifacts.filter(a=>a.runId===id&&a.toolName==='clipmentor-production-task'));
  let latest:ProductionTask|undefined;
  for await(const record of records){
   const artifact=await loadPublishedProductionCheckpoint(record);
   // An indexed-but-unreadable checkpoint is unknown, not permission to roll
   // counters, submitted operations or human decisions back to an older body.
   const candidate=decodePublishedProductionCheckpoint(artifact,record,projectId,id);
   if(!latest){
    if(!isInterruptedReviewCheckpoint(candidate))return candidate;
    latest=candidate;
    continue;
   }
   if(candidate.sequence<latest.sequence)break;
   if(candidate.sequence!==latest.sequence)continue;
   const snapshot=await loadOfflineStoredProject(projectId);
   const saved=snapshot?.doc.clipMentorAnalysis?.production_copy_review;
   if(snapshot&&saved&&isSettledSiblingReview(latest,candidate,snapshot.revision,saved.content_digest,saved.verdict))return candidate;
  }
  if(latest)return latest;
  throw new Error('Production task not found');
 }
};
export async function latestPanelProductionTask(projectId:string,loadedSidecar?:Awaited<ReturnType<typeof loadAgentRuntimeSidecar>>){
 const rank=(value:ProductionTask)=>value.input.openingComparison?2:value.input.panelDelivery?1:0;
 const sidecar=loadedSidecar ?? await loadAgentRuntimeSidecar(projectId);
 const records=newestProductionCheckpoints(sidecar.artifacts.filter(a=>a.toolName==='clipmentor-production-task'));
 const seen=new Set<string>();
 let latest:ProductionTask|undefined;
 for(const record of records){
  // Older checkpoints cannot contain a newer task, but may still contain the
  // highest-ranked authority. Only use the date shortcut after finding one.
  if(latest&&rank(latest)===2&&record.createdAt<=latest.createdAt)break;
  if(seen.has(record.runId))continue;
  seen.add(record.runId);
  const task=await productionTaskStore.load(projectId,record.runId);
  if(!task.input.humanBlueprintReview)continue;
  // An auxiliary generic task cannot replace the panel's frozen delivery authority.
  if(!latest||rank(task)>rank(latest)||rank(task)===rank(latest)&&task.createdAt>latest.createdAt)latest=task;
 }
 return latest;
}
export async function readLiveProductionCheckpoints(task:Pick<ProductionTask,'projectId'|'taskId'>){
 const sidecar=await loadAgentRuntimeSidecar(task.projectId);
 const history:ProductionTask[]=[];
 for(const record of sidecar.artifacts){
  if(record.runId!==task.taskId||record.toolName!=='clipmentor-production-task')continue;
  const artifact=await loadAgentArtifact(task.projectId,record.artifactId);
  if(!artifact)continue;
  history.push(decodePublishedProductionCheckpoint(artifact,record,task.projectId,task.taskId));
 }
 return history;
}
