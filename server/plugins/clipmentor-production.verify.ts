import { verifyProductionColdStart } from './clipmentor-production-cold-start.verify-suite';
import assert from 'node:assert/strict';
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {once} from 'node:events';
import {createMiniConnect} from '../../desktop/mini-connect';
import {mkdtemp,rm,mkdir,writeFile,readFile} from 'node:fs/promises';
import {readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {resetSharedKvMemory} from '../../src/persist/sharedKv';
import {resetAgentRuntimeStoreMemory} from '../../src/persist/agentRuntimeStore';


const directory=await mkdtemp(join(tmpdir(),'production-task-http-'));
const previousData=process.env.OPENCHATCUT_DATA_DIR;process.env.OPENCHATCUT_DATA_DIR=directory;
process.env.OPENCHATCUT_DEV_PROFILE_ID='11111111-1111-4111-8111-111111111111';
const {createProductionTask}=await import('../clipmentor/production-task');
const {productionTaskStore}=await import('../clipmentor/production-task-store');
const {resetServerRunStoreForTest,flushServerRunPersistence}=await import('../agent-runs/store');
const {clipMentorProductionPlugin}=await import('./clipmentor-production');
assert.equal((await import('../runtime-profile')).runtimeProfile().rootDir,directory,'test storage must be resolved after isolation');
const {activateOfflineAgentRuntimeBackend}=await import('../external-agent/agent-runtime-persistence');
const {setKeys}=await import('../keystore');
await setKeys({ROOTIFY_GATEWAY_API_KEY:'local-fixture-only'});
resetSharedKvMemory();resetAgentRuntimeStoreMemory();resetServerRunStoreForTest();activateOfflineAgentRuntimeBackend();
let release!:()=>void,started!:()=>void;
const blocked=new Promise<void>(r=>{release=r;}),entered=new Promise<void>(r=>{started=r;});
const steps:string[]=[],batchSteps:string[]=[];
const pausedEffectStarted=Promise.withResolvers<void>(),finishPausedEffect=Promise.withResolvers<void>();
const pauseCalls:string[]=[];
let previewRetryRequests=0;
let previewReadbacks=0;
const plugin=clipMentorProductionPlugin(async(t,ctx)=>{
 if(t.projectId==='panel-operator-pause'){
  if(t.stage==='analysis'){
   await ctx.effect('model','first',async()=>{pauseCalls.push('first');pausedEffectStarted.resolve();await finishPausedEffect.promise;return 'saved receipt';});
   await ctx.effect('model','second',async()=>{pauseCalls.push('second');return 'new receipt';});
   return {artifact:{resumed:true}};
  }
  return {artifact:{verifiedFixture:true},pause:'fixture_completed_pause_probe'};
 }
 if(t.previewReviewRetry){
  assert.equal(t.stage,'self_check');
  assert.equal(t.completed.export?.artifact.renderId,t.previewReviewRetry.renderId);
  assert(t.previewReviewRetry.readOnly);
  previewReadbacks++;
  await assert.rejects(ctx.effect('preview_review',t.previewReviewRetry.operationId,async()=>++previewRetryRequests),/budget exhausted/);
  return {artifact:{receipt:{fixtureOnly:true}},pause:'preview_retry_original_outcome_unavailable'};
 }
 if(t.sharedProduction?.prepared){batchSteps.push(`${t.input.panelDelivery?.audience}:${t.stage}`);return {artifact:{revision:t.projectRevision,blueprint_digest:t.blueprintApproval!.digest,requirementsDigest:t.blueprintApproval!.requirementsDigest,authorSelfCheck:'passed',gate:{allowed:true},panelDeliveryVerified:true,fixtureOnly:true}};}
 steps.push(t.stage);if(t.stage==='analysis'){started();await blocked;}return {artifact:{verifiedFixture:true}};
});
const app=createMiniConnect(e=>{throw e;});
const server=createServer((req,res)=>app.handle(req,res));server.listen(0,'127.0.0.1');await once(server,'listening');
const address=server.address();assert(address&&typeof address==='object');const origin=`http://127.0.0.1:${address.port}`;
(plugin.configureServer as (s:unknown)=>void)({httpServer:server,config:{server:{port:address.port}},middlewares:{use:(route:string,fn:(req:IncomingMessage,res:ServerResponse)=>void)=>app.use(route,fn)}});
const input={projectId:'production-fixture',sourceAssetId:'source',product:{name:'Fixture',category:'test'},brief:'zero provider task',
 author:{provider:'openai',model:'fixture',apiMode:'responses'},reviewer:{provider:'openai',model:'fixture',apiMode:'responses'},
 budget:{model:0,review:0,observation:0,tts:0,render:0,maxElapsedMs:10000,maxRepairs:0}};
const post=(body:unknown,authorized=true)=>fetch(`${origin}/api/clipmentor/production-task`,{method:'POST',headers:{'Content-Type':'application/json',...(authorized?{Origin:origin,'Sec-Fetch-Site':'same-origin'}:{})},body:JSON.stringify(body)});
try{
 assert.equal((await post({action:'create',input},false)).status,403);
 const saveInitial=productionTaskStore.save;
 let lostInitialAck=false;
 productionTaskStore.save=async(task,guards)=>{
  await saveInitial(task,guards);
  if(task.projectId===input.projectId&&task.status==='queued'&&!lostInitialAck){
   lostInitialAck=true;
   throw Error('fixture: lost initial checkpoint acknowledgement');
  }
 };
 let res:Response;
 try{res=await post({action:'create',input});}finally{productionTaskStore.save=saveInitial;}
 assert(lostInitialAck);assert.equal(res.status,202);const created=await res.json();await entered;
 // HTTP submit has finished. No SSE consumer or browser-tool result ever exists.
 const running=await productionTaskStore.load(input.projectId,created.taskId);assert.equal(running.status,'running');
 assert.equal((await post({action:'resume',projectId:input.projectId,taskId:created.taskId})).status,409);
 release();
 let task=running;
 for(let n=0;n<200;n++){task=await productionTaskStore.load(input.projectId,created.taskId);if(task.status==='awaiting_review')break;await new Promise(r=>setTimeout(r,5));}
 assert.equal(task.status,'awaiting_review');assert.equal(steps.length,7);assert.equal(task.attempts.model,0);
 for(let n=0;n<200;n++){const r=await fetch(`${origin}/api/clipmentor/production-task?projectId=${input.projectId}&taskId=${created.taskId}`,{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}});if(!(await r.json()).executionActive)break;await new Promise(r=>setTimeout(r,5));}
 // Drop every in-memory run/sidecar cache; recover from the canonical persisted artifacts.
 await flushServerRunPersistence();resetServerRunStoreForTest();resetAgentRuntimeStoreMemory();activateOfflineAgentRuntimeBackend();
 const recovered=await productionTaskStore.load(input.projectId,created.taskId);assert.equal(recovered.status,'awaiting_review');assert.deepEqual(recovered.completed,task.completed);
 const get=await fetch(`${origin}/api/clipmentor/production-task?projectId=${input.projectId}&taskId=${created.taskId}`,{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}});
 const readback=await get.json();assert.equal(get.status,200);assert.equal(readback.taskId,created.taskId);
 assert.equal(readback.blueprintReadiness.code,'project_missing');assert.equal(readback.blueprintReadiness.next,'blueprint');
 assert.equal(readback.blueprintReadiness.complete_film_accepted,false,'a completed mocked task cannot certify a missing project');
 assert.equal((await post({action:'accept',projectId:input.projectId,taskId:created.taskId,malayDeliveryConfirmed:false})).status,409);
 const finalAcceptance={action:'accept',projectId:input.projectId,taskId:created.taskId,malayDeliveryConfirmed:true};
 const saveAcceptance=productionTaskStore.save;
 try{
  productionTaskStore.save=async(next,guards)=>{
   if(next.taskId===created.taskId&&next.status==='completed')throw Error('fixture: failed before acceptance write');
   await saveAcceptance(next,guards);
  };
  assert.equal((await post(finalAcceptance)).status,409);
  assert.equal((await productionTaskStore.load(input.projectId,created.taskId)).status,'awaiting_review');
  productionTaskStore.save=async(next,guards)=>{
   await saveAcceptance(next,guards);
   if(next.taskId===created.taskId&&next.status==='completed')throw Error('fixture: lost acceptance acknowledgement');
  };
  const accepted=await post(finalAcceptance);
  assert.equal(accepted.status,200,JSON.stringify(await accepted.json()));
 }finally{productionTaskStore.save=saveAcceptance;}
 // A saved queue/start snapshot may be stale by the time it is dispatched.
 // Re-read under the execution owner so it cannot resurrect a completed run.
 const lateSnapshot=structuredClone(running),readCurrentTask=productionTaskStore.load;
 let staleReadOnce=true;const stepsBeforeStaleLaunch=steps.length;
 productionTaskStore.load=async(project,id)=>{if(project===input.projectId&&id===created.taskId&&staleReadOnce){staleReadOnce=false;return structuredClone(lateSnapshot);}return readCurrentTask(project,id);};
 try{assert.equal((await post({action:'resume',projectId:input.projectId,taskId:created.taskId})).status,202);}finally{productionTaskStore.load=readCurrentTask;}
 for(let i=0;i<200;i++){
  const response=await fetch(`${origin}/api/clipmentor/production-task?projectId=${input.projectId}&taskId=${created.taskId}`,{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}});
  if(!(await response.json()).executionActive)break;
  await new Promise(resolve=>setTimeout(resolve,5));
 }
 assert.equal(steps.length,stepsBeforeStaleLaunch,'a stale dispatch snapshot must not execute completed stages again');
 assert.equal((await productionTaskStore.load(input.projectId,created.taskId)).status,'completed','stale dispatch cannot revoke final acceptance');
 {
  const pending=Promise.withResolvers<void>(),entered=Promise.withResolvers<void>();
  let reads=0;
  productionTaskStore.load=async(project,id)=>{
   if(project===input.projectId&&id===created.taskId){
    if(++reads===1)return structuredClone(lateSnapshot);
    if(reads===2){entered.resolve();await pending.promise;throw Error('temporary checkpoint read failure');}
   }
   return readCurrentTask(project,id);
  };
  try{
   assert.equal((await post({action:'resume',projectId:input.projectId,taskId:created.taskId})).status,202);
   await entered.promise;pending.resolve();
   for(let i=0;i<200;i++){
    const response=await fetch(`${origin}/api/clipmentor/production-task?projectId=${input.projectId}&taskId=${created.taskId}`,{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}});
    if(!(await response.json()).executionActive)break;
    await new Promise(resolve=>setTimeout(resolve,5));
   }
   assert.equal((await readCurrentTask(input.projectId,created.taskId)).status,'completed','a launch read failure cannot rewrite a newer terminal checkpoint');
   assert.equal(steps.length,stepsBeforeStaleLaunch);
  }finally{pending.resolve();productionTaskStore.load=readCurrentTask;}
 }
 {
  const projectId='preview-retry-fixture';
  const {setStoredEntry}=await import('./project-store');
  const {projectDoc}=await import('../external-agent/offline-runtime.verify-fixtures');
  const {loadOfflineStoredProject}=await import('../external-agent/offline-project-store');
  const {uploadDir}=await import('../media-dir');
  await setStoredEntry('project:'+projectId,projectDoc());
  const bytes=Buffer.from('fixture render identity'),filename='fixture-preview-retry.mp4';
  const videoSha256=createHash('sha256').update(bytes).digest('hex');
  await mkdir(uploadDir(),{recursive:true});await writeFile(join(uploadDir(),filename),bytes);
  const saved=await createProductionTask({...input,projectId,author:{...input.author,origin},reviewer:{...input.reviewer,origin},budget:{...input.budget,preview_review:1}} as Parameters<typeof createProductionTask>[0]);
  const priorOperationId='24d661a2-372f-4001-89b8-e611ee1ad7a8',renderId='fixture-saved-render';
  saved.status='blocked';saved.stage='self_check';saved.createdAt=1;saved.projectRevision=(await loadOfflineStoredProject(projectId))!.revision;
  saved.completed.export={at:2,artifact:{path:'/media/uploads/'+filename,renderId,revision:saved.projectRevision}};
  saved.attempts.preview_review=1;
  saved.effects['self_check:initial:0:'+priorOperationId]={kind:'preview_review',operationId:priorOperationId,status:'completed',
   result:{body:{status:'failed',receipt_persisted:true,projectId,operationId:priorOperationId,videoSha256,
    scope:'rendered_preview_continuous_review',full_film_accepted:false,requestsAttempted:1,requestsSent:0,upstream_http_status:100}}};
  await productionTaskStore.save(saved);
  const before=await productionTaskStore.load(projectId,saved.taskId);
  const retry={action:'retry_preview_review',projectId,taskId:saved.taskId,renderId,videoSha256,priorOperationId,sequence:before.sequence,confirmed:true,reason:'One extra fixture review'};
  assert.equal((await post(retry,false)).status,403);
  assert.equal((await post({...retry,videoSha256:'a'.repeat(64)})).status,409);
  assert.equal((await post({...retry,confirmed:false})).status,409);
  const responses=await Promise.all([post(retry),post(retry)]);
  assert.deepEqual(responses.map(response=>response.status).sort(),[202,409]);
  let after=before;
  const executionActive=(await import('../clipmentor/production-task')).productionExecutionActive;
  for(let i=0;i<200;i++){
   after=await productionTaskStore.load(projectId,saved.taskId);
   if(after.error==='Error: preview_retry_original_outcome_unavailable'&&!executionActive(projectId,saved.taskId))break;
   await new Promise(resolve=>setTimeout(resolve,5));
  }
  assert.equal(previewRetryRequests,0);assert.equal(previewReadbacks,1);assert.equal(after.error,'Error: preview_retry_original_outcome_unavailable');
  assert.equal(after.attempts.preview_review,1);assert.equal(after.attempts.render,0);
  assert.equal(after.completed.export?.artifact.renderId,renderId);
  assert.equal(after.previewReviewRetry?.reason,retry.reason);
  const readAgain=await post({...retry,sequence:after.sequence});
  assert.equal(readAgain.status,202,await readAgain.text());
  let reread=after;
  for(let i=0;i<200;i++){
   reread=await productionTaskStore.load(projectId,saved.taskId);
   if(reread.status==='blocked'&&reread.sequence>after.sequence)break;
   await new Promise(resolve=>setTimeout(resolve,5));
  }
  assert.equal(previewReadbacks,2);assert.equal(previewRetryRequests,0);
  assert.equal(reread.previewReviewRetry?.operationId,after.previewReviewRetry?.operationId);
  assert.deepEqual(reread.attempts,after.attempts);
 }
 const panelTask=await createProductionTask({...input,author:{...input.author,origin},reviewer:{...input.reviewer,origin},humanBlueprintReview:true} as Parameters<typeof createProductionTask>[0]);
 const panelGet=async()=>await (await fetch(`${origin}/api/clipmentor/production-task?view=panel&projectId=${input.projectId}`,{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}})).json();
 for(const [error,reason] of [
  ['Error: 已用完自动返修额度。blueprint_stage_incomplete: private fixture','maintenance'],
  ['Error: Production deadline exceeded','limit'],
  ['Error: Original upload unavailable','materials'],
 ]){
  panelTask.status='blocked';panelTask.error=error;await productionTaskStore.save(panelTask);
  const projected=(await panelGet()).task;
  assert.equal(projected.status,'blocked');assert.equal(projected.stopReason,reason);
  assert.equal(Object.hasOwn(projected,'automaticRepairLimit'),false,'repair settings stay out of the workbench response');
  assert(!('blocked' in projected)&&!('error' in projected)&&!('canContinue' in projected));
  assert.equal((await productionTaskStore.load(panelTask.projectId,panelTask.taskId)).error,error);
 }
 const stepsBeforePause=steps.length;
 panelTask.stage='blueprint';
 panelTask.error='Error: blueprint_repair_no_progress 同一回看缺口重复出现';
 panelTask.repairContext={history:{last_picture_repair_issue:'blueprint_stage_incomplete:'+JSON.stringify([
  {id:'U-01',code:'picture_plan_group_explanation_missing'},{id:'U-02',code:'picture_plan_revisits_mismatch'},
  {id:'U-03',code:'picture_plan_phase_board_unreadable'},
 ])}};
 await productionTaskStore.save(panelTask);
 const diagnosticUrl=origin+'/api/clipmentor/production-task?'+new URLSearchParams({
  projectId:panelTask.projectId,taskId:panelTask.taskId,
 });
 const diagnosticResponse=await fetch(diagnosticUrl,{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}});
 assert.equal(diagnosticResponse.status,200);
 const diagnostic=await diagnosticResponse.json();
 assert.deepEqual(diagnostic.repairContext,panelTask.repairContext.history);
 panelTask.editUsage={turns:1,usageEvents:4,toolCalls:3,toolFailures:2,inputTokens:1234,outputTokens:200};
 panelTask.completed.blueprint={at:1,artifact:{viewingNotesDegraded:true}};
 await productionTaskStore.save(panelTask);
 const pausedView=(await panelGet()).task;
 assert.deepEqual(pausedView.editUsage,panelTask.editUsage);
 assert.equal(pausedView.viewingNotesDegraded,true);
 delete panelTask.editUsage;
 delete panelTask.completed.blueprint;
 assert.equal(pausedView.stopReason,'maintenance');
 assert.doesNotMatch(JSON.stringify(pausedView),/缺内容|绑定错|门禁问题|blueprint_repair_no_progress/);
 const paused=await post({action:'resume',projectId:panelTask.projectId,taskId:panelTask.taskId});
 assert.equal(paused.status,409);assert.match((await paused.json()).error,/回看方案返修已暂停/);
 assert.equal(steps.length,stepsBeforePause);
 delete panelTask.repairContext;
 panelTask.status='awaiting_blueprint';panelTask.stage='copy_review';panelTask.projectRevision='fixture-r1';delete panelTask.error;
 await productionTaskStore.save(panelTask);
 const projected=(await panelGet()).task;
 assert.equal(projected.status,'awaiting_blueprint');assert.equal(projected.revision,'fixture-r1');assert(!('stopReason' in projected));
 const {setStoredEntry}=await import('./project-store');
 const {projectDoc}=await import('../external-agent/offline-runtime.verify-fixtures');
 {
  const {openHeadlessEditor}=await import('../clipmentor/headless-editor');
  const {productionStageWorker}=await import('../clipmentor/production-worker');
  const {feedbackProjectDigest}=await import('../clipmentor/production-feedback');
  const {loadOfflineStoredProject}=await import('../external-agent/offline-project-store');
  const {getStoredEntry}=await import('./project-store');
  const {digestValue}=await import('../agent-runs/store-values');
  const {makeDraft}=await import('../../src/editor/store');
  const {revisionOf}=await import('../../src/agent/external-edit-session');
  for(const finish of ['cancel','commit'] as const){
   const projectId='native-edit-round-'+finish;
   const draft=makeDraft(projectDoc());
   draft.commands.addTextClip({text:'BEFORE',startFrame:0,durationInFrames:30,track:'track-v1'});
   await setStoredEntry('project:'+projectId,draft.getDoc());
   const base=(await loadOfflineStoredProject(projectId))!,itemId=base.doc.timelines[0].items[0].id;
   const task=await createProductionTask({...input,projectId,author:{...input.author,origin},reviewer:{...input.reviewer,origin}});
   task.stage='edit';task.status='running';task.projectRevision=base.revision;task.repairs=1;
   const signal=new AbortController(),effect=async()=>{throw Error('Unexpected external effect');};
   const editor=await openHeadlessEditor({projectId,runId:task.taskId,origin,review:{...task.input.reviewer,origin},
    browserConnected:()=>false,signal:signal.signal,stageEditWrites:true,effect});
   try{
    await editor.execute('update_item_props',{itemId,props:{text:'REVISED'}},'edit-first');
    await editor.execute('update_item_props',{itemId,props:{fontSize:72}},'edit-second');
    assert.equal(editor.getDoc().timelines[0].items[0].props?.fontSize,72);
    assert.deepEqual(await loadOfflineStoredProject(projectId),base,'the real project must not publish part of an edit round');
    assert.equal((await getStoredEntry('versions:'+projectId)).found,false);
    const next=editor.getDoc();
    task.editPublication={baseRevision:base.revision,outputDigest:feedbackProjectDigest(next),
     requirementsDigest:digestValue([]),repairEpoch:task.repairs,feedbackUsed:task.feedbackUsed,
     artifact:{revision:revisionOf(next),executionReport:{fixture:true}}};
    await productionTaskStore.save(task);
    if(finish==='cancel'){signal.abort();await assert.rejects(editor.commit());}
    else await editor.commit();
   }finally{await editor.close();}
   const sealed=await productionTaskStore.load(projectId,task.taskId);
   const saved=(await loadOfflineStoredProject(projectId))!;
   const stage={signal:new AbortController().signal,effect};
   if(finish==='commit'){
    const versions=(await getStoredEntry('versions:'+projectId)).value as Array<{doc:unknown}>;
    assert.deepEqual(versions.map(v=>v.doc),[base.doc],'one stored version holds the complete original project');
    assert.equal(saved.doc.timelines[0].items[0].props?.text,'REVISED');
    assert.equal(saved.doc.timelines[0].items[0].props?.fontSize,72);
    assert.deepEqual((await productionStageWorker(sealed,stage)).artifact,sealed.editPublication!.artifact,
     'cold readback uses the committed round without another author or provider');
    sealed.repairs++;
    await assert.rejects(productionStageWorker(sealed,stage),/production_edit_publication_unconfirmed/);
   }else{
    assert.deepEqual(saved,base);
    await assert.rejects(productionStageWorker(sealed,stage),/production_edit_publication_unconfirmed/);
   }
   sealed.status='cancelled';await productionTaskStore.save(sealed);
  }
 }
 const {loadOfflineStoredProject}=await import('../external-agent/offline-project-store');
 await setStoredEntry(`project:${panelTask.projectId}`,projectDoc());
 const {default:boardFixture}=await import('../clipmentor/fixtures/blueprint-review-board-20261031.json');
 const {createBlueprintContinuation,createBlueprintContinuations,sharedProductionDocument,alignUnstartedSharedBlueprint,commonProductionDigest,assertSharedProduction,prepareSharedProduction,queueBlueprintContinuations,continuationBrief,upgradeContinuationBrief}=await import('../clipmentor/production-continuation');
 const {selectProductionAudience}=await import('../clipmentor/production-output-authority');
 const {deliverySectionsFromDoc}=await import('../../src/clipmentor/delivery-bindings');
 const {checkCopyProduction}=await import('../../src/clipmentor/production-gate');
 const full=structuredClone(boardFixture.cases.newBinding) as unknown as import('../../src/editor/types').ProjectDoc;
 const partnerDoc=structuredClone(boardFixture.cases.existingBinding) as unknown as import('../../src/editor/types').ProjectDoc;
 // A declared downloadable output must cross the real HTTP route with exact bytes.
 const deliveryDoc=structuredClone(partnerDoc),deliverySection=deliverySectionsFromDoc(deliveryDoc).find(s=>s.kind==='creator_invitation')!;
 const png=await sharp({create:{width:4,height:4,channels:3,background:'#123456'}}).png().toBuffer();
 const media=(await import('../media-dir')).uploadDir();await mkdir(media,{recursive:true});
 const {execFileSync}=await import('node:child_process');const {ffmpegBin}=await import('../media-binaries');
 const sourceId=deliveryDoc.clipMentorAnalysis!.source.asset_id;
 const original=deliveryDoc.assets.find(a=>a.id===sourceId)!;
 original.src='/media/uploads/fixture-original.mp4';
 execFileSync(ffmpegBin(),['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','color=c=white:s=90x160:r=1','-t',String(deliveryDoc.clipMentorAnalysis!.source.duration_seconds),'-c:v','libx264','-pix_fmt','yuv420p',join(media,'fixture-original.mp4')]);
 original.sourceContentHash=createHash('sha256').update(await readFile(join(media,'fixture-original.mp4'))).digest('hex');
 deliveryDoc.clipMentorAnalysis!.source.sourceContentHash=original.sourceContentHash;
 const duration=deliveryDoc.clipMentorAnalysis!.source.duration_seconds;
 deliveryDoc.clipMentorAnalysis!.evidence.push({evidence_id:'fixture-original-claim',kind:'original_claim',text:'Ini contoh suara asal.',source_ids:[sourceId],supporting_evidence_ids:[],status:'candidate',source_range_seconds:[0,duration]});
 const breakdown=deliveryDoc.clipMentorAnalysis!.source_breakdown!;
 breakdown.segments=[{segment_id:'original',source_range_seconds:[0,duration],claim_evidence_ids:['fixture-original-claim'],visible_evidence_ids:[],interpretation_evidence_ids:[],unknowns:[]}];
 breakdown.units.forEach(u=>{u.original_segment_ids=['original'];u.original_source_ranges=[[0,duration]];});
 await (await import('../clipmentor/creator-storyboard.verify-fixtures')).writeStoryboardFixtureReceipt(deliveryDoc,directory);
 const pngHash=createHash('sha256').update(png).digest('hex'),ref=(id:string)=>({asset_id:id,src:`/media/uploads/${id}.png`,sha256:pngHash});
 const attachment=ref('fixture-attachment');deliverySection.section_id='existing_partner';
 const deliveryIR=(deliveryDoc.clipMentorAnalysis!.blueprint[0] as unknown as {internal_review:Record<string,unknown>}).internal_review;
 const deliveryRows=deliverySectionsFromDoc(deliveryDoc);deliveryRows[deliveryRows.findIndex(s=>s.kind==='creator_invitation')]=deliverySection;
 (deliveryIR[String(deliveryIR.current_picture_plan)] as {delivery_sections:unknown}).delivery_sections=deliveryRows;
 delete deliverySection.picture.crop;
 deliverySection.picture.layout={kind:'product_storyboard',product:ref('fixture-product'),storyboard:ref('fixture-board'),attachment};
 deliveryDoc.assets.find(a=>a.id===deliverySection.picture.asset_id)!.width=720;
 deliveryDoc.assets.find(a=>a.id===deliverySection.picture.asset_id)!.height=1280;
 for(const id of ['fixture-product','fixture-board','fixture-attachment'])deliveryDoc.assets.push({id,name:id+'.png',kind:'image',src:ref(id).src,sourceContentHash:pngHash,width:4,height:4,durationInFrames:1,props:{clipmentorStoryboardSource:deliveryDoc.clipMentorAnalysis!.source.asset_id,clipmentorStoryboardHash:deliveryDoc.clipMentorAnalysis!.source.sourceContentHash}});
 await writeFile(join(media,'fixture-attachment.png'),png);await writeFile(join(media,'fixture-preview.mp4'),'synthetic identity only');
 await setStoredEntry('project:'+panelTask.projectId,deliveryDoc);
 const deliverySaved=(await loadOfflineStoredProject(panelTask.projectId))!;
 panelTask.status='awaiting_review';panelTask.projectRevision=deliverySaved.revision;
 panelTask.completed.export={at:1,artifact:{revision:deliverySaved.revision,renderId:'delivery-fixture',path:'/media/uploads/fixture-preview.mp4'}};
 panelTask.completed.self_check={at:2,artifact:{preview:'/media/uploads/fixture-preview.mp4'}};await productionTaskStore.save(panelTask);
 const download=(assetId='fixture-attachment',renderId='delivery-fixture',authorized=true)=>fetch(`${origin}/api/clipmentor/production-task?${new URLSearchParams({view:'panel_attachment',projectId:panelTask.projectId,assetId,renderId})}`,{headers:authorized?{Origin:origin,'Sec-Fetch-Site':'same-origin'}:{}});
 assert.equal((await download(undefined,undefined,false)).status,403);
 const delivered=await download();assert.equal(delivered.status,200);assert.match(delivered.headers.get('content-disposition')! ,/attachment/);assert.equal(delivered.headers.get('content-type'),'application/pdf');assert.equal(Buffer.from(await delivered.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
 assert.equal((await panelGet()).task.attachments[0].assetId,'fixture-attachment');
 assert.equal((await download('fixture-product')).status,409,'pool assets are not automatically deliverables');
 const {assertCreatorDocumentPdf}=await import('../clipmentor/creator-storyboard-pdf');
 const pdfResponse=await download(),pdf=Buffer.from(await pdfResponse.arrayBuffer());
 assert.equal(pdfResponse.status,200);
 const creatorDoc=await (await import('../clipmentor/creator-storyboard-document')).loadCreatorStoryboardDocument(deliveryDoc);
 await assertCreatorDocumentPdf(pdf,creatorDoc.rows.flatMap(row=>[row.shot_ms,row.information_ms]),Math.ceil(creatorDoc.rows.length/3));
 const {productionAttachmentSlots}=await import('../clipmentor/production-deliverables');
 const {createPanelStoryboard,preparePanelPartnerCard,panelPartnerPicture}=await import('../clipmentor/production-panel-delivery');
 const strictDoc=structuredClone(deliveryDoc),strictScope={productAssetId:'fixture-product',productAssetHash:pngHash,
  salesAssetId:'strict-sales',ctaAssetId:'strict-cta',ctaAssetHash:'e'.repeat(64),partnerEnding:'product_storyboard_pdf' as const};
 const cover=await createPanelStoryboard(strictDoc,new AbortController().signal);assert(cover);
 strictDoc.assets.push(cover);await writeFile(join(media,'fixture-product.png'),png);
 const card=await preparePanelPartnerCard(strictDoc,strictScope,new AbortController().signal);assert(card);strictDoc.assets.push(card);
 const strictReview=(strictDoc.clipMentorAnalysis!.blueprint[0] as unknown as {internal_review:Record<string,unknown>}).internal_review;
 const strictEnding=(strictReview[String(strictReview.current_picture_plan)] as {delivery_sections:typeof deliveryRows}).delivery_sections.find(s=>s.section_id==='existing_partner')!;
 const support=strictDoc.clipMentorAnalysis!.evidence.filter(e=>strictEnding.evidence_ids.includes(e.evidence_id));
 for(const e of support)e.source_ids.push(cover.id,card.id);
 const strictPicture=panelPartnerPicture(strictDoc,strictScope)!;
 strictEnding.picture={asset_id:cover.id,src:cover.src,sha256:cover.sourceContentHash!,description:''};
 await assert.rejects(productionAttachmentSlots(strictDoc,undefined,1,strictScope),/required_delivery_output_unbound:existing_partner/);
 const strictProject='strict-pdf-retrieval';
 const strictTask=await createProductionTask({...panelTask.input,projectId:strictProject,sourceAssetId:sourceId,
  panelDelivery:{...strictScope,audience:'existing_partner'}});
 const saveStrict=async()=>{
  await setStoredEntry('project:'+strictProject,strictDoc);
  strictTask.projectRevision=(await loadOfflineStoredProject(strictProject))!.revision;strictTask.status='awaiting_review';
  strictTask.completed=structuredClone(panelTask.completed);strictTask.completed.export!.artifact.revision=strictTask.projectRevision;
  await productionTaskStore.save(strictTask);
 };
 const downloadStrict=()=>fetch(origin+'/api/clipmentor/production-task?'+new URLSearchParams({view:'panel_attachment',
  projectId:strictProject,assetId:cover.id,renderId:'delivery-fixture'}),{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}});
 // Verify the independent attachment route against a real playable MP4 in this fixture.
 const placeholder=await readFile(join(media,'fixture-preview.mp4'));
 execFileSync(ffmpegBin(),['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','color=c=white:s=720x1280:r=30',
  '-f','lavfi','-i','anullsrc','-t','0.4','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',
  join(media,'fixture-preview.mp4')]);
 await saveStrict();assert.equal((await downloadStrict()).status,409,'cover-only output has no downloadable PDF under the task requirement');
 strictEnding.picture={...strictPicture,description:'Complete'};
 await saveStrict();
 const strictResponse=await downloadStrict();assert.equal(strictResponse.status,200,strictResponse.statusText);
 assert.match(strictResponse.headers.get('content-disposition')??'',/Storyboard_.*\.pdf/);
 await assertCreatorDocumentPdf(Buffer.from(await strictResponse.arrayBuffer()),creatorDoc.rows.flatMap(row=>[row.shot_ms,row.information_ms]),Math.ceil(creatorDoc.rows.length/3));
 const strictVideo=await readFile(join(media,'fixture-preview.mp4'));
 const strictReady=structuredClone(strictTask);
 strictTask.status='blocked';
 strictTask.stage='self_check';
 delete strictTask.completed.self_check;
 Object.assign(strictTask.completed.export!.artifact,{
  videoSha256:createHash('sha256').update(strictVideo).digest('hex'),sizeBytes:strictVideo.length,
  durationSeconds:.4,width:720,height:1280,fps:30,facts_digest:'f'.repeat(64),
 });
 await productionTaskStore.save(strictTask);
 {
  const op='11933129-a8d5-4784-9d02-02662268091a';
  const videoSha256=strictTask.completed.export!.artifact.videoSha256;
  const effectKey=`self_check:initial:0:${op}`;
  const readPanel=async()=>{
   const response=await fetch(origin+'/api/clipmentor/production-task?view=panel&projectId='+strictProject,
    {headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}});
   assert.equal(response.status,200);
   return (await response.json()).task;
  };
  const {reviewMessages}=await import('../../shared/clipmentor-review-feedback');
  const original=structuredClone(strictTask);
  strictTask.input.budget.preview_review=2;
  strictTask.attempts.preview_review=1;
  for(const [code,expected] of [
   ['preview_review_receipt_unavailable',reviewMessages.uploadUncertain],
   ['preview_review_timeout_unconfirmed',reviewMessages.preview_review_timeout_unconfirmed],
   ['preview_retry_original_outcome_unavailable',reviewMessages.preview_retry_original_outcome_unavailable],
  ] as const){
   const timeout=code==='preview_review_timeout_unconfirmed';
   strictTask.error='Error: '+code;
   strictTask.effects[effectKey]={kind:'preview_review',operationId:op,status:'completed',result:{body:{
    operationId:op,projectId:strictProject,scope:'rendered_preview_continuous_review',full_film_accepted:false,
    status:'failed',videoSha256,requestsAttempted:1,receipt_persisted:true,
    transport_diagnostic:{operation_id:op,http_status:100,request_bytes:1000,request_ids:{},response_body:{bytes:0},
     metrics:{size_upload:timeout?1000:400,size_download:0},error_kind:timeout?'curl_timeout':'curl_failed',curl_exit_code:timeout?28:56},
   }}};
   await productionTaskStore.save(strictTask);
   const pending=await readPanel();
   assert.equal(pending.retryOffer?.priorOperationId,op);
   assert.equal(pending.reviewIssue?.message,expected,'the retry offer must preserve the specific review failure');
   assert.equal(pending.canAcceptPreview,false);
  }
  strictTask.attempts.preview_review=2;
  await productionTaskStore.save(strictTask);
  assert.equal((await readPanel()).retryOffer,undefined);
  delete strictTask.error;
  Object.assign(strictTask,original);
  await productionTaskStore.save(strictTask);
 }
 const pendingPdf=await downloadStrict();
 assert.equal(pendingPdf.status,200,'a playable pending preview exposes the same bound PDF');
 assert.equal(pendingPdf.headers.get('content-type'),'application/pdf');
 assert.equal(Buffer.from(await pendingPdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
 Object.assign(strictTask,strictReady);
 await productionTaskStore.save(strictTask);
 const optionalDoc=structuredClone(strictDoc);
 const optionalReview=optionalDoc.clipMentorAnalysis!.blueprint[0].internal_review as unknown as Record<string,unknown>;
 const optionalPlan=optionalReview[String(optionalReview.current_picture_plan)] as {delivery_sections:typeof deliveryRows};
 optionalPlan.delivery_sections=optionalPlan.delivery_sections.filter(section=>section.section_id!=='existing_partner');
 const optionalProject='optional-pdf-retrieval';
 const optionalTask=await createProductionTask({...strictTask.input,projectId:optionalProject,
  panelDelivery:{...strictScope,audience:'new_contact'}});
 await setStoredEntry('project:'+optionalProject,optionalDoc);
 optionalTask.projectRevision=(await loadOfflineStoredProject(optionalProject))!.revision;
 optionalTask.completed=structuredClone(strictReady.completed);
 optionalTask.completed.export!.artifact.revision=optionalTask.projectRevision;
 optionalTask.completed.self_check!.artifact.receipt={
  projectId:optionalProject,videoSha256:createHash('sha256').update(strictVideo).digest('hex'),
  status:'completed',scope:'rendered_preview_continuous_review',full_film_accepted:false,
  effective_review:{status:'pass',can_use_as_pass:true,blockers:[],manifest_binding:'frozen_at_request'},
  timeline_check:{status:'no_detected_conflict'},
 };
 optionalTask.status='completed';
 await productionTaskStore.save(optionalTask);
 const optionalRequest=(view:string)=>fetch(origin+'/api/clipmentor/production-task?'+new URLSearchParams({
  view,projectId:optionalProject,assetId:cover.id,renderId:'delivery-fixture',
 }),{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}});
 const optionalPdf=await optionalRequest('panel_attachment');
 assert.equal(optionalPdf.status,200,'a verified optional same-source storyboard is available with the contact version');
 await optionalPdf.arrayBuffer();
 const coverPath=join(media,cover.src.split('/').at(-1)!);
 await writeFile(coverPath,png);
 assert.equal((await downloadStrict()).status,409,'a nonempty replacement cannot satisfy the original attachment binding');
 await rm(coverPath);
 assert.equal((await downloadStrict()).status,409,'losing the bound attachment source makes the actual endpoint unavailable');
 assert.equal((await optionalRequest('panel_attachment')).status,409,'a missing optional PDF is refused');
 const optionalStatus=(await (await optionalRequest('panel')).json()).task;
 assert.equal(optionalStatus.status,'completed');
 assert.equal(optionalStatus.attachmentUnavailable,true);
 assert.equal(optionalStatus.deliveryUnavailable,undefined);
 const optionalVideo=await optionalRequest('panel_download');
 assert.equal(optionalVideo.status,200,'an unavailable supplemental PDF does not block the finalized MP4');
 await optionalVideo.arrayBuffer();
 const {recoverServerRun,setRunStatus}=await import('../agent-runs/store');
 const optionalRun=await recoverServerRun(optionalProject,optionalTask.taskId);
 assert(optionalRun);
 await setRunStatus(optionalRun,'completed');
 await writeFile(join(media,'fixture-preview.mp4'),placeholder);

 assert.equal((await download(undefined,'old-render')).status,409,'old export links cannot serve current attachments');
 await writeFile(join(media,'fixture-attachment.png'),'changed');assert.equal((await download()).status,409);assert.equal((await panelGet()).task.deliveryUnavailable,true);
 await writeFile(join(media,'fixture-attachment.png'),png);
 const newer=structuredClone(deliveryDoc);newer.name='changed project';await setStoredEntry('project:'+panelTask.projectId,newer);assert.equal((await download()).status,409);
 assert.deepEqual(await readFile(join(media,'fixture-attachment.png')),png,'delivery never rewrites source files');
 // Exercise final acceptance itself, with a synthetic portrait MP4 and fake local review evidence.
 execFileSync(ffmpegBin(),['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','color=c=white:s=720x1280:r=10','-frames:v','1','-c:v','libx264','-pix_fmt','yuv420p',join(media,'fixture-preview.mp4')]);
 const videoFile=join(media,'fixture-preview.mp4');
 const originalVideo=Buffer.concat([await readFile(videoFile),Buffer.from([0,0,0,9,102,114,101,101,1])]);
 await writeFile(videoFile,originalVideo);
 {
  const {openHeadlessEditor}=await import('../clipmentor/headless-editor');
  const {MemoryPersistence,projectDoc:blank,projectId:fixtureProject}=await import('../external-agent/offline-runtime.verify-fixtures');
  const candidate=blank();
  candidate.assets.push({id:'source-frame-fixture',kind:'video',name:'fixture.mp4',src:'/media/uploads/fixture-preview.mp4',
   durationInFrames:3,width:720,height:1280,sourceContentHash:createHash('sha256').update(originalVideo).digest('hex')});
  const persistence=new MemoryPersistence(candidate),generated=()=>readdirSync(media).filter(name=>name.startsWith('clipmentor-frame-'));
  let sawPrivateFrame=false;
  const editor=await openHeadlessEditor({projectId:fixtureProject,runId:'source-frame-owner-fixture',origin,
   review:{provider:'openai',apiMode:'responses',model:'fixture',origin},persistence,
   browserConnected:()=>{if(generated().length)sawPrivateFrame=true;return sawPrivateFrame;},
   effect:async()=>{throw Error('No external effects allowed');}});
  try{await assert.rejects(editor.execute('save_clipmentor_source_frame',{assetId:'source-frame-fixture',seconds:0},'frame'),/project_busy_browser/);}
  finally{await editor.close();}
  assert(sawPrivateFrame);assert.equal(persistence.commitCount,0);assert.deepEqual(generated(),[]);
 }
 await setStoredEntry('project:'+panelTask.projectId,deliveryDoc);panelTask.projectRevision=(await loadOfflineStoredProject(panelTask.projectId))!.revision;
 panelTask.completed.export!.artifact.revision=panelTask.projectRevision;
 const {feedbackProjectDigest:selectionNeutralDigest}=await import('../clipmentor/production-feedback');
 panelTask.completed.export!.artifact.feedback_project_digest=selectionNeutralDigest((await loadOfflineStoredProject(panelTask.projectId))!.doc);
 panelTask.input.panelDelivery={productAssetId:'fixture-product',productAssetHash:pngHash,salesAssetId:'fixture-sales',ctaAssetId:'fixture-cta',ctaAssetHash:pngHash};await productionTaskStore.save(panelTask);
 const acceptFixture=()=>post({action:'accept',projectId:panelTask.projectId,taskId:panelTask.taskId,malayDeliveryConfirmed:true,previewWatched:true,renderId:'delivery-fixture'});
 assert.equal((await acceptFixture()).status,409,'export alone and a checked language box cannot certify actual inspection');
 const videoSha=createHash('sha256').update(await readFile(join(media,'fixture-preview.mp4'))).digest('hex');
 panelTask.completed.self_check!.artifact.receipt={projectId:panelTask.projectId,videoSha256:videoSha,status:'completed',scope:'rendered_preview_continuous_review',full_film_accepted:false,effective_review:{status:'pass',can_use_as_pass:true,blockers:[],manifest_binding:'frozen_at_request'},timeline_check:{status:'no_detected_conflict'}};
 await productionTaskStore.save(panelTask);
 const reviewedDoc=(await loadOfflineStoredProject(panelTask.projectId))!.doc;
 const altered=structuredClone(reviewedDoc);altered.timelines[0].width+=2;
 await setStoredEntry('project:'+panelTask.projectId,altered);
 assert.equal((await acceptFixture()).status,409,'an actual canvas edit invalidates the old rendered preview');
 const selection=structuredClone(reviewedDoc);selection.timelines[0].selectedId='fixture-selected-item';
 await setStoredEntry('project:'+panelTask.projectId,selection);
 const selectedSaved=(await loadOfflineStoredProject(panelTask.projectId))!;
 assert.notEqual(selectedSaved.revision,panelTask.projectRevision);
 assert.equal(selectionNeutralDigest(selectedSaved.doc),panelTask.completed.export!.artifact.feedback_project_digest);
 await rm(join(media,'fixture-attachment.png'));assert.equal((await acceptFixture()).status,409,'review success cannot replace the missing promised attachment');
 await writeFile(join(media,'fixture-attachment.png'),png);assert.equal((await acceptFixture()).status,200,'selection-only edits preserve full final acceptance');
 assert.equal((await productionTaskStore.load(panelTask.projectId,panelTask.taskId)).status,'completed');
 const finalVideo=await fetch(`${origin}/api/clipmentor/production-task?${new URLSearchParams({view:'panel_download',projectId:panelTask.projectId,renderId:'delivery-fixture'})}`,{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}});
 assert.equal(finalVideo.status,200);assert.match(finalVideo.headers.get('content-disposition')!,/filename\*=UTF-8''/);assert.deepEqual(Buffer.from(await finalVideo.arrayBuffer()),await readFile(join(media,'fixture-preview.mp4')),'confirmed download contains actual saved MP4 bytes');
 const videoGet=(view:string,range?:string)=>fetch(`${origin}/api/clipmentor/production-task?${new URLSearchParams({view,projectId:panelTask.projectId,renderId:'delivery-fixture'})}`,
  {headers:{Origin:origin,'Sec-Fetch-Site':'same-origin',...(range?{Range:range}:{})}});
 const part=await videoGet('panel_video','bytes=0-15');
 assert.equal(part.status,206);assert.deepEqual(Buffer.from(await part.arrayBuffer()),originalVideo.subarray(0,16));
 const sameSizeReplacement=Buffer.from(originalVideo);sameSizeReplacement[sameSizeReplacement.length-1]=2;
 await writeFile(videoFile,sameSizeReplacement);
 assert.equal((await videoGet('panel_download')).status,409,'accepted render ID cannot serve changed bytes');
 assert.equal((await videoGet('panel_video','bytes=0-15')).status,409,'Range cannot bypass preview identity');
 await writeFile(videoFile,originalVideo);
 const restored=await videoGet('panel_download');assert.equal(restored.status,200);await restored.arrayBuffer();
 await rm(videoFile);
 const unavailable=await panelGet();
 assert.equal(unavailable.task.status,'blocked','a completed checkpoint cannot advertise a missing preview as a finished delivery');
 assert.equal(unavailable.task.renderId,undefined);
 assert.equal((await videoGet('panel_download')).status,409);
 assert.equal((await productionTaskStore.load(panelTask.projectId,panelTask.taskId)).status,'completed','keep the historical acceptance');
 await writeFile(videoFile,originalVideo);
 assert.equal((await panelGet()).task.renderId,'delivery-fixture','restoring the exact bytes restores the existing delivery');
 await rm(join(media,'fixture-attachment.png'));
 assert.equal((await panelGet()).task.status,'blocked','a missing required Storyboard makes the final delivery unavailable');
 assert.equal((await videoGet('panel_download')).status,409,'the download route must agree with the delivery surface');
 await writeFile(join(media,'fixture-attachment.png'),png);
 assert.equal((await panelGet()).task.status,'completed');
 delete panelTask.input.panelDelivery; // Complete requirement identity and atomic publication use the real canonical store.
 const requirementProject='required-final-fixture';await setStoredEntry('project:'+requirementProject,deliveryDoc);
 const required=await createProductionTask({...panelTask.input,projectId:requirementProject,panelDelivery:{productAssetId:'fixture-product',productAssetHash:pngHash,salesAssetId:'fixture-sales',ctaAssetId:'fixture-cta',ctaAssetHash:'f'.repeat(64)}});
 required.status='awaiting_review';required.projectRevision=(await loadOfflineStoredProject(requirementProject))!.revision;required.completed=structuredClone(panelTask.completed);required.completed.export!.artifact.revision=required.projectRevision;
 (required.completed.self_check!.artifact.receipt as Record<string,unknown>).projectId=requirementProject;
 const requirementApi=await import('../clipmentor/handoff'),{digestValue:requirementHash}=await import('../agent-runs/store-values');
 const requirementBrief={version:1,briefId:'final-requirements',revision:1,mode:'autonomous',phase:'planning',planner:'builtin_agent',executor:'builtin_agent',projectId:requirementProject,timelineId:deliveryDoc.activeTimelineId,objective:'Actual output',doneCriteria:['Original requirement'],blueprint:null,budget:{maxModelTurns:0,maxToolCalls:0,maxElapsedMs:10000,paidToolCalls:{}}};
 const registered=await requirementApi.registerHandoff({projectId:requirementProject,expectedProjectRevision:required.projectRevision,previousDigest:null,brief:requirementBrief});
 required.completed.copy_review={at:1,artifact:{requirementsDigest:requirementHash(requirementBrief.doneCriteria)}};required.completed.self_check!.artifact.requirementsDigest=requirementHash(requirementBrief.doneCriteria);await productionTaskStore.save(required);
 const changedBrief={...requirementBrief,revision:2,doneCriteria:['Original requirement','先导出代表视频并连续观看，不可用截图替代']};
 await requirementApi.registerHandoff({projectId:requirementProject,expectedProjectRevision:required.projectRevision,previousDigest:registered.digest,brief:changedBrief});
 const {acceptProductionTask}=await import('../clipmentor/production-task');
 await assert.rejects(acceptProductionTask(required,true,undefined,{watched:true,renderId:'delivery-fixture'}),/final_requirements_changed/,'new text requirements cannot inherit old visual approval');
 assert.equal(required.status,'awaiting_review');
 required.completed.copy_review!.artifact.requirementsDigest=requirementHash(changedBrief.doneCriteria);required.completed.self_check!.artifact.requirementsDigest=requirementHash(changedBrief.doneCriteria);await productionTaskStore.save(required);
 const {loadAgentRuntimeSidecar}=await import('../../src/persist/agentRuntimeStore');const beforeRace=(await loadAgentRuntimeSidecar(requirementProject)).artifacts.length;
 const racingStore={...productionTaskStore,save:async(next:typeof required,conditions?:Parameters<typeof productionTaskStore.save>[1])=>{await setStoredEntry('project:'+requirementProject,newer);await productionTaskStore.save(next,conditions);}};
 await assert.rejects(acceptProductionTask(required,true,racingStore,{watched:true,renderId:'delivery-fixture'}),/precondition_changed/,'a commit during evidence inspection cannot publish completed');
 assert.equal(required.status,'awaiting_review','failed acceptance does not mutate caller state');assert.equal((await productionTaskStore.load(requirementProject,required.taskId)).status,'awaiting_review');assert.equal((await loadAgentRuntimeSidecar(requirementProject)).artifacts.length,beforeRace,'failed completion body is not indexed');
 await setStoredEntry('project:'+requirementProject,deliveryDoc);
 const originalControlLoad=productionTaskStore.load;let controlEntered!:()=>void,controlRelease!:()=>void,holdControl=true;
 const enteredControl=new Promise<void>(r=>{controlEntered=r;}),releaseControl=new Promise<void>(r=>{controlRelease=r;});
 productionTaskStore.load=async(project,id)=>{if(project===requirementProject&&holdControl){holdControl=false;controlEntered();await releaseControl;}return originalControlLoad(project,id);};
 const pendingAccept=post({action:'accept',projectId:requirementProject,taskId:required.taskId,malayDeliveryConfirmed:true,previewWatched:true,renderId:'delivery-fixture'});await enteredControl;
 const errorLog=console.error;const controlErrors:string[]=[];console.error=(...args)=>{controlErrors.push(args.map(String).join(' '));};
 try{
  const competing=await fetch(`${origin}/api/clipmentor/production-task?view=panel&projectId=${requirementProject}`,{method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},body:JSON.stringify({action:'accept',renderId:'delivery-fixture',languageConfirmed:true})});
  assert.equal(competing.status,409);assert(controlErrors.some(e=>e.includes('该工程正在处理上一次操作')),'panel and API must share the same project control boundary');
 }finally{console.error=errorLog;productionTaskStore.load=originalControlLoad;controlRelease();}
 assert.equal((await pendingAccept).status,200);assert.equal((await originalControlLoad(requirementProject,required.taskId)).status,'completed');


 panelTask.status='awaiting_blueprint';panelTask.completed={};await productionTaskStore.save(panelTask);
 await setStoredEntry('project:'+panelTask.projectId,projectDoc());
 console.log('actual attachment route: exact bytes, declared scope, origin, stale render/revision and changed bytes; no external calls');
 const allSections=deliverySectionsFromDoc(full),partnerSection=deliverySectionsFromDoc(partnerDoc).find(s=>s.kind==='creator_invitation')!;
 allSections.find(s=>s.kind==='creator_invitation')!.section_id='new_contact';partnerSection.section_id='existing_partner';allSections.push(partnerSection);
 for(const asset of partnerDoc.assets)if(!full.assets.some(a=>a.id===asset.id))full.assets.push(asset);
 for(const evidence of partnerDoc.clipMentorAnalysis!.evidence){
  const present=full.clipMentorAnalysis!.evidence.find(e=>e.evidence_id===evidence.evidence_id);
  if(present)present.source_ids=[...new Set([...present.source_ids,...evidence.source_ids])];else full.clipMentorAnalysis!.evidence.push(evidence);
 }
 const ir=(full.clipMentorAnalysis!.blueprint[0] as unknown as {internal_review:Record<string,unknown>}).internal_review;
 (ir[String(ir.current_picture_plan)] as {delivery_sections:unknown}).delivery_sections=allSections;
 const independentProduct={...structuredClone(full.assets.find(a=>a.kind==='image')!),id:'independent-product',src:'/media/uploads/independent-product.png',sourceContentHash:'7'.repeat(64)};
 full.assets.push(independentProduct);
 const {combinePanelBlueprintEndings}=await import('../clipmentor/production-panel');
 const mainBoard=selectProductionAudience(full,'existing_partner'),otherBoard=selectProductionAudience(full,'new_contact');
 const beforeBoards=JSON.stringify([mainBoard,otherBoard]);
 const mergedBoard=combinePanelBlueprintEndings(mainBoard,otherBoard);
 assert.deepEqual(deliverySectionsFromDoc(mergedBoard).filter(s=>s.kind==='creator_invitation').map(s=>s.section_id).sort(),['existing_partner','new_contact']);
 assert.equal(JSON.stringify([mainBoard,otherBoard]),beforeBoards,'presentation must not write either project');
 assert.deepEqual(mergedBoard.clipMentorAnalysis!.evidence,mainBoard.clipMentorAnalysis!.evidence,'do not mix historical sibling teaching evidence');
 const wrongSource=structuredClone(otherBoard);wrongSource.clipMentorAnalysis!.source.sourceContentHash='f'.repeat(64);
 assert.throws(()=>combinePanelBlueprintEndings(mainBoard,wrongSource),/原片不一致/);
 assert.throws(()=>combinePanelBlueprintEndings(mainBoard,mainBoard),/新建联片尾方案缺失/);
 const conflict=structuredClone(otherBoard);conflict.assets[0].src='/media/uploads/conflict.mp4';
 assert.throws(()=>combinePanelBlueprintEndings(mainBoard,conflict),/素材冲突|binding/);
 assert.throws(()=>combinePanelBlueprintEndings(mergedBoard,otherBoard),/重复/);
 const originalFull=JSON.stringify(full);
 for(const audience of ['new_contact','existing_partner'] as const){
  const selected=selectProductionAudience(full,audience);
  assert.deepEqual(deliverySectionsFromDoc(selected).filter(s=>s.kind==='creator_invitation').map(s=>s.section_id),[audience]);
  assert.deepEqual(selected.assets,full.assets,'variant selection reuses media identities and never copies media files');
 }
 assert.equal(JSON.stringify(full),originalFull,'selecting a version cannot erase the common blueprint or other ending');
 await setStoredEntry(`project:${panelTask.projectId}`,full);
 const sourceSnapshot=(await loadOfflineStoredProject(panelTask.projectId))!;
 const suppliedScope={productAssetId:independentProduct.id,productAssetHash:independentProduct.sourceContentHash,
  salesAssetId:allSections[0].picture.asset_id,ctaAssetId:allSections[1].picture.asset_id,ctaAssetHash:allSections[1].picture.sha256};
 {
  const projectId='panel-blueprint-directions';
  const {humanBoardDocumentStart,reviewBoardArtifactRoot}=await import('../clipmentor/blueprint-review-board-artifacts');
  const {loadAgentRuntimeSidecar}=await import('../../src/persist/agentRuntimeStore');
  const {digestValue}=await import('../agent-runs/store-values');
  const {revisionOf}=await import('../../src/agent/external-edit-session');
  const {panelBlueprintRequirementsDigest}=await import('../clipmentor/production-review-requirements');
  const {offerSavedBlueprintDirections}=await import('../clipmentor/production-blueprint-choices');
  const {editorGroupFingerprint,blueprintEditorLines}=await import('../clipmentor/production-editor-groups');
  const base=structuredClone(full);
  const source=base.assets.find(asset=>asset.id===base.clipMentorAnalysis!.source.asset_id)!;
  Object.assign(source,{src:original.src,sourceContentHash:original.sourceContentHash});
  base.clipMentorAnalysis!.source.sourceContentHash=source.sourceContentHash;
  for(const asset of deliveryDoc.assets.filter(asset=>['fixture-product','fixture-board','fixture-attachment'].includes(asset.id))){
   if(!base.assets.some(entry=>entry.id===asset.id))base.assets.push(asset);
  }
  const productBytes=await sharp({create:{width:4,height:4,channels:3,background:'#eeeeaa'}}).png().toBuffer();
  await writeFile(join(media,'choice-product.png'),productBytes);
  await writeFile(join(media,'fixture-board.png'),png);
  const productHash=createHash('sha256').update(productBytes).digest('hex');
  base.assets.push({...base.assets.find(asset=>asset.id==='fixture-product')!,id:'choice-product',
   src:'/media/uploads/choice-product.png',sourceContentHash:productHash});
  await setStoredEntry('project:'+projectId,base);
  const stored=(await loadOfflineStoredProject(projectId))!;
  const task=await createProductionTask({...input,projectId,sourceAssetId:source.id,humanBlueprintReview:true,
   panelDelivery:{productAssetId:'choice-product',productAssetHash:productHash,salesAssetId:'fixture-board',
    ctaAssetId:'fixture-attachment',ctaAssetHash:pngHash},
   voice:{provider:'minimax',voiceId:'Malay_female_1_v1'},author:{...input.author,origin},reviewer:{...input.reviewer,origin},budget:{...input.budget,model:5,maxElapsedMs:60_000}} as Parameters<typeof createProductionTask>[0]);
  const requirements=panelBlueprintRequirementsDigest(null);
  const frozen=stored.doc.clipMentorAnalysis!.blueprint[1].unit_id;
  task.editorDecisions={locks:{[frozen]:editorGroupFingerprint(stored.doc,frozen)!}};
  const direction={id:'fixture-direction-batch',baseRevision:stored.revision,baseDigest:digestValue(stored.doc),requirements,
   options:[] as NonNullable<NonNullable<typeof task.blueprintRequests>['direction']>['options']};
  const variants=[];
  for(const [index,spoken] of ['Lihat produk ini dulu.','Lihat tanda ini dulu.','Ingat produk ini.','Ingat tanda ini.'].entries()){
   const doc=structuredClone(stored.doc);
   const active=doc.clipMentorAnalysis!.blueprint[0].internal_review as Record<string,any>;
   Object.assign(active[active.current_script_candidate].lines[0],{narration_ms:spoken,caption_lines:[spoken]});
   const revision=revisionOf(doc),digest=digestValue(doc);
   const operationId='reviewed-option-'+index,review={whole_film:{status:'ok'},units:[]};
   const visualBinding={revision,baselineDigest:'fixture-selection',frames:[{source_seconds:1}]};
   const reviewDigest=digestValue({baselineDigest:visualBinding.baselineDigest,visualBinding});
   task.effects['copy_review:initial:0:teaching-baseline:'+reviewDigest]={kind:'model',operationId,status:'completed',
    result:{runId:operationId,digest:reviewDigest,review,visualBinding}};
   task.status='awaiting_blueprint';task.stage='copy_review';task.projectRevision=revision;
   task.completed.blueprint={at:Date.now(),artifact:{revision,authorSelfCheck:'passed',requirementsDigest:requirements,
    author_self_check_source_digest:'f'.repeat(64),teaching_baseline_digest:reviewDigest}};
   await productionTaskStore.save(task);
   const {artifacts}=await loadAgentRuntimeSidecar(projectId);
   const checkpoint=artifacts.filter(entry=>entry.runId===task.taskId&&entry.toolName==='clipmentor-production-task').at(-1)!;
   const folder=join(reviewBoardArtifactRoot(projectId),'direction-check',digest),name='审片板-选择.html';
   const html=humanBoardDocumentStart+'<title>蓝图</title><main>'+spoken+'</main></html>';
   await mkdir(folder,{recursive:true});await writeFile(join(folder,name),html);
   direction.options.push({id:String(index+1),label:'方案 '+(index+1),changes:['先看这一处'],revision,digest,checkpoint,
    decisions:[{question:'开场强调什么',answer:index%2?'痕迹':'商品'},{question:'怎么提醒观众',answer:index<2?'请看':'请记住'}],
    board:{name,sha256:createHash('sha256').update(html).digest('hex')}});
   variants.push(doc);
  }
  await setStoredEntry('versions:'+projectId,variants.map((doc,index)=>({doc,id:'choice-'+index,createdAt:Date.now()})));
  task.status='blocked';task.projectRevision=stored.revision;task.error='fixture awaits editorial direction';delete task.completed.blueprint;
  await productionTaskStore.save(task);
  await assert.rejects(offerSavedBlueprintDirections(projectId,task.taskId,[{checkpointId:'unavailable',label:'A',changes:['先看开场']}]),/方案已变化/);
  task.attempts.model=task.input.budget.model;
  const arbitration={oldPointId:'hook',proposedPointId:'concern'};
  task.repairContext={history:{teaching_main_arbitration:arbitration}};
  task.blueprintRequests={direction};await productionTaskStore.save(task);
  const URL=origin+'/api/clipmentor/production-task?view=panel&projectId='+projectId;
  const headers={Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'};
  const board=(option:string)=>fetch(origin+'/api/clipmentor/production-task?'+new URLSearchParams({
   view:'panel_board',projectId,revision:option,boardIdentity:direction.id,
  }),{headers});
  const ask=async()=>(await (await fetch(URL,{headers})).json()).task;
  const visible=await ask();
  assert.deepEqual(visible.blueprintChoice.options.map((option:{id:string})=>option.id),['1','2','3','4']);
  assert.deepEqual(visible.blueprintChoice.questions,[
   {question:'开场强调什么',answers:['商品','痕迹']},{question:'怎么提醒观众',answers:['请看','请记住']},
  ]);
  assert.deepEqual(visible.blueprintChoice.options[1].answers,['痕迹','请看']);
  assert.equal(visible.canConfirmBlueprint,undefined);
  assert(!JSON.stringify(visible.blueprintChoice).includes('checkpoint'));
  assert.match(await (await board('2')).text(),/Lihat tanda ini dulu/);
  const choose=(id:string)=>fetch(URL,{headers,method:'POST',body:JSON.stringify({
   action:'choose_blueprint',requestId:direction.id,taskId:task.taskId,choice:id,sequence:visible.sequence,
  })});
  const optionB=direction.options[1];
  const boardPath=join(reviewBoardArtifactRoot(projectId),'direction-check',optionB.digest,optionB.board.name);
  const validBoard=await readFile(boardPath);
  try{
   await writeFile(boardPath,'different board bytes');
   assert.equal((await board('2')).status,409);
   assert.equal((await ask()).blueprintChoice,undefined,'the panel does not offer corrupted preview bytes');
   assert.equal((await choose('2')).status,409,'changed preview cannot be adopted even with the expected option token');
   assert.equal((await productionTaskStore.load(projectId,task.taskId)).sequence,visible.sequence);
  }finally{await writeFile(boardPath,validBoard);}
  const storeSave=productionTaskStore.save;
  try{
   productionTaskStore.save=async(next,guards)=>{
    if(next.projectId===projectId&&next.blueprintRequests?.direction?.adopted)throw Error('fixture: lost connection after project save');
    await storeSave(next,guards);
   };
   assert.equal((await choose('2')).status,409);
  }finally{productionTaskStore.save=storeSave;}
  assert.equal((await loadOfflineStoredProject(projectId))!.revision,direction.options[1].revision);
  resetAgentRuntimeStoreMemory();activateOfflineAgentRuntimeBackend();
  assert.equal((await ask()).blueprintChoice.selected,'2');
  assert.equal((await choose('1')).status,409);
  const selected=await choose('2');
  assert.equal(selected.status,200,selected.ok?'':await selected.text());
  const settledWithoutBudget=await productionTaskStore.load(projectId,task.taskId);
  const adoptedWithoutBudget=await ask();
  assert.equal(adoptedWithoutBudget.blueprintRevision,direction.options[1].revision);
  assert(!adoptedWithoutBudget.canConfirmBlueprint,'adoption is free, but production still requires its authorized budget');
  settledWithoutBudget.input.budget.model++;
  await productionTaskStore.save(settledWithoutBudget);
  const final=await ask();
  assert.equal(final.finalBlueprintReview,true);
  assert.equal((await ask()).sequence,final.sequence,'reopening the final review consumes no additional request');
  assert.equal((await choose('2')).status,200);
  const readback=(await loadOfflineStoredProject(projectId))!;
  assert.deepEqual(readback.doc,variants[1]);
  assert.equal(editorGroupFingerprint(readback.doc,frozen),task.editorDecisions.locks[frozen]);
  assert.match(blueprintEditorLines(readback.doc,readback.doc.clipMentorAnalysis!.blueprint[0].unit_id)[0].text,/Lihat tanda ini dulu/);
  const settled=await productionTaskStore.load(projectId,task.taskId);
  const thirdRequest=await fetch(URL,{headers,method:'POST',body:JSON.stringify({
   action:'revise_blueprint',revision:readback.revision,boardIdentity:final.boardIdentity,text:'再问一次方向。',
  })});
  assert.equal(thirdRequest.status,409);
  assert.deepEqual(await productionTaskStore.load(projectId,task.taskId),settled);
  assert.deepEqual(settled.effects,task.effects);
  assert.equal(settled.blueprintRequests?.direction?.selected,'2');
  assert.equal(settled.blueprintRequests?.direction?.adopted,true);
  assert.deepEqual(settled.repairContext?.history?.teaching_main_arbitration,arbitration);
  assert.equal((await board('1')).status,409);
  const continuation=await createBlueprintContinuation(settled,readback,'existing_partner',null,origin);
  assert.equal(continuation.blueprintApproval?.sourceRevision,direction.options[1].revision);
  const production=(await loadOfflineStoredProject(continuation.projectId))!;
  assert.match(blueprintEditorLines(production.doc,readback.doc.clipMentorAnalysis!.blueprint[0].unit_id)[0].text,/Lihat tanda ini dulu/);
  const {recoverServerRun,setRunStatus}=await import('../agent-runs/store');
  for(const fixture of [task,continuation]){
   const run=await recoverServerRun(fixture.projectId,fixture.taskId);
   if(run)await setRunStatus(run,'cancelled');
  }
  console.log('panel HTTP: prepared options stay read-only; exact B survives an interrupted publication, keeps frozen content and binds the final request and production snapshot');
 }
 const confirmationParent={...structuredClone(panelTask),status:'blocked' as const,error:'original HTTP 502',attempts:{...panelTask.attempts,model:7,review:8},
  input:{...panelTask.input,brief:'只补指定句，禁止新增配音、剪辑或渲染。',sourceAssetId:full.clipMentorAnalysis!.source.asset_id,panelDelivery:suppliedScope,voice:{provider:'minimax',voiceId:'Malay_female_1_v1'},budget:{...panelTask.input.budget,model:20,review:8}}};
 const frozenClaims={'U-3':[{kind:'reference',quote:'yang dipakai semalam',line_id:'U3-L1'}]};
 confirmationParent.completed.blueprint={at:Date.now(),artifact:{...confirmationParent.completed.blueprint?.artifact,approved_claims:frozenClaims}};
 delete confirmationParent.completed.copy_review;
 const variantHandoff=await import('../clipmentor/handoff');
 await variantHandoff.registerHandoff({projectId:panelTask.projectId,expectedProjectRevision:sourceSnapshot.revision,previousDigest:null,brief:{
  version:1,briefId:'variant-source-requirements',revision:1,mode:'collaborative',phase:'planning',planner:'external_codex',executor:'builtin_agent',
  projectId:panelTask.projectId,timelineId:full.activeTimelineId,objective:'Use saved source',blueprint:null,
  doneCriteria:['Keep the supplied words and pictures',...(['new_contact','existing_partner'] as const).map(sectionId=>({id:sectionId,sectionId,
   quote:'Use the supplied reference',question:'Is the correct supplied picture visible?',pictureStage:'完整招商卡',layout:'recruitment_card',pictureSha256:suppliedScope.ctaAssetHash,
   reference:{assetId:suppliedScope.ctaAssetId,fileName:'CTA.png',seconds:0}})),{id:'body-style',sectionId:full.clipMentorAnalysis!.blueprint[0].unit_id,quote:'保留本项目认可的原片标识',question:'实际原片标识是否一致？',pictureStage:'原片',layout:'native_composition',reference:{assetId:suppliedScope.ctaAssetId,fileName:'CTA.png',seconds:0}}],
  budget:{maxModelTurns:0,maxToolCalls:0,maxElapsedMs:10000,paidToolCalls:{}}}});
 const variantRequirements=await variantHandoff.readHandoffPolicy(panelTask.projectId);
 // Crash immediately after the first durable child checkpoint; it must already be a non-runnable bound continuation.
 const interruptedParent={...structuredClone(confirmationParent),taskId:'first-child-checkpoint-fixture'};
 const originalChildSave=productionTaskStore.save;let firstChild:import('../clipmentor/production-task').ProductionTask|undefined;
 productionTaskStore.save=async task=>{await originalChildSave(task);firstChild=structuredClone(task);throw Error('injected child checkpoint crash');};
 try{await assert.rejects(createBlueprintContinuation(interruptedParent,sourceSnapshot,'existing_partner',variantRequirements,origin),/injected child checkpoint crash/);}finally{productionTaskStore.save=originalChildSave;}
 assert(firstChild);assert.equal(firstChild.status,'awaiting_blueprint','first persisted child must not auto-launch source analysis');assert.equal(firstChild.stage,'copy_review');assert.equal(firstChild.blueprintApproval?.sourceTaskId,interruptedParent.taskId);
 const resumedChild=await createBlueprintContinuation(interruptedParent,sourceSnapshot,'existing_partner',variantRequirements,origin);
 assert.equal(resumedChild.taskId,firstChild.taskId,'confirmation after first-checkpoint crash reuses the fully bound child');
 assert.deepEqual(resumedChild.completed.blueprint?.artifact.approved_claims,frozenClaims);
 assert.equal(resumedChild.attempts.model,0);assert.equal(resumedChild.attempts.review,0);
 const output=await createBlueprintContinuation(confirmationParent,sourceSnapshot,'existing_partner',variantRequirements,origin);
 const replayedOutput=await createBlueprintContinuation(confirmationParent,sourceSnapshot,'existing_partner',variantRequirements,origin);
 assert.equal(output.taskId,replayedOutput.taskId,'duplicate confirmation must reuse one output task');
 assert.equal(output.stage,'copy_review');assert.equal(output.input.panelDelivery?.audience,'existing_partner');
 assert.equal(output.input.brief,continuationBrief(confirmationParent.input.product.name,'existing_partner'));
 assert(!output.input.brief.includes(confirmationParent.input.brief),'an old local-repair command cannot become the next production command');
 assert.equal(output.input.budget.model,13);assert.equal(output.input.budget.render,1);
 assert.equal(confirmationParent.attempts.review,8);assert.equal(confirmationParent.error,'original HTTP 502');
 const {productionReviewRequirements}=await import('../clipmentor/production-review-requirements');
 const inherited=await productionReviewRequirements(output.projectId);
 assert.deepEqual(inherited!.brief.doneCriteria.filter(c=>typeof c!=='string').map(c=>c.sectionId),['existing_partner',full.clipMentorAnalysis!.blueprint[0].unit_id]);
 assert.equal(inherited!.brief.doneCriteria[0],'Keep the supplied words and pictures');
 await (await import('./project-store')).withSerializedProjectStore(store=>store.removeEntry(variantHandoff.handoffKey(panelTask.projectId)));
 const outputDoc=(await loadOfflineStoredProject(output.projectId))!.doc;
 assert.equal((await checkCopyProduction(outputDoc,'clipmentor')).allowed,false,'a user confirmation never manufactures production approval');
 assert.equal((await loadOfflineStoredProject(panelTask.projectId))!.revision,sourceSnapshot.revision,'source project remains unchanged');
 const {bindBlueprintReview,blueprintReviewGroups,blueprintReviewEndings}=await import('../clipmentor/production-panel-review');
 const reviewScope={revision:sourceSnapshot.revision,boardIdentity:'dual-fixture-board',
  groups:blueprintReviewGroups(full),endings:blueprintReviewEndings(full)};
 const reviewInput={scope:'whole_blueprint'};
 assert.throws(()=>bindBlueprintReview({...reviewInput,endingIds:['existing_partner']},reviewScope),/刷新蓝图/);
 assert.throws(()=>bindBlueprintReview({...reviewInput,groups:[{id:reviewScope.groups[0].id,stance:'accepted'}]},reviewScope),/刷新蓝图/);
 const confirmationReview=bindBlueprintReview(reviewInput,reviewScope);
 assert.equal(confirmationReview.boardIdentity,reviewScope.boardIdentity);
 assert.deepEqual(confirmationReview.groups,[]);
 assert.equal(confirmationReview.endings.length,2);
 for(const ending of confirmationReview.endings){
  assert(ending.materials.length>0);
  const scoped=selectProductionAudience(full,ending.id as 'existing_partner'|'new_contact');
  assert.deepEqual(blueprintReviewEndings(scoped),[ending],'the observed ending and its own production output use the same material IDs');
 }
 {
  await productionTaskStore.save(confirmationParent);
  const {getStoredEntry}=await import('./project-store');
  const {digestValue:hashValue}=await import('../agent-runs/store-values');
  const key='project:'+confirmationParent.projectId,guarded=await getStoredEntry(key);
  const save=productionTaskStore.save;let interrupted=false;
  productionTaskStore.save=async(task,preconditions)=>{
   if(!interrupted&&task.taskId===confirmationParent.taskId&&preconditions){
    interrupted=true;await setStoredEntry(key,{...full,name:'concurrent project edit'});
   }
   await save(task,preconditions);
  };
  try{
   await assert.rejects(createBlueprintContinuations(confirmationParent,sourceSnapshot,variantRequirements,origin,
    [{key,digest:hashValue(guarded.value)}],confirmationReview),/precondition_changed/);
   assert(interrupted);
   assert.equal((await productionTaskStore.load(confirmationParent.projectId,confirmationParent.taskId)).productionChildren,undefined);
   assert.equal((await productionTaskStore.load(confirmationParent.projectId,confirmationParent.taskId)).blueprintReview,undefined);
   const prepared=await createBlueprintContinuation(confirmationParent,sourceSnapshot,'new_contact',variantRequirements,origin);
   assert.equal(prepared.status,'awaiting_blueprint','stale confirmation may prepare but cannot release a child');
  }finally{productionTaskStore.save=save;await setStoredEntry(key,guarded.value);}
 }
 const batch=await createBlueprintContinuations(confirmationParent,sourceSnapshot,variantRequirements,origin,undefined,confirmationReview);
 const replayedBatch=await createBlueprintContinuations(confirmationParent,sourceSnapshot,variantRequirements,origin,undefined,confirmationReview);
 assert.deepEqual(batch.map(t=>t.taskId),replayedBatch.map(t=>t.taskId),'one confirmation always creates the same two outputs');
 assert.deepEqual(confirmationParent.productionChildren!.map(t=>t.audience),['existing_partner','new_contact']);
 assert.deepEqual((await productionTaskStore.load(confirmationParent.projectId,confirmationParent.taskId)).blueprintReview,confirmationReview);
 for(const child of batch){
  const reopened=await productionTaskStore.load(child.projectId,child.taskId);
  assert.deepEqual(reopened.completed.blueprint?.artifact.approved_claims,frozenClaims,'both audience outputs inherit the approved blueprint checkpoint on disk');
 }
 assert.equal(batch[1].sharedProduction!.taskId,batch[0].taskId);
 {
  const load=productionTaskStore.load;
  const url=origin+'/api/clipmentor/production-task?view=panel&audience=new_contact&projectId='+confirmationParent.projectId;
  try{
   for(const status of ['running','blocked','cancelled','unavailable'] as const){
    productionTaskStore.load=async(projectId,taskId)=>{
     if(taskId===batch[1].taskId)return {...batch[1],status:'queued'};
     if(taskId!==batch[0].taskId)return load(projectId,taskId);
     if(status==='unavailable')throw Error('synthetic unreadable producer');
     return {...batch[0],status};
    };
    const response=await fetch(url,{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}});
    assert.equal(response.status,200);
    const {task}=await response.json();
    assert.equal(task.status,status==='running'?'waiting':'blocked');
    if(status!=='running')assert.match(task.reviewIssue.message,/已合作版/);
   }
  }finally{productionTaskStore.load=load;}
 }
 const reversedLabels=structuredClone(confirmationParent);
 reversedLabels.productionChildren!.forEach(entry=>{entry.audience=entry.audience==='new_contact'?'existing_partner':'new_contact';});
 const beforeWrongBatch=await Promise.all(batch.map(t=>productionTaskStore.load(t.projectId,t.taskId)));
 await assert.rejects(queueBlueprintContinuations(reversedLabels),/production_outputs_binding_invalid/,'audience labels must match the actual saved variant before dispatch');
 assert.deepEqual(await Promise.all(batch.map(t=>productionTaskStore.load(t.projectId,t.taskId))),beforeWrongBatch,'an invalid batch cannot partly queue or rewrite either child');
 {
  const load=productionTaskStore.load;
  productionTaskStore.load=async(projectId,taskId)=>{
   if(projectId===batch[1].projectId&&taskId===batch[1].taskId)throw Error('Production task not found');
   return load(projectId,taskId);
  };
  try{await assert.rejects(queueBlueprintContinuations(confirmationParent),/Production task not found/);}
  finally{productionTaskStore.load=load;}
  assert.deepEqual(await Promise.all(batch.map(t=>productionTaskStore.load(t.projectId,t.taskId))),beforeWrongBatch,
   'an unreadable follower without a project deletion record cannot authorize a partial batch');
 }

 // Two releases can interleave: hold the second queued checkpoint until
 // the first release has already returned and a worker checkpoint is saved.
 const beforeConcurrentRelease=await Promise.all(batch.map(t=>productionTaskStore.load(t.projectId,t.taskId)));
 for(const child of beforeConcurrentRelease){child.status='awaiting_blueprint';await productionTaskStore.save(child);}
 const normalSave=productionTaskStore.save;
 let lostQueueAck=false;
 productionTaskStore.save=async(child,conditions)=>{
  await normalSave(child,conditions);
  if(child.taskId===batch[0].taskId&&child.status==='queued'&&!lostQueueAck){
   lostQueueAck=true;
   throw Error('fixture: lost queue acknowledgement');
  }
 };
 try{
  const released=await queueBlueprintContinuations(confirmationParent);
  assert(lostQueueAck);
  assert.deepEqual(released.map(child=>child.status),['queued','queued']);
 }finally{productionTaskStore.save=normalSave;}
 for(const child of batch){
  const saved=await productionTaskStore.load(child.projectId,child.taskId);
  saved.status='awaiting_blueprint';await normalSave(saved);
 }
 let queuedWrites=0,releaseSecondWrite!:()=>void;
 const secondWriteHeld=new Promise<void>(resolve=>{releaseSecondWrite=resolve;});
 productionTaskStore.save=async(child,conditions)=>{
  if(child.taskId===batch[0].taskId&&child.status==='queued'&&++queuedWrites===2)await secondWriteHeld;
  await normalSave(child,conditions);
 };
 let concurrentRelease:Promise<unknown>|undefined;
 try{
  const firstRelease=queueBlueprintContinuations(confirmationParent);concurrentRelease=queueBlueprintContinuations(confirmationParent);
  await firstRelease;
  const live=await productionTaskStore.load(batch[0].projectId,batch[0].taskId);
  live.status='running';live.attempts.review=1;live.effects['copy_review:initial:0:live']={kind:'review',operationId:'existing-live-operation',status:'reserved'};
  await normalSave(live);releaseSecondWrite();await concurrentRelease;
  const retained=await productionTaskStore.load(live.projectId,live.taskId);
  assert.equal(retained.attempts.review,1,'a concurrent batch release cannot erase the worker counter');
  assert.equal(retained.effects['copy_review:initial:0:live']?.operationId,'existing-live-operation','queued publication cannot erase an existing operation');
 }finally{
  releaseSecondWrite();if(concurrentRelease)await concurrentRelease;productionTaskStore.save=normalSave;
 }
 for(const before of beforeConcurrentRelease){const latest=await productionTaskStore.load(before.projectId,before.taskId);before.sequence=latest.sequence;before.updatedAt=latest.updatedAt;before.status='queued';await productionTaskStore.save(before);}
 {
  const child=await productionTaskStore.load(batch[1].projectId,batch[1].taskId);
  child.status='awaiting_blueprint';await productionTaskStore.save(child);
  const entered=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
  productionTaskStore.save=async(next,conditions)=>{
   if(next.taskId===child.taskId&&next.status==='queued'){entered.resolve();await release.promise;}
   await normalSave(next,conditions);
  };
  const queue=queueBlueprintContinuations(confirmationParent);
  try{
   await Promise.race([entered.promise,queue.then(()=>assert.fail('Queue must attempt the child publication'))]);
   assert.equal((await post({action:'cancel',projectId:child.projectId,taskId:child.taskId})).status,202);
   assert.equal((await productionTaskStore.load(child.projectId,child.taskId)).status,'cancelled');
   release.resolve();
   const outputs=await queue;
   assert.equal(outputs[1].status,'cancelled');
   const savedCancellation=await productionTaskStore.load(child.projectId,child.taskId);
   assert.equal(savedCancellation.status,'cancelled','a delayed batch launch cannot resurrect a cancelled output');
   assert.deepEqual(savedCancellation.attempts,child.attempts);
  }finally{
   release.resolve();await queue.catch(()=>undefined);
   productionTaskStore.save=normalSave;
   const latest=await productionTaskStore.load(child.projectId,child.taskId);
   latest.status='queued';await normalSave(latest);
  }
 }
 const migrated=structuredClone(batch[0]);
 migrated.input.brief=confirmationParent.input.brief+'\n用户已确认含两种结尾的完整蓝图。本执行任务负责其中的existing_partner输出；两版共用片头、教学主体与同文配音，仅片尾不同。从独立审核接续，不重新分析原片。片尾使用独立时间线实例，片头和教学主体的实例在片尾起点前闭合，便于直接复用实际剪辑。';
 const oldAttempts=structuredClone(migrated.attempts),oldApproval=structuredClone(migrated.blueprintApproval);
 assert.equal(await upgradeContinuationBrief(migrated),true);
 assert.equal(migrated.input.brief,output.input.brief);assert.deepEqual(migrated.attempts,oldAttempts);assert.deepEqual(migrated.blueprintApproval,oldApproval);
 const explicitCustom=structuredClone(batch[0]);explicitCustom.input.brief='用户明确要求的自定义任务';
 assert.equal(await upgradeContinuationBrief(explicitCustom),false,'an unknown/custom instruction must not be silently overwritten');

 assert.equal(await prepareSharedProduction(batch[1]),false,'the second output cannot duplicate common work while the first is unfinished');
 assert.equal(batch[1].attempts.model,0);assert.equal(batch[1].attempts.tts,0);
 batch[1].status='awaiting_blueprint';await productionTaskStore.save(batch[1]);
 assert.equal((await queueBlueprintContinuations(confirmationParent))[1].status,'queued','a persisted confirmed batch recovers before either dispatch');
 batch[1].status='queued';
 const batchView=(await panelGet());
 assert.deepEqual(batchView.outputs,[{audience:'existing_partner'},{audience:'new_contact'}]);
 const outputView=await (await fetch(`${origin}/api/clipmentor/production-task?view=panel&projectId=${input.projectId}&audience=new_contact`,{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}})).json();
 assert.equal(outputView.task.status,'waiting');assert.equal(outputView.task.stopReason,undefined);
 const repeated=await fetch(`${origin}/api/clipmentor/production-task?view=panel&projectId=${input.projectId}`,{method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},
  body:JSON.stringify({action:'produce_versions',revision:'wrong',boardIdentity:reviewScope.boardIdentity,blueprintReview:reviewInput})});
 assert.equal(repeated.status,409,'stale duplicate confirmation remains rejected');
 // Exercise actual timeline reuse: media records are shared, the old ending is removed,
 // and a changed common item is rejected even if both output copy strings are identical.
 const firstDoc=structuredClone(outputDoc),secondDoc=(await loadOfflineStoredProject(batch[1].projectId))!.doc;
 const endSection=deliverySectionsFromDoc(firstDoc).find(section=>section.kind==='creator_invitation')!;
 const fps=firstDoc.timelines[0].fps;
 const narration={id:'shared-test-ending-audio',kind:'audio',name:'ending',src:'/media/uploads/ending.mp3',durationInFrames:fps,
  props:{generation:{text:endSection.line.narration_ms,provider:endSection.voice.provider,voiceId:endSection.voice.voiceId,speed:1,durationSeconds:1}}} as unknown as import('../../src/editor/types').MediaAsset;
 firstDoc.assets.push(narration);
 const timeline=firstDoc.timelines[0];
 timeline.items=[{id:'shared-common-video',name:'common',kind:'video',track:timeline.trackOrder![0],startFrame:0,durationInFrames:100,src:firstDoc.assets.find(a=>a.kind==='video')!.src,sourceAssetId:firstDoc.assets.find(a=>a.kind==='video')!.id},
  {id:'old-ending-audio',name:'ending',kind:'audio',track:timeline.trackOrder![2],startFrame:100,durationInFrames:fps,src:narration.src,sourceAssetId:narration.id}] as typeof timeline.items;
 const sourceBytes=JSON.stringify(firstDoc),targetBytes=JSON.stringify(secondDoc);
 const shared=await sharedProductionDocument(firstDoc,secondDoc);
 assert.equal(shared.endFrame,100);assert.deepEqual(shared.doc.timelines[0].items,timeline.items.slice(0,1));
 assert.equal(shared.doc.assets.find(a=>a.id===narration.id)!.src,narration.src);
 assert.equal(JSON.stringify(firstDoc),sourceBytes);assert.equal(JSON.stringify(secondDoc),targetBytes);
 const locked={...structuredClone(batch[1]),sharedProduction:{...batch[1].sharedProduction!,prepared:true as const,endFrame:100,digest:shared.digest}};
 assertSharedProduction(locked,shared.doc);
 const tail=structuredClone(shared.doc);tail.timelines[0].items.push({...timeline.items[1],id:'new-ending',startFrame:100});
 assertSharedProduction(locked,tail);
 tail.timelines[0].items[0].volume=0.5;
 assert.throws(()=>assertSharedProduction(locked,tail),/shared_body_changed/);
 // Reachable nested timelines belong to the common body, even when the waiting variant has none yet.
 const nestedDoc=structuredClone(firstDoc),root=nestedDoc.timelines[0];
 const child={...structuredClone(root),id:'shared-child',items:[structuredClone(root.items[0])]};
 const grandchild={...structuredClone(child),id:'shared-grandchild'};
 const productPic={...nestedDoc.assets.find(a=>a.kind==='image')!,id:'nested-product-pic',src:'/media/uploads/product.png'};
 nestedDoc.assets.push(productPic);
 grandchild.items.push({...grandchild.items[0],id:'product-overlay',kind:'motion-graphic',sourceAssetId:undefined,
  src:undefined,props:{imageAssetId:productPic.id}});
 const sequence={...root.items[0],kind:'sequence' as const,timelineId:child.id,src:undefined,sourceAssetId:undefined};
 root.items[0]=sequence;
 child.items=[{...sequence,timelineId:grandchild.id}];
 nestedDoc.timelines.push(child,grandchild);
 const originalDigest=commonProductionDigest(nestedDoc,100);
 const nestedCopy=await sharedProductionDocument(nestedDoc,secondDoc);
 assert.equal(nestedCopy.digest,originalDigest);
 const grand=nestedCopy.doc.timelines.find(t=>t.id===grandchild.id)!;
 assert.ok(grand,'the follower receives the grandchild timeline');
 assert.deepEqual(grand.items,grandchild.items);
 nestedCopy.doc.assets.reverse();
 assert.equal(commonProductionDigest(nestedCopy.doc,100),originalDigest,'pool order does not change a nested composition');
 const {collectExportMediaPlan}=await import('../../src/export/exportMediaPlan');
 const changedPicture=structuredClone(nestedCopy.doc);
 changedPicture.assets.find(a=>a.id===productPic.id)!.src='/media/uploads/another-product.png';
 const pictureInput=(doc:typeof changedPicture)=>collectExportMediaPlan(doc).references.find(ref=>ref.assetId===productPic.id)?.source;
 assert.equal(pictureInput(nestedCopy.doc),productPic.src);
 assert.equal(pictureInput(changedPicture),'/media/uploads/another-product.png');
 assert.notEqual(commonProductionDigest(changedPicture,100),originalDigest);
 grand.items[0].src='/media/uploads/another.mp4';
 assert.throws(()=>assertSharedProduction({...locked,sharedProduction:{...locked.sharedProduction,digest:originalDigest}},nestedCopy.doc),/shared_body_changed/);
 const cross=structuredClone(firstDoc);cross.timelines[0].items[0].durationInFrames=101;
 assert.throws(()=>commonProductionDigest(cross,100),/crosses_ending/);
 const flat=structuredClone(firstDoc),flatRoot=flat.timelines[0];
 flat.assets=[{...flat.assets[0],id:'zzz'},{...flat.assets[0],id:'aaa'}];
 flatRoot.items=flat.assets.map(a=>({...flatRoot.items[0],id:'clip-'+a.id,sourceAssetId:a.id,src:a.src,
  effects:[{id:'grade',assetId:'custom:lut',overrides:{}}]}));
 Object.assign(flatRoot,{fxDefs:{'custom:lut':{cube:'/luts/look.cube'}}});
 assert.ok(collectExportMediaPlan(flat).references.some(ref=>ref.source==='/luts/look.cube'));
 const oldFlatDigest=requirementHash({timeline:{...flatRoot,selectedId:null,selectedIds:[]},assets:flat.assets});
 assert.equal(commonProductionDigest(flat,100),oldFlatDigest,'an effect definition outside the pool preserves the old flat digest');
 const changedCopy=structuredClone(secondDoc);(changedCopy.clipMentorAnalysis!.blueprint[0].internal_review as Record<string,any>)[String(changedCopy.clipMentorAnalysis!.blueprint[0].internal_review!.current_script_candidate)].lines[0].narration_ms+=' changed';
 await assert.rejects(sharedProductionDocument(firstDoc,changedCopy),/shared_body_blueprint_changed/);
 // The untouched second output follows the latest producer plan; its own
 // ending survives and no producer receipt is copied as its approval.
 const updatedProducer=structuredClone(firstDoc),updatedIR=(updatedProducer.clipMentorAnalysis!.blueprint[0] as any).internal_review;
 const active=updatedIR[updatedIR.current_picture_plan];
 active.composition={...(typeof active.composition==='object'?active.composition:{}),detail:'Updated producer picture allocation; synthetic test only'};
 const preAlign=JSON.stringify(secondDoc),ownEnding=deliverySectionsFromDoc(secondDoc).filter(s=>s.kind==='creator_invitation');
 await assert.rejects(sharedProductionDocument(updatedProducer,secondDoc),/shared_body_blueprint_changed/);
 const aligned=await alignUnstartedSharedBlueprint(updatedProducer,secondDoc);
 assert.deepEqual(deliverySectionsFromDoc(aligned).filter(s=>s.kind==='creator_invitation'),ownEnding);
 assert.equal(aligned.clipMentorAnalysis!.production_copy_review,undefined,'no independent approval is inherited');
 assert.equal(JSON.stringify(secondDoc),preAlign,'candidate alignment never writes the waiting input');
 await sharedProductionDocument(updatedProducer,aligned);
 const started=structuredClone(secondDoc);started.timelines[0].items.push(structuredClone(timeline.items[0]));
 await assert.rejects(alignUnstartedSharedBlueprint(updatedProducer,started),/untouched_same_source/);
 const unrelated=structuredClone(secondDoc);unrelated.clipMentorAnalysis!.source.sourceContentHash='e'.repeat(64);
 await assert.rejects(alignUnstartedSharedBlueprint(updatedProducer,unrelated),/untouched_same_source/);
 const conflicting=structuredClone(updatedProducer),endingFact=ownEnding[0].evidence_ids[0];
 conflicting.clipMentorAnalysis!.evidence.find(e=>e.evidence_id===endingFact)!.text='Conflicting condition';
 await assert.rejects(alignUnstartedSharedBlueprint(conflicting,secondDoc),/ending_fact_conflict/);

 const missingEnding=selectProductionAudience(full,'existing_partner');
 await assert.rejects(createBlueprintContinuations(confirmationParent,{doc:missingEnding,revision:'missing-new-ending'},variantRequirements,origin),/尚未齐备/);

 // Bind a synthetic saved export (no provider and no renderer), then exercise the real
 // dependency preparation and automatic second-output dispatch through the service.
 const {copyTeachingPacketFromDoc,copyReviewSubject}=await import('../../src/clipmentor/production-gate');
 const {productionPreviewFacts,previewFactsDigest}=await import('../clipmentor/production-preview-facts');
 const {feedbackProjectDigest,productionFeedbackAnchor}=await import('../clipmentor/production-feedback');
 for(const doc of [firstDoc,secondDoc])doc.clipMentorAnalysis!.source_breakdown!.units.forEach((u,i)=>{
  u.placement={timeline_id:doc.activeTimelineId,original_frames:[i*15,i*15+5],explanation_frames:[i*15+5,i*15+15]};
 });
 await setStoredEntry('project:'+batch[0].projectId,firstDoc);await setStoredEntry('project:'+batch[1].projectId,secondDoc);
 const firstSaved=(await loadOfflineStoredProject(batch[0].projectId))!;
 Object.assign(firstDoc,firstSaved.doc);
 const firstFacts=productionPreviewFacts(firstDoc,firstDoc.timelines[0],await copyTeachingPacketFromDoc(firstDoc));
 batch[0].status='awaiting_review';batch[0].projectRevision=firstSaved.revision;
 batch[0].completed.export={at:Date.now(),artifact:{revision:firstSaved.revision,renderId:'synthetic-first-export',facts_digest:previewFactsDigest(firstFacts),feedback_project_digest:feedbackProjectDigest(firstDoc)}};
 batch[0].completed.self_check={at:Date.now(),artifact:{fixtureOnly:true}};
 batch[1].blueprintApproval!.digest=(await copyReviewSubject(secondDoc)).digest;
 await productionTaskStore.save(batch[0]);await productionTaskStore.save(batch[1]);
 // Hold the follower inside shared-body preparation, then cancel through the
 // real HTTP endpoint. Ownership must already cover this pre-worker phase.
 const waitingBeforeCancel=structuredClone(batch[1]);
 const originalLoad=productionTaskStore.load;
 let preparationEntered!:()=>void,releasePreparation!:()=>void;
 const enteredPreparation=new Promise<void>(resolve=>{preparationEntered=resolve;});
 const heldPreparation=new Promise<void>(resolve=>{releasePreparation=resolve;});
 let cancellationReply:{status?:string}|undefined;
 let producerReads=0;
 productionTaskStore.load=async(projectId,id)=>{
  // The first two reads validate the manifest before and inside execution.
  if(projectId===batch[0].projectId&&id===batch[0].taskId&&++producerReads===3){preparationEntered();await heldPreparation;}
  return originalLoad(projectId,id);
 };
 try{
  assert.equal((await post({action:'resume',projectId:batch[1].projectId,taskId:batch[1].taskId})).status,202);
  await enteredPreparation;
  const cancellation=await post({action:'cancel',projectId:batch[1].projectId,taskId:batch[1].taskId});
  assert.equal(cancellation.status,202);cancellationReply=await cancellation.json();
 }finally{releasePreparation();productionTaskStore.load=originalLoad;}
 for(let i=0;i<200;i++){
  const response=await fetch(`${origin}/api/clipmentor/production-task?projectId=${batch[1].projectId}&taskId=${batch[1].taskId}`,{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}});
  if(!(await response.json()).executionActive)break;
  await new Promise(resolve=>setTimeout(resolve,5));
 }
 const cancelledPreparation=await productionTaskStore.load(batch[1].projectId,batch[1].taskId);
 assert.equal(cancellationReply?.status,'cancelling','shared preparation must be inside the execution cancellation window');
 assert.equal(cancelledPreparation.status,'cancelled','a cancelled pre-worker task must not be resurrected by saved preparation');
 assert.deepEqual(cancelledPreparation.attempts,waitingBeforeCancel.attempts);
 assert.equal(batchSteps.filter(step=>step.startsWith('new_contact:')).length,0,'cancel before preparation completes makes no worker request');
 await productionTaskStore.save(waitingBeforeCancel);Object.assign(batch[1],waitingBeforeCancel);
 // Reverse ordering: a feedback clone is already waiting to save when the
 // follower publishes the producer marker. The later intent must retain it.
 const reverseBeforeProducer=await productionTaskStore.load(batch[0].projectId,batch[0].taskId);
 const reverseBeforeFollower=await productionTaskStore.load(batch[1].projectId,batch[1].taskId);
 const reverseBeforeDoc=(await loadOfflineStoredProject(batch[1].projectId))!.doc;
 const reverseProducerDoc=(await loadOfflineStoredProject(batch[0].projectId))!.doc;
 const {productionFeedback}=await import('../clipmentor/production-task');
 const reverseAnchor=await productionFeedbackAnchor(reverseBeforeProducer,reverseProducerDoc);
 {
  const parent=await productionTaskStore.load(confirmationParent.projectId,confirmationParent.taskId);
  const invalid=structuredClone(parent);delete invalid.productionChildren;
  await productionTaskStore.save(invalid);
  try{
   const orphanFeedback=await post({action:'feedback',projectId:reverseBeforeProducer.projectId,taskId:reverseBeforeProducer.taskId,
    feedback:{kind:'content',text:'只核片尾说明',preview:reverseAnchor.preview,unit_ids:[],item_ids:[]}});
   assert.equal(orphanFeedback.status,409,'direct feedback cannot rewrite a detached output even when its preview is valid');
   const orphanPanelFeedback=await fetch(`${origin}/api/clipmentor/production-task?view=panel&projectId=${reverseBeforeProducer.projectId}`,{
    method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},
    body:JSON.stringify({action:'revise_preview',renderId:reverseAnchor.preview.renderId,text:'只核片尾说明',feedbackTarget:{scope:'whole',confirmed:true}}),
   });
   assert.equal(orphanPanelFeedback.status,409,'the standalone child panel cannot write feedback either');
   assert.deepEqual(await productionTaskStore.load(reverseBeforeProducer.projectId,reverseBeforeProducer.taskId),reverseBeforeProducer);
  }finally{
   parent.sequence=invalid.sequence;parent.updatedAt=invalid.updatedAt;await productionTaskStore.save(parent);
  }
 }
 // Hold at the actual child checkpoint publication, after HTTP admission.
 for(const drift of ['manifest','deleted_project','sibling'] as const){
  const parentBefore=await productionTaskStore.load(confirmationParent.projectId,confirmationParent.taskId);
  const childBefore=await productionTaskStore.load(reverseBeforeProducer.projectId,reverseBeforeProducer.taskId);
  const siblingBefore=await productionTaskStore.load(batch[1].projectId,batch[1].taskId);
  const rawSave=productionTaskStore.save;
  const projectsBefore=await (await import('./project-store')).getStoredEntry('projects');
  let crossed=false;
  productionTaskStore.save=async(next,guards)=>{
   if(next.taskId===childBefore.taskId&&next.feedbackUsed&&!crossed){
    crossed=true;
    if(drift==='manifest'){
     const changed=structuredClone(parentBefore);delete changed.productionChildren;
     await rawSave(changed);
    }else if(drift==='sibling'){
     const changed=structuredClone(siblingBefore);delete changed.sharedProduction;await rawSave(changed);
    }else{
     const rows=Array.isArray(projectsBefore.value)?projectsBefore.value:[];
     await (await import('./project-store')).withSerializedProjectStore(store=>store.writeEntry('projects',[...rows.filter(row=>row.id!==childBefore.projectId),{id:childBefore.projectId,deletedAt:Date.now()}]));
    }
   }
   await rawSave(next,guards);
  };
  try{
   const response=await post({action:'feedback',projectId:childBefore.projectId,taskId:childBefore.taskId,
    feedback:{kind:'content',text:'只核片尾说明',preview:reverseAnchor.preview,unit_ids:[],item_ids:[]}});
   assert(crossed,'the actual HTTP control must reach its child persistence boundary');
   assert.equal(response.status,409,`a ${drift} change during control cannot authorize a detached child write`);
   assert.deepEqual(await productionTaskStore.load(childBefore.projectId,childBefore.taskId),childBefore,
    'rejected late controls preserve the original receipt, counters and feedback');
  }finally{
   productionTaskStore.save=rawSave;
   if(drift==='deleted_project')await (await import('./project-store')).withSerializedProjectStore(store=>store.writeEntry('projects',projectsBefore.value));
   if(drift==='sibling'){
    const now=await productionTaskStore.load(siblingBefore.projectId,siblingBefore.taskId);
    siblingBefore.sequence=now.sequence;siblingBefore.updatedAt=now.updatedAt;await rawSave(siblingBefore);
   }
   const now=await productionTaskStore.load(parentBefore.projectId,parentBefore.taskId);
   parentBefore.sequence=now.sequence;parentBefore.updatedAt=now.updatedAt;await rawSave(parentBefore);
  }
 }
 {
  const {saveProductionControl,cancelProductionTask}=await import('../clipmentor/production-task');
  const parent=await productionTaskStore.load(confirmationParent.projectId,confirmationParent.taskId);
  const before=await productionTaskStore.load(batch[0].projectId,batch[0].taskId);
  const next=structuredClone(before),rawSave=productionTaskStore.save;next.feedback='local positive control';
  let progressed=false;
  productionTaskStore.save=async(t,guards)=>{
   if(t.taskId===before.taskId&&!progressed){progressed=true;await rawSave(structuredClone(parent));}
   await rawSave(t,guards);
  };
  try{await saveProductionControl(before,next,productionTaskStore);assert(progressed);}
  finally{productionTaskStore.save=rawSave;}
  const latest=await productionTaskStore.load(before.projectId,before.taskId);
  assert.equal(latest.feedback,'local positive control','same-manifest parent progress permits bounded local retry');
  before.sequence=latest.sequence;before.updatedAt=latest.updatedAt;await rawSave(before);
  const detached=structuredClone(parent);delete detached.productionChildren;
  const currentParent=await productionTaskStore.load(parent.projectId,parent.taskId);
  detached.sequence=currentParent.sequence;detached.updatedAt=currentParent.updatedAt;await rawSave(detached);
  try{
   const cancelled=await cancelProductionTask(structuredClone(before));assert.equal(cancelled.status,'cancelled','a detached output can still be safely cancelled');
  }finally{
   const now=await productionTaskStore.load(before.projectId,before.taskId);before.sequence=now.sequence;before.updatedAt=now.updatedAt;await rawSave(before);
   parent.sequence=detached.sequence;parent.updatedAt=detached.updatedAt;await rawSave(parent);
  }
 }
 let feedbackSaveEntered!:()=>void,releaseFeedbackSave!:()=>void,feedbackHeld=false;
 const feedbackSaveWait=new Promise<void>(resolve=>{feedbackSaveEntered=resolve;}),feedbackSaveRelease=new Promise<void>(resolve=>{releaseFeedbackSave=resolve;});
 const feedbackOriginalSave=productionTaskStore.save;
 const reverseFeedback=productionFeedback(structuredClone(reverseBeforeProducer),{kind:'content',text:'只核片尾说明',preview:reverseAnchor.preview,unit_ids:[],item_ids:[]},
  {...productionTaskStore,async save(t,conditions){if(!feedbackHeld){feedbackHeld=true;feedbackSaveEntered();await feedbackSaveRelease;}await feedbackOriginalSave(t,conditions);}},reverseProducerDoc);
 try{
  await feedbackSaveWait;await prepareSharedProduction(batch[1]);releaseFeedbackSave();
  await assert.rejects(reverseFeedback,/已共用正文/);
 }finally{releaseFeedbackSave();await reverseFeedback.catch(()=>undefined);}
 const reverseSaved=await productionTaskStore.load(batch[0].projectId,batch[0].taskId);
 assert.equal(reverseSaved.sharedProduction?.prepared,true,'a late feedback control must keep the newly published shared-body protection');
 assert.equal(reverseSaved.feedbackUsed,false);
 assert.equal(reverseSaved.status,'awaiting_review');
 const sharedPanelFeedback=await fetch(`${origin}/api/clipmentor/production-task?view=panel&projectId=${reverseSaved.projectId}`,{
  method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},
  body:JSON.stringify({action:'revise_preview',renderId:reverseAnchor.preview.renderId,text:'重写正文',
   feedbackTarget:{scope:'whole',confirmed:true}}),
 });
 assert.equal(sharedPanelFeedback.status,409);
 assert.match(JSON.stringify(await sharedPanelFeedback.json()),/已共用正文/);
 assert.deepEqual(await productionTaskStore.load(reverseSaved.projectId,reverseSaved.taskId),reverseSaved);
 for(const before of [reverseBeforeProducer,reverseBeforeFollower]){const now=await productionTaskStore.load(before.projectId,before.taskId);before.sequence=now.sequence;before.updatedAt=now.updatedAt;await productionTaskStore.save(before);}
 await setStoredEntry('project:'+batch[1].projectId,reverseBeforeDoc);Object.assign(batch[1],structuredClone(reverseBeforeFollower));
 // Feedback has always ignored editor-only selection. Preserve that semantic
 // binding even if selection moves after capture or during the guarded save.
 for(const contentChange of [false,true]){
  const selectionTask=await productionTaskStore.load(batch[0].projectId,batch[0].taskId),selectionDoc=(await loadOfflineStoredProject(batch[0].projectId))!.doc;
  const selectionAnchor=await productionFeedbackAnchor(selectionTask,selectionDoc),changedSelection=structuredClone(selectionDoc);
  changedSelection.timelines[0].selectedId=changedSelection.timelines[0].items[0].id;changedSelection.timelines[0].selectedIds=[changedSelection.timelines[0].items[0].id];
  if(contentChange)(changedSelection.timelines[0].items[0] as any).volume=0.2;
  else assert.deepEqual((await productionFeedbackAnchor(selectionTask,changedSelection)).preview,selectionAnchor.preview);
  let changedOnce=false;
  const feedbackPromise=productionFeedback(structuredClone(selectionTask),{kind:'content',text:'保留原片头',preview:selectionAnchor.preview,unit_ids:[],item_ids:[]},
   {...productionTaskStore,async save(t,conditions){if(!changedOnce){changedOnce=true;await setStoredEntry('project:'+selectionTask.projectId,changedSelection);}await productionTaskStore.save(t,conditions);}},selectionDoc);
  if(contentChange){await assert.rejects(feedbackPromise,/precondition_changed/);assert.equal((await productionTaskStore.load(selectionTask.projectId,selectionTask.taskId)).feedbackUsed,false);}
  else{await feedbackPromise;assert.equal((await productionTaskStore.load(selectionTask.projectId,selectionTask.taskId)).feedbackUsed,true);}
  const latestSelectionTask=await productionTaskStore.load(selectionTask.projectId,selectionTask.taskId);
  selectionTask.sequence=latestSelectionTask.sequence;selectionTask.updatedAt=latestSelectionTask.updatedAt;
  await setStoredEntry('project:'+selectionTask.projectId,selectionDoc);await productionTaskStore.save(selectionTask);
 }
 // A human acceptance may arrive while shared preparation publishes its
 // reciprocal marker. Only that marker may be merged, never an older status.
 const sharedBeforeTask=structuredClone(batch[1]),sharedBeforeDoc=structuredClone(secondDoc);
 const sharedNormalSave=productionTaskStore.save;
 let producerMarkerEntered!:()=>void,releaseProducerMarker!:()=>void,heldOnce=false;
 const producerMarkerWait=new Promise<void>(resolve=>{producerMarkerEntered=resolve;}),producerMarkerRelease=new Promise<void>(resolve=>{releaseProducerMarker=resolve;});
 productionTaskStore.save=async(t,conditions)=>{
  if(t.taskId===batch[0].taskId&&t.sharedProduction?.prepared&&!heldOnce){heldOnce=true;producerMarkerEntered();await producerMarkerRelease;}
  await sharedNormalSave(t,conditions);
 };
 const mergingPreparation=prepareSharedProduction(batch[1]);
 try{
  await producerMarkerWait;
  const acceptedDuringPreparation=await productionTaskStore.load(batch[0].projectId,batch[0].taskId);
  acceptedDuringPreparation.status='completed';acceptedDuringPreparation.visualAcceptance={criteriaDigest:'human-checked',renderId:'synthetic-first-export',confirmedIds:['original'],scope:'whole_preview'};
  await sharedNormalSave(acceptedDuringPreparation);releaseProducerMarker();await mergingPreparation;
 }finally{releaseProducerMarker();await mergingPreparation.catch(()=>undefined);productionTaskStore.save=sharedNormalSave;}
 const acceptedShared=await productionTaskStore.load(batch[0].projectId,batch[0].taskId);
 assert.equal(acceptedShared.status,'completed','shared preparation cannot undo a concurrently saved human acceptance');
 assert.equal(acceptedShared.visualAcceptance?.criteriaDigest,'human-checked');
 acceptedShared.status='awaiting_review';delete acceptedShared.visualAcceptance;await productionTaskStore.save(acceptedShared);
 // Crash after committing the shared project but before its final task checkpoint.
 const resetShared=await productionTaskStore.load(batch[1].projectId,batch[1].taskId);
 sharedBeforeTask.sequence=resetShared.sequence;sharedBeforeTask.updatedAt=resetShared.updatedAt;
 await setStoredEntry('project:'+batch[1].projectId,sharedBeforeDoc);await productionTaskStore.save(sharedBeforeTask);Object.assign(batch[1],structuredClone(sharedBeforeTask));
 let crashOnce=true;
 productionTaskStore.save=async(t,conditions)=>{if(t.taskId===batch[1].taskId&&t.sharedProduction?.prepared&&crashOnce){crashOnce=false;throw Error('fixture crash after shared project commit');}await sharedNormalSave(t,conditions);};
 try{await assert.rejects(prepareSharedProduction(batch[1]),/fixture crash/);}finally{productionTaskStore.save=sharedNormalSave;}
 const sharedCommitted=(await loadOfflineStoredProject(batch[1].projectId))!.doc;
 const coldShared=await productionTaskStore.load(batch[1].projectId,batch[1].taskId),spentBeforeShared=structuredClone(coldShared.attempts);
 const editedShared=structuredClone(sharedCommitted);(editedShared.timelines[0].items[0] as any).volume=0.25;
 await setStoredEntry('project:'+batch[1].projectId,editedShared);
 await assert.rejects(prepareSharedProduction(coldShared),/shared_output_changed_during_preparation/,'recovery cannot overwrite an edit made after the partial commit');
 assert.deepEqual((await loadOfflineStoredProject(batch[1].projectId))!.doc,editedShared);
 await setStoredEntry('project:'+batch[1].projectId,sharedCommitted);
 let lostSharedAck=false;
 productionTaskStore.save=async(t,conditions)=>{
  await sharedNormalSave(t,conditions);
  if(t.taskId===batch[1].taskId&&t.sharedProduction?.prepared&&!lostSharedAck){
   lostSharedAck=true;
   throw Error('fixture: lost shared preparation acknowledgement');
  }
 };
 try{
  assert.equal(await prepareSharedProduction(coldShared),true,'a matching committed preparation recovers without a model call or a guessed timeline');
  assert(lostSharedAck);
 }finally{productionTaskStore.save=sharedNormalSave;}
 assert.deepEqual(coldShared.attempts,spentBeforeShared);Object.assign(batch[1],coldShared);

 assert.equal(batch[1].sharedProduction!.prepared,true);
 assert.equal((await productionTaskStore.load(batch[0].projectId,batch[0].taskId)).sharedProduction!.digest,batch[1].sharedProduction!.digest);
 assert.equal((await checkCopyProduction((await loadOfflineStoredProject(batch[1].projectId))!.doc,'clipmentor')).allowed,false,'copying saved common editing cannot create formal review permission');
 const coldPrepared=await productionTaskStore.load(batch[1].projectId,batch[1].taskId);
 assert.equal(await prepareSharedProduction(coldPrepared),true,'preparation is safe to resume after persisted readback');
 const readyFirst=await productionTaskStore.load(batch[0].projectId,batch[0].taskId);
 readyFirst.status='queued';readyFirst.stage='self_check';delete readyFirst.completed.self_check;await productionTaskStore.save(readyFirst);
 // An automatic sibling wakeup uses the same batch binding as a user click.
 // A corrupt label cannot dispatch the other ending or erase the saved producer.
 const invalidWakeParent=await productionTaskStore.load(confirmationParent.projectId,confirmationParent.taskId);
 invalidWakeParent.productionChildren![0].audience='new_contact';await productionTaskStore.save(invalidWakeParent);
 await assert.rejects(queueBlueprintContinuations(confirmationParent),/production_outputs_binding_invalid/,
  'an older valid-looking parent snapshot cannot release its children');
 const wrongAudience=await fetch(`${origin}/api/clipmentor/production-task?view=panel&projectId=${confirmationParent.projectId}&audience=new_contact`,{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}});
 assert.equal(wrongAudience.status,409,'the wrong audience cannot open another version');
 assert.equal((await post({action:'resume',projectId:readyFirst.projectId,taskId:readyFirst.taskId})).status,409,'direct recovery cannot bypass a corrupt parent manifest');
 assert.deepEqual(await productionTaskStore.load(readyFirst.projectId,readyFirst.taskId),readyFirst);
 assert.equal((await productionTaskStore.load(batch[1].projectId,batch[1].taskId)).status,'queued');
 assert.equal(batchSteps.length,0);
 const restoredWakeParent=await productionTaskStore.load(confirmationParent.projectId,confirmationParent.taskId);
 restoredWakeParent.productionChildren=structuredClone(confirmationParent.productionChildren);await productionTaskStore.save(restoredWakeParent);
 assert.equal((await post({action:'resume',projectId:readyFirst.projectId,taskId:readyFirst.taskId})).status,202);
 for(let i=0;i<200;i++){
  const second=await productionTaskStore.load(batch[1].projectId,batch[1].taskId);
  if(second.status==='awaiting_review')break;
  await new Promise(resolve=>setTimeout(resolve,5));
 }
 assert.equal((await productionTaskStore.load(batch[1].projectId,batch[1].taskId)).status,'awaiting_review','the second output must start without another browser click');
 assert.deepEqual(batchSteps,['existing_partner:self_check','new_contact:copy_review','new_contact:audio','new_contact:edit','new_contact:export','new_contact:self_check']);

 // A shared-body preparation uses the same approved opening reflow as copy review.
 {
  const {confirmedTeachingDigest}=await import('../clipmentor/teaching-baseline-source');
  const {digestValue}=await import('../agent-runs/store-values');
  const parentDoc=structuredClone(full);
  const rawOpening=(doc:typeof parentDoc)=>doc.clipMentorAnalysis!.blueprint.flatMap(unit=>{
   const internal=unit.internal_review as unknown as Record<string,unknown>;
   const plan=internal[String(internal.current_picture_plan)] as {delivery_sections?:ReturnType<typeof deliverySectionsFromDoc>};
   return plan.delivery_sections??[];
  }).find(section=>section.kind==='performance_opening')!;
  const original=parentDoc.assets.find(asset=>asset.id===parentDoc.clipMentorAnalysis!.source.asset_id)!;
  delete rawOpening(parentDoc).picture.crop;
  rawOpening(parentDoc).picture.layout={kind:'original_underlay',source:{asset_id:original.id,src:original.src!,sha256:original.sourceContentHash!},
   range:[1,2],shade:0.5,show_sales:false,headline:[],transition:['Contoh']};
  await setStoredEntry('project:'+confirmationParent.projectId,parentDoc);
  const parentSnapshot=(await loadOfflineStoredProject(confirmationParent.projectId))!;
  const partner=selectProductionAudience(parentSnapshot.doc,'existing_partner');
  const contact=selectProductionAudience(parentSnapshot.doc,'new_contact');
  const producer=await productionTaskStore.load(batch[0].projectId,batch[0].taskId);
  const follower=await productionTaskStore.load(batch[1].projectId,batch[1].taskId);
  const basis=await copyReviewSubject(contact);
  const groups=(await import('../clipmentor/production-review-requirements')).confirmedGroupsFromBlueprint(contact);
  assert(groups?.length);
  const before=digestValue(rawOpening(contact).picture);
  for(const doc of [partner,contact]){
   const layout=rawOpening(doc).picture.layout;
   assert(layout?.kind==='original_underlay');layout.range=[3,5];
  }
  const adjustment={before,after:digestValue(rawOpening(contact).picture)};
  partner.timelines=structuredClone(firstDoc.timelines);
  partner.assets.push(structuredClone(narration));
  await setStoredEntry('project:'+producer.projectId,partner);
  await setStoredEntry('project:'+follower.projectId,contact);
  const savedPartner=(await loadOfflineStoredProject(producer.projectId))!;
  const savedContact=(await loadOfflineStoredProject(follower.projectId))!;
  producer.projectRevision=savedPartner.revision;
  producer.blueprintApproval!.sourceRevision=parentSnapshot.revision;
  producer.status='awaiting_review';delete producer.sharedProduction;
  producer.completed.export={...batch[0].completed.export!,artifact:{...batch[0].completed.export!.artifact,
   revision:producer.projectRevision,feedback_project_digest:feedbackProjectDigest(savedPartner.doc)}};
  producer.completed.self_check={at:Date.now(),artifact:{fixtureOnly:true}};
  follower.projectRevision=savedContact.revision;
  follower.blueprintApproval={...follower.blueprintApproval!,sourceRevision:parentSnapshot.revision,digest:basis.digest,
   confirmedTeachingDigest:confirmedTeachingDigest(contact),teachingBrief:{instruction:'fixture',confirmedGroups:groups}};
  follower.stage='copy_review';follower.status='queued';follower.sharedProduction={projectId:producer.projectId,taskId:producer.taskId};
  follower.completed={blueprint:{at:Date.now(),artifact:{revision:follower.projectRevision}}};
  await productionTaskStore.save(producer);
  for(const openingPictureAdjustment of [undefined,{...adjustment,before:'f'.repeat(64)}]){
   follower.blueprintApproval.openingPictureAdjustment=openingPictureAdjustment;
   await productionTaskStore.save(follower);
   await assert.rejects(prepareSharedProduction(follower),/shared_confirmed_blueprint_changed/);
   assert.deepEqual((await loadOfflineStoredProject(follower.projectId))!.doc,savedContact.doc);
  }
  follower.blueprintApproval.openingPictureAdjustment=adjustment;
  await productionTaskStore.save(follower);
  assert.equal(await prepareSharedProduction(follower),true);
  const reopened=(await loadOfflineStoredProject(follower.projectId))!.doc;
  assert.deepEqual(deliverySectionsFromDoc(reopened),deliverySectionsFromDoc(contact));
  assert.deepEqual(reopened.timelines[0].items,partner.timelines[0].items.slice(0,1));
  assert.equal((await checkCopyProduction(reopened,'clipmentor')).allowed,false);
 }
 // Return to the existing isolated HTTP cases without leaving queued fixture outputs.
 for(const child of batch){child.status='cancelled';await productionTaskStore.save(child);}
 delete panelTask.productionChildren;await productionTaskStore.save(panelTask);

 await setStoredEntry(`project:${panelTask.projectId}`,projectDoc());
 panelTask.projectRevision=(await loadOfflineStoredProject(panelTask.projectId))!.revision;
 await productionTaskStore.save(panelTask);
 const boardAction=async(revision:string,boardIdentity?:string)=>fetch(`${origin}/api/clipmentor/production-task?view=panel&projectId=${panelTask.projectId}`,{
  method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},body:JSON.stringify({action:'approve_blueprint',revision,boardIdentity:boardIdentity??(await panelGet()).task.boardIdentity}),
 });
 const unregistered=await boardAction(panelTask.projectRevision);
 assert.equal(unregistered.status,409);assert.equal((await unregistered.json()).reason,'review_board_changed','a request without a viewed board identity cannot be replayed');
 const stale=await boardAction('stale-board');assert.equal(stale.status,409);assert.notEqual((await stale.json()).reason,'review_board_reload');
 assert.equal((await productionTaskStore.load(panelTask.projectId,panelTask.taskId)).sequence,panelTask.sequence,'both rejections must precede any write');
 const {default:savedBlueprints}=await import('../../src/clipmentor/fixtures/production-saved-projects-20261028.json');
 await setStoredEntry(`project:${panelTask.projectId}`,structuredClone(savedBlueprints.cases[0].doc));
 const currentDraft=(await loadOfflineStoredProject(panelTask.projectId))!;
 const pendingView=(await panelGet()).task;
 assert.equal(pendingView.status,'awaiting_blueprint');
 assert.equal(pendingView.blueprintRevision,currentDraft.revision,'reviewable saved changes must not be hidden by the older task revision');
 assert.equal(pendingView.canApproveBlueprint,false);
 const {bindBlueprintFeedbackSummary}=await import('../clipmentor/production-feedback');
 const beforeFeedback=structuredClone(panelTask.attempts);
 panelTask.blueprintFeedback='嗯，第一个片头和双结尾需要核对，另外人审板不要整段内部技术信息。'.repeat(5);
 assert(bindBlueprintFeedbackSummary(panelTask,panelTask.blueprintFeedback,['片头与双结尾：核对现行安排。','人审板：精简内部技术信息。']));
 await productionTaskStore.save(panelTask);
 const concise=(await panelGet()).task;
 assert.equal(concise.hasBlueprintFeedback,true);
 assert(!('blueprintFeedback' in concise));
 assert(!('blueprintFeedbackSummary' in concise),'the business panel keeps the author summary private');
 const savedFeedback=await productionTaskStore.load(panelTask.projectId,panelTask.taskId);
 assert.deepEqual(savedFeedback.blueprintFeedbackSummary?.points,['片头与双结尾：核对现行安排。','人审板：精简内部技术信息。']);
 assert.deepEqual(savedFeedback.attempts,beforeFeedback);
 assert.equal(savedFeedback.blueprintFeedback,panelTask.blueprintFeedback);
 delete panelTask.blueprintFeedback;delete panelTask.blueprintFeedbackSummary;await productionTaskStore.save(panelTask);

 assert.equal((await boardAction(currentDraft.revision)).status,409,'a visible current draft cannot reuse the old approval');
 assert.equal((await productionTaskStore.load(panelTask.projectId,panelTask.taskId)).sequence,panelTask.sequence);
 const {registerHandoff,handoffKey}=await import('../clipmentor/handoff');
 const {digestValue}=await import('../agent-runs/store-values');
 const {withSerializedProjectStore}=await import('./project-store');
 const brief={version:1,briefId:'raw-requirement-http',revision:1,mode:'autonomous',phase:'planning',planner:'builtin_agent',executor:'builtin_agent',
  projectId:panelTask.projectId,timelineId:currentDraft.doc.activeTimelineId,objective:'No model fixture',doneCriteria:['Use original CTA'],blueprint:null,
  budget:{maxModelTurns:0,maxToolCalls:0,maxElapsedMs:10000,paidToolCalls:{}}};
 const bound=await registerHandoff({projectId:panelTask.projectId,expectedProjectRevision:currentDraft.revision,previousDigest:null,brief});
 const oldRevision=panelTask.projectRevision;
 panelTask.projectRevision=currentDraft.revision;
 await productionTaskStore.save(panelTask);
 const unreviewed=(await panelGet()).task;
 assert.equal(unreviewed.blueprintRevision,currentDraft.revision,'a current draft can be shown before independent review');
 assert.equal(unreviewed.canApproveBlueprint,false,'awaiting the human is not an independent approval receipt');
 panelTask.completed.copy_review={at:Date.now(),artifact:{revision:currentDraft.revision,authorSelfCheck:'passed',gate:{allowed:true},requirementsDigest:digestValue(brief.doneCriteria)}};
 await productionTaskStore.save(panelTask);
 const previouslyViewed=(await panelGet()).task;
 assert.match(previouslyViewed.boardIdentity,/^[a-f0-9]{64}$/,'the HTTP board has an opaque binding');
 assert.equal(previouslyViewed.canApproveBlueprint,true,'matching original requirements retain the ordinary confirmation path');
 await setKeys({ROOTIFY_GATEWAY_API_KEY:''});
 const unavailableReview=(await panelGet()).task;
 assert.equal(unavailableReview.boardIdentity,previouslyViewed.boardIdentity,'the current board stays readable without the review credential');
 assert.equal(unavailableReview.canApproveBlueprint,false);
 assert.equal(unavailableReview.canConfirmBlueprint,false);
 assert.equal((await boardAction(currentDraft.revision,previouslyViewed.boardIdentity)).status,409,'a stale browser cannot launch after the credential is removed');
 assert.equal((await productionTaskStore.load(panelTask.projectId,panelTask.taskId)).sequence,panelTask.sequence);
 await setKeys({ROOTIFY_GATEWAY_API_KEY:'local-fixture-only'});
 await registerHandoff({projectId:panelTask.projectId,expectedProjectRevision:currentDraft.revision,previousDigest:bound.digest,
  brief:{...brief,revision:2,doneCriteria:['Use original CTA and retain the comparison hook']}});
 const changedRequirements=(await panelGet()).task;
 assert.equal(changedRequirements.blueprintRevision,previouslyViewed.blueprintRevision);
 assert.notEqual(changedRequirements.boardIdentity,previouslyViewed.boardIdentity,'same project revision with changed review requirements is a different board');
 assert.equal(changedRequirements.canApproveBlueprint,false,'changing only a plain-text requirement invalidates prior confirmation readiness');
 const oldBoard=await boardAction(currentDraft.revision,previouslyViewed.boardIdentity);
 assert.equal(oldBoard.status,409);assert.equal((await oldBoard.json()).reason,'review_board_changed','old viewed identity cannot be rebound to a newer cache');
 const unseen=await boardAction(currentDraft.revision,changedRequirements.boardIdentity);
 assert.equal(unseen.status,409);assert.equal((await unseen.json()).reason,'review_board_reload','only the exact same subject can rebuild a missing cache');
 assert.equal((await productionTaskStore.load(panelTask.projectId,panelTask.taskId)).completed.copy_review?.artifact.requirementsDigest,digestValue(brief.doneCriteria),
  'stale approval is preserved as history, never rewritten to match new requirements');
 await withSerializedProjectStore(store=>store.removeEntry(handoffKey(panelTask.projectId)));
 panelTask.projectRevision=oldRevision;delete panelTask.completed.copy_review;await productionTaskStore.save(panelTask);
 await setStoredEntry(`project:${panelTask.projectId}`,projectDoc());
 console.log('panel HTTP: sanitized service/material/limit outcomes; raw checkpoint preserved; human review remains visible');

 await verifyProductionColdStart(panelTask,suppliedScope);
 // Normal page start must freeze the comparison in the task read by the
 // real copy service. Fake stage worker and keys stay inside this temp profile.
 {
  const projectId='panel-opening-admission';
  const panelDoc=structuredClone(deliveryDoc);
  delete panelDoc.clipMentorAnalysis;
  for(const timeline of panelDoc.timelines)timeline.items=[];
  const assets:typeof panelDoc.assets=[];
  for(const [index,kind] of ['video','image','image','image'].entries()){
   const id='opening-fixture-'+index,file=id+(kind==='video'?'.mp4':'.png');
   const bytes=kind==='video'?await readFile(join(media,'fixture-preview.mp4')):
    await sharp({create:{width:10,height:10,channels:3,background:['red','blue','green'][index-1]}}).png().toBuffer();
   await writeFile(join(media,file),bytes);
   assets.push({id,name:id,kind:kind as 'video'|'image',src:'/media/uploads/'+file,durationInFrames:15,
    sourceContentHash:createHash('sha256').update(bytes).digest('hex')});
  }
  panelDoc.assets=assets;await setStoredEntry('project:'+projectId,panelDoc);
  await setKeys({CLIPMENTOR_FUNASR_API_KEY:'fixture-only',CLIPMENTOR_FUNASR_ENDPOINT:'https://test-workspace.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',MINIMAX_API_KEY:'local-fixture-only',LLM_OPENAI_MODEL:'fixture',LLM_OPENAI_API_KEY:'local-fixture-only',ROOTIFY_GATEWAY_API_KEY:''});
  const intake=(action:unknown)=>fetch(origin+'/api/clipmentor/production-task?view=panel&projectId='+projectId,{method:'POST',
   headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},body:JSON.stringify(action)});
  const source={assetId:'earlier-source',sha256:assets[0].sourceContentHash};
  const evidence={assetId:'earlier-sales',sha256:assets[2].sourceContentHash};
  const criteria=[{kind:'source_performance',source,evidence,quote:'同款商品，这支怎么样？',results:{views:'10k',units:'42',revenue:'RM51'}}];
  const detached=[{...criteria[0],evidence:{...evidence,sha256:'f'.repeat(64)}}];
  const {registerPanelSourceCriteria,readPanelSourceCriteria}=await import('../clipmentor/production-panel-source-requirements');
  const {productionExecutionActive}=await import('../clipmentor/production-task');
  const {latestPanelProductionTask}=await import('../clipmentor/production-task-store');
  assert.equal((await intake({action:'start'})).status,409,'an unavailable preview reviewer must stop before task creation');
  assert.equal(await latestPanelProductionTask(projectId),undefined);
  await setKeys({ROOTIFY_GATEWAY_API_KEY:'local-fixture-only'});
  for (const configuration of [{CLIPMENTOR_FUNASR_API_KEY:''},
    {CLIPMENTOR_FUNASR_API_KEY:'fixture-only',CLIPMENTOR_FUNASR_ENDPOINT:'https://invalid.example'}]) {
    await setKeys(configuration);
    assert.equal((await intake({action:'start'})).status,409);
    assert.equal(await latestPanelProductionTask(projectId),undefined);
  }
  await setKeys({CLIPMENTOR_FUNASR_API_KEY:'fixture-only',CLIPMENTOR_FUNASR_ENDPOINT:'https://test-workspace.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation'});
  await assert.rejects(registerPanelSourceCriteria(projectId,detached,assets[0],assets[2]),/source_criteria_sales_changed/);
  assert.equal((await intake({action:'start',doneCriteria:criteria})).status,409);
  await registerPanelSourceCriteria(projectId,criteria,assets[0],assets[2]);
  assert.equal(await readPanelSourceCriteria('unrelated-intake',assets[0],assets[2]),undefined);
  assert.equal((await intake({action:'bind_source_requirements',doneCriteria:criteria})).status,409);
  const ctaPath=join(media,'opening-fixture-3.png');
  const originalCta=await readFile(ctaPath);
  await writeFile(ctaPath,await readFile(join(media,'opening-fixture-2.png')));
  const stale=await intake({action:'start'});
  assert.equal(stale.status,409,'changed bytes at the registered CTA path must stop before dispatch');
  assert.equal((await stale.json()).reason,'materials');
  assert.equal(await latestPanelProductionTask(projectId),undefined);
  await writeFile(ctaPath,originalCta);
  {
   const projectId='panel-operator-pause';
   await setStoredEntry('project:'+projectId,panelDoc);
   const panelUrl=origin+'/api/clipmentor/production-task?view=panel&projectId='+projectId;
   const sendPanel=(body:unknown)=>fetch(panelUrl,{method:'POST',
    headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},body:JSON.stringify(body)});
   const readPanel=async()=>(await (await fetch(panelUrl,{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'}})).json()).task;
   await registerPanelSourceCriteria(projectId,criteria,assets[0],assets[2]);
   const created=await sendPanel({action:'start'});
   assert.equal(created.status,200,created.ok?'':await created.text());
   const taskId=(await latestPanelProductionTask(projectId))!.taskId;
   await pausedEffectStarted.promise;
   assert.equal((await readPanel()).canPauseBlueprint,true);
   try{
    const stop={action:'pause_blueprint',taskId};
    assert.equal((await sendPanel(stop)).status,200);
    assert.equal((await sendPanel(stop)).status,200,'repeating stop uses the saved request');
    const stopping=await readPanel();
    assert.equal(stopping.blueprintPause,'stopping');
    assert.equal(stopping.canResumeBlueprint,false);
   }finally{finishPausedEffect.resolve();}
   const wait=async(predicate:()=>Promise<boolean>)=>{
    for(let i=0;i<200;i++){if(await predicate())return;await new Promise(resolve=>setTimeout(resolve,10));}
    assert.fail('operator pause fixture did not settle');
   };
   await wait(async()=>!(await readPanel()).active);
   const paused=await productionTaskStore.load(projectId,taskId);
   assert.equal(paused.error,'Error: production_operator_paused');
   assert.equal(paused.attempts.model,1);
   assert.equal(Object.values(paused.effects)[0].result,'saved receipt');
   assert.deepEqual(pauseCalls,['first']);
   assert.equal(paused.blueprintRequests,undefined);
   resetAgentRuntimeStoreMemory();activateOfflineAgentRuntimeBackend();
   const reopened=await readPanel();
   assert.equal(reopened.blueprintPause,'saved');
   assert.equal(reopened.canResumeBlueprint,true);
   assert.equal((await post({action:'resume',projectId,taskId})).status,409,'legacy resume cannot bypass the operator pause');
   assert.equal((await sendPanel({action:'resume_blueprint',taskId,sequence:reopened.sequence-1})).status,409);
   assert.equal((await sendPanel({action:'resume_blueprint',taskId,sequence:reopened.sequence})).status,200);
   await wait(async()=>pauseCalls.length===2&&!(await readPanel()).active);
   const resumed=await productionTaskStore.load(projectId,taskId);
   assert.deepEqual(pauseCalls,['first','second'],'resume reuses the saved first call');
   assert.equal(resumed.blueprintRequests,undefined);
   assert.equal(resumed.completed.analysis?.artifact.resumed,true);
   console.log('panel HTTP: stop settles one in-flight receipt, prevents another, and resumes exactly from cold storage');
  }
  const response=await intake({action:'start',blueprintGeneration:{spokenReview:'three-layers-v4'}});
  assert(response.ok,await response.text());
  const started=await latestPanelProductionTask(projectId);
  assert.equal(started?.input.openingComparison?.kind,'opening_comparison');
  assert.equal(started.input.blueprintGeneration,undefined,'ordinary starts no longer register the retired author and review pipeline');
  assert.equal(started.input.panelDelivery?.bookends,'layered-v1');
  assert.deepEqual(started.input.doneCriteria,[{...criteria[0],source:{...source,assetId:assets[0].id},evidence:{...evidence,assetId:assets[2].id}}]);
  const {copyReviewDependencies}=await import('../clipmentor/copy-review');
  const bound=await copyReviewDependencies().requirements!(projectId);
  assert.deepEqual(bound.opening,started.input.openingComparison,'actual copy host reads the frozen ordinary panel input');
  assert.notEqual((await post({action:'create',input:{...input,projectId:'unsupported-comparison',openingComparison:bound.opening}})).status,202);
  for(let i=0;i<100&&productionExecutionActive(projectId,started.taskId);i++)await new Promise(resolve=>setTimeout(resolve,5));
  assert(!productionExecutionActive(projectId,started.taskId),'the prior panel must be quiescent before a newer generic checkpoint exists');
  await new Promise(resolve=>setTimeout(resolve,10));
  const unrelated=await post({action:'create',input:{...input,projectId,humanBlueprintReview:true}});
  assert.equal(unrelated.status,202);
  const auxiliary=(await unrelated.json()).taskId;
  const generic=await productionTaskStore.load(projectId,auxiliary);
  assert.equal(generic.input.panelDelivery?.blueprintQuality,undefined,'generic task creation does not add the panel defaults');
  assert.equal(generic.input.panelDelivery?.creatorQuality,undefined);
  assert.equal((await latestPanelProductionTask(projectId))?.taskId,started.taskId);
  assert.deepEqual((await copyReviewDependencies().requirements!(projectId)).opening,bound.opening,'a generic human-review job cannot shadow the panel requirement');
  for(let i=0;i<100&&productionExecutionActive(projectId,started.taskId);i++)await new Promise(resolve=>setTimeout(resolve,5));
  for(let i=0;i<100&&productionExecutionActive(projectId,auxiliary);i++)await new Promise(resolve=>setTimeout(resolve,5));
  assert(!productionExecutionActive(projectId,started.taskId)&&!productionExecutionActive(projectId,auxiliary));
  console.log('panel HTTP: ordinary starts freeze both quality switches at v1; a generic task keeps its own input');
 }
 await (await import('./clipmentor-v2-panel.verify-suite')).verifyV2PanelReview();
 console.log('production cold start: resumes queued/running tasks, reuses a reserved effect, keeps unknown outcomes, skips prior versions, review gates and deleted projects');
 console.log('production HTTP: origin guard, async no-page execution, duplicate launch refusal, canonical artifact cold recovery/read and final human acceptance passed; mocked stages, zero provider calls');
}finally{release();await flushServerRunPersistence();await new Promise<void>((r,e)=>server.close(err=>err?e(err):r()));resetServerRunStoreForTest();resetAgentRuntimeStoreMemory();resetSharedKvMemory();if(previousData===undefined)delete process.env.OPENCHATCUT_DATA_DIR;else process.env.OPENCHATCUT_DATA_DIR=previousData;await rm(directory,{recursive:true,force:true});}
