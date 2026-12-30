import {focusedBlueprintRepair,focusedIndependentRepair,productionStageTransition} from './production-task-transition';
import {readProductionRepairContext} from './production-repair-state';
import assert from 'node:assert/strict';
import * as production from './production-task';
import {bindBlueprintFeedbackSummary,blueprintFeedbackPoints,captureBlueprintFeedbackSummary} from './production-feedback';
import {authorizePreviewRetry,chargedPreviewOffer,isRetryablePreviewMediaMissingFailure,isRetryablePreviewSchemaFailure,previewRetryReadback,productionDeadline,unavailablePreviewReceiptReason} from './production-preview-retry';
import {PREVIEW_REVIEW_PROCESS_TIMEOUT_MS} from '../../shared/clipmentor-preview-deadline';
import {canLaunchSharedFollower} from './production-shared-clock';
import {matchingSharedPreviewProblem} from './production-shared-review';
import {advanceProductionTask,productionFeedback,acceptProductionTask,PRODUCTION_STAGES,validateProductionInput,cancelActiveProductionTask,runProductionWithRecovery,type ProductionInput,type ProductionTask,type TaskStore} from './production-task';
const input:ProductionInput={projectId:'test',sourceAssetId:'source',product:{name:'Fixture',category:'test'},brief:'Fixture production without a provider',
 voice:{provider:'minimax',voiceId:'fixture'},
 author:{provider:'openai',model:'fixture',origin:'http://127.0.0.1:5199',apiMode:'responses'},reviewer:{provider:'openai',model:'fixture',origin:'http://127.0.0.1:5199',apiMode:'responses'},
 budget:{model:20,review:2,tts:2,render:2,observation:1,maxElapsedMs:100000,maxRepairs:1}};
const fresh=():ProductionTask=>({version:1,taskId:'test',projectId:'test',input:structuredClone(input),stage:'analysis',status:'queued',createdAt:Date.now(),updatedAt:Date.now(),sequence:0,
 completed:{},effects:{},attempts:{model:0,review:0,observation:0,tts:0,render:0},repairs:0,feedbackUsed:false});
let saved:ProductionTask;
const store:TaskStore={async save(t){saved=structuredClone(t);},async load(){return structuredClone(saved);}};
{
 const task=fresh();
 task.input.humanBlueprintReview=true;
 task.input.panelDelivery={
  productAssetId:'product',productAssetHash:'a'.repeat(64),salesAssetId:'sales',
  ctaAssetId:'cta',ctaAssetHash:'b'.repeat(64),editorialPolicy:'exemplar-v1',selectionPolicy:'v1',
  firstGlanceWriting:true,blueprintQuality:'v1',
 };
 task.input.blueprintGeneration={qualityRules:'v1',spokenReview:'three-layers-v2'};
 validateProductionInput(task.input);
 const unexpected=()=>assert.fail('retired review contract must stop before execution or checkpoint writes');
 const retiredStore:TaskStore={save:unexpected,load:unexpected};
 for(const spokenReview of ['blind-v1','three-layers-v1','three-layers-v3']){
  Object.assign(task.input.blueprintGeneration,{spokenReview});
  const before=structuredClone(task);
  assert.throws(()=>validateProductionInput(task.input),/Invalid blueprint generation metadata/);
  await assert.rejects(advanceProductionTask(task,unexpected,retiredStore),/Unsupported saved production spoken review contract/);
  await assert.rejects(runProductionWithRecovery(task,unexpected,unexpected,retiredStore,unexpected),
   /Unsupported saved production spoken review contract/);
  assert.deepEqual(task,before);
 }
}
const negativePreviewReceipt={result:{finish_reasons:['STOP'],issues:['group:teaching:not_supported']},
 effective_review:{manifest_binding:'frozen_at_request',blockers:['group:teaching:not_supported','saved_review_not_passed']}};
{
 const task=fresh();
 task.stage='copy_review';
 task.editorDecisions={locks:{},staged:{baseRevision:'before',beforeRevision:'before',revision:'after',unitId:'U1',lineId:'L1',
  text:'原字',retained:[],reviewSubmitted:true}};
 saved=structuredClone(task);
 const visited:string[]=[];
 let recoveries=0;
 await runProductionWithRecovery(task,async current=>{
  visited.push(current.stage);
  return {artifact:{revision:'after',teaching_baseline_issue:'编辑原句仍需核对。'},repair:'blueprint'};
 },async()=>{recoveries++;},store);
 assert.deepEqual(visited,['copy_review']);
 assert.equal(saved.status,'blocked');
 assert.equal(saved.repairContext?.diagnostics?.teaching_baseline_issue,'编辑原句仍需核对。');
 assert.equal(recoveries,0);
}
for(const failure of ['repairable_picture','recoverable_transport'] as const){
 const task=fresh();
 task.input.budget={...task.input.budget,maxRepairs:0,firstPassOnly:true,routine:{...task.attempts,model:2}};
 saved=structuredClone(task);
 let authorVisits=0,reconciles=0;
 const issue='blueprint_stage_incomplete:'+JSON.stringify([{id:'U1',code:'picture_plan_revisits_mismatch'}]);
 await runProductionWithRecovery(task,async()=>{
  authorVisits++;
  if(failure==='recoverable_transport')throw Error('fixture transport failed');
  return {artifact:{blueprint_structure_issue:issue},repair:'blueprint'};
 },async()=>{reconciles++;},store);
 assert.equal(authorVisits,1);
 assert.equal(reconciles,0);
 assert.equal(saved.status,'blocked');
 assert.equal(saved.repairs,0);
 assert.equal(saved.stage,'analysis');
 if(failure==='repairable_picture')assert.equal(saved.repairContext?.diagnostics?.blueprint_structure_issue,issue);
}
for(const budget of [0,1]){
 const task=fresh();
 task.stage='copy_review';
 task.input.budget.maxRepairs=budget;
 saved=structuredClone(task);
 const visited:string[]=[];
 const arbitration={oldPointId:'hook',proposedPointId:'concern'};
 await advanceProductionTask(task,async current=>{
  visited.push(current.stage);
  if(current.stage==='analysis'){
   assert.deepEqual((await store.load('test','test')).repairContext?.history?.teaching_main_arbitration,arbitration);
   return {artifact:{revision:'recovered'},pause:'fixture'};
  }
  return {repair:'analysis',artifact:{teaching_main_arbitration:arbitration,teaching_repair_scope:{mainArbitration:true}}};
 },store);
 assert.deepEqual(visited,budget?['copy_review','analysis']:['copy_review']);
 assert.equal(saved.repairs,budget);
 assert.deepEqual(saved.repairContext?.history?.teaching_main_arbitration,budget?arbitration:undefined);
 if(!budget)assert.equal(saved.repairContext?.activeRepair?.teaching_repair_scope,undefined);
}
console.log('production first-pass-only: a focused picture repair and a recoverable transport error both stop with no redispatch');
for(const mode of ['new-export','saved-export','running-review'] as const){
 const task=fresh();task.stage=mode==='running-review'?'self_check':'export';
 if(mode!=='new-export')task.completed.export={at:1,artifact:{renderId:'saved-before-review'}};
 if(mode==='running-review')task.status='running';
 saved=structuredClone(task);
 if(mode==='running-review'){
  saved.input.author.origin='http://127.0.0.1:4999';saved.input.reviewer.origin='http://127.0.0.1:4999';
 }
 let prepared=false;
 await runProductionWithRecovery(task,async current=>{
  if(current.stage==='export')return {artifact:{renderId:'saved-before-review'}};
  assert.equal(current.stage,'self_check');
  assert.equal(current.input.author.origin,input.author.origin,'resume keeps the rebound local gateway');
  assert(prepared&&current.sharedProduction?.prepared,'the prepared body binding must survive into the review checkpoint');
  return {artifact:{},pause:'fixture_pending_review'};
 },async()=>{},store,undefined,async()=>{
  assert.equal(saved.completed.export?.artifact.renderId,'saved-before-review');
  assert.equal(saved.completed.self_check,undefined);
  saved.sequence++;saved.sharedProduction={projectId:'follower',taskId:'ending',prepared:true,endFrame:42,digest:'fixture'};
  prepared=true;
 });
 assert.equal(task.status,'blocked');
 assert.equal(task.completed.export?.artifact.renderId,'saved-before-review');
 assert.equal(task.attempts.render,0);
}
for(const [issue,matchesPeer] of [['group:teaching:not_supported',true],['delivery/existing_partner:teaching:not_supported',false]] as const){
 const task=fresh();task.stage='self_check';task.projectRevision='saved';
 task.input.panelDelivery={audience:'existing_partner'} as ProductionInput['panelDelivery'];
 task.sharedProduction={projectId:'follower',taskId:'ending',prepared:true,endFrame:42,digest:'d'.repeat(64)};
 const videoSha256='a'.repeat(64);
 task.completed.export={at:1,artifact:{renderId:'kept-render',revision:'saved',path:'/media/uploads/fixture.mp4',
  facts_digest:'f'.repeat(64),sizeBytes:42,durationSeconds:3,videoSha256}};
 const receipt={projectId:task.projectId,videoSha256,scope:'rendered_preview_continuous_review',full_film_accepted:false,
  result:{finish_reasons:['STOP'],issues:[issue]},
  effective_review:{manifest_binding:'frozen_at_request',blockers:[issue,'saved_review_not_passed']}};
 const visited:string[]=[];
 await advanceProductionTask(task,async current=>{
  visited.push(current.stage);
  return {artifact:{receipt},repair:'edit'};
 },store);
 assert.deepEqual(visited,['self_check']);
 assert.equal(task.completed.export?.artifact.renderId,'kept-render');
 assert.deepEqual(task.repairContext?.diagnostics?.receipt,receipt);
 assert.equal(task.repairs,0);
 assert.equal(task.attempts.render,0);
 assert.match(task.error??'',matchesPeer?/shared_body_requires_reconciliation/:/shared_ending_requires_local_repair/);
 const sibling={...fresh(),projectId:'follower',taskId:'ending',
  sharedProduction:{...task.sharedProduction,projectId:task.projectId,taskId:task.taskId}};
 assert.equal(matchingSharedPreviewProblem(sibling,task),matchesPeer);
 task.status='cancelled';delete task.error;
 assert.equal(matchingSharedPreviewProblem(sibling,task),matchesPeer,'cancelling a variant does not resolve a documented body issue');
 sibling.sharedProduction.digest='b'.repeat(64);
 assert(!matchingSharedPreviewProblem(sibling,task),'a finding must bind the identical shared render');
}
{
 const follower=fresh();
 follower.input.panelDelivery={audience:'new_contact'} as ProductionInput['panelDelivery'];
 follower.sharedProduction={projectId:'producer',taskId:'producer-task'};
 follower.createdAt=1;follower.stage='copy_review';follower.status='blocked';follower.error='Error: Production deadline exceeded';
 assert(canLaunchSharedFollower(follower));
 assert(productionDeadline(follower)>Date.now());
 follower.attempts.model=1;
 assert(!canLaunchSharedFollower(follower));
 assert.equal(productionDeadline(follower),1+follower.input.budget.maxElapsedMs);
 follower.sharedProduction={...follower.sharedProduction,prepared:true,workStartedAt:2};
 assert.equal(productionDeadline(follower),2+follower.input.budget.maxElapsedMs,'actual execution cannot renew the elapsed window');
}
{
 const task=fresh();task.stage='edit';task.input.budget.maxRepairs=3;
 let edits=0;
 await advanceProductionTask(task,async current=>{
  assert.equal(current.stage,'edit');edits++;
  return {artifact:{execution_validation_error:'Actual sequence mapping incomplete: missing direct evidence L1:P1'},repair:'edit'};
 },store);
 assert.equal(edits,2);
 assert.equal(task.status,'blocked');
 assert.match(saved.error??'',/execution_mapping_repair_no_progress/);
}
for(const [finish,issue,error] of [
 ['MAX_TOKENS','invalid_judgment_schema','preview_review_incomplete_generation'],
 ['STOP','invalid_judgment_schema','preview_review_invalid_judgment_schema'],
 ['STOP','invalid_coverage_row','preview_review_evidence_unverified'],
 ['STOP','group:missing_continuity','preview_review_evidence_unverified'],
 ['STOP','group:unverified_quote','preview_review_evidence_unverified'],
]){
 const task=fresh();task.stage='self_check';
 task.completed.export={at:1,artifact:{revision:'rendered',renderId:'kept-render'}};
 const receipt={result:{finish_reasons:[finish],issues:[issue]},
  effective_review:{can_use_as_pass:false,manifest_binding:'frozen_at_request',blockers:[issue,'saved_review_not_passed']}};
 const visited:string[]=[];
 await advanceProductionTask(task,async current=>{
  visited.push(current.stage);
  return {artifact:{receipt},repair:'edit'};
 },store);
 assert.deepEqual(visited,['self_check'],'a broken receipt must not dispatch editing or export');
 assert.equal(task.status,'blocked');
 assert.equal(task.stage,'self_check');
 assert.equal(saved.completed.export?.artifact.renderId,'kept-render');
 assert.deepEqual(saved.repairContext?.diagnostics?.receipt,receipt);
 assert.equal(saved.error,'Error: '+error);
 assert.deepEqual(saved.attempts,{model:0,review:0,observation:0,tts:0,render:0});
}
for(const mode of ['missing-evidence','same-finding','same-group-finding','intervening-edit-error','changed-finding'] as const){
 const task=fresh();task.stage='self_check';task.input.budget.maxRepairs=3;
 let checks=0,edits=0;
 await advanceProductionTask(task,async current=>{
  if(current.stage==='edit'){
   edits++;
   if(mode==='intervening-edit-error'&&edits===1)return {artifact:{execution_validation_error:'Actual sequence mapping incomplete: wrong window'},repair:'edit'};
  }
  if(current.stage!=='self_check'||++checks===3)return {artifact:{saved:true}};
  const missing=mode==='missing-evidence',changed=mode==='changed-finding'&&checks===2;
  const finding={status:'not_supported',reasoning:changed?'Extra graphic':'Extra narration',
   evidence:[{channel:'visual_organization',observed:changed?'Graphic at the end':'New narration',start_seconds:checks}]};
  const perGroup=mode==='same-group-finding';
  const issue=perGroup?'group:teaching:not_supported':'blueprint_alignment:not_supported';
  const receipt={effective_review:{blueprint_alignment_input_sha256:'a'.repeat(64),
   manifest_binding:'frozen_at_request',blockers:[missing?'missing_blueprint_alignment':issue,'saved_review_not_passed']},
   result:{finish_reasons:['STOP'],issues:[issue],judgment:perGroup?{continuity:[{unit_id:'group',teaching:finding}]}:{blueprint_alignment:finding}}};
  return {artifact:{receipt},repair:'edit'};
 },store);
 assert.equal(task.status,mode==='changed-finding'?'awaiting_review':'blocked');
 assert.equal(edits,mode==='missing-evidence'?0:mode==='changed-finding'||mode==='intervening-edit-error'?2:1);
 if(mode!=='changed-finding'){
  assert.match(saved.error??'',mode==='missing-evidence'?/alignment_evidence_missing/:/alignment_no_progress/);
  assert(saved.repairContext?.diagnostics?.receipt,'latest independent receipt remains available on pause');
 }
}
{
 const task=fresh(),videoSha256='a'.repeat(64),priorOperationId='758ce328-71a9-40c9-b989-fa4e461d149a';
 task.stage='self_check';task.status='blocked';task.projectRevision='current';task.createdAt=1;task.sequence=19;
 task.input.budget.preview_review=1;task.attempts.preview_review=1;
 task.completed.export={at:1,artifact:{revision:'current',renderId:'kept-render'}};
 const taskKey='self_check:initial:0:'+priorOperationId;
 task.effects[taskKey]={kind:'preview_review',operationId:priorOperationId,status:'completed',result:{body:{
  projectId:task.projectId,operationId:priorOperationId,videoSha256,receipt_persisted:true,status:'failed',requestsAttempted:1,
  scope:'rendered_preview_continuous_review',full_film_accepted:false,
 }}};
 const request={renderId:'kept-render',sequence:task.sequence,videoSha256,priorOperationId,confirmed:true,reason:'One extra review for the saved video'};
 for(const patch of [{renderId:'other'},{videoSha256:'b'.repeat(64)},{sequence:18},{priorOperationId:'unknown'},{reason:'  '},{confirmed:false}])
  assert.throws(()=>authorizePreviewRetry(task,{...request,...patch},videoSha256),/preview_retry/);
 const uncertain=structuredClone(task);uncertain.effects[taskKey]={kind:'review',status:'reserved',operationId:priorOperationId};
 assert.equal(authorizePreviewRetry(uncertain,request,videoSha256).previewReviewRetry?.readOnly,true);
 uncertain.effects[taskKey].status='failed';
 assert.equal(authorizePreviewRetry(uncertain,request,videoSha256).previewReviewRetry?.readOnly,true);
 const next=authorizePreviewRetry(task,request,videoSha256);
 assert.equal(task.status,'blocked');assert.deepEqual(next.input.budget,task.input.budget);
 assert.equal(next.previewReviewRetry?.reason,request.reason);
 assert(productionDeadline(next)-next.previewReviewRetry!.authorizedAt>PREVIEW_REVIEW_PROCESS_TIMEOUT_MS);
 assert.equal(productionDeadline({...next,stage:'edit'}),task.createdAt+task.input.budget.maxElapsedMs);
 const readback={projectId:task.projectId,operationId:priorOperationId,videoSha256,scope:'rendered_preview_continuous_review',full_film_accepted:false};
 assert.equal(previewRetryReadback(next,{...readback,status:'reserved'}),'stop');
 assert.equal(previewRetryReadback(next,{...readback,status:'failed',receipt_persisted:false}),'stop');
 const localFailure={...readback,status:'failed',receipt_persisted:true,requestsAttempted:1,requestsSent:0,upstream_http_status:100,
  model_retry_policy:'no_automatic_retry',transport_diagnostic:{operation_id:priorOperationId,error_kind:'curl_timeout',http_status:100,
   curl_exit_code:28,request_bytes:1000,metrics:{size_upload:1000,size_download:0},request_ids:{},response_body:{bytes:0}}};
 assert.equal(previewRetryReadback(next,localFailure),'stop','HTTP 100 and a completed upload are not a terminal response');
 assert.equal(previewRetryReadback(next,{...readback,status:'failed',receipt_persisted:true}),'stop');
 const cut={...localFailure,transport_diagnostic:{...localFailure.transport_diagnostic,error_kind:'curl_failed',curl_exit_code:56,
   metrics:{size_upload:400,size_download:0}}};
 const charged=structuredClone(task);
 charged.completed.export!.artifact.videoSha256=videoSha256;
 charged.effects[taskKey].result={body:cut};
 const explicit={...request,chargeConfirmed:true};
 assert.throws(()=>authorizePreviewRetry(charged,explicit,videoSha256),/charge_not_allowed/);
 charged.input.budget.preview_review=2;
 assert.equal(previewRetryReadback(authorizePreviewRetry(charged,request,videoSha256),cut),'stop');
 const {upstream_http_status:_,...diagnosticOnly}=cut;
 charged.effects[taskKey].result={body:diagnosticOnly};
 assert.equal(previewRetryReadback(authorizePreviewRetry(charged,request,videoSha256),diagnosticOnly),'stop');
 const paid=authorizePreviewRetry(charged,explicit,videoSha256);
 const changedReceipt={...diagnosticOnly,requestsAttempted:0,requestsSent:0};
 assert.equal(previewRetryReadback(paid,changedReceipt),'stop','a conflicting failure cannot reuse billing consent');
 const spent=structuredClone(paid);
 spent.attempts.preview_review=spent.input.budget.preview_review!;
 assert.equal(previewRetryReadback(spent,diagnosticOnly),'stop','budget is checked again at readback');
 assert.equal(previewRetryReadback(paid,diagnosticOnly),'request');
 assert.equal(previewRetryReadback(paid,{...cut,upstream_http_status:200}),'stop');
 assert.equal(previewRetryReadback(paid,cut),'request');
 assert.equal(previewRetryReadback(paid,{...cut,videoSha256:'x'}),'stop');
 assert.notEqual(paid.previewReviewRetry!.operationId,priorOperationId);
 let paidCalls=0;
 await advanceProductionTask(paid,async(t,ctx)=>{
  assert.equal(t.stage,'self_check');
  await ctx.effect('preview_review',t.previewReviewRetry!.operationId,async()=>++paidCalls);
  return {artifact:{receipt:cut},pause:'preview_review_receipt_unavailable'};
 },store);
 assert.equal(paidCalls,1);assert.equal(paid.attempts.preview_review,2);assert.equal(paid.attempts.render,0);
 assert.equal(paid.completed.export?.artifact.renderId,'kept-render');
 assert.throws(()=>authorizePreviewRetry(paid,{...explicit,sequence:paid.sequence},videoSha256),/preview_retry/);
 const unsubmitted={...readback,status:'failed',receipt_persisted:true,requestsAttempted:0,requestsSent:0,model_retry_policy:'no_automatic_retry'};
 assert.equal(previewRetryReadback(next,unsubmitted),'stop','a read-only lookup cannot become an authorization to submit');
 const unsentTask=structuredClone(task);unsentTask.effects[taskKey].result={body:unsubmitted};
 const replacement=authorizePreviewRetry(unsentTask,request,videoSha256);
 assert.equal(previewRetryReadback(replacement,unsubmitted),'request');
 assert.equal(previewRetryReadback(replacement,localFailure),'stop');
 assert.equal(previewRetryReadback(next,{...readback,status:'completed',result:{finish_reasons:['MAX_TOKENS']},
  effective_review:{can_use_as_pass:false}}),'stop');
 assert.equal(previewRetryReadback(next,{...readback,status:'completed',effective_review:{can_use_as_pass:true}}),'reuse');
 assert.equal(previewRetryReadback(next,{...readback,status:'completed',...negativePreviewReceipt}),'reuse');
 assert.equal(previewRetryReadback(next,{...readback,status:'failed',receipt_persisted:true,videoSha256:'b'.repeat(64)}),'stop');
 assert.equal(unavailablePreviewReceiptReason({transport_diagnostic:{error_kind:'curl_timeout',response_boundary:'no_final_response_unattributed'}}),'preview_review_timeout_unconfirmed');
 assert.equal(unavailablePreviewReceiptReason({transport_diagnostic:{error_kind:'curl_timeout',response_boundary:'final_response'}}),'preview_review_receipt_unavailable');
 let calls=0;
 await advanceProductionTask(next,async(t,ctx)=>{
  assert.equal(previewRetryReadback(t,localFailure),'stop');
  await assert.rejects(ctx.effect('preview_review',t.previewReviewRetry!.operationId,async()=>++calls),/budget exhausted/);
  return {artifact:{receipt:localFailure},pause:'preview_retry_original_outcome_unavailable'};
 },store);
 assert.equal(saved.attempts.preview_review,1);
 assert.equal(saved.attempts.render,0);
 assert.equal(saved.completed.export?.artifact.renderId,'kept-render');
 const renewed=authorizePreviewRetry(saved,{...request,sequence:saved.sequence},videoSha256);
 assert.equal(renewed.previewReviewRetry?.operationId,next.previewReviewRetry?.operationId);
 const check=async (t:ProductionTask,ctx:Parameters<production.StageWorker>[1])=>{
  assert.equal(t.stage,'self_check');
  assert.equal(previewRetryReadback(t,unsubmitted),'request');
  await assert.rejects(ctx.effect('preview_review','unrelated',async()=>++calls),/budget exhausted/);
  await ctx.effect('preview_review',t.previewReviewRetry!.operationId,async()=>++calls);
  return {artifact:{receipt:'test-timeout'},pause:'preview_review_receipt_unavailable'};
 };
 await advanceProductionTask(replacement,check,store);
 await advanceProductionTask(saved,check,store);
 assert.equal(calls,1);assert.equal(saved.attempts.preview_review,2);assert.equal(saved.attempts.render,0);
 assert.equal(saved.completed.export?.artifact.renderId,'kept-render');
 assert.throws(()=>authorizePreviewRetry(saved,request,videoSha256),/authority_mismatch/);
}
for(const committed of [false,true]){
 const checkpointTask=fresh();
 let dispatched=0, lostReservationAck=false, lostReviewAck=false;
 const checkpointStore:TaskStore={
  async save(next){
   const reserving=!lostReservationAck&&Object.values(next.effects).some(effect=>effect.status==='reserved');
   if(reserving&&!committed){
    lostReservationAck=true;
    throw Error('fixture: reservation failed before writing');
   }
   next.sequence++;
   saved=structuredClone(next);
   if(reserving){lostReservationAck=true;throw Error('fixture: reservation committed before disconnect');}
   if(next.status==='awaiting_review'&&!lostReviewAck){
    lostReviewAck=true;
    throw Error('fixture: awaiting review committed before disconnect');
   }
  },
  load:store.load,
 };
 await advanceProductionTask(checkpointTask,async(task,ctx)=>{
  if(task.stage==='analysis')await ctx.effect('model','fixture',async()=>++dispatched);
  return {artifact:{saved:true}};
 },checkpointStore);
 assert.equal(dispatched,committed?1:0,'dispatch needs proof of the reserved checkpoint');
 assert.equal(checkpointTask.status,committed?'awaiting_review':'blocked');
 assert.equal((await checkpointStore.load('test','test')).status,checkpointTask.status);
 assert(lostReservationAck);
 assert.equal(lostReviewAck,committed);
}
const pending=fresh();pending.input.humanBlueprintReview=true;pending.status='blocked';pending.stage='copy_review';
pending.error='old repair blocked';pending.completed.blueprint={at:1,artifact:{revision:'preceding-draft'}};
pending.repairContext=readProductionRepairContext({pending_review_repair:{status:'bound'},pending_blueprint_feedback:{text:'old note',revision:'current-draft'}});
const budgetBefore=structuredClone(pending.attempts);
for(const [reviewedDigest,allowed,requirementsDigest,expected] of [['approved',true,'requirements','awaiting_review'],['changed',true,'requirements','awaiting_blueprint'],['approved',true,'new-requirements','awaiting_blueprint'],['approved',false,'requirements','blocked']] as const){
 const confirmed=fresh();confirmed.input.humanBlueprintReview=true;confirmed.stage='copy_review';confirmed.projectRevision='confirmed-r1';
 confirmed.blueprintApproval={sourceProjectId:'source-project',sourceTaskId:'source-task',sourceRevision:'source-r1',digest:'approved',requirementsDigest:'requirements',confirmedAt:Date.now()};
 const visited:string[]=[];
 await advanceProductionTask(confirmed,async t=>{visited.push(t.stage);return {artifact:{revision:'confirmed-r1',blueprint_digest:reviewedDigest,requirementsDigest,authorSelfCheck:'passed',gate:{allowed}}};},store);
 assert.equal(confirmed.status,expected);
 assert.equal(visited.includes('audio'),expected==='awaiting_review','human intent cannot skip failed review or authorize changed content');
}
assert.equal(await production.queueDraftBlueprintFeedback(pending,'current-draft','保留成绩钩子',store),'queued');
assert.equal(pending.status,'queued');assert.equal(pending.stage,'blueprint');assert.equal(pending.projectRevision,'current-draft');
assert.equal(pending.error,undefined);assert.equal(pending.blueprintApproval,undefined);
assert.deepEqual(pending.repairContext?.activeRepair?.pending_review_repair,{status:'bound'});
{
 const reviewed=fresh();
 reviewed.input.humanBlueprintReview=true;
 reviewed.status='awaiting_blueprint';reviewed.stage='copy_review';reviewed.projectRevision='reviewed-draft';
 reviewed.completed.copy_review={at:1,artifact:{revision:'reviewed-draft',authorSelfCheck:'passed',gate:{allowed:true}}};
 reviewed.input.budget.routine={...reviewed.attempts};
 reviewed.error='old blocked stage';
 reviewed.focusedBlueprintIssues=['old finding'];reviewed.focusedAuthorChecks=['S1'];
 reviewed.blueprintFeedbackSummary={sourceDigest:'old',points:['old summary']};
 reviewed.repairContext=readProductionRepairContext({pending_blueprint_feedback:{text:'old request',revision:'reviewed-draft'},teaching_rebuild:{},pending_review_repair:{status:'bound'}});
 const expiredReview=structuredClone(reviewed);
 expiredReview.createdAt=Date.now()-expiredReview.input.budget.maxElapsedMs;
 await assert.rejects(production.resolveHumanBlueprint(expiredReview,'reviewed-draft','reviewed-draft','只改字幕',store),/资源上限/);
 assert.equal(expiredReview.status,'awaiting_blueprint');
 await production.resolveHumanBlueprint(reviewed,'reviewed-draft','reviewed-draft','只改字幕',store);
 assert.equal(reviewed.status,'queued');
 assert.equal(production.remainingContentRepairs(saved),reviewed.input.budget.maxRepairs,'an explicitly dispatched edit does not spend an automatic repair');
 assert.equal(reviewed.error,undefined,'the live task passed to dispatch must not keep a cleared error');
 assert.equal(reviewed.focusedBlueprintIssues,undefined);
 assert.equal(reviewed.focusedAuthorChecks,undefined);
 assert.equal(reviewed.blueprintFeedbackSummary,undefined);
 assert.deepEqual(saved.repairContext,{activeRepair:{pending_review_repair:{status:'bound'}}});
 assert.deepEqual(saved.completed,{});
 assert.equal(saved.repairs,1);
}
{
 const task=fresh();task.input.humanBlueprintReview=true;
 task.input.panelDelivery={productAssetId:'product',salesAssetId:'sales',ctaAssetId:'cta'};
 const visited:string[]=[];
 const requirementsDigest='b'.repeat(64);
 const worker:production.StageWorker=async current=>{
  visited.push(current.stage);
  const revision=current.blueprintFeedback?'draft-2':'draft-1';
  return {artifact:{revision,requirementsDigest,authorSelfCheck:'passed',author_self_check_source_digest:'a'.repeat(64),
   teaching_baseline_digest:'d'.repeat(64),blueprint_digest:'d'.repeat(64),panelDeliveryVerified:true,
   gate:{allowed:true}}};
 };
 await advanceProductionTask(task,worker,store);
 assert.deepEqual(visited,['analysis','blueprint','copy_review']);
 assert.equal(task.status,'awaiting_blueprint');
 assert(task.completed.copy_review,'the V2 binding is retained for the exact revision');
 assert(production.panelAuthorCheckMatches(task,'draft-1',requirementsDigest));
 assert(!production.panelAuthorCheckMatches(task,'draft-2',requirementsDigest));
 await production.resolveHumanBlueprint(task,'draft-1','draft-1','讲解先说看哪里',store);
 assert.equal(task.status,'queued');
 assert.equal(saved.blueprintFeedbackRevision,'draft-1');
 assert(!production.panelAuthorCheckMatches(saved,'draft-1',requirementsDigest));
 await advanceProductionTask(task,worker,store);
 assert.equal(task.status,'awaiting_blueprint');
 assert.equal(task.projectRevision,'draft-2');
 assert.equal(task.attempts.tts,0);
 assert.equal(task.attempts.render,0);
}
const spoken=fresh();spoken.blueprintFeedback='嗯，第一个片头要成绩和提问。第二个呢，两个片尾一个CTA一个Storyboard。还有人审版不要技术报告，补原话中文。'.repeat(3);
const rawSpoken=spoken.blueprintFeedback;
assert.deepEqual(blueprintFeedbackPoints(spoken),[],'long speech is never shown verbatim or mechanically truncated');
assert(bindBlueprintFeedbackSummary(spoken,rawSpoken,['片头：成绩与提问。','双片尾：CTA与Storyboard。','人审版：去技术信息，补中文。']));
assert.equal(spoken.blueprintFeedback,rawSpoken,'the display summary cannot replace original instructions');
assert.equal(blueprintFeedbackPoints(spoken).length,3);
assert(!captureBlueprintFeedbackSummary(spoken,rawSpoken,'<feedback_summary>not json</feedback_summary>'));
assert(!bindBlueprintFeedbackSummary(spoken,rawSpoken,['duplicate','duplicate']));
assert(!bindBlueprintFeedbackSummary(spoken,'other raw words',['不要显示过期意见']));
assert(captureBlueprintFeedbackSummary(spoken,rawSpoken,'Done. <feedback_summary>["片头：保留提问。","片尾：保留双版。"]</feedback_summary>'));
spoken.blueprintFeedback='新的修改意见'.repeat(30);
assert.deepEqual(blueprintFeedbackPoints(spoken),[],'a summary for another raw-feedback digest must disappear');

assert.equal(pending.repairContext?.activeRepair?.pending_blueprint_feedback,undefined);
assert.equal(pending.blueprintFeedback,'保留成绩钩子');
assert.deepEqual(pending.attempts,budgetBefore);assert.deepEqual(pending.completed,{});
const changedAfterReview=fresh();changedAfterReview.input.humanBlueprintReview=true;
changedAfterReview.status='awaiting_blueprint';changedAfterReview.stage='copy_review';changedAfterReview.projectRevision='reviewed-old';
assert.equal(await production.queueDraftBlueprintFeedback(changedAfterReview,'current-new','核对当前原CTA',store),'queued');
assert.equal(changedAfterReview.status,'queued');assert.equal(changedAfterReview.projectRevision,'current-new');
assert.deepEqual(changedAfterReview.attempts,fresh().attempts);
await assert.rejects(production.queueDraftBlueprintFeedback(changedAfterReview,'reviewed-old','不能伪造旧审核的当前反馈',store));
await assert.rejects(production.queueDraftBlueprintFeedback(pending,'current-draft','',store));
const expiredDraft=fresh();expiredDraft.input.humanBlueprintReview=true;expiredDraft.stage='blueprint';expiredDraft.status='blocked';
expiredDraft.createdAt-=expiredDraft.input.budget.maxElapsedMs+100;
assert.equal(await production.queueDraftBlueprintFeedback(expiredDraft,'current-draft','过期时只保留原话',store),'limit');
assert.equal(expiredDraft.status,'blocked');assert.equal(expiredDraft.repairs,0);
assert.deepEqual(expiredDraft.repairContext?.activeRepair?.pending_blueprint_feedback,{text:'过期时只保留原话',revision:'current-draft'});
validateProductionInput(input);assert.throws(()=>validateProductionInput({...input,budget:{...input.budget,model:-1}}));
const noScreenshotScope={productAssetId:'product',productAssetHash:'a'.repeat(64),
 ctaAssetId:'cta',ctaAssetHash:'b'.repeat(64),salesAssetId:' ',salesAssetHash:''};
const noScreenshot=production.freezeProductionInput({...input,humanBlueprintReview:true,panelDelivery:noScreenshotScope});
assert.equal(noScreenshot.panelDelivery?.salesAssetId,undefined);
assert.equal(noScreenshot.panelDelivery?.salesAssetHash,undefined);
const jsonScope=JSON.parse(JSON.stringify({...noScreenshotScope,salesAssetId:null,salesAssetHash:null}));
assert.deepEqual(production.freezeProductionInput({...input,humanBlueprintReview:true,panelDelivery:jsonScope}),noScreenshot);
assert.throws(()=>production.freezeProductionInput({...input,humanBlueprintReview:true,
 panelDelivery:{...noScreenshotScope,salesAssetHash:'c'.repeat(64)}}),/Invalid panel delivery bindings/);
let calls:string[]=[];const task=fresh();
await advanceProductionTask(task,async(t,c)=>{calls.push(t.stage);await c.effect('model',t.stage,async()=>({value:1}));return {artifact:{saved:true}};},store);
assert.deepEqual(calls,[...PRODUCTION_STAGES]);assert.equal(task.status,'awaiting_review');assert.equal(task.attempts.model,7);
await assert.rejects(productionFeedback(task,'unbound text',store),/feedback_saved_project_required/);
assert.equal(task.feedbackUsed,false,'unbound feedback cannot consume allowance or restart planning');
await assert.rejects(acceptProductionTask(task,false,store));await acceptProductionTask(task,true,store);assert.equal(task.status,'completed');
// Bound content/execution feedback and preservation are covered through real saved native fixtures in execution-view.verify.
// A crash/failed action consumes its budget, and is never submitted twice on resume.
const failed=fresh();let paid=0;
await advanceProductionTask(failed,async(_t,c)=>{await c.effect('render','same',async()=>{paid++;throw Error('Injected export failure');});return {artifact:{saved:true}};},store);
assert.equal(failed.status,'blocked');assert.equal(failed.attempts.render,1);
await advanceProductionTask(failed,async(_t,c)=>{await c.effect('render','same',async()=>{paid++;return {};});return {artifact:{saved:true}};},store);
assert.equal(paid,1);assert.match(failed.error!,/outcome_failed/);
const interrupted=fresh();interrupted.completed.analysis={at:1,artifact:{saved:true}};interrupted.status='running';interrupted.stage='analysis';calls=[];
await advanceProductionTask(interrupted,async(t)=>{calls.push(t.stage);return {artifact:{saved:true}};},store);
assert(!calls.includes('analysis'),'completed stages survive an interrupted run');
const zero=fresh();zero.input.budget.model=0;let attempts=0;
await advanceProductionTask(zero,async(_t,c)=>{await c.effect('model','x',async()=>{attempts++;return {};});return {artifact:{saved:true}};},store);
assert.equal(attempts,0);assert.equal(zero.status,'blocked');
const expired=fresh();await advanceProductionTask(expired,async()=>{throw Error('must not run');},store,()=>expired.createdAt+100001);assert.match(expired.error!,/deadline/);
const empty=fresh();await advanceProductionTask(empty,async()=>({artifact:{}}),store);assert.equal(empty.status,'blocked');
const repair=fresh();let repaired=false;
await advanceProductionTask(repair,async(t)=>t.stage==='copy_review'&&!repaired?(repaired=true,{artifact:{},repair:'blueprint'}):{artifact:{saved:true}},store);
assert.equal(repair.repairs,1);assert.equal(repair.status,'awaiting_review');
// The persisted rewind itself must restart at its target after a process loss.
for(const [from,target] of [['copy_review','blueprint'],['self_check','edit']] as const){
 const rewinding=fresh();rewinding.stage=from;
 for(const stage of PRODUCTION_STAGES.slice(0,PRODUCTION_STAGES.indexOf(from)))rewinding.completed[stage]={at:1,artifact:{saved:true}};
 let rewindCheckpoint:ProductionTask|undefined;
 await advanceProductionTask(rewinding,async t=>t.repairs===0?{artifact:{receipt:negativePreviewReceipt},repair:target}:{artifact:{saved:true}},
  {...store,async save(t){if(t.repairs===1&&!rewindCheckpoint)rewindCheckpoint=structuredClone(t);}});
 assert(rewindCheckpoint);assert.equal(rewindCheckpoint.stage,target,'rewind target and invalidation must be in the same durable checkpoint');
 assert(!rewindCheckpoint.completed[target]);
 const coldVisited:string[]=[];
 await advanceProductionTask(structuredClone(rewindCheckpoint),async t=>{coldVisited.push(t.stage);return{artifact:{saved:true}};},store);
 assert.equal(coldVisited[0],target,'a cold resume must execute the repair before later review/export');
}
const cancellation=fresh();let cancelInvoked=false;
{
 const recovering=fresh();
 recovering.stage='self_check';recovering.repairs=1;
 for(const stage of PRODUCTION_STAGES.slice(0,-1))recovering.completed[stage]={at:1,artifact:{fixture:'old-'+stage}};
 recovering.effects['audio:initial:0:voice']={kind:'tts',operationId:'existing-voice',status:'completed',result:{path:'saved-audio'}};
 recovering.attempts.tts=1;
 let reconciled=false;
 const visited:string[]=[];
 await runProductionWithRecovery(recovering,async t=>{
  if(!reconciled)throw Error('fixture: original preview needs correction');
  visited.push(t.stage);
  assert.equal(t.attempts.tts,1);
  assert.equal(t.effects['audio:initial:0:voice'].operationId,'existing-voice');
  return {artifact:{fixture:'new-'+t.stage}};
 },async t=>{reconciled=true;t.stage='edit';t.repairs++;},store);
 assert.deepEqual(visited,['edit','export','self_check'],'cold repair must never skip a stage using a prior round artifact');
 assert.equal(saved.completed.audio?.artifact.fixture,'old-audio','the unaffected stage and its result remain reachable');
 assert.equal(saved.completed.export?.artifact.fixture,'new-export');
}
await advanceProductionTask(cancellation,async(t,c)=>{cancelInvoked=cancelActiveProductionTask(t.projectId,t.taskId);c.signal.throwIfAborted();return {artifact:{saved:true}};},store);assert(cancelInvoked);assert.equal(cancellation.status,'cancelled');
// Diagnostic persistence introduces an await: reservation must remain before it so
// concurrent duplicate effect names cannot both cross the provider boundary.
const duplicate=fresh();let duplicateSubmits=0;
await advanceProductionTask(duplicate,async(t,c)=>{
 if(t.stage==='analysis'){
  const results=await Promise.allSettled([1,2].map(()=>c.effect('render','same-name',async()=>{duplicateSubmits++;return {saved:true};})));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.filter(r=>r.status==='rejected').length,1);
 }
 return {artifact:{saved:true}};
},store);
assert.equal(duplicateSubmits,1);assert.equal(duplicate.attempts.render,1);
const reserved=fresh();reserved.effects['analysis:initial:0:pending']={kind:'review',operationId:'unknown-outcome',status:'reserved'};
await advanceProductionTask(reserved,async(_t,c)=>{await c.effect('review','pending',async()=>{throw Error('must not resubmit');});return {artifact:{saved:true}};},store);assert.match(reserved.error!,/outcome_reserved/);assert.equal(reserved.attempts.review,0);
const reconciled=fresh();reconciled.attempts.render=1;reconciled.effects['analysis:initial:0:existing']={kind:'render',operationId:'saved-render-id',status:'reserved'};
await advanceProductionTask(reconciled,async(t,c)=>{if(t.stage==='analysis')await c.effect('render','existing',async()=>{throw Error('must not submit');},async id=>({renderId:id}));return {artifact:{saved:true}};},store);assert.equal(reconciled.status,'awaiting_review');assert.equal(reconciled.attempts.render,1);
// A late lookup result remains external evidence, not a completed task effect
// after the user cancels the owning production execution.
const lookupCancelled=fresh();lookupCancelled.attempts.render=1;
lookupCancelled.effects['analysis:initial:0:lookup']={kind:'render',operationId:'original-lookup',status:'reserved'};
let lookupSubmits=0;
await advanceProductionTask(lookupCancelled,async(t,c)=>{
 await c.effect('render','lookup',async()=>{lookupSubmits++;return {};},async id=>{
  assert.equal(id,'original-lookup');assert(cancelActiveProductionTask(t.projectId,t.taskId));return {renderId:'late-result'};
 });return {artifact:{saved:true}};
},store);
assert.equal(lookupSubmits,0);assert.equal(lookupCancelled.status,'cancelled');assert.equal(lookupCancelled.effects['analysis:initial:0:lookup'].status,'reserved');assert.equal(lookupCancelled.attempts.render,1);
const persistenceFailure=fresh();let forbiddenPaid=0;
await advanceProductionTask(persistenceFailure,async(_t,c)=>{await c.effect('review','x',async()=>{forbiddenPaid++;return {};});return {artifact:{saved:true}};},{...store,async save(){throw Error('Injected checkpoint quota');}});assert.equal(forbiddenPaid,0);assert.equal(persistenceFailure.status,'blocked');assert.match(persistenceFailure.error!,/checkpoint_write_failed/);
console.log('production-task: all stages, saved resume, spent/zero/deadline budgets, bounded repair, one feedback and explicit language acceptance passed; zero provider calls');

const localRepair=fresh();localRepair.stage='self_check';localRepair.repairContext=readProductionRepairContext({final_feedback:{kind:'execution',item_ids:['frozen-item'],preview:{timelineId:'frozen-timeline'}}});
let localFailed=false,scopeSeen=false;
await advanceProductionTask(localRepair,async t=>{
 if(t.stage==='self_check'&&!localFailed){localFailed=true;return{artifact:{receipt:negativePreviewReceipt},repair:'edit'};}
 if(t.stage==='edit'){assert.deepEqual(t.repairContext?.activeRepair?.final_feedback?.item_ids,['frozen-item']);scopeSeen=true;}
 return{artifact:{saved:true}};
},store);
assert.equal(localRepair.status,'awaiting_review');assert(scopeSeen,'an automatic preview repair cannot discard final-feedback scope');

const interactive=fresh();
interactive.input.humanBlueprintReview=true;
interactive.input.budget.maxRepairs=2;
const visited:string[]=[];
const fixtureWorker:Parameters<typeof advanceProductionTask>[1]=async t=>{
 visited.push(t.stage);
 const revision=`rev-${t.repairs}`;
 if(t.stage==='copy_review'&&t.repairs===0)return {artifact:{revision,author_self_check:[{id:'S1',status:'fix'}]},repair:'blueprint'};
 return {artifact:{revision,...(t.stage==='copy_review'?{authorSelfCheck:'passed',gate:{allowed:true}}:{})}};
};
await advanceProductionTask(interactive,fixtureWorker,store);
assert.equal(interactive.status,'awaiting_blueprint');
const beforeHuman=['analysis','blueprint','copy_review','blueprint','copy_review'];
assert.deepEqual(visited,beforeHuman,'known self-check defect must be repaired before handing off');
await advanceProductionTask(interactive,fixtureWorker,store);
assert.deepEqual(visited,beforeHuman);
const {resolveHumanBlueprint}=await import('./production-task');
await assert.rejects(resolveHumanBlueprint(interactive,'old','rev-1',undefined,store),/版本已变化/);
await resolveHumanBlueprint(interactive,'rev-1','rev-1','修改原片说明',store);
await advanceProductionTask(interactive,fixtureWorker,store);
assert.equal(interactive.status,'awaiting_blueprint');
assert.deepEqual(visited,[...beforeHuman,'blueprint','copy_review']);
await resolveHumanBlueprint(interactive,'rev-2','rev-2',undefined,store);
await advanceProductionTask(interactive,fixtureWorker,store);
assert.equal(interactive.status,'awaiting_review');
assert.deepEqual(visited.slice(7),['audio','edit','export','self_check']);
const dual=fresh();
dual.input.humanBlueprintReview=true;
dual.input.panelDelivery={productAssetId:'product',productAssetHash:'a'.repeat(64),salesAssetId:'sales',ctaAssetId:'cta',ctaAssetHash:'b'.repeat(64)};
const dualWorker=(verified:boolean):Parameters<typeof advanceProductionTask>[1]=>async t=>({artifact:{
 revision:'dual-r1',...(t.stage==='copy_review'?{authorSelfCheck:'passed',gate:{allowed:true},panelDeliveryVerified:verified}:{}),
}});
await advanceProductionTask(dual,dualWorker(false),store);
assert.equal(dual.status,'blocked','copy approval cannot substitute for the panel delivery checks');
assert.match(dual.error!,/human_blueprint_verified_receipts_missing/);
await advanceProductionTask(dual,dualWorker(true),store);
assert.equal(dual.status,'awaiting_blueprint');
await assert.rejects(resolveHumanBlueprint(dual,'dual-r1','dual-r1',undefined,store),/dual_delivery_execution_requires_variant_selection/);
assert.equal(dual.status,'awaiting_blueprint');

const missingReceipt=fresh();missingReceipt.input.humanBlueprintReview=true;
await advanceProductionTask(missingReceipt,async()=>({artifact:{revision:'fake'}}),store);
assert.equal(missingReceipt.status,'blocked');
assert.match(missingReceipt.error??'',/verified_receipts_missing/);
const noBudget=fresh();noBudget.input.humanBlueprintReview=true;noBudget.input.budget.maxRepairs=0;
await advanceProductionTask(noBudget,fixtureWorker,store);
assert.equal(noBudget.status,'blocked');
assert.deepEqual(noBudget.repairContext?.diagnostics?.author_self_check,[{id:'S1',status:'fix'}]);
console.log('interactive production: bounded repairs, receipt gate, stale rejection, human feedback, and no duplicated review verified');

const {recoverProductionGateway}=await import('./production-recovery');
const originalOperation='a24963be-10e4-4738-83f8-b15d03f8bc78';
const gatewayArgs={operationId:originalOperation,expectedRevision:7};
function sourceGatewayFailure(args:Record<string,unknown>,status:number|null){
 return {error:'gateway failure',receipt:{operationId:args.operationId,projectId:'test',status:'failed',
  requestsAttempted:1,receipt_persisted:true,phase:'gateway_request',upstream_http_status:status}};
}
const gatewayTask=fresh();gatewayTask.input.humanBlueprintReview=true;gatewayTask.input.budget.observation=3;
gatewayTask.input.budget.review=1;gatewayTask.input.budget.preview_review=3;
const delays:number[]=[],ids:unknown[]=[];
await advanceProductionTask(gatewayTask,async(t,c)=>{
 if(t.stage==='analysis'){
  const result=await recoverProductionGateway('observe_clipmentor_source_video',gatewayArgs,t.projectId,()=>c.remaining!('observation')>0,
   args=>c.effect('observation',String(args.operationId),async()=>{
    ids.push(args.operationId);
    return ids.length<3?sourceGatewayFailure(args,ids.length===1?504:429):{ok:true,operationId:args.operationId};
   }),async ms=>{delays.push(ms);}) as {ok?:boolean;gateway_operation_ids?:string[]};
  assert.equal(result.ok,true);assert.deepEqual(result.gateway_operation_ids,ids);
 }
 if(t.stage==='copy_review'){
  await c.effect('review','copy',async()=>({passed:true}));
  return {artifact:{revision:'gateway-fixture',authorSelfCheck:'passed',gate:{allowed:true}}};
 }
 return {artifact:{revision:'gateway-fixture'}};
},store);
assert.equal(gatewayTask.attempts.observation,3);assert.equal(gatewayTask.attempts.review,1);
assert.deepEqual(delays,[1500,3500]);assert.equal(new Set(ids).size,3);
await resolveHumanBlueprint(gatewayTask,'gateway-fixture','gateway-fixture',undefined,store);
await advanceProductionTask(gatewayTask,async(t,c)=>{
 if(t.stage==='self_check'){
  assert.equal(c.remaining!('review'),0);assert.equal(c.remaining!('preview_review'),3);
  let calls=0,reads=0;
  const failed={operationId:originalOperation,projectId:t.projectId,videoSha256:'fixture',requestsAttempted:1,
   receipt_persisted:true,status:'failed',scope:'rendered_preview_continuous_review',full_film_accepted:false,
   transport_diagnostic:{operation_id:originalOperation,http_status:null,curl_exit_code:28,error_kind:'curl_timeout',
    response_boundary:'no_final_response_unattributed',
    request_bytes:58_618_849,metrics:{size_upload:58_618_849,size_download:0,time_pretransfer:.2,time_starttransfer:.3},
    request_ids:{},response_body:{bytes:0}}};
  const result=await recoverProductionGateway('review_clipmentor_preview',{action:'request',operationId:originalOperation,videoSha256:'fixture'},t.projectId,
   ()=>c.remaining!('preview_review')>0,args=>c.effect('preview_review',String(args.operationId),async()=>{
    calls++;return {...failed,operationId:args.operationId};
   }),async()=>{},2,{allowRetry:true,readOriginal:async operationId=>{reads++;assert.equal(operationId,originalOperation);return failed;}}) as {status:string};
  assert.equal(result.status,'failed');
  assert.equal(calls,1,'a legacy timeout receipt without a retry policy must not create a fresh preview operation');
  assert.equal(reads,1);
  return {artifact:{receipt:result},pause:unavailablePreviewReceiptReason(result)};
 }
 return {artifact:{revision:'gateway-fixture'}};
},store);
assert.equal(gatewayTask.attempts.preview_review,1);
assert.equal(gatewayTask.attempts.review,1);
assert.equal(gatewayTask.attempts.render,0);
assert.equal(gatewayTask.status,'blocked');
assert.equal(gatewayTask.stage,'self_check');
assert.equal(gatewayTask.error,'Error: preview_review_timeout_unconfirmed');
assert(gatewayTask.completed.export);
for(const status of ['reserved','completed'] as const){
 const sent={operationId:originalOperation,projectId:'test',videoSha256:'fixture',requestsAttempted:1,
  receipt_persisted:true,status:'failed',upstream_http_status:504,
  scope:'rendered_preview_continuous_review',full_film_accepted:false};
 const late={...sent,status,...(status==='completed'?negativePreviewReceipt:{})};
 let attempts=0,reads=0;
 const recovered=await recoverProductionGateway('review_clipmentor_preview',{action:'request',operationId:originalOperation,videoSha256:'fixture'},
  'test',()=>true,async()=>{attempts++;return sent;},async()=>assert.fail('readback must not retry'),2,
  {allowRetry:true,readOriginal:async operationId=>{assert.equal(operationId,originalOperation);reads++;return late;}}) as Record<string,unknown>;
 assert.equal(attempts,1);assert.equal(reads,1);
 assert.equal(recovered.status,status==='completed'?'completed':'failed');
 if(status==='completed')assert.deepEqual(recovered.result,negativePreviewReceipt.result,'a late valid verdict keeps its content decision');
}

for(const [status,allowBudget,patch] of [
 [null,true,{}], [401,true,{}], [422,true,{}], [504,false,{}], [504,true,{receipt_persisted:false}],
 [504,true,{operationId:'foreign'}], [504,true,{phase:'validate_response'}],
] as const){
 let calls=0;
 await recoverProductionGateway('observe_clipmentor_source_video',gatewayArgs,'test',()=>allowBudget,async args=>{
  calls++;
  const result=sourceGatewayFailure(args,status);
  return {...result,receipt:{...result.receipt,...patch}};
 },async()=>{throw new Error('unsafe retry');});
 assert.equal(calls,1);
}
function noResponse(args:Record<string,unknown>,uploaded=0,code=28) {
 const result=sourceGatewayFailure(args,null);
 return {...result,receipt:{...result.receipt,transport_diagnostic:{
  operation_id:args.operationId,http_status:null,curl_exit_code:code,error_kind:code===28?'curl_timeout':'curl_failed',
  metrics:{size_upload:uploaded,time_pretransfer:uploaded?0.1:0,time_starttransfer:0},
  request_ids:{},response_body:{bytes:0},
 }}};
}
for(const [uploaded,modelBudget,failures,expectedCalls,expectedDebits] of [
 [0,1,4,5,1], [0,1,20,6,0], [2048,1,1,1,1], [2048,2,1,2,2],
]){
 const task=fresh();task.input.budget.observation=modelBudget;
 let calls=0;
 await advanceProductionTask(task,async(t,c)=>{
  if(t.stage==='analysis'){
   const execute=async()=>recoverProductionGateway('observe_clipmentor_source_video',gatewayArgs,t.projectId,
    next=>c.remaining!('observation')>0||c.hasEffect!('observation',next),async args=>(await c.effect('observation',String(args.operationId),async()=>({
     status:++calls<=failures?409:200,body:calls<=failures?noResponse(args,uploaded,[6,7,28][uploaded?2:(calls-1)%3]):{ok:true},
    }))).body,async()=>{});
   const first=await execute();
   const reread=await execute(); // A paid final receipt remains readable after the budget is used.
   assert.deepEqual(reread,first);
  }
  return {artifact:{saved:true}};
 },store);
 assert.equal(task.status,'awaiting_review',task.error);
 assert.equal(calls,expectedCalls);
 assert.equal(task.attempts.observation,expectedDebits);
 assert.equal(Object.values(task.effects).filter(e=>e.transportUnsubmitted).length,uploaded?0:Math.min(failures,6));
}
const {confirmedUnsubmittedGateway}=await import('./production-recovery');
const result=noResponse(gatewayArgs);
assert.equal(confirmedUnsubmittedGateway('observation',{body:result},originalOperation,'test'),true);
for(const patch of [
 {operation_id:'wrong'}, {request_ids:{'x-request-id':'upstream'}}, {response_body:{bytes:4}},
 {metrics:{size_upload:0,time_pretransfer:0}}, {error_kind:'aborted'},
]){
 const receipt={...result.receipt,transport_diagnostic:{...result.receipt.transport_diagnostic,...patch}};
 assert.equal(confirmedUnsubmittedGateway('observation',{body:{receipt}},originalOperation,'test'),false);
}
const preview={...result.receipt,videoSha256:'preview'};
assert.equal(confirmedUnsubmittedGateway('preview_review',{body:preview},originalOperation,'test'),true);
let mismatchedPreview=0;
await recoverProductionGateway('review_clipmentor_preview',{...gatewayArgs,action:'request',videoSha256:'other'},'test',
 ()=>true,async()=>{mismatchedPreview++;return preview;},async()=>{throw Error('wrong video retried');});
assert.equal(mismatchedPreview,1);
console.log('Gateway recovery: free pre-dispatch retries, charged uncertain outcomes, replay-safe accounting, bounded backoff and bound receipts verified.');

const {recordTechnicalRecovery,remainingContentRepairs,legacyTechnicalRecoveryEpochs}=await import('./production-task');
{
 const checkpoint=fresh();
 checkpoint.input.budget.routine={...checkpoint.attempts};
 checkpoint.input.budget.maxRepairs=3;checkpoint.repairs=3;
 checkpoint.blueprintFeedbackRepair=2;
 assert.equal(remainingContentRepairs(checkpoint),1,'the last proven human dispatch survives upgrading');
 checkpoint.blueprintFeedbackRepair=-1;
 assert.equal(remainingContentRepairs(checkpoint),0);
 checkpoint.manualBlueprintRepairs=123;
 assert.equal(remainingContentRepairs(checkpoint),0,'invalid saved counts cannot create repair allowance');
 checkpoint.technicalRecoveryEpochs=[1,2];
 checkpoint.manualBlueprintRepairs=2;
 assert.equal(remainingContentRepairs(checkpoint),0,'overlapping counts must not gain credit on the next automatic transition');
 checkpoint.technicalRecoveryEpochs=[2];
 delete checkpoint.manualBlueprintRepairs;
 checkpoint.blueprintFeedbackRepair=2;
 assert.equal(remainingContentRepairs(checkpoint),1,'one epoch cannot restore two allowances');
}
const separate=fresh();separate.input.budget.maxRepairs=1;
recordTechnicalRecovery(separate);
assert.equal(separate.repairs,1,'technical continuation receives a new effect namespace');
assert.equal(remainingContentRepairs(separate),1);
let contentReturns=0;
await advanceProductionTask(separate,async t=>{
 if(t.stage==='copy_review'){
  contentReturns++;
  return {artifact:{author_self_check:[{reason:'fixture content defect'}]},repair:'blueprint'};
 }
 return {artifact:{saved:true}};
},store);
assert.equal(contentReturns,2);
assert.equal(separate.repairs,2);
assert.equal(separate.status,'blocked');
assert.equal(remainingContentRepairs(separate),0,'a real content return still consumes the existing limit');

const old=fresh();
old.status='blocked';old.stage='blueprint';old.sequence=1;old.error='Error: copy_scope_incomplete';
const recovered={...old,status:'running' as const,sequence:2,repairs:1,projectRevision:'bound',
 repairContext:readProductionRepairContext({blueprint_structure_issue:'copy_scope_incomplete'})};
assert.deepEqual(legacyTechnicalRecoveryEpochs([recovered,old],recovered),[1]);
const zeroMigrated={...recovered,attempts:{...recovered.attempts,preview_review:0}};
assert.deepEqual(legacyTechnicalRecoveryEpochs([old,zeroMigrated],zeroMigrated),[1]);
const paidMigrated={...recovered,attempts:{...recovered.attempts,preview_review:1}};
assert.deepEqual(legacyTechnicalRecoveryEpochs([old,paidMigrated],paidMigrated),[]);
assert.deepEqual(legacyTechnicalRecoveryEpochs([{...old,error:'genuine content problem'},recovered],recovered),[]);
assert.deepEqual(legacyTechnicalRecoveryEpochs([{...old,taskId:'other'},recovered],recovered),[]);
assert.deepEqual(legacyTechnicalRecoveryEpochs([old,{...recovered,sequence:3}],{...recovered,sequence:3}),[]);
console.log('Production content repairs: verified legacy technical recovery is separate, content limit and operation namespaces remain enforced.');

const focused=fresh();focused.input.humanBlueprintReview=true;
const missing={id:'U-01',code:'picture_plan_group_explanation_missing'};
const mismatched={id:'U-02',code:'picture_plan_revisits_mismatch'};
const issues=(...rows:unknown[])=>'blueprint_stage_incomplete:'+JSON.stringify(rows);
focused.focusedBlueprintIssues=focusedBlueprintRepair(focused,issues(missing,mismatched));
assert(focused.focusedBlueprintIssues);
assert.equal(focusedBlueprintRepair(focused,issues(mismatched,missing)),undefined);
assert.equal(focusedBlueprintRepair(focused,issues({...missing,id:'U-03'})),undefined);
focused.focusedBlueprintIssues=focusedBlueprintRepair(focused,issues(missing));
assert(focused.focusedBlueprintIssues);
focused.attempts.model=focused.input.budget.model;
assert.equal(focusedBlueprintRepair(focused,issues(missing)),undefined);
assert.equal(focusedBlueprintRepair(fresh(),issues(missing)),undefined);
assert.equal(focusedBlueprintRepair({...focused,attempts:{...focused.attempts,model:0}},issues({id:'U-01',code:'source_hash_missing_or_changed'})),undefined);
const focusedTargets=fresh();
focusedTargets.input.humanBlueprintReview=true;
assert.equal(focusedBlueprintRepair(focusedTargets,issues({...missing,targets:['L1','L2']},null)),undefined);
focusedTargets.focusedBlueprintIssues=focusedBlueprintRepair(focusedTargets,issues({...missing,targets:['L1','L2']}));
assert(focusedTargets.focusedBlueprintIssues);
focusedTargets.focusedBlueprintIssues=focusedBlueprintRepair(focusedTargets,issues({...missing,targets:['L2']}));
assert(focusedTargets.focusedBlueprintIssues);
console.log('Focused blueprint continuation: only new or strictly shrinking known defects under the model cap.');


{
 const stale=fresh();
 const settled={...structuredClone(stale),sequence:1,status:'completed' as const};
 await store.save(settled);
 await runProductionWithRecovery(stale,async()=>{throw Error('stale launch must not run');},async()=>{},store,async()=>{
  assert(cancelActiveProductionTask(stale.projectId,stale.taskId));
  throw Error('checkpoint temporarily unreadable during preparation');
 });
 assert.equal(stale.status,'completed');
 assert.deepEqual(await store.load(stale.projectId,stale.taskId),settled,'cancellation during preparation cannot rewrite terminal work');
}
for(const waiting of ['awaiting_review','awaiting_blueprint'] as const){
 const freshened=fresh();let workerVisits=0;
 await runProductionWithRecovery(freshened,async()=>{workerVisits++;return{artifact:{saved:true}};},async()=>{},store,async()=>{
  freshened.status=waiting;
  await store.save(freshened);
  assert(cancelActiveProductionTask(freshened.projectId,freshened.taskId));
  return true;
 });
 assert.equal(freshened.status,'cancelled','a refreshed waiting snapshot cannot swallow cancellation of its preparation owner');
 assert.equal((await store.load(freshened.projectId,freshened.taskId)).status,'cancelled');
 assert.equal(workerVisits,0);assert.deepEqual(freshened.attempts,fresh().attempts);
}
const background=fresh();
let restorations=0;
await runProductionWithRecovery(background,async t=>{
 if(t.stage==='analysis'&&t.repairs===0)throw Error('fixture recoverable');
 return {artifact:{saved:true}};
},async t=>{
 assert.equal(t.status,'blocked');
 restorations++;
 t.repairs++;
},store);
assert.equal(background.status,'awaiting_review');
assert.equal(restorations,1);
const halted=fresh();
await runProductionWithRecovery(halted,async()=>{throw Error('fixture no progress');},async()=>{},store);
assert.equal(halted.status,'blocked');
assert.match(halted.error!,/no progress/);
const sourceStopped=fresh();
sourceStopped.status='blocked';
sourceStopped.error='Error: production_source_breakdown_no_progress';
let sourceDispatches=0;
await runProductionWithRecovery(sourceStopped,async()=>{
 sourceDispatches++;
 return {artifact:{saved:true}};
},async()=>{},store);
assert.equal(sourceDispatches,0,'a repeated analysis format error remains stopped on resume');
assert.equal(sourceStopped.status,'blocked');
const {isSettledSiblingReview}=await import('./production-task-store');
const staleReview=fresh();
staleReview.stage='copy_review';staleReview.status='blocked';staleReview.sequence=12;
staleReview.error='Error: production_project_changed; reconcile the saved project before resuming';
staleReview.attempts.review=1;
staleReview.effects['copy_review:initial:0:operation']={kind:'review',status:'reserved',operationId:'operation'};
const settledReview=structuredClone(staleReview);
settledReview.projectRevision='saved-review-revision';
settledReview.error='Error: 已用完自动返修额度';
settledReview.effects['copy_review:initial:0:operation']={kind:'review',status:'completed',operationId:'operation',
 result:{status:200,body:{operationId:'operation',receipt:{content_digest:'saved-digest',verdict:'insufficient_evidence'}}}};
assert(isSettledSiblingReview(staleReview,settledReview,'saved-review-revision','saved-digest','insufficient_evidence'));
assert(!isSettledSiblingReview(staleReview,settledReview,'saved-review-revision','different-digest','insufficient_evidence'));
assert(!isSettledSiblingReview(staleReview,settledReview,'saved-review-revision','saved-digest','pass'));
assert(!isSettledSiblingReview(staleReview,{...settledReview,sequence:13},'saved-review-revision','saved-digest','insufficient_evidence'));
assert(!isSettledSiblingReview(staleReview,{...settledReview,attempts:{...settledReview.attempts,review:2}},'saved-review-revision','saved-digest','insufficient_evidence'));
const cancellingRecovery=fresh();
let recoveryEntered!:()=>void,releaseRecovery!:()=>void,recoveryWork=0;
const recoveryEnteredPromise=new Promise<void>(resolve=>{recoveryEntered=resolve;});
const recoveryReleasedPromise=new Promise<void>(resolve=>{releaseRecovery=resolve;});
const pendingRecovery=runProductionWithRecovery(cancellingRecovery,async()=>{
 recoveryWork++;throw Error('fixture recoverable');
},async t=>{recoveryEntered();await recoveryReleasedPromise;t.repairs++;},store);
await recoveryEnteredPromise;
assert.equal(cancelActiveProductionTask(cancellingRecovery.projectId,cancellingRecovery.taskId),true);
await assert.rejects(advanceProductionTask(structuredClone(cancellingRecovery),async()=>{throw Error('must not run');},store),/already running/);
releaseRecovery();
await pendingRecovery;
assert.equal(cancellingRecovery.status,'cancelled');assert.equal(saved.status,'cancelled');assert.equal(recoveryWork,1);
const unsavedRecovery=fresh();
let unsafeReconciles=0;
await runProductionWithRecovery(unsavedRecovery,async()=>{throw Error('must not run');},async()=>{unsafeReconciles++;},{...store,async save(){throw Error('checkpoint unavailable');}});
assert.equal(unsafeReconciles,0);
const cancellingAtReview=fresh();
await advanceProductionTask(cancellingAtReview,async()=>({artifact:{saved:true}}),{
 ...store,
 async save(t){
  await store.save(t);
  if(t.status==='awaiting_review')assert(cancelActiveProductionTask(t.projectId,t.taskId));
 },
});
assert.equal(saved.status,'cancelled');
console.log('Production background recovery: verified progress relaunches within one task, unchanged checkpoint stays paused.');

const independent=fresh();independent.input.humanBlueprintReview=true;
const firstVerdict={status:'bound',review_approved:false,units:[{unit_id:'U1'},{unit_id:'U2'}],delivery_checks:[{verdict:'pass'}]};
independent.focusedIndependentUnits=focusedIndependentRepair(independent,firstVerdict);
assert.deepEqual(independent.focusedIndependentUnits,['U1','U2']);
assert(!focusedIndependentRepair(independent,firstVerdict));
assert(!focusedIndependentRepair(independent,{...firstVerdict,units:[{unit_id:'U2'}],delivery_checks:[{verdict:'needs_revision'}]}));
independent.focusedIndependentUnits=focusedIndependentRepair(independent,{...firstVerdict,units:[{unit_id:'U2'}]});
assert.deepEqual(independent.focusedIndependentUnits,['U2']);
independent.attempts.review=independent.input.budget.review;
assert(!focusedIndependentRepair(independent,{...firstVerdict,units:[{unit_id:'U2'}]}));

{
 const original=fresh();
 original.stage='copy_review';
 original.completed.analysis={at:1,artifact:{revision:'analysis-revision'}};
 original.completed.blueprint={at:2,artifact:{revision:'blueprint-revision'}};
 original.completed.copy_review={at:3,artifact:{operationId:'old-verdict'}};
 const before=structuredClone(original);
 const proposal={repair:'blueprint' as const,artifact:{revision:'new-revision',blueprint_structure_issue:issues(missing)}};
 const planned=productionStageTransition(original,proposal);
 assert.equal(planned.kind,'repair');
 if(planned.kind!=='repair')throw new Error('expected repair snapshot');
 assert.equal(planned.task.projectRevision,'new-revision');
 assert.equal(planned.task.stage,'blueprint');
 assert.equal(planned.task.repairs,before.repairs+1);
 assert.deepEqual(planned.task.completed,{analysis:before.completed.analysis});
 assert.deepEqual(original,before);

 const stopped=productionStageTransition(original,proposal,'operator-stopped-this-repair');
 assert.equal(stopped.kind,'stop');
 if(stopped.kind!=='stop')throw new Error('expected halted repair snapshot');
 assert.equal(stopped.task.repairs,before.repairs);
 assert.equal(stopped.task.stage,before.stage);
 assert.deepEqual(stopped.task.completed,before.completed);
 assert.deepEqual(original,before);
}

// Batch policy: the routine estimate is not an extra approval gate.
const automatic=fresh();automatic.input.humanBlueprintReview=true;
automatic.input.budget={...automatic.input.budget,model:12,review:6,maxRepairs:3,routine:{model:6,review:3,observation:0,tts:1,render:1}};
let repairRuns=0;
await advanceProductionTask(automatic,async(t,c)=>{
 if(t.stage==='analysis'){
  await c.effect('model','repair',async()=>({saved:true}));
  if(++repairRuns<=4)return {artifact:{issue:'fixture'},repair:'analysis'};
 }
 return {artifact:{revision:'batch-r',authorSelfCheck:'passed',gate:{allowed:true}}};
},store);
assert.equal(automatic.status,'blocked');
assert.match(automatic.error!,/已用完自动返修额度/);
assert.equal(automatic.repairs,3);
assert.equal(repairRuns,4,'one initial draft and exactly three scheduled repairs');
assert.equal(automatic.attempts.model,4);
const ceiling=fresh();ceiling.input.humanBlueprintReview=true;
ceiling.input.budget={...automatic.input.budget,model:2,routine:{model:1,review:3,observation:0,tts:1,render:1}};
await advanceProductionTask(ceiling,async(t,c)=>{await c.effect('model','repair',async()=>null);return {artifact:{issue:'fixture'},repair:'analysis'};},store);
assert.equal(ceiling.status,'blocked');assert.equal(ceiling.attempts.model,2);assert.match(ceiling.error!,/model budget exhausted/);

const {panelProductionBudget,outputProductionBudget}=await import('./production-budget');
const batchBudget=panelProductionBudget();validateProductionInput({...input,budget:batchBudget});
assert.equal(batchBudget.review,2*batchBudget.routine!.review);
const childBudget=outputProductionBudget(batchBudget,37);
assert.equal(childBudget.model,37);assert.equal(childBudget.review,6);assert.equal(childBudget.observation,2);
assert.throws(()=>validateProductionInput({...input,budget:{...batchBudget,routine:{...batchBudget.routine!,review:7}}}),/routine review/);
let copyCalls=0;const copyIds:string[]=[];
const copyResult=await recoverProductionGateway('request_clipmentor_copy_review',gatewayArgs,'test',()=>copyCalls<4,async args=>{
 copyIds.push(String(args.operationId));copyCalls++;
 return copyCalls<4?{error:'failed',operationId:args.operationId,diagnostic:{operationId:args.operationId,
  code:'response_receipt_invalid',stage:'response_validation',requestsAttempted:1,retryable:false}}:{review_approved:false};
},async()=>{},6);
assert.equal(copyCalls,1);assert.equal(new Set(copyIds).size,1);assert.equal((copyResult as {diagnostic:{code:string}}).diagnostic.code,'response_receipt_invalid','schema failures retain original verdict and are not paid retries');
for(const [code,stage,attempts] of [['operation_unavailable','reservation',1],['review_storage_failed','persistence',1],['model_turn_failed','model_turn',null]] as const){
 let n=0;await recoverProductionGateway('request_clipmentor_copy_review',gatewayArgs,'test',()=>true,async args=>{
  n++;return {error:'failed',operationId:args.operationId,diagnostic:{operationId:args.operationId,code,stage,requestsAttempted:attempts,retryable:false}};
 },async()=>{throw Error('unknown result must not be retried');},6);assert.equal(n,1);
}
console.log('Batch hard caps, routine overrun, charged copy failures and unknown-outcome protection verified.');

// Restart the exact retry sequence: return the terminal saved receipt, no new provider call.
const replay=fresh();replay.input.budget={...panelProductionBudget(),review:4};replay.stage='analysis';
let copyPaid=0;
await advanceProductionTask(replay,async(t,c)=>{
 if(t.stage==='analysis'){
  const run=()=>recoverProductionGateway('request_clipmentor_copy_review',gatewayArgs,t.projectId,
   next=>c.remaining!('review')>0||c.hasEffect!('review',next),args=>c.effect('review',String(args.operationId),async()=>{
    copyPaid++;return copyPaid<4?{error:'failed',operationId:args.operationId,diagnostic:{operationId:args.operationId,
     code:'response_not_json',stage:'response_parse',requestsAttempted:1,retryable:false}}:{review_approved:false};
   }),async()=>{},replay.input.budget.review);
  const first=await run();assert.deepEqual(await run(),first);
 }
 return {artifact:{saved:true}};
},store);
assert.equal(copyPaid,1);assert.equal(replay.attempts.review,1);assert.equal(replay.status,'awaiting_review');
assert.equal(Object.values(replay.effects).filter(e=>e.transportUnsubmitted).length,0);
console.log('Schema/unknown review outcomes preserve original effect and never spend a second review on replay.');

// Preparation failures with a bound zero-request receipt are not paid model attempts.
for(const kind of ['observation','preview_review'] as const){
 const receipt={model_retry_policy:'no_automatic_retry',status:'failed',operationId:originalOperation,projectId:'test',receipt_persisted:true,requestsAttempted:0,requestsSent:0,phase:'prepare'};
 const wrap=(value:unknown)=>({body:kind==='observation'?{receipt:value}:value});
 assert.equal(confirmedUnsubmittedGateway(kind,wrap(receipt),originalOperation,'test'),true);
 for(const patch of [{requestsSent:1},{requestsAttempted:1},{projectId:'foreign'},{operationId:'other'}])
  assert.equal(confirmedUnsubmittedGateway(kind,wrap({...receipt,...patch}),originalOperation,'test'),false);
}
for(const name of ['observe_clipmentor_source_video','review_clipmentor_preview'] as const){
 let calls=0;await recoverProductionGateway(name,{...gatewayArgs,action:'request',videoSha256:'preview'},'test',()=>true,async args=>{
  calls++;const row={...sourceGatewayFailure(args,504).receipt,videoSha256:'preview',model_retry_policy:'no_automatic_retry'};
  return name==='observe_clipmentor_source_video'?{receipt:row}:row;
 },async()=>{throw Error('governed model request cannot be resubmitted');},6);assert.equal(calls,1);
}
console.log('Bound zero-request preparations remain free; unknown/wrong bindings remain charged; governed model failures do not retry.');

{
 const old=fresh();old.stage='self_check';old.input.humanBlueprintReview=true;
 old.attempts.review=1;
 const id='self_check:initial:0:'+originalOperation,released='self_check:initial:0:old-free';
 old.effects[id]={kind:'review',operationId:originalOperation,status:'reserved'};
 old.effects[released]={kind:'review',operationId:'old-free',status:'completed',transportUnsubmitted:true};
 let remainingBefore:number|undefined,found=false;
 await advanceProductionTask(old,async(_t,c)=>{
  remainingBefore=c.remaining!('preview_review');
  found=c.hasEffect!('preview_review',originalOperation);
  await c.effect('preview_review',originalOperation,async()=>assert.fail('Legacy effect must not redispatch'),async()=>({body:preview}));
  return {artifact:{saved:true}};
 },store);
 assert.equal(found,true);
 assert.equal(remainingBefore,2);
 assert.equal(old.effects[released].kind,'preview_review');
 assert.equal(old.attempts.review,0);
 assert.equal(old.attempts.preview_review,0);
 assert.equal(old.status,'awaiting_review');
}
{
 const old=fresh(),id='analysis:initial:0:original-review';
 old.attempts.review=1;
 old.effects[id]={kind:'review',operationId:'original-review',status:'reserved'};
 const entered=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
 let recovered=0;
 await advanceProductionTask(old,async(task,c)=>{
  if(task.stage==='analysis'){
   const work=()=>c.effect('review','original-review',async()=>assert.fail('No provider submission'),async()=>{
    recovered++;entered.resolve();await release.promise;return {saved:true};
   });
   const first=work();await entered.promise;
   try{
    await assert.rejects(c.effect('observation','original-review',async()=>assert.fail('No kind substitution')),/kind/);
    await assert.rejects(c.effect('review','original-review',async()=>assert.fail('No provider submission'),async()=>{recovered++;return {};}),/in_progress/);
   }
   finally{release.resolve();}
   await first;
   await assert.rejects(c.effect('observation','original-review',async()=>assert.fail('No cached wrong-kind result')),/kind/);
  }
  return {artifact:{saved:true}};
 },store);
 assert.equal(recovered,1);
 assert.equal(old.status,'awaiting_review',old.error);
}

// Output variants inherit the confirmed visual requirements without a child handoff-policy row.
const {boundVisualCriteria}=await import('./visual-done-criteria');
const inheritedPolicy:import('../../shared/clipmentor-handoff').HandoffPolicy={version:1,digest:'a'.repeat(64),brief:{version:1,briefId:'inherited-visual',revision:1,mode:'autonomous',phase:'planning',planner:'builtin_agent',executor:'builtin_agent',projectId:'test',timelineId:'timeline',objective:'Fixture final acceptance',blueprint:null,doneCriteria:[{id:'opening',quote:'Visible original',question:'Is original visible?',sectionId:'opening',pictureStage:'opening',layout:'original_underlay',reference:{assetId:'reference',fileName:'ref.png',seconds:0}}],budget:{maxModelTurns:0,maxToolCalls:0,maxElapsedMs:10000,paidToolCalls:{}}},assetBindings:[{id:'reference',kind:'image',src:'/media/uploads/ref.png',sourceContentHash:'b'.repeat(64)}],runIds:[],startedAt:null,modelTurns:0,toolCalls:0,paidCalls:{},callIds:[]};
const visualDigest=boundVisualCriteria(inheritedPolicy)!.digest;
const readyVariant=()=>{const v=fresh();v.status='awaiting_review';v.blueprintApproval={sourceProjectId:'parent',sourceTaskId:'parent-task',sourceRevision:'r1',digest:'c'.repeat(64),requirementsDigest:'d'.repeat(64),requirements:inheritedPolicy,confirmedAt:1};v.completed.self_check={at:1,artifact:{visualCriteriaDigest:visualDigest}};v.completed.export={at:1,artifact:{renderId:'current-render'}};return v;};
const acceptedVariant=readyVariant();await acceptProductionTask(acceptedVariant,true,store,{digest:visualDigest,confirmed:['opening'],renderId:'current-render'});assert.equal(acceptedVariant.status,'completed');assert.deepEqual(acceptedVariant.visualAcceptance?.confirmedIds,['opening']);
const wholePreview=readyVariant();await acceptProductionTask(wholePreview,true,store,{digest:visualDigest,wholePreviewConfirmed:true,renderId:'current-render'});assert.equal(wholePreview.status,'completed');assert.equal(wholePreview.visualAcceptance?.scope,'whole_preview');assert.deepEqual(wholePreview.visualAcceptance?.confirmedIds,[],'whole-preview acknowledgment is not a fabricated per-question answer');
for(const confirmation of [{digest:visualDigest,wholePreviewConfirmed:false,renderId:'current-render'},{digest:'old',wholePreviewConfirmed:true,renderId:'current-render'},{digest:visualDigest,wholePreviewConfirmed:true,renderId:'old'}]){const v=readyVariant();await assert.rejects(acceptProductionTask(v,true,store,confirmation));assert.equal(v.status,'awaiting_review');}
await assert.rejects(acceptProductionTask(readyVariant(),false,store,{digest:visualDigest,wholePreviewConfirmed:true,renderId:'current-render'}));
for(const confirmation of [{digest:visualDigest,confirmed:[],renderId:'current-render'},{digest:'wrong',confirmed:['opening'],renderId:'current-render'},{digest:visualDigest,confirmed:['opening'],renderId:'old-render'}]){const v=readyVariant();await assert.rejects(acceptProductionTask(v,true,store,confirmation));assert.equal(v.status,'awaiting_review');}
const staleVisual=readyVariant();staleVisual.completed.self_check!.artifact.visualCriteriaDigest='old';await assert.rejects(acceptProductionTask(staleVisual,true,store,{digest:visualDigest,confirmed:['opening'],renderId:'current-render'}));assert.equal(staleVisual.status,'awaiting_review');
console.log('Inherited output visual requirements: accepted only for current digest, full confirmations and current render.');

// Real 2026-11-07 source upload: HTTP 100, 2,359,296/13,597,513 bytes, 595s timeout.
// This is a possibly submitted attempt, never a free retry or a model verdict.
function partialSourceUpload(args:Record<string,unknown>){
 const failure=sourceGatewayFailure(args,100);
 return {...failure,receipt:{...failure.receipt,source_hash:'a'.repeat(64),subject:{revision:7,digest:'b'.repeat(64)},
  actual_handoff_verified:false,complete_film_accepted:false,
  transport_diagnostic:{operation_id:args.operationId,http_status:100,request_bytes:13597513,
   curl_exit_code:28,error_kind:'curl_timeout',metrics:{size_upload:2359296,size_download:0,
    time_pretransfer:2.055728,time_starttransfer:2.504034,time_total:595.075462},request_ids:{},response_body:{bytes:0}}}};
}
const savedSourceRead=(failure:ReturnType<typeof partialSourceUpload>)=>({ok:true,current_binding:'current',requestsSent:0,
 receipt:{...failure.receipt,requestsSent:0}});
{
 let calls=0,reads=0;const decisions:Array<{action:string}>=[];
 const recovered=await recoverProductionGateway('observe_clipmentor_source_video',gatewayArgs,'test',()=>calls<2,
  async(args:Record<string,unknown>)=>++calls===1?partialSourceUpload(args):{ok:true,operationId:args.operationId},async()=>{},2,
  {allowRetry:true,readOriginal:async()=>{reads++;return savedSourceRead(partialSourceUpload(gatewayArgs));},
   recordDecision:async(d:{action:string})=>{decisions.push(d);}}) as {ok:boolean};
 assert.equal(calls,2,'a persisted partial HTTP100 upload may use one remaining charged retry after readback');
 assert.equal(reads,1);assert.equal(recovered.ok,true);assert.equal(decisions[0].action,'retry_charged');
 assert.equal(confirmedUnsubmittedGateway('observation',{body:partialSourceUpload(gatewayArgs)},originalOperation,'test'),false);
}

{
 const failed=partialSourceUpload(gatewayArgs);
 const {upstream_http_status:_,...receipt}=failed.receipt;
 let calls=0;
 await recoverProductionGateway('observe_clipmentor_source_video',gatewayArgs,'test',()=>true,
  async()=>{calls++;return {...failed,receipt};},async()=>{},2,{allowRetry:true});
 assert.equal(calls,1,'diagnostic-only HTTP 100 must not enable automatic source retries');
}
const {freezeProductionInput}=await import('./production-task');
const automaticInput={...input,budget:{...input.budget,routine:{model:1,review:1,observation:1,tts:1,render:1}}};
assert.equal(freezeProductionInput(automaticInput).gatewayRecovery,'bounded');
assert.equal(automaticInput.gatewayRecovery,undefined,'freeze does not mutate the caller or retrofit a loaded task');
assert.equal(freezeProductionInput({...automaticInput,gatewayRecovery:'none'}).gatewayRecovery,'none');
assert.equal(freezeProductionInput(input).gatewayRecovery,'none','single-attempt preparation does not gain retry authority');
assert.throws(()=>freezeProductionInput({...input,gatewayRecovery:'arbitrary' as never}),/gateway recovery policy/);

for(const [reason,patch,allowed,mayRetry] of [
 ['budget_or_deadline_exhausted',{},false,true],
 ['automatic_retry_not_authorized',{},true,false],
 ['original_receipt_not_terminal',{receipt:{...savedSourceRead(partialSourceUpload(gatewayArgs)).receipt,status:'reserved'}},true,true],
 ['original_receipt_not_terminal',{receipt:{...savedSourceRead(partialSourceUpload(gatewayArgs)).receipt,status:'preparing'}},true,true],
 ['original_receipt_unbound_or_stale',{current_binding:'stale'},true,true],
 ['original_receipt_unbound_or_stale',{receipt:{...savedSourceRead(partialSourceUpload(gatewayArgs)).receipt,projectId:'foreign'}},true,true],
 ['original_receipt_unbound_or_stale',{receipt:{...savedSourceRead(partialSourceUpload(gatewayArgs)).receipt,source_hash:'c'.repeat(64)}},true,true],
 ['original_receipt_not_persisted',{receipt:{...savedSourceRead(partialSourceUpload(gatewayArgs)).receipt,receipt_persisted:false}},true,true],
] as const){
 let calls=0;const decisions:Array<{action:string;reason:string}>=[];
 await recoverProductionGateway('observe_clipmentor_source_video',gatewayArgs,'test',()=>allowed,
  async args=>{calls++;return partialSourceUpload(args);},async()=>{throw Error('unsafe second upload');},2,
  {allowRetry:mayRetry,readOriginal:async()=>({...savedSourceRead(partialSourceUpload(gatewayArgs)),...patch}),
   recordDecision:async d=>{decisions.push(d);}});
 assert.equal(calls,1,reason);assert.equal(decisions.at(-1)?.action,'stop',reason);assert.equal(decisions.at(-1)?.reason,reason);
}
{
 let calls=0;const decisions:Array<{reason:string}>=[];
 await recoverProductionGateway('observe_clipmentor_source_video',gatewayArgs,'test',()=>true,
  async args=>{calls++;return partialSourceUpload(args);},async()=>{throw Error('read unavailable');},2,
  {readOriginal:async()=>{throw Error('unavailable');},recordDecision:async d=>{decisions.push(d);}});
 assert.equal(calls,1);assert.equal(decisions.at(-1)?.reason,'original_receipt_unavailable');
}
function completedSourceRead(){
 const read=savedSourceRead(partialSourceUpload(gatewayArgs));
 return {...read,receipt:{...read.receipt,status:'completed',result:{operationId:originalOperation,source_hash:'a'.repeat(64),
  subject:{digest:'b'.repeat(64),revision:7},validation:{status:'valid'},scope:'source_windows_and_planned_capacity_only',
  actual_handoff_verified:false,complete_film_accepted:false}}};
}
{
 let calls=0;const decisions:Array<{action:string}>=[];
 const result=await recoverProductionGateway('observe_clipmentor_source_video',gatewayArgs,'test',()=>false,
  async()=>{calls++;return {error:'lost local response'};},async()=>{throw Error('no second upload');},2,
  {readOriginal:async()=>completedSourceRead(),recordDecision:async d=>{decisions.push(d);}}) as {ok:boolean;cached:boolean};
 assert.equal(calls,1);assert.equal(result.ok,true);assert.equal(result.cached,true);assert.equal(decisions[0].action,'reuse_saved_result');
}
{
 let calls=0;const read=completedSourceRead();read.receipt.result.source_hash='c'.repeat(64);
 const result=await recoverProductionGateway('observe_clipmentor_source_video',gatewayArgs,'test',()=>true,
  async args=>{calls++;return partialSourceUpload(args);},async()=>{throw Error('wrong result reused');},2,
  {readOriginal:async()=>read}) as {gateway_recovery_decisions:Array<{reason:string}>};
 assert.equal(calls,1);assert.equal(result.gateway_recovery_decisions.at(-1)?.reason,'completed_source_result_invalid');
}
{
 let calls=0;const negative={operationId:originalOperation,projectId:'test',videoSha256:'preview',status:'completed',
  full_film_accepted:false,scope:'rendered_preview_continuous_review',effective_review:{can_use_as_pass:false,status:'review_required'}};
 const result=await recoverProductionGateway('review_clipmentor_preview',{...gatewayArgs,action:'request',videoSha256:'preview'},'test',()=>true,
  async()=>{calls++;return {error:'local response lost'};},async()=>{throw Error('a saved verdict must not be retried');},2,
  {readOriginal:async()=>negative}) as typeof negative;
 assert.equal(calls,1);assert.equal(result.effective_review.can_use_as_pass,false);assert.equal(result.status,'completed');
}
{
 let calls=0;let latest=partialSourceUpload(gatewayArgs);
 const result=await recoverProductionGateway('observe_clipmentor_source_video',gatewayArgs,'test',()=>true,
  async args=>{calls++;latest=partialSourceUpload(args);return latest;},async()=>{},99,
  {readOriginal:async()=>savedSourceRead(latest)}) as {gateway_recovery_decisions:Array<{reason:string}>};
 assert.equal(calls,3,'uncertain submissions stop after two charged retries even with a larger task cap');
 assert.equal(result.gateway_recovery_decisions.at(-1)?.reason,'recovery_retry_limit');
}
{
 let calls=0,allowed=true;
 const result=await recoverProductionGateway('observe_clipmentor_source_video',gatewayArgs,'test',()=>allowed,
  async args=>{calls++;return partialSourceUpload(args);},async()=>{allowed=false;},2,
  {readOriginal:async()=>savedSourceRead(partialSourceUpload(gatewayArgs))}) as {gateway_recovery_decisions:Array<{reason:string}>};
 assert.equal(calls,1);assert.equal(result.gateway_recovery_decisions.at(-1)?.reason,'budget_or_deadline_exhausted_after_backoff');
}
{
 let calls=0;
 await assert.rejects(recoverProductionGateway('observe_clipmentor_source_video',gatewayArgs,'test',()=>true,
  async args=>{calls++;return partialSourceUpload(args);},async()=>{},2,
  {readOriginal:async()=>savedSourceRead(partialSourceUpload(gatewayArgs)),recordDecision:async()=>{throw Error('disk full');}}),/disk full/);
 assert.equal(calls,1,'no new request before its decision is durable');
}
for(const status of [400,401,403,422]){
 let calls=0;const failed=partialSourceUpload(gatewayArgs);
 failed.receipt.upstream_http_status=status;failed.receipt.transport_diagnostic.http_status=status;
 await recoverProductionGateway('observe_clipmentor_source_video',gatewayArgs,'test',()=>true,
  async()=>{calls++;return failed;},async()=>{throw Error('configuration or content error is not a transient upload');},2,
  {readOriginal:async()=>savedSourceRead(failed)});
 assert.equal(calls,1);
}
{
 const task=fresh();task.input.budget.observation=2;let calls=0,latest=partialSourceUpload(gatewayArgs);
 await advanceProductionTask(task,async(t,c)=>{
  if(t.stage==='analysis'){
   const execute=async()=>recoverProductionGateway('observe_clipmentor_source_video',gatewayArgs,t.projectId,
    next=>c.remaining!('observation')>0||c.hasEffect!('observation',next),async args=>{
     const response=await c.effect('observation',String(args.operationId),async()=>({status:++calls===1?502:200,
      body:calls===1?(latest=partialSourceUpload(args)):{ok:true,operationId:args.operationId}}));
     return response.body;
    },async()=>{},2,{allowRetry:true,readOriginal:async()=>savedSourceRead(latest)});
   const result=await execute();assert.deepEqual(await execute(),result,'restart reuses saved terminal effects, not another upload');
  }
  return {artifact:{saved:true}};
 },store);
 assert.equal(task.status,'awaiting_review',task.error);assert.equal(calls,2);assert.equal(task.attempts.observation,2);
 assert.equal(Object.values(task.effects).filter(e=>e.transportUnsubmitted).length,0,'partial HTTP100 uploads never refund a call');
}
console.log('Upload recovery: real HTTP100 regression, receipt reuse/isolation, unknown-outcome stop, frozen retry authority, charged limits, replay accounting and durable decisions passed; zero network/model calls.');

for(const [finding,category] of [
 [missing,'缺内容'],
 [mismatched,'绑定错'],
 [{id:'U-01',code:'picture_plan_phase_board_unreadable'},'门禁问题'],
] as const){
 const task=fresh();task.stage='blueprint';task.input.humanBlueprintReview=true;task.input.budget.maxRepairs=4;
 let dispatches=0;
 const replay=async(t:typeof task)=>{
  assert.equal(t.stage,'blueprint');
  dispatches++;
  return {artifact:{revision:'candidate-'+dispatches,blueprint_structure_issue:issues(finding)},repair:'blueprint' as const};
 };
 await advanceProductionTask(task,replay,store);
 assert.equal(task.status,'blocked');
 assert.equal(task.repairs,1);
 assert.equal(dispatches,2,'no third dispatch after a second identical finding');
 assert.match(task.error!,new RegExp('blueprint_repair_no_progress.*'+category));
 await advanceProductionTask(task,replay,store);
 assert.equal(dispatches,2,'no dispatch on retrying the same blocked checkpoint');
}
const narrowing=fresh();narrowing.stage='blueprint';narrowing.input.humanBlueprintReview=true;narrowing.input.budget.maxRepairs=4;
const progress=[
 {targets:['L1','L2'],...missing},{targets:['L2'],...missing},{targets:['L2'],...missing},
];
let progressDispatches=0;
await advanceProductionTask(narrowing,async()=>({artifact:{blueprint_structure_issue:issues(progress[progressDispatches++])},repair:'blueprint'}),store);
assert.equal(progressDispatches,3,'actually filling L1 earns one further dispatch under the existing budget');
assert.equal(narrowing.repairs,2);
assert.match(narrowing.error!,/blueprint_repair_no_progress.*L2/);

const {repeatedPictureRepair}=await import('./production-decisions');
const many=Array.from({length:40},(_,index)=>({...missing,id:'Unit-'+index,targets:['line-'+index]}));
assert(issues(...many).length>1600);
assert(repeatedPictureRepair(issues(...many),issues(...many.toReversed())));
assert(repeatedPictureRepair(issues(...many),issues(...many.slice(1))), 'fixing one group does not fix the remaining groups');
const repairA=issues({...missing,id:'A'}),repairB=issues({code:'existing_partner_composition_pixels_mismatch',id:'delivery'});
const {pictureRepairCoverage}=await import('./production-decisions');
assert.equal(repeatedPictureRepair(repairA,repairB),undefined);
assert(repeatedPictureRepair(repairB,repairA,pictureRepairCoverage(repairA)));
assert(repeatedPictureRepair(repairB,repairB));
assert.equal(repeatedPictureRepair(issues({...mismatched,targets:['revisit[0]','revisit[1]']}),
 issues({...mismatched,targets:['revisit[1]']})),undefined);

function schemaReceipt(finish='STOP',issue='invalid_judgment_schema'){
 return {status:'completed',scope:'rendered_preview_continuous_review',full_film_accepted:false,
  result:{finish_reasons:[finish],issues:[issue]},effective_review:{can_use_as_pass:false,
   manifest_binding:'frozen_at_request',blockers:[issue,'saved_review_not_passed']}};
}
function missingMediaReceipt(video?:number){
 const row=schemaReceipt('STOP','U01:teaching:insufficient_evidence');
 const usage={promptTokenCount:4123,...(video===undefined?{}:{promptTokensDetails:[{modality:'VIDEO',tokenCount:video}]})};
 return {...row,result:{...row.result,usage,media_transfer:{mode:'r2',confirmed_part_bytes:1024},
  judgment:{coverage:[{teaching:{status:'insufficient_evidence'}}]}}};
}
{
 const row=missingMediaReceipt(),r=row.result,check=isRetryablePreviewMediaMissingFailure;
 assert(check(row));
 assert(check(missingMediaReceipt(0)));
 assert(check({...row,result:{...r,media_transfer:{mode:'r2',bytes:1024},issues:['U01:missing_front_back_evidence'],
  usage:{promptTokensDetails:[{modality:'TEXT',tokenCount:9999}]}}}));
 for(const patch of [{issues:[]},{issues:[...r.issues,'U02:narrative:not_supported']},
  {judgment:{continuity:[{narrative:{status:'not_supported'}}]}},
  {raw_public_judgment:JSON.stringify({blueprint_alignment:{status:'not_supported'}})},
  {unit_results:[{model_narrative:'not_supported'}]}, {media_transfer:{mode:'r2',bytes:0}},
  {media_transfer:{mode:'inline',bytes:10}},{finish_reasons:['MAX_TOKENS']},{finish_reasons:['STOP','STOP']},
  {usage:{promptTokensDetails:[{modality:'VIDEO',tokenCount:0},{modality:'VIDEO',tokenCount:1}]}},
  {usage:{promptTokensDetails:[{modality:'VIDEO',tokenCount:'0'}]}},{usage:undefined}]){
  assert.equal(check({...row,result:{...r,...patch}}),false);
 }
 for(const patch of [{scope:'other'},{status:'failed'},{full_film_accepted:true},{effective_review:{can_use_as_pass:true}},
  {effective_review:{can_use_as_pass:false,blockers:['U01:not_supported']}}])assert.equal(check({...row,...patch}),false);
}

{
 const task=fresh(),videoSha256='d'.repeat(64),priorOperationId=crypto.randomUUID(),renderId='bound-render';
 task.stage='self_check';task.status='blocked';task.projectRevision='bound';
 task.input.budget.preview_review=2;task.attempts.preview_review=1;
 task.completed.export={at:1,artifact:{revision:'bound',renderId,videoSha256}};
 const binding={projectId:task.projectId,operationId:priorOperationId,videoSha256};
 const offer={videoSha256,renderId,priorOperationId,kind:'invalid_judgment_schema'};
 const request={videoSha256,renderId,priorOperationId,sequence:task.sequence,confirmed:true,chargeConfirmed:true,reason:'One new review'};
 const receipt={...binding,...schemaReceipt()};
 task.effects['self_check:initial:0:'+priorOperationId]={kind:'preview_review',operationId:priorOperationId,
  status:'completed',result:{body:receipt}};
 assert(isRetryablePreviewSchemaFailure(receipt));
 assert.deepEqual(chargedPreviewOffer(task),offer);
 const manual=authorizePreviewRetry(task,request,videoSha256);
 assert.equal(previewRetryReadback(manual,receipt),'request');
 assert.equal(previewRetryReadback(authorizePreviewRetry(task,{...request,chargeConfirmed:false},videoSha256),receipt),'stop');
 assert.equal(previewRetryReadback({...manual,previewReviewRetry:{...manual.previewReviewRetry!,readOnly:true}},receipt),'stop');
 for(const patch of [{operationId:'other'},{projectId:'other'},{videoSha256:'e'.repeat(64)}]){
  const changed={...receipt,...patch};
  task.effects['self_check:initial:0:'+priorOperationId].result={body:changed};
  assert.equal(chargedPreviewOffer(task),undefined);
  assert.equal(previewRetryReadback(manual,changed),'stop');
 }
 for(const rejected of [schemaReceipt('MAX_TOKENS'),schemaReceipt('STOP','invalid_coverage_row'),
  schemaReceipt('STOP','group:teaching:not_supported'),{...receipt,result:{...receipt.result,finish_reasons:[]}},
  {...receipt,result:{...receipt.result,finish_reasons:['STOP','STOP']}},{...receipt,scope:'other'},
  {...receipt,full_film_accepted:true},{...receipt,effective_review:undefined},{...receipt,status:'reserved'}]){
  assert.equal(isRetryablePreviewSchemaFailure(rejected),false);
 }
 for(const invalid of [schemaReceipt('MAX_TOKENS'),schemaReceipt('STOP','invalid_coverage_row')]){
  const body={...binding,...invalid};
  task.effects['self_check:initial:0:'+priorOperationId].result={body};
  assert.equal(chargedPreviewOffer(task),undefined);
  assert.throws(()=>authorizePreviewRetry(task,request,videoSha256),/charge_not_allowed/);
  assert.equal(previewRetryReadback(manual,body),'stop');
 }
 const media={...binding,...missingMediaReceipt()};
 task.effects['self_check:initial:0:'+priorOperationId].result={body:media};
 assert.deepEqual(chargedPreviewOffer(task),{...offer,kind:'upstream_media_missing'});
 const paidMedia=authorizePreviewRetry(task,request,videoSha256);
 assert.equal(previewRetryReadback(paidMedia,media),'request');
 assert.equal(previewRetryReadback(paidMedia,receipt),'stop');
 assert.equal(previewRetryReadback(manual,media),'stop');
 assert.equal(previewRetryReadback(authorizePreviewRetry(task,{...request,chargeConfirmed:false},videoSha256),media),'stop');
 task.effects['self_check:initial:0:'+priorOperationId].result={body:receipt};
 task.attempts.preview_review=manual.attempts.preview_review=2;
 assert.equal(chargedPreviewOffer(task),undefined);
 assert.throws(()=>authorizePreviewRetry(task,request,videoSha256),/charge_not_allowed/);
 assert.equal(previewRetryReadback(manual,receipt),'stop');
 console.log('PASS preview schema predicate, paid consent, read-only, receipt identity, finish and budget guards');
}
{
 const {mkdtemp,rm,writeFile}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {seedKeystore}=await import('../keystore');
 const {sha256File}=await import('../../shared/node-content-hash');
 const {copyTeachingPacketFromDoc}=await import('../../src/clipmentor/production-gate');
 const {productionPreviewFacts,previewFactsDigest,productionPreviewReviewInput}=await import('./production-preview-facts');
 const {previewBlueprintAlignmentDigest}=await import('./preview-review');
 const {createProductionGatewayEffects,productionGatewayDecisionArtifact}=await import('./production-gateway-effects');
 const {runProductionPreviewReview}=await import('./stage-audio-edit-export');
 const {createAgentRun,loadAgentArtifact}=await import('../../src/persist/agentRuntimeStore');
 const {default:projects}=await import('../../src/clipmentor/fixtures/production-saved-projects-20261028.json',{with:{type:'json'}});
 const doc=structuredClone(projects.cases[0].doc) as unknown as import('../../src/editor/types').ProjectDoc;
 const timeline=doc.timelines.find(t=>t.id===doc.activeTimelineId)!;
 const packet=await copyTeachingPacketFromDoc(doc);
 const facts=productionPreviewFacts(doc,timeline,packet);
 const alignment=previewBlueprintAlignmentDigest(productionPreviewReviewInput(doc,facts.input,packet));
 const dir=await mkdtemp(join(tmpdir(),'preview-schema-'));
 try{
  seedKeystore({MEDIA_DIR:dir});
  const path='/media/uploads/synthetic-preview.mp4',file=join(dir,'synthetic-preview.mp4');
  await writeFile(file,'Offline binding fixture. No rendered media.');
  const videoSha256=await sha256File(file);
  for(const mode of ['media-ok','media-still-missing','media-false-pass','media-false-negative','media-negative','media-present',
   'media-exhausted','media-first-only','success','rejected','first-only','exhausted','max-tokens','audit-failure','missing-audit','unavailable','stale-criteria','stale-alignment','manual'] as const){
   const task=fresh(),revision='bound';
   const media=mode.startsWith('media-');
   const retryKind=media?'upstream_media_missing':'invalid_judgment_schema';
   const retrySuffix=media?'media':'schema';
   const success=mode==='success'||mode==='media-ok';
   task.taskId=crypto.randomUUID();task.stage='self_check';task.projectRevision=revision;
   task.input.budget.preview_review=mode.endsWith('exhausted')?1:2;
   if(mode==='rejected'||mode==='media-still-missing')task.input.budget.preview_review=3; // A spare slot must not cause a third submission.
   if(mode.endsWith('first-only'))Object.assign(task.input.budget,{firstPassOnly:true,maxRepairs:0,routine:{...task.attempts,model:2}});
   task.completed.export={at:1,artifact:{path,revision,videoSha256,renderId:'r',facts_digest:previewFactsDigest(facts),
    blueprint_alignment_input_sha256:alignment}};
   await createAgentRun({version:1,projectId:task.projectId,runId:task.taskId,status:'running',askOnly:false,
    userInputPreview:'test',userInputDigest:'a'.repeat(64),createdAt:1,updatedAt:1,artifactIds:[],checkpointIds:[],proposalIds:[],events:[]});
   const sent:string[]=[];
   const decisions:string[]=[];
   const prior=crypto.randomUUID();
   if(mode==='manual'){
    task.previewReviewRetry={operationId:crypto.randomUUID(),priorOperationId:prior,videoSha256,
     renderId:'r',reason:'Confirmed',chargeConfirmed:true,authorizedAt:Date.now()};
    task.effects['self_check:initial:0:'+prior]={kind:'preview_review',operationId:prior,status:'completed',
     result:{body:{...schemaReceipt(),projectId:task.projectId,operationId:prior,videoSha256}}};
    task.attempts.preview_review=1;
   }
   let trace:unknown;
   await advanceProductionTask(task,async(current,stage)=>{
    assert.equal(current.stage,'self_check');
    const editor={revision,context:{getState:()=>timeline},async execute(name:string,args:Record<string,unknown>,id:string){
     assert.equal(name,'review_clipmentor_preview');
     assert.equal(args.videoSha256,videoSha256);
     if(args.action==='read'){
      assert.equal(mode,'manual');assert.equal(args.operationId,prior);
      return {...schemaReceipt(),projectId:task.projectId,operationId:prior,videoSha256};
     }
     assert.equal(args.action,'request');assert.equal(args.maxRequests,1);
     assert.equal(args.src,path);assert.deepEqual(args.executionManifest,facts.executionManifest);
     const op=String(args.operationId);
     const response=await stage.effect('preview_review',op,async operationId=>{
      assert.equal(operationId,op);
      assert.equal(id,sent.length?`preview-review-${retrySuffix}-retry`:'preview-review');
      if(sent.length)assert.deepEqual(decisions,[op],'audit must be persisted before the second submission');
      sent.push(op);
      const video=mode==='media-present'?42:sent.length===2?0:undefined;
      const fixture=media?missingMediaReceipt(video)
       :schemaReceipt(mode==='max-tokens'?'MAX_TOKENS':'STOP');
      if(mode==='media-negative')fixture.result.issues.push('U02:narrative:not_supported');
      const receipt={...fixture,projectId:task.projectId,
       operationId,videoSha256,visualCriteriaDigest:'visual'};
      if(mode==='media-false-negative'&&sent.length===2){
       const issues=['U02:narrative:not_supported'];
       return {status:200,body:{...receipt,result:{...receipt.result,issues},effective_review:{can_use_as_pass:false,
        manifest_binding:'frozen_at_request',blockers:[...issues,'saved_review_not_passed'],blueprint_alignment_input_sha256:alignment}}};
      }
      const pass=sent.length===2&&mode!=='rejected'&&mode!=='media-still-missing';
      const body=pass&&mode==='unavailable'?{status:'failed'}:{...receipt,
       visualCriteriaDigest:pass&&mode==='stale-criteria'?'changed':'visual',
       result:pass?{finish_reasons:['STOP'],issues:[],...(media?{usage:{promptTokensDetails:[
        {modality:'VIDEO',tokenCount:mode==='media-false-pass'?0:42}]}}:{})}:receipt.result,
       effective_review:{can_use_as_pass:pass,blueprint_alignment_input_sha256:pass&&mode==='stale-alignment'?'changed':alignment}};
      return {status:200,body};
     });
     return response.body;
    }} as unknown as Parameters<typeof runProductionPreviewReview>[0]['editor'];
    const gateway=createProductionGatewayEffects(current,stage,editor);
    const retryId=gateway.operation(`independent-review-${retrySuffix}-retry`);
    const invoke=()=>runProductionPreviewReview({task:current,stage,editor,doc,policy:null,criteria:{digest:'visual'},...gateway,
     recordGatewayDecision:mode==='missing-audit'?undefined:async(kind,decision)=>{
      assert.deepEqual(decision,{operation_id:sent[0],action:'retry_charged',reason:`preview_review_${retryKind}_retry`,next_operation_id:retryId});
      if(mode==='audit-failure')throw Error('audit write failed');
      const record=productionGatewayDecisionArtifact(current,revision,kind,decision,stage.remaining!(kind));
      await gateway.recordGatewayDecision(kind,decision);
      const persisted=await loadAgentArtifact(task.projectId,record.artifactId);
      assert.equal(persisted?.body,record.body);
      assert.equal(JSON.parse(persisted!.body).type,'clipmentor-gateway-recovery/v1');
      decisions.push(retryId);
     }});
    const result=await invoke();
    trace=result.artifact.schema_retry;
    if(success){
     assert.equal(result.artifact.preview,path);
     assert.equal(stage.remaining!('preview_review'),0);
     assert.deepEqual(await invoke(),result,'checkpoint replay must reuse both operations');
    }
    return result;
   },store);
   const twice=['media-ok','media-still-missing','media-false-pass','media-false-negative','success','rejected','unavailable','stale-criteria','stale-alignment'].includes(mode);
   assert.equal(sent.length,twice?2:1,mode+': '+task.error);
   const priorCount=mode==='manual'?1:0;
   assert.equal(task.attempts.preview_review,sent.length+priorCount);
   assert.equal(Object.keys(task.effects).length,sent.length+priorCount);
   assert.equal(new Set(sent).size,sent.length);
   assert.equal(decisions.length,twice?1:0);
   assert.equal(task.status,success?'awaiting_review':'blocked');
   if(mode==='media-still-missing'){
    assert.equal(task.input.budget.preview_review,3);
    assert.equal(chargedPreviewOffer(task),undefined,'no third review with spare budget');
   }
   if(success||media&&twice||mode==='rejected'||mode==='unavailable')assert.deepEqual(trace,{
    prior_operation_id:sent[0],retry_operation_id:sent[1],reason:`preview_review_${retryKind}`});
   if(!success){
    const reason={'audit-failure':'audit write failed','missing-audit':'gateway_recovery_decision_not_saved',
     'max-tokens':'preview_review_incomplete_generation',
     unavailable:'preview_review_receipt_unavailable','stale-alignment':'preview_blueprint_alignment_receipt_missing_or_stale',
     'stale-criteria':'handoff_visual_criteria_preview_missing_or_stale'};
    assert.equal(task.error,'Error: '+(media?'preview_review_evidence_unverified':reason[mode as keyof typeof reason]??'preview_review_invalid_judgment_schema'));
   }
   console.log('PASS preview retry',mode,'requests',sent.length,'decisions',decisions.length,task.status);
  }
 }finally{await rm(dir,{recursive:true,force:true});}
}
