import {routeGroupPlaybackReview} from './teaching-review-router';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {revisionOf} from '../../src/agent/external-edit-session';
import type {ProjectDoc} from '../../src/editor/types';
import {teachingSourceEvidence} from '../../src/clipmentor/teaching-source-evidence';
import {migrateProjectDoc} from '../../src/persist/projectStore';
import {activateOfflineAgentRuntimeBackend} from '../external-agent/agent-runtime-persistence';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {projectDoc} from '../external-agent/offline-runtime.verify-fixtures';
import {setStoredEntry} from '../plugins/project-store';
import fixture from './fixtures/judydoll-teaching-baseline-r9.json';
import {openHeadlessEditor} from './headless-editor';
import {
 advanceProductionTask, createProductionTask, type ProductionInput, type ProductionTask, type StageResult,
} from './production-task';
import {panelBlueprintRequirementsDigest} from './production-review-requirements';
import {productionTaskStore} from './production-task-store';
import {blueprintTeachingSelection,type BaselineReview} from './production-teaching-baseline';
import {teachingBaselineSource} from './teaching-baseline-source';
import {assertTeachingRepairScope,mergeTeachingRepairBreakdown,type TeachingRepairScope} from './production-teaching-repair-scope';
import {productionStageWorker} from './production-worker';

function savedFixture(){
 const seed=projectDoc(1080,1920);
 seed.clipMentorAnalysis={...structuredClone(fixture),schema_version:1,analysis_id:'repair-cycle-fixture',revision:1,
  import_origin:'fixture',reviews:[],audit:[]} as unknown as NonNullable<ProjectDoc['clipMentorAnalysis']>;
 const analysis=seed.clipMentorAnalysis;
 seed.assets=[{id:analysis.source.asset_id,kind:'video',name:'Fixture source',src:'/media/uploads/repair-cycle-fixture.mp4',
  sourceContentHash:analysis.source.sourceContentHash,width:1080,height:1920,durationInFrames:2020}];
 const baseline=analysis.source_breakdown!;
 const visible=teachingSourceEvidence(analysis).filter(entry=>entry.kind==='visible_action');
 for(const point of baseline.points){
  const chosen=visible.find(entry=>baseline.segments.some(segment=>
   point.segment_ids.includes(segment.segment_id)&&segment.visible_evidence_ids.includes(entry.id)));
  assert(chosen);
  point.teaching_basis={selling_point:'能分辨粉色深浅',evidence_ids:[chosen.id],method:'先把两盘放在同一光线里',
   connection:'买家可以分辨深浅两种妆效是否适合自己。',must_capture:'需要看到两者的参照关系。',
   claim_limit:'限于原片可见差别。',exemplar:'buyer-first',difference:'实际使用对照。'};
 }
 for(const group of analysis.blueprint){
  const internal=(group as {internal_review:Record<string,unknown>}).internal_review;
  const copy=internal[String(internal.current_script_candidate)] as {lines:Array<{id:string}>};
  const plan=internal[String(internal.current_picture_plan)] as Record<string,unknown>;
  plan.viewer_stage_cues={original:{text:'Video asal',enter:'原片开始',exit:'原片结束'},
   revisit:copy.lines.map(line=>({line_ids:[line.id],text:'Ulang tayang',enter:'回看开始',exit:'回看结束'}))};
 }
 const doc=migrateProjectDoc(seed);
 assert(doc);
 return doc;
}

function fixtureJudgment(doc:ProjectDoc,task:ProductionTask,mainPointId:string,notice:string,changedUnitId?:string):BaselineReview{
 const source=teachingBaselineSource(doc,task,[]);
 const main=source.units.flatMap(unit=>unit.points).find(point=>point.point_id===mainPointId)!;
 const evidence=source.evidence.find(entry=>main.teaching_basis?.evidence_ids.includes(entry.id))!;
 const units=source.units.map(unit=>{
  const point_checks=unit.points.map(point=>{
   const item=source.evidence.find(entry=>point.teaching_basis?.evidence_ids.includes(entry.id))!;
   return {point_id:point.point_id,status:'ok' as const,learner_takeaway:'把深浅的差异拍在同一视角里。',
    connection:'买家可以看清两种画面的实际反差。',question_quote:point.teaching_question,source_evidence_id:item.id,
    source_quote:item.text,visual_check:'保留判断所需的画面。',omission_loss:'无法比较画面里的差别。'};
  });
  const item=source.evidence.find(entry=>unit.source_ranges.some(([a,b])=>entry.range[0]===entry.range[1]
   ?a<=entry.range[0]&&entry.range[0]<b:entry.range[0]<b&&a<entry.range[1]));
  assert(item);
  return {unit_id:unit.unit_id,status:'ok' as const,source_role:'按原片核对拍法。',
   takeaway:'用原片的参照来比较可见的差异。',reason:unit.unit_id===changedUnitId?notice:'照原片能看到实际区别。',
   evidence_ids:[item.id],point_checks};
 });
 const narration_checks=source.narrationTargets?.map(target=>{
  const line=target.lines[0];
  assert(line);
  return {unit_id:target.unit_id,point_id:target.point_id,status:'ok' as const,reason:'原句给了拍法和可核的判断依据。',
   line_id:line.line_id,quote:line.narration,decision:'在原片展示对照时留住参照物。',viewer_basis:'观众可以看清实际差异。'};
 });
 return {feedback_scope:'none',units,whole_film:{status:'ok',main_point_id:main.point_id,
  focus:'教达人让买家看清实际对比。',alternative:'仅交代商品外观与包装。',reason:notice,
  evidence_id:evidence.id,source_quote:evidence.text,affected_unit_ids:[]},...(narration_checks?{narration_checks}:{})};
}

function completion(verdict:BaselineReview){
 const chunk=(delta:Record<string,unknown>,finish_reason:string|null)=>'data: '+JSON.stringify({
  id:'chatcmpl-repair-cycle',object:'chat.completion.chunk',created:0,model:'archived-review',
  choices:[{index:0,delta,finish_reason}]})+'\n\n';
 return new Response(chunk({role:'assistant',content:JSON.stringify(verdict)},null)+chunk({},'stop')+'data: [DONE]\n\n',{
  headers:{'content-type':'text/event-stream'}});
}

export async function verifyProductionRepairCycle(){
 const root=await mkdtemp(join(tmpdir(),'clipmentor-repair-cycle-'));
 const oldDir=process.env.OPENCHATCUT_DATA_DIR,oldFetch=globalThis.fetch;
 process.env.OPENCHATCUT_DATA_DIR=root;
 activateOfflineAgentRuntimeBackend();
 const projectId='archived-repair-cycle';
 const requirements=panelBlueprintRequirementsDigest(null);
 const seed=savedFixture();
 const source=seed.clipMentorAnalysis!;
 const [first,second,target]=source.source_breakdown!.units;
 const mainPointId=first.coverage.find(item=>source.source_breakdown!.points.some(point=>
  point.point_id===item.point_id&&point.role==='primary'))!.point_id;
 const alternativePointId=second.coverage.find(item=>source.source_breakdown!.points.some(point=>
  point.point_id===item.point_id&&point.role==='primary'))!.point_id;
 const credential={provider:'openai',model:'archived-review',origin:'http://127.0.0.1:5199',apiMode:'chat'} as const;
 const input:ProductionInput={projectId,sourceAssetId:source.source.asset_id,product:source.product,brief:'Replay saved JUDYDOLL',
  author:credential,reviewer:credential,humanBlueprintReview:true,
  panelDelivery:{productAssetId:'product',salesAssetId:'sales',ctaAssetId:'cta',
   productAssetHash:'b'.repeat(64),ctaAssetHash:'c'.repeat(64),editorialPolicy:'exemplar-v1'},
  budget:{model:6,review:0,observation:0,render:0,tts:0,maxElapsedMs:120_000,maxRepairs:3}};
 let replay:BaselineReview|undefined;
 let submitted=0;
 globalThis.fetch=async(url,options)=>{
  assert.equal(String(url),'http://127.0.0.1:5199/llm/chat/completions','fixture forbids actual transport');
  const request=JSON.parse(String(options?.body));
  assert(!request.tools?.length,'recorded independent replies cannot write');
  assert(replay);
  const prompt=JSON.parse(request.messages.find((message:{role:string})=>message.role==='user').content);
  const ids=new Set<string>(prompt.units.map((unit:{unit_id:string})=>unit.unit_id));
  const verdict={...replay,units:replay.units.filter(unit=>ids.has(unit.unit_id)),
   narration_checks:replay.narration_checks?.filter(unit=>ids.has(unit.unit_id))};
  if(prompt.retainedMainPoint)delete verdict.whole_film;
  submitted++;
  return completion(verdict);
 };
 try{
  await setStoredEntry('project:'+projectId,seed);
  const task=await createProductionTask(input);
  const rejected='实际只看到了实物一面，建议整组改为画面承接。';
  const revision=revisionOf(seed);
  const selected={digest:'prior-selection',operationId:'prior-selection',
   review:fixtureJudgment(seed,{...task,stage:'blueprint'},mainPointId,'先让买家看见真实对比。')};
  task.input.blueprintGeneration={qualityRules:'v1',revisitPolicy:'picture-phases-v1'};
  task.stage='copy_review';
  task.projectRevision=revision;
  task.completed.blueprint={at:Date.now(),artifact:{revision}};
  let firstOperation:string|undefined;
  let enteredAnalysis=false;
  await advanceProductionTask(task,async(active,stage)=>{
   if(active.stage==='copy_review'){
    replay=fixtureJudgment(seed,active,mainPointId,'保留主讲，定点纠正第三组。',target.unit_id);
    const rejectedLine=replay.narration_checks?.find(item=>item.unit_id===target.unit_id);
    assert(rejectedLine);
    const point=source.source_breakdown!.points.find(item=>item.point_id===rejectedLine.point_id)!;
    Object.assign(rejectedLine,{status:'fix',reason:rejected,baseline_criterion:{field:'connection',quote:point.teaching_basis!.connection}});
    const returned=await productionStageWorker(active,stage);
    assert.equal(returned.repair,'blueprint','real copy review returns to manuscript on the recorded rejection');
    assert.match(String(returned.artifact.teaching_baseline_issue),/改为画面承接/);
    const bound=Object.entries(active.effects).find(([key,effect])=>
     key.startsWith('copy_review:initial:0:teaching-baseline:')&&effect.status==='completed')?.[1];
    assert(bound);
    firstOperation=bound.operationId;
    // The archive predates typed picture repair. Replay its structural classification
    // with the validated old judgment, without changing the saved review receipt.
    const oldReview=structuredClone((bound.result as {review:BaselineReview}).review);
    oldReview.creator_checks={film:[],groups:[{unit_id:target.unit_id,
     checks:[{question:'picture_support',status:'fix',answer:rejected,picture_repair:'group_playback'}],
     analogy:{status:'ok',answer:'保留实物原片。'}}]};
    const repair=routeGroupPlaybackReview(active,seed,revision,requirements,selected,
     {review:oldReview,operationId:firstOperation},[{unitId:target.unit_id,reason:rejected}]);
    assert.equal(repair?.repair,'analysis');
    return repair!;
   }
   if(active.stage==='analysis'){
    enteredAnalysis=true;
    const scope=active.repairContext?.activeRepair?.teaching_repair_scope as TeachingRepairScope;
    const changed={...target,coverage:target.coverage.map(item=>({...item,treatment:'visual_only' as const,reason:'实物外形由原片交代。'}))};
    const editor=await openHeadlessEditor({projectId,runId:active.taskId,origin:credential.origin,stageEditWrites:true,
     assertCanvas:doc=>assertTeachingRepairScope(scope,doc),effect:(kind,key,work,recover)=>stage.effect(kind,key,work,recover)});
    try{
     const result=await editor.execute('revise_clipmentor_analysis',{action:'set_source_breakdown',
      record:mergeTeachingRepairBreakdown(scope,editor.getDoc(),{units:[changed]}),expectedRevision:source.revision,
      reason:'保存已核实的原片承接计划。',actor:{operator:'fixture',executor:'production_host',
       instruction:'复验组内重排',identity:'local_declared_not_authenticated'}},'fixture-selection') as {ok?:boolean};
     assert.equal(result.ok,true,JSON.stringify(result));
     await editor.commit();
     return {artifact:{revision:editor.revision}};
    }finally{await editor.close();}
   }
   assert.equal(active.stage,'blueprint');
   const saved=(await loadOfflineStoredProject(projectId))!;
   replay=fixtureJudgment(saved.doc,active,mainPointId,'主讲可继续，画面承接调整可用。',target.unit_id);
   replay.whole_film_alternative=fixtureJudgment(saved.doc,active,alternativePointId,'原片证据也支持第二组承担主讲。').whole_film;
   return productionStageWorker(active,{...stage,async checkpointBlueprintRepair(publication,scope){
    await stage.checkpointBlueprintRepair!(publication,scope);
    throw Error('fixture interruption before project write');
   }});
  });
  assert(enteredAnalysis,task.error);
  const parked=await productionTaskStore.load(projectId,task.taskId);
  assert.match(parked.error??'',/fixture interruption before project write/);
  assert(parked.blueprintRepairPublication);
  const savedBefore=(await loadOfflineStoredProject(projectId))!;
  assert.equal(savedBefore.revision,parked.blueprintRepairPublication.baseRevision);
  assert.notEqual(savedBefore.revision,parked.blueprintRepairPublication.revision);
  const repairedRevision=parked.blueprintRepairPublication.revision;
  replay=undefined;
  let final:StageResult|undefined;
  parked.status='queued';delete parked.error;
  await advanceProductionTask(parked,async(active,stage)=>{
   if(active.stage==='blueprint')return productionStageWorker(active,stage);
   assert.equal(active.stage,'copy_review');
   assert.equal(active.projectRevision,repairedRevision);
   const saved=(await loadOfflineStoredProject(projectId))!;
   assert.equal(saved.revision,repairedRevision);
   const doc=saved.doc;
   assert.deepEqual(doc.clipMentorAnalysis!.blueprint.slice(0,-1),source.blueprint.slice(0,-1));
   const selection=blueprintTeachingSelection(active,teachingBaselineSource(doc,{...active,stage:'blueprint'},[]),repairedRevision);
   assert.equal(selection?.review.whole_film?.main_point_id,mainPointId);
   assert.equal(selection.review.whole_film_alternative?.main_point_id,alternativePointId);
   const notice='新原判｜第三组播放实物外形，当前主讲仍由第一组承担。';
   replay=fixtureJudgment(doc,active,mainPointId,notice,target.unit_id);
   final=await productionStageWorker(active,stage);
   return final;
  });
  const resumed=await productionTaskStore.load(projectId,task.taskId);
  assert.equal(resumed.projectRevision,repairedRevision);
  assert.equal(resumed.blueprintRepairPublication,undefined);
  assert.equal(submitted,3,'the rejected copy, scoped preselection and fresh copy verdict each traverse the local model stub');
  const fresh=Object.entries(resumed.effects).find(([key,effect])=>
   key.startsWith('copy_review:initial:1:teaching-baseline:')&&effect.status==='completed');
  assert(fresh,resumed.error);
  const receipt=fresh[1].result as {runId:string;review:BaselineReview};
  assert(firstOperation);
  assert.notEqual(receipt.runId,firstOperation);
  assert.equal(receipt.review.units.find(unit=>unit.unit_id===target.unit_id)?.reason,'新原判｜第三组播放实物外形，当前主讲仍由第一组承担。');
  assert.equal(receipt.review.whole_film?.main_point_id,mainPointId);
  assert(final,'must reach the real worker after reopening, not merely enter copy_review');
  console.log('PASS saved rejection to scoped replan, real checkpoint, cold publication and a distinct validated copy verdict; zero providers');
 }finally{
  globalThis.fetch=oldFetch;
  if(oldDir===undefined)delete process.env.OPENCHATCUT_DATA_DIR;else process.env.OPENCHATCUT_DATA_DIR=oldDir;
  await rm(root,{recursive:true,force:true});
 }
}
