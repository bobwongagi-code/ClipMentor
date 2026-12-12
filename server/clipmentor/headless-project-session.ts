import {randomUUID} from 'node:crypto';
import {makeDraft} from '../../src/editor/store';
import {migrateProjectDoc} from '../../src/persist/projectStore';
import {revisionOf} from '../../src/agent/external-edit-session';
import type {ProjectDoc} from '../../src/editor/types';
import {DEFAULT_PERSISTENCE,type OfflineEditPersistence} from '../external-agent/offline-runtime-support';
import {isProjectConnected} from '../external-agent/broker';
import {assertFrozenParameterChanges} from '../../src/clipmentor/execution-parameters';
import {assertDeliveryPicturePreservation} from '../../src/clipmentor/delivery-bindings';
import {assertLocalFeedbackPreservation} from './production-feedback-guard';

export interface HeadlessProjectSessionOptions {
 projectId:string;
 signal?:AbortSignal;
 finalFeedback?:Record<string,unknown>;
 assertCanvas?:(doc:ProjectDoc)=>void;
 assertCurrent?:()=>Promise<void>;
 persistence?:OfflineEditPersistence;
 browserConnected?:(id:string)=>boolean;
 onSync?:(engine:ReturnType<typeof makeDraft>)=>void;
 onBeforeCommit?:(doc:ProjectDoc)=>void;
 onAfterClose?:()=>Promise<void>;
}

/** Server-owned project lease, draft, guarded commit and close lifecycle. */
export async function openHeadlessProjectSession(options:HeadlessProjectSessionOptions) {
 const persistence=options.persistence??DEFAULT_PERSISTENCE;
 if((options.browserConnected??isProjectConnected)(options.projectId))throw new Error('project_busy_browser');
 const claimed=await persistence.claimProject(options.projectId,randomUUID());
 if(claimed.status!=='claimed')throw new Error(`project_${claimed.status}`);
 let ownership=claimed.claim,committed=claimed.doc,revision=claimed.revision,closed=false;
 let engine:ReturnType<typeof makeDraft>;
 try{engine=makeDraft(committed);}catch(error){await persistence.releaseOwnership(ownership);throw error;}
 let operationTail:Promise<unknown>=Promise.resolve();
 function exclusive<T>(work:()=>Promise<T>):Promise<T>{const pending=operationTail.then(work,work);operationTail=pending.catch(()=>undefined);return pending;}
 const active=()=>{options.signal?.throwIfAborted();if(closed)throw new Error('Editor closed');if((options.browserConnected??isProjectConnected)(options.projectId))throw new Error('project_busy_browser');};
 const canCommit=()=>!closed&&!options.signal?.aborted&&!(options.browserConnected??isProjectConnected)(options.projectId);
 let leaseError:unknown;
 let leaseTail:Promise<unknown>=Promise.resolve();
 function withLease<T>(work:()=>Promise<T>):Promise<T>{const pending=leaseTail.then(work,work);leaseTail=pending.catch(()=>undefined);return pending;}
 const heartbeat=setInterval(()=>{void validate().catch(error=>{if(!closed)leaseError=error;});},10000);heartbeat.unref?.();
 const sync=()=>{options.onSync?.(engine);};
 async function renew(){
  active();if(leaseError)throw leaseError;
  const renewed=await persistence.renewOwnership(ownership,revision);active();if(renewed.status!=='renewed')throw new Error('Project ownership lost');ownership=renewed.claim;
 }
 const validate=()=>withLease(renew);
 async function commitDraft(onWrite?:()=>void){return withLease(async()=>{
  await renew();await options.assertCurrent?.();active();const doc=migrateProjectDoc(engine.getDoc());if(!doc)throw new Error('Invalid saved project');
  if(revisionOf(doc)!==revision){options.assertCanvas?.(doc);assertFrozenParameterChanges(committed,doc);assertLocalFeedbackPreservation(committed,doc,options.finalFeedback);assertDeliveryPicturePreservation(committed,doc);onWrite?.();
   options.onBeforeCommit?.(doc);
   const result=await persistence.commitProject({projectId:options.projectId,expectedRevision:revision,doc,ownership,canCommit});
   if(result.status!=='applied'||!result.revision)throw new Error(`Project commit ${result.status}`);revision=result.revision;ownership=result.ownership??{...ownership,baseRevision:revision};
  }
  committed=doc;engine=makeDraft(doc);sync();return {saved:true,revision,projectId:options.projectId};
 });}
 const commit=()=>exclusive(async()=>{try{return await commitDraft();}catch(error){engine=makeDraft(committed);sync();throw error;}});
 const resetTo=(doc:ProjectDoc)=>{engine=makeDraft(doc);sync();};
 async function close(){
  closed=true;clearInterval(heartbeat);await operationTail;await leaseTail;
  try{await persistence.releaseOwnership(ownership);}
  finally{await options.onAfterClose?.();}
 }
 return {
  get engine(){return engine;},
  get committed(){return committed;},
  get revision(){return revision;},
  getDoc:()=>engine.getDoc(),
  getState:()=>engine.getState(),
  applyDoc:(doc:ProjectDoc)=>engine.commands.applyDoc(doc),
  exclusive,active,validate,commitDraft,commit,resetTo,close,
 };
}
