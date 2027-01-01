import {blueprintRetries,resumableBlueprint} from './v2-stage-checkpoints';
import {InterruptedStoryboardReview,StoryboardReviewError} from './v2-storyboard-review';
import {randomUUID} from 'node:crypto';
import {productionBudgetKind,remainingProductionEffect} from './production-budget';
import {recordProductionDecision} from './production-decision-log';
import {productionEffectDecision} from './production-decisions';
import {confirmedUnsubmittedGateway} from './production-recovery';
import {operatorBlueprintPause} from './production-stage-policy';
import type {EffectKind,ProductionTask,StageContext} from './production-types';

type EffectHost={
 check():void;
 checkPause():Promise<void>;
 published():Promise<void>;
 save():Promise<void>;
 pendingOperatorPause?:()=>Promise<{id:string;requirements:string}|undefined>;
};

/** Journal external work within the existing task checkpoint. */
export function createProductionStageEffects(
 task:ProductionTask,{check,checkPause,published,save,pendingOperatorPause}:EffectHost,
):Required<Pick<StageContext,'saveBlueprintCheckpoint'|'recordBlueprintRequest'|'effect'|'hasEffect'|'remaining'>>{
 // Older tasks may already have split counters while still keeping review-kind
 // preview effects. Normalize the effect kind even after the counter migration.
 const legacyPreview=Object.entries(task.effects).filter(([id,e])=>id.startsWith('self_check:')&&e.kind==='review');
 if(task.input.humanBlueprintReview&&task.input.budget.preview_review===undefined){
  const prior=legacyPreview.filter(([,effect])=>!effect.transportUnsubmitted).length;
  task.attempts.preview_review=prior;
  task.attempts.review=Math.max(0,task.attempts.review-prior);
  task.input.budget.preview_review=3;
 }
 if(task.input.humanBlueprintReview&&task.input.budget.preview_review!==undefined){
  for(const [,effect] of legacyPreview)effect.kind='preview_review';
 }
 const budgetKind=(kind:EffectKind)=>productionBudgetKind(task,kind);
 const remaining=(kind:EffectKind)=>remainingProductionEffect(task,kind);
 const effectKey=(name:string)=>`${task.stage}:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:${name}`;
 const activeEffects=new Set<string>();

 let writes=Promise.resolve();
 const enqueue=(write:()=>Promise<void>)=>{
  const next=writes.then(write);
  writes=next.catch(()=>{});
  return next;
 };
 const owner=(operationId:string)=>{
  const effect=Object.values(task.effects).find(entry=>entry.operationId===operationId);
  if(task.stage!=='blueprint'||effect?.kind!=='model'||effect.status!=='reserved')throw Error('invalid_request_owner');
  return effect;
 };
 return {
  remaining,
  saveBlueprintCheckpoint:checkpoint=>enqueue(async()=>{
   const rows=owner(checkpoint.operationId).requests??[];
   if(rows.some(row=>row.outcome==='pending'))throw Error('blueprint_checkpoint_in_flight');
   const prior=task.blueprintCheckpoint;
   task.blueprintCheckpoint=JSON.parse(JSON.stringify({...checkpoint,requestCount:rows.length}));
   try{await save();}
   catch(error){
    task.blueprintCheckpoint=prior;
    throw error;
   }
  }),
  recordBlueprintRequest:(operationId,request)=>enqueue(async()=>{
   const rows=owner(operationId).requests??=[];
   if(request.outcome==='pending'){
    check();
    await checkPause();
    if(task.input.blueprintMode==='v3'){
     const first=rows.find(r=>r.phase===request.phase);
     if(!['cutplan','mentor','final','translation'].includes(request.phase)||!request.bodySha256||rows.some(r=>r.outcome==='pending'))throw Error('v3_request_invalid');
     if(first?(request.attempt!==2||first.attempt!==1||request.phase==='translation'||!blueprintRetries(task.input)
      ||rows.at(-1)!==first||!first.incompleteFirstAttempt||first.outcome!=='invalid_payload'||first.finishReason!=='MISSING'||first.status!==200
      ||first.bodySha256!==request.bodySha256||!(Number(first.elapsedMs)<300000)):request.attempt!==1)throw Error('v3_retry_unauthorized');
    }
    if(rows.some(r=>r.requestId===request.requestId))throw Error('duplicate_request');
    rows.push({...request});
   }else{
    const row=rows.find(r=>r.requestId===request.requestId);
    if(!row||row.outcome!=='pending'||row.phase!==request.phase)throw Error('invalid_request_completion');
    Object.assign(row,request);
   }
   await save();
   if(request.outcome==='pending')check();
  }),
  hasEffect:(kind,name)=>task.effects[effectKey(name)]?.kind===budgetKind(kind),
  async effect<T>(
   kind:EffectKind,name:string,work:(operationId:string)=>Promise<T>,
   recover?:(operationId:string)=>Promise<T>,submission?:unknown,
  ){
   check();
   await checkPause();
   await published();
   check();
   if(task.endingEdit||task.editorDecisions?.staged?.localCheckAt)throw Error('editor_check_local_only');
   const id=effectKey(name);
   const old=task.effects[id];
   if(old&&old.kind!==budgetKind(kind))throw Error('production_effect_kind_mismatch');
   if(activeEffects.has(id))throw Error('production_effect_in_progress');
   activeEffects.add(id);
   try{
    const authorized=kind==='preview_review'&&task.stage==='self_check'&&name===task.previewReviewRetry?.operationId
     &&task.completed.export?.artifact.renderId===task.previewReviewRetry.renderId;
    const allowance=authorized&&!task.previewReviewRetry?.chargeConfirmed
     ? (task.previewReviewRetry?.readOnly?0:1) : remaining(kind);
    const resume=old&&!recover&&resumableBlueprint(task,old);
    const decision=productionEffectDecision(old,!!recover||!!resume,allowance);
    if(decision.action!=='submit'){
     await recordProductionDecision(task,{scope:'effect',...decision,effectKey:id,
      ...(old?{operationId:old.operationId}:{})});
     check();
    }
    if(decision.action==='reuse'){
     await published();
     check();
     return structuredClone(old!.result) as T;
    }
    const settle=async(effect:ProductionTask['effects'][string],result:T)=>{
     const unsubmitted=confirmedUnsubmittedGateway(kind,result,effect.operationId,task.projectId);
     const {submission:_,...reserved}=effect;
     task.effects[id]={
      ...reserved,status:'completed',result:structuredClone(result),
      ...(unsubmitted?{transportUnsubmitted:true as const}:{}),
     };
     if(unsubmitted&&!effect.transportUnsubmitted)task.attempts[effect.kind]=(task.attempts[effect.kind]??0)-1;
     await save();
     return result;
    };
    const execute=async(effect:ProductionTask['effects'][string])=>{
     let result:T;
     try{
      result=await work(effect.operationId);
      check();
     }catch(error){
      task.effects[id]={...effect,status:'failed',error:String(error).slice(0,1200),
       ...(error instanceof InterruptedStoryboardReview ? {unreviewedDraft:error.draft} : {}),
       ...(error instanceof StoryboardReviewError ? {storyboardReviewFailures:error.failures} : {})};
      await save();
      throw error;
     }
     return await settle(effect,result);
    };
    if(decision.action==='recover'){
     if(resume)return await execute(old!);
     const result=await recover!(old!.operationId);
     check();
     return settle(old!,result);
    }
    if(decision.action==='stop'){
     if(old){
      throw new Error(`effect_outcome_${old.status}:${old.operationId}; read original receipt, no automatic resubmission`);
     }
     throw new Error(`${kind} budget exhausted`);
    }
    const counter=budgetKind(kind);
    const effect:ProductionTask['effects'][string]={
     kind:counter,operationId:/^[a-f0-9-]{36}$/.test(name)?name:randomUUID(),status:'reserved' as const,
     ...(submission!==undefined?{submission:structuredClone(submission)}:{}),
    };
    task.effects[id]=effect;
    task.attempts[counter]=(task.attempts[counter]??0)+1;
    await save();
    await recordProductionDecision(task,{scope:'effect',...decision,effectKey:id,operationId:effect.operationId});
    check();
    await published();
    check();
    if(pendingOperatorPause&&await pendingOperatorPause()){
     if(old)task.effects[id]=old;
     else delete task.effects[id];
     task.attempts[counter]--;
     await save();
     throw Error(operatorBlueprintPause);
    }
    return await execute(effect);
   }finally{activeEffects.delete(id);}
  },
 };
}
