import './native-execution.verify';
import './production-format.verify';
import './production-source-evidence.verify';
import './production-first-copy-window.verify-suite';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {spokenWritingDirection,productionPreviewFacts,productionAuthorTaskData,productionStageToolAllowed,loadProductionAuthorGuidance,executionMappingDiagnostic,productionGatewayDecisionArtifact,teachingRepairWork,wholeFindingLocatedInCopy,teachingSelectionWork,usesFirstCopyAuthor} from './production-worker';
import {isValidAgentArtifactRecord} from '../../src/persist/agentRuntimeCodec';
import {sha256Text} from '../../src/persist/agentRuntimeStore';
import {projectDoc} from '../external-agent/offline-runtime.verify-fixtures';
import {makeDraft} from '../../src/editor/store';
import {checkTransitionManifest} from '../../src/clipmentor/transition-check';
import type {TeachingPacket} from '../../src/clipmentor/production-gate';
import {blockingAuthorBlueprintChecks,productionAuthorSelfCheckSource,checkProductionAuthorBlueprint} from './production-author-self-check';
import { verifyAuthorSelfCheckRecovery, verifyRegisteredRecruitmentPoster } from './production-author-self-check.verify-suite';
import { verifyProductionRepairCycle } from './production-repair-cycle.verify-suite';
import {createProductionPreparation,prepareProductionBlueprint} from './production-readiness';
import {isBoundCanvasReflow,assertCanvasReflowPreservation,prepareProductionCopyReview} from './production-worker';
import {digestValue} from '../agent-runs/store-values';
import type {BlueprintRepairPublication,ProductionTask,StageContext} from './production-task';
import type {ProjectDoc} from '../../src/editor/types';
import {routeGroupPlaybackReview,routeMainTeachingReview,scopedBlueprintFollowup,teachingReviewRouting} from './production-worker';
import {assertTeachingRepairProgress,assertTeachingRepairScope,copyTeachingRepairScope,createTeachingRepairScope,lockPlaybackDuringSelection,mergeTeachingRepairBreakdown,pendingSelectionRepair,rebindMainTeachingScope,repairReflectionInput,selectionTeachingRepairScope,teachingSelectionReviewScope,type TeachingRepairScope} from './production-teaching-repair-scope';
import {firstCopyAuthor,materializeVisualOnlyCopy} from './production-first-copy';
import {copyReviewSubject} from '../../src/clipmentor/production-gate';
await verifyProductionRepairCycle();
{
 const {productionRepairContext}=await import('./production-task');
 const {default:archived}=await import('./fixtures/judydoll-teaching-baseline-r9.json');
 const seed=projectDoc(1080,1920);
 seed.clipMentorAnalysis={...structuredClone(archived),schema_version:1,analysis_id:'group-playback-fixture',revision:1,
  import_origin:'fixture',reviews:[],audit:[]} as unknown as NonNullable<ProjectDoc['clipMentorAnalysis']>;
 for(const unit of seed.clipMentorAnalysis.blueprint){
  const review=(unit as {internal_review:Record<string,unknown>}).internal_review;
  const copy=review[String(review.current_script_candidate)] as {lines:Array<{id:string}>};
  const plan=review[String(review.current_picture_plan)] as Record<string,unknown>;
  plan.viewer_stage_cues={original:{text:'Video asal',enter:'原片开始',exit:'原片结束'},
   revisit:copy.lines.map(line=>({line_ids:[line.id],text:'Ulang tayang',enter:'回看开始',exit:'回看结束'}))};
 }
 seed.assets=[{id:seed.clipMentorAnalysis.source.asset_id,kind:'video',name:'Fixture source',src:'/media/uploads/group-playback-fixture.mp4',
  sourceContentHash:seed.clipMentorAnalysis.source.sourceContentHash,width:1080,height:1920,durationInFrames:2020}];
 const {migrateProjectDoc}=await import('../../src/persist/projectStore');
 const doc=migrateProjectDoc(seed)!;
 const analysis=doc.clipMentorAnalysis!,baseline=analysis.source_breakdown!;
 const [first,second]=baseline.units;
 const priorPoint=first.coverage[0].point_id,nextPoint=second.coverage[0].point_id;
 const decision=(main_point_id:string)=>({status:'ok' as const,main_point_id,focus:'教达人具体的拍法',
  alternative:'保留在画面的另一条拍法',reason:'这个对照片回答了更具体的买家问题。',evidence_id:null,source_quote:null,affected_unit_ids:[]});
 const selected={digest:'baseline',operationId:'selection',review:{feedback_scope:'none' as const,units:[],whole_film:decision(priorPoint)}};
 const checked={operationId:'independent',review:{...selected.review,whole_film:decision(nextPoint)}};
 const task={stage:'copy_review',completed:{},repairContext:undefined} as unknown as ProductionTask;
 const routing=routeMainTeachingReview(task,doc,'candidate','requirements',selected,checked);
 assert.equal(routing?.result?.repair,'analysis');
 assert.equal(routeMainTeachingReview(task,doc,'candidate','requirements',selected,checked,true)?.alternative?.main_point_id,nextPoint);
 assert.equal(routeMainTeachingReview(task,doc,'candidate','requirements',selected,{...checked,review:selected.review}),undefined);
 const repairContext=JSON.parse(JSON.stringify(productionRepairContext(
  productionRepairContext(undefined,routing!.result!.artifact),{revision:'next-checkpoint'})));
 const zeroBudget={...task,input:{budget:{firstPassOnly:true}}} as unknown as ProductionTask;
 assert(routeMainTeachingReview(zeroBudget,doc,'candidate','requirements',selected,checked)?.result?.pause);
 const resumed={...task,repairContext};
 assert(routeMainTeachingReview(resumed,doc,'next-checkpoint','requirements',selected,checked)?.result?.pause);
 const adopted={...resumed,blueprintRequests:{direction:{adopted:true}}} as ProductionTask;
 assert.equal(routeMainTeachingReview(adopted,doc,'next-checkpoint','requirements',selected,checked)?.alternative?.main_point_id,nextPoint);

 const pictureOnly=baseline.units.at(-1)!;
 const structuralFinding={unitId:pictureOnly.unit_id,reason:'这句要求拍出两个连续对象，现行回看只有其中一个。'};
 const localFinding={unitId:second.unit_id,reason:'同一句的实际入点太早。'};
 const playbackCheck={question:'picture_support' as const,status:'fix' as const,answer:structuralFinding.reason};
 const playbackReview={...checked,review:{...selected.review,creator_checks:{film:[],groups:[
  {unit_id:pictureOnly.unit_id,checks:[{...playbackCheck,picture_repair:'group_playback' as const}],analogy:{status:'ok' as const,answer:'已核'}},
 ]}}};
 const playbackTask={...task,input:{humanBlueprintReview:true,panelDelivery:{},
  blueprintGeneration:{revisitPolicy:'picture-phases-v1'},budget:{}}} as ProductionTask;
 const findings=[localFinding,structuralFinding];
 const route=(candidate=playbackReview,source=playbackTask)=>
  routeGroupPlaybackReview(source,doc,'candidate','requirements',selected,candidate,findings);
 const playback=route()!;
 assert.equal(playback.repair,'analysis');
 assert.deepEqual(playback.artifact.teaching_playback_replan,[pictureOnly.unit_id]);
 const scope=playback.artifact.teaching_repair_scope as TeachingRepairScope;
 assert.deepEqual(scope.editable,[pictureOnly.unit_id]);
 assert.deepEqual(pendingSelectionRepair(scope,doc),[pictureOnly.unit_id]);
 const malformed=structuredClone(doc);
 const malformedGroup=malformed.clipMentorAnalysis!.blueprint.find(group=>group.unit_id===pictureOnly.unit_id) as {internal_review:Record<string,unknown>};
 const malformedPlan=malformedGroup.internal_review[String(malformedGroup.internal_review.current_picture_plan)] as {phases:unknown[]};
 malformedPlan.phases[0]=null;
 const readableMalformed=migrateProjectDoc(malformed)!;
 assert(readableMalformed,'the historical project codec accepts an unvalidated saved picture plan');
 assert.doesNotThrow(()=>createTeachingRepairScope(readableMalformed,'candidate','requirements','copy_review',
  playbackReview.review,'invalid-picture',[],[structuralFinding],undefined,false,false),
 'a malformed saved phase belongs to the picture validation gate and cannot crash scope creation');
 const prior=productionRepairContext(productionRepairContext(undefined,playback.artifact),{revision:'next'});
 assert(route(playbackReview,{...playbackTask,repairContext:JSON.parse(JSON.stringify(prior))})?.pause);
 const mixedReview=structuredClone(playbackReview);
 mixedReview.review.creator_checks.groups.push({
  ...mixedReview.review.creator_checks.groups[0],unit_id:second.unit_id,
  checks:[{...playbackCheck,picture_repair:'group_playback',answer:localFinding.reason}],
 });
 const mixed=route(mixedReview,{...playbackTask,repairContext:prior});
 assert.equal(mixed?.repair,'analysis','an exhausted group cannot consume another group’s first restructure');
 const mixedScope=mixed!.artifact.teaching_repair_scope as TeachingRepairScope;
 assert.deepEqual(mixedScope.editable,[second.unit_id]);
 assert.deepEqual(mixedScope.priorCopy?.reviewUnits,[second.unit_id]);
 assert(route(playbackReview,{...playbackTask,input:{...playbackTask.input,budget:{...playbackTask.input.budget,firstPassOnly:true}}})?.pause);
 const localReview=structuredClone(playbackReview);
 delete (localReview.review.creator_checks.groups[0].checks[0] as {picture_repair?:string}).picture_repair;
 assert.equal(route(localReview),undefined,'an ordinary window defect stays in local repair');
 assert.throws(()=>mergeTeachingRepairBreakdown(scope,doc,{segments:[]}),/不能写入/u);
 assert.throws(()=>mergeTeachingRepairBreakdown(scope,doc,{units:[second]}),/待修组/u);
 const cosmetic={...pictureOnly,revisit_purpose:(pictureOnly.revisit_purpose??'画面回看')+'。'};
 const cosmeticPlan=mergeTeachingRepairBreakdown(scope,doc,{units:[cosmetic]});
 const cosmeticDoc={...doc,clipMentorAnalysis:{...analysis,source_breakdown:cosmeticPlan}};
 assert.deepEqual(pendingSelectionRepair(scope,cosmeticDoc),[pictureOnly.unit_id],'punctuation cannot satisfy a playback repair');
 const mainScope=routing!.result!.artifact.teaching_repair_scope as TeachingRepairScope;
 assert.deepEqual(pendingSelectionRepair(mainScope,cosmeticDoc),['整片主讲'],'punctuation cannot satisfy whole-film arbitration');
 assert.throws(()=>assertTeachingRepairProgress(mainScope,doc,'copy_review',priorPoint),/没有改变主讲或实际讲解/u);
 assert(pictureOnly.explanation_segment_ids.length>1);
 const reordered={...pictureOnly,explanation_segment_ids:[...pictureOnly.explanation_segment_ids].reverse()};
 const reorderedDoc={...doc,clipMentorAnalysis:{...analysis,source_breakdown:mergeTeachingRepairBreakdown(scope,doc,{units:[reordered]})}};
 const groupExecution=(packet:TeachingPacket)=>packet.units.find(unit=>unit.unit_id===pictureOnly.unit_id)?.picture_plan?.execution_plan;
 assert.deepEqual(groupExecution((await prepareProductionBlueprint(reorderedDoc)).packet),groupExecution((await prepareProductionBlueprint(doc)).packet));
 assert.deepEqual(pendingSelectionRepair(scope,reorderedDoc),[pictureOnly.unit_id],'available evidence order does not change playback');
 const visualUnit={...pictureOnly,coverage:pictureOnly.coverage.map(point=>({...point,treatment:'visual_only',reason:'实物由原片画面交代。'}))};
 const merged=mergeTeachingRepairBreakdown(scope,doc,{units:[visualUnit]});
 const reselected={...doc,clipMentorAnalysis:{...analysis,source_breakdown:merged}} as ProjectDoc;
 assert.deepEqual(pendingSelectionRepair(scope,reselected),[]);
 const rebound=scope;
 assert.deepEqual(rebound.reviewUnits,[pictureOnly.unit_id]);
 assert.throws(()=>assertTeachingRepairProgress(rebound,reselected,'copy_review'),/没有兑现到实际播放或讲解/u);
 assert.throws(()=>assertTeachingRepairProgress(mainScope,reselected,'copy_review',nextPoint),/仍沿用改选前的口播/u);
 assert.deepEqual(copyTeachingRepairScope(rebound,reselected)?.reviewUnits,
  [pictureOnly.unit_id],'the unchanged verdict does not need a second review');
 const deferred=createTeachingRepairScope(reselected,'candidate-2','requirements','copy_review',
  playbackReview.review,'independent-again',[],[localFinding],copyTeachingRepairScope(rebound,reselected),false,false);
 assert.deepEqual(deferred.editable,[second.unit_id],'an unchanged finding deferred by replan still earns its first local edit');
 const thirdPoint=pictureOnly.coverage[0].point_id;
 const boundThird={operationId:'replacement-selection',review:{...selected.review,whole_film:decision(thirdPoint),affected_unit_ids:[second.unit_id]}};
 const thirdScope=rebindMainTeachingScope(mainScope,doc,boundThird);
 assert.deepEqual(thirdScope.editable,[first.unit_id,pictureOnly.unit_id]);
 assert(thirdScope.reviewUnits.includes(second.unit_id),'keep an explicitly affected but unedited group in review');
 const reloadedScope=copyTeachingRepairScope({...thirdScope,reviewUnits:[],priorCopy:{...thirdScope.priorCopy!,reviewUnits:[]}},doc);
 assert.deepEqual(new Set(reloadedScope?.reviewUnits),new Set([first.unit_id,second.unit_id,pictureOnly.unit_id]),
  'copy review reads the accepted main and named groups even without cached scheduling targets');
 assert.deepEqual(teachingSelectionReviewScope(thirdScope)?.reviewUnits,mainScope.reviewUnits,'restart reads the same selection receipt');
 assert.throws(()=>assertTeachingRepairProgress(thirdScope,doc,'copy_review',thirdPoint),/原主讲组转为承接后只保留一句/u);
 const oldMainShortened=structuredClone(doc);
 const oldMainReview=(oldMainShortened.clipMentorAnalysis!.blueprint[0] as {internal_review:Record<string,unknown>}).internal_review;
 (oldMainReview[String(oldMainReview.current_script_candidate)] as {lines:unknown[]}).lines=[
  {id:'fixture-bridge',narration_ms:'Tunjuk hasil dulu.'},
 ];
 assert.throws(()=>assertTeachingRepairProgress(thirdScope,oldMainShortened,'copy_review',thirdPoint),/仍沿用改选前的口播/u);
 assert.throws(()=>rebindMainTeachingScope({...mainScope,editable:[first.unit_id,second.unit_id]},doc,boundThird));

 const {teachingBaselineSource}=await import('./production-teaching-baseline');
 const routerSource={...teachingBaselineSource(doc,playbackTask,[]),creatorWorksheet:{layerVersion:'three-layers-v2'}} as ReturnType<typeof teachingBaselineSource>;
 const routed=(review:Parameters<typeof teachingSelectionWork>[0],active:ProductionTask,visualReview=true)=>
  teachingReviewRouting({task:active,doc,revision:'candidate',baselinePolicyDigest:'requirements',selected,
   checked:{...checked,review,digest:'independent'},source:routerSource,visualReview,confirmedMain:false,restructure:false,reselecting:false,
   sameNarrationScope:false,narrationRepairArtifact:()=>({}),selectionScope:scope=>scope,copyStructureReturn:result=>result});
 const lockTask={...playbackTask,editorDecisions:{locks:{[first.unit_id]:'frozen'}}};
 const mainRejection={...checked.review,whole_film:{...decision(nextPoint),status:'fix' as const,affected_unit_ids:[second.unit_id]}};
 const lockRoute=routed(mainRejection,lockTask);
 assert.equal(lockRoute.kind,'pause');
 assert.equal(lockRoute.result.artifact.alternative_main_point,mainRejection.whole_film);
 const hardReturn={...mainRejection,whole_film:{...mainRejection.whole_film,main_point_id:priorPoint,
  frozen_topic_checks:{closing_status:'fail' as const}},whole_film_alternative:decision(nextPoint)};
 const hardRoute=routed(hardReturn,playbackTask);
 assert.equal(hardRoute.kind,'repair_selection','an alternate must not replace a current ending rejection');
 assert.match(String(hardRoute.result.artifact.teaching_baseline_issue),/收尾/u);

 const duplicatePoint={point_id:thirdPoint,status:'fix' as const,learner_takeaway:'原片拍法',connection:'实际播出没有对应镜头',
  question_quote:'原片问题',source_evidence_id:'source-evidence',source_quote:'原片动作',repair_owner:'group_playback' as const};
 const selectionFailure={unit_id:pictureOnly.unit_id,status:'fix' as const,source_role:'拍法',takeaway:'选段',
  evidence_ids:[],reason:'本组所需的两段画面没有播全。',point_checks:[duplicatePoint]};
 const usedTask={...playbackTask,repairContext:{teaching_playback_replan:[pictureOnly.unit_id]}};
 const withSelectionFailure={...playbackReview.review,units:[selectionFailure]};
 const duplicateRoute=routed(withSelectionFailure,usedTask);
 assert.equal(duplicateRoute.kind,'pause','a point return owned by playback does not reopen a spent replan');
 const unavailablePicture=routed(withSelectionFailure,usedTask,false);
 assert.equal(unavailablePicture.kind,'pause','an unusable frame does not grant the original group a selection rewrite');
 const {repair_owner:_owner,...plainPoint}=duplicatePoint;
 const separate=routed({...withSelectionFailure,units:[{...selectionFailure,reason:structuralFinding.reason,point_checks:[plainPoint]}]},usedTask);
 assert.equal(separate.kind,'repair_selection','a different rejection in the same group remains editable');
 assert.match(String(separate.result.artifact.teaching_baseline_issue),new RegExp(pictureOnly.unit_id));
 const mixedSelectionScope=lockPlaybackDuringSelection(selectionTeachingRepairScope(createTeachingRepairScope(
  doc,'candidate','requirements','copy_review',withSelectionFailure,'mixed-receipt',[],[{unitId:pictureOnly.unit_id,reason:'单独的选题退回。'}],
  undefined,false,false),selected),doc);
 assert.deepEqual(repairReflectionInput(mixedSelectionScope,doc).groups[0].failedChecks,[]);
 assert.throws(()=>assertTeachingRepairScope(mixedSelectionScope,reselected),/另行裁决的播放安排/u);
 assert.doesNotThrow(()=>assertTeachingRepairScope(mixedSelectionScope,doc));
 const updated=materializeVisualOnlyCopy(reselected,rebound.editable);
 assertTeachingRepairProgress(rebound,updated,'copy_review');
 assertTeachingRepairProgress(mainScope,updated,'copy_review',nextPoint);
 assertTeachingRepairScope(rebound,updated,true);
 assert.deepEqual(updated.clipMentorAnalysis!.blueprint.slice(0,-1),doc.clipMentorAnalysis!.blueprint.slice(0,-1));
 assert.deepEqual(updated.clipMentorAnalysis!.evidence,analysis.evidence);
 assert.notEqual(updated,doc);
 assert.equal(materializeVisualOnlyCopy(updated,[pictureOnly.unit_id]),updated);
 const historicalMain={...selected,review:{...selected.review,whole_film:decision(thirdPoint)}};
 const visualMainRoute=routeGroupPlaybackReview(playbackTask,updated,'candidate','requirements',historicalMain,{
  operationId:'visual-main-copy',review:{...historicalMain.review,creator_checks:{film:[],groups:[{
   unit_id:second.unit_id,analogy:{status:'ok',answer:'已核'},checks:[{...playbackCheck,answer:localFinding.reason,picture_repair:'group_playback'}],
  }]}},
 },[localFinding]);
 assert.equal((visualMainRoute?.artifact.teaching_repair_scope as TeachingRepairScope).groupPlayback?.mainTreatment,'visual_only');
 const author=firstCopyAuthor(()=>updated,undefined,{},false,undefined,false,nextPoint);
 const option=author.choices.find(group=>group.unit_id===pictureOnly.unit_id)!;
 assert.equal(option.spokenRole,'visual_only');
 assert.equal(author.resolve({action:'set_copy_candidate',group:option.group},'picture-only',{}).failure?.code,'first_copy_visual_only');
 assert.deepEqual((await copyReviewSubject(updated)).units.find(unit=>unit.unit_id===pictureOnly.unit_id)?.lines,[]);
 const invalid=structuredClone(updated);
 invalid.clipMentorAnalysis!.source_breakdown!.units.at(-1)!.coverage[0].treatment='explain';
 await assert.rejects(copyReviewSubject(invalid));
 assert(scope.groupPlayback&&!scope.mainArbitration);
 assert((routing!.result!.artifact.teaching_repair_scope as TeachingRepairScope).mainArbitration);
 const movedMain=structuredClone(doc);
 movedMain.clipMentorAnalysis!.source_breakdown!.units[0].coverage[0].treatment='visual_only';
 assert.throws(()=>assertTeachingRepairScope({...scope,editable:[first.unit_id]},movedMain),/保留已核定的主讲组/u);
 assert(productionStageToolAllowed('blueprint','view_asset_frames',true));
 assert(!productionStageToolAllowed('blueprint','save_clipmentor_source_frame',true),'a frame write can bypass the staged editor');
 assert(!productionStageToolAllowed('blueprint','edit_asset',true),'delivery and storyboard are frozen');
 assert.throws(()=>mergeTeachingRepairBreakdown(scope,doc,{units:[visualUnit],creator_quality:{balance:'尝试改全片'}}),/不能写入/u);
 const {advanceProductionTask,createProductionTask,operatorBlueprintPause,panelBlueprintRequirementsDigest,pendingBlueprintPause,
  productionTaskStore,requestBlueprintPause}=await import('./production-task');
 const {productionStageWorker}=await import('./production-worker');
 const {revisionOf}=await import('../../src/agent/external-edit-session');
 const {setStoredEntry}=await import('../plugins/project-store');
 const {loadOfflineStoredProject}=await import('../external-agent/offline-project-store');
 const {activateOfflineAgentRuntimeBackend}=await import('../external-agent/agent-runtime-persistence');
 const root=await mkdtemp(join(tmpdir(),'group-playback-restart-'));
 const priorDirectory=process.env.OPENCHATCUT_DATA_DIR,priorFetch=globalThis.fetch;
 process.env.OPENCHATCUT_DATA_DIR=root;
 globalThis.fetch=async()=>{throw Error('group playback replay must not use network');};
 activateOfflineAgentRuntimeBackend();
 try{
  const requirements=panelBlueprintRequirementsDigest(undefined);
  const projectId='group-playback-pause-fixture';
  const input={projectId,sourceAssetId:analysis.source.asset_id,brief:'Group playback fixture',
   product:{name:'Fixture',category:'Fixture'},humanBlueprintReview:true as const,
   panelDelivery:{productAssetId:'product',productAssetHash:'a'.repeat(64),salesAssetId:'sales',ctaAssetId:'cta',ctaAssetHash:'b'.repeat(64),
    editorialPolicy:'exemplar-v1' as const,selectionPolicy:'v1' as const,firstGlanceWriting:true as const,blueprintQuality:'v1' as const},
   author:{provider:'openai' as const,model:'fixture',origin:'http://127.0.0.1:5199',apiMode:'responses' as const},
   reviewer:{provider:'openai' as const,model:'fixture',origin:'http://127.0.0.1:5199',apiMode:'responses' as const},
   blueprintGeneration:{qualityRules:'v1' as const,revisitPolicy:'picture-phases-v1' as const},
   budget:{model:0,observation:0,review:0,tts:0,render:0,preview_review:0,maxElapsedMs:60_000,maxRepairs:2}};
  for(const pauseAt of ['worker-result','checkpoint-admission'] as const){
   const pauseTask=await createProductionTask({...input,projectId:projectId+'-'+pauseAt});
   pauseTask.stage='copy_review';
   pauseTask.projectRevision=revisionOf(doc);
   const originalSave=productionTaskStore.save;
   if(pauseAt==='checkpoint-admission')productionTaskStore.save=async(task,guards)=>{
    if(task.taskId===pauseTask.taskId&&task.stage==='analysis'&&task.repairs===1)
     await requestBlueprintPause({...task,stage:'copy_review'},requirements);
    return originalSave(task,guards);
   };
   try{
    await advanceProductionTask(pauseTask,async active=>{
     const proposed=routeGroupPlaybackReview(active,doc,pauseTask.projectRevision!,requirements,selected,playbackReview,findings)!;
     assert.equal(proposed.repair,'analysis');
     if(pauseAt==='worker-result')await requestBlueprintPause(active,requirements);
     return proposed;
    });
   }finally{productionTaskStore.save=originalSave;}
   const paused=await productionTaskStore.load(pauseTask.projectId,pauseTask.taskId);
   assert.equal(paused.error,'Error: '+operatorBlueprintPause);
   assert.equal(paused.stage,'copy_review');
   assert.equal(paused.repairs,0);
   assert.equal(paused.repairContext?.teaching_playback_replan,undefined);
   assert.equal(paused.repairContext?.teaching_repair_scope,undefined);
   const marker=(await pendingBlueprintPause(paused))!;
   paused.operatorPauseAcknowledged=marker.id;
   paused.status='queued';
   await advanceProductionTask(paused,async active=>{
    if(active.stage==='copy_review')return routeGroupPlaybackReview(active,doc,pauseTask.projectRevision!,requirements,selected,playbackReview,findings)!;
    assert.equal(active.stage,'analysis');
    assert.deepEqual(active.repairContext?.teaching_playback_replan,[pictureOnly.unit_id]);
    return {artifact:{},pause:'fixture done'};
   });
   const resumed=await productionTaskStore.load(pauseTask.projectId,pauseTask.taskId);
   assert.equal(resumed.stage,'analysis');
   assert.equal(resumed.repairs,1);
  }
  for(const pauseAt of ['worker-result','checkpoint-admission','worker-error'] as const){
   const pauseTask=await createProductionTask({...input,projectId:projectId+'-followup-'+pauseAt});
   pauseTask.stage='copy_review';
   pauseTask.projectRevision=revisionOf(doc);
   pauseTask.completed.blueprint={at:Date.now(),artifact:{revision:pauseTask.projectRevision}};
   const issue='blueprint_stage_incomplete:'+JSON.stringify([{id:pictureOnly.unit_id,code:'picture_plan_creator_still_annotation_missing'}]);
   const proposal={repair:'blueprint' as const,artifact:{revision:pauseTask.projectRevision,blueprint_structure_issue:issue}};
   const originalSave=productionTaskStore.save;
   if(pauseAt==='checkpoint-admission')productionTaskStore.save=async(task,guards)=>{
    if(task.taskId===pauseTask.taskId&&task.stage==='blueprint'&&task.repairs===1)
     await requestBlueprintPause({...task,stage:'copy_review'},requirements);
    return originalSave(task,guards);
   };
   try{
    await advanceProductionTask(pauseTask,async active=>{
     assert.equal(active.stage,'copy_review');
     if(pauseAt!=='checkpoint-admission')await requestBlueprintPause(active,requirements);
     if(pauseAt==='worker-error')throw Error('teaching_final_narration_repair_no_progress: 现行口播未变');
     return proposal;
    });
   }finally{productionTaskStore.save=originalSave;}
   const paused=await productionTaskStore.load(pauseTask.projectId,pauseTask.taskId);
   assert.equal(paused.error,'Error: '+operatorBlueprintPause);
   assert.equal(paused.stage,'copy_review');
   assert.equal(paused.repairs,0);
   assert(paused.completed.blueprint);
   assert.equal(paused.repairContext?.picture_repair_coverage,undefined);
   paused.operatorPauseAcknowledged=(await pendingBlueprintPause(paused))!.id;
   paused.status='queued';
   await advanceProductionTask(paused,async active=>{
    if(active.stage==='copy_review')return proposal;
    assert.equal(active.stage,'blueprint');
    assert.equal(active.repairContext?.last_picture_repair_issue,issue);
    return {artifact:{},pause:'fixture checked the first authorized repair'};
   });
   const resumed=await productionTaskStore.load(paused.projectId,paused.taskId);
   assert.equal(resumed.repairs,1);
   assert.equal(resumed.error,'Error: fixture checked the first authorized repair');
  }
  console.log('PASS pause and resume preserve the first authorized selection or blueprint repair');

  for(const interruption of ['before-save','after-save','unrelated-save','pause-after-author','whole-film-after-save','old-whole-film','followup'] as const){
   const id='group-playback-'+interruption;
   const earlier=interruption==='unrelated-save'?{...reselected,mediaFolders:[{id:'unrelated',name:'Unrelated'}]}:reselected;
   await setStoredEntry('projects',[{id,name:'Group playback fixture',updatedAt:1}]);
   const alreadySaved=interruption==='after-save'||interruption==='whole-film-after-save';
   await setStoredEntry('project:'+id,alreadySaved?updated:earlier);
   const pausedAfterAuthor=interruption==='pause-after-author';
   const checkpoint=await createProductionTask({...input,projectId:id,budget:{...input.budget,model:pausedAfterAuthor?1:0}});
   const baseRevision=revisionOf(reselected),revision=revisionOf(updated);
   const structuralReturn={repair:'blueprint' as const,artifact:{revision:baseRevision,
    blueprint_structure_issue:'blueprint_stage_incomplete:'+JSON.stringify([{id:pictureOnly.unit_id,code:'picture_plan_creator_still_annotation_missing'}])}};
   const mainScope=routing!.result!.artifact.teaching_repair_scope as TeachingRepairScope;
   const followup=scopedBlueprintFollowup(structuralReturn,{...rebound,requirements},reselected,baseRevision);
   assert.equal(followup.repair,'blueprint');
   assert.equal((followup.artifact.teaching_repair_scope as TeachingRepairScope).revision,baseRevision);
   assert(scopedBlueprintFollowup(structuralReturn,mainScope,reselected,baseRevision,nextPoint).pause);
   const changedMain=scopedBlueprintFollowup(structuralReturn,mainScope,reselected,baseRevision,nextPoint,checked);
   const changedScope=changedMain.artifact.teaching_repair_scope as TeachingRepairScope;
   assert.equal(changedScope.groupPlayback?.mainPointId,nextPoint);
   assert.equal(changedScope.priorSelection?.operationId,checked.operationId);
   assert.equal(changedScope.priorSelection?.review.whole_film?.main_point_id,nextPoint);
   assert.equal(changedScope.mainArbitration,undefined);
   const frozen=interruption==='whole-film-after-save'?{...rebindMainTeachingScope(mainScope,reselected,
    {...selected,operationId:'retained-selection'}),requirements}:interruption==='old-whole-film'?{...mainScope,requirements}:
    interruption==='followup'?followup.artifact.teaching_repair_scope as TeachingRepairScope:{...rebound,requirements};
   const artifact={revision,teaching_main_point:{pointId:priorPoint,operationId:'retained-selection'}};
   const publication:BlueprintRepairPublication={baseRevision,revision,repairEpoch:1,scopeDigest:digestValue(frozen),
    outputDigest:digestValue(updated),analysis:updated.clipMentorAnalysis!,artifact};
   Object.assign(checkpoint,{stage:'blueprint',repairs:1,projectRevision:baseRevision,
    completed:{analysis:{at:checkpoint.createdAt,artifact:{revision:interruption==='followup'?revisionOf(doc):baseRevision}}},
    repairContext:{teaching_repair_scope:frozen},
    ...(interruption==='before-save'||pausedAfterAuthor?{}:{blueprintRepairPublication:publication})});
   await productionTaskStore.save(checkpoint);
   if(interruption==='before-save'||pausedAfterAuthor){
    await advanceProductionTask(checkpoint,async(active,ctx)=>{
     if(pausedAfterAuthor){
      await ctx.effect('model','author-0',async()=>null);
      await requestBlueprintPause(active,requirements);
     }
     await ctx.checkpointBlueprintRepair!(publication);
     if(pausedAfterAuthor)await ctx.effect('model','author-1',async()=>{throw Error('pause must prevent another author call');});
     throw Error('injected interruption before project save');
    });
    assert.equal((await loadOfflineStoredProject(id))?.revision,baseRevision);
   }
   const cold=await productionTaskStore.load(id,checkpoint.taskId);
   const noEffect:StageContext={signal:new AbortController().signal,effect:async()=>{throw Error('a provider would have been called');}};
   if(interruption==='unrelated-save'||interruption==='old-whole-film'){
    await assert.rejects(productionStageWorker(cold,noEffect),/production_blueprint_repair_publication_unconfirmed/);
    assert.deepEqual((await loadOfflineStoredProject(id))?.doc,earlier);
   }else{
    let continued=cold;
    if(pausedAfterAuthor){
     assert.equal(cold.error,'Error: '+operatorBlueprintPause);
     assert.deepEqual(cold.blueprintRepairPublication,publication);
     continued.operatorPauseAcknowledged=(await pendingBlueprintPause(cold))!.id;
     continued.status='queued';
    }
    if(alreadySaved){
     const {createProductionPanel}=await import('./production-panel');
     const launches:ProductionTask[]=[];
     const handle=createProductionPanel(next=>launches.push(next),()=>false);
     const panel=createServer(async(req,res)=>{
      try{await handle(id,origin,new URL(req.url!,origin).searchParams,req,res,async()=>{
       const body:Buffer[]=[];
       for await(const chunk of req)body.push(Buffer.from(chunk));
       return JSON.parse(Buffer.concat(body).toString());
      });}catch(error){res.writeHead(409).end(String(error));}
     });
     panel.listen(0,'127.0.0.1');await once(panel,'listening');
     const origin='http://127.0.0.1:'+(panel.address() as {port:number}).port;
     try{
      const url=origin+'/?view=panel';
      const response=await (await priorFetch(url)).text();
      assert.doesNotMatch(response,/blueprintRepairPublication|scopeDigest|internal_review/u);
      const view=JSON.parse(response).task;
      assert.equal(view.canContinueBlueprintReview,true);
      assert.equal(view.revision,baseRevision);
      const posted=await priorFetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
       body:JSON.stringify({action:'continue_blueprint_review',taskId:cold.taskId,sequence:view.sequence})});
      assert.equal(posted.status,200,await posted.text());
      assert.equal(launches.length,1);
      continued=launches[0];
     }finally{await new Promise<void>(resolve=>panel.close(()=>resolve()));}
    }
    await advanceProductionTask(continued,async(active,ctx)=>{
     if(active.stage==='blueprint')return productionStageWorker(active,ctx);
     assert.equal(active.stage,'copy_review');
     assert.deepEqual(active.completed.blueprint?.artifact,artifact);
     assert.equal(active.blueprintRepairPublication,undefined);
     return {artifact:{},pause:'fixture done'};
    });
    const finished=await productionTaskStore.load(id,checkpoint.taskId);
    assert.equal(finished.stage,'copy_review',interruption+': '+finished.error);
    assert.deepEqual(finished.completed.blueprint?.artifact,artifact);
    assert.equal(finished.attempts.model,pausedAfterAuthor?1:0);
    assert(Object.entries(finished.attempts).every(([kind,count])=>kind==='model'||count===0));
    assert.equal((await loadOfflineStoredProject(id))?.revision,revision);
    assert.deepEqual((await loadOfflineStoredProject(id))?.doc,updated);
   }
  }
  await prepareProductionBlueprint(updated);
  console.log('PASS shared blueprint repair restart, paused ready candidate, same-group follow-up and unrelated revision refusal');
 }finally{
  globalThis.fetch=priorFetch;
  if(priorDirectory===undefined)delete process.env.OPENCHATCUT_DATA_DIR;
  else process.env.OPENCHATCUT_DATA_DIR=priorDirectory;
  await rm(root,{recursive:true,force:true});
 }
 console.log('PASS whole-film conflict routes once, editor lock keeps the alternative, and visual-only copy is host-owned');
}

{
 const task={stage:'blueprint',repairs:0,feedbackUsed:0,input:{
  humanBlueprintReview:true,panelDelivery:{},blueprintGeneration:{revisitPolicy:'picture-phases-v1'},
 }} as unknown as ProductionTask;
 const preselection={stage:'blueprint',groups:[{id:'U01'},{id:'U02'}]} as import('./production-teaching-repair-scope').TeachingRepairScope;
 assert.equal(usesFirstCopyAuthor(task),true);
 assert.equal(usesFirstCopyAuthor({...task,repairs:2},preselection),true,'a selection repair must still expose the numbered first-draft tool');
 const existingCopy={...preselection,groups:preselection.groups.map(group=>({...group,draft:'saved'}))};
 assert.equal(usesFirstCopyAuthor({...task,repairs:2},existingCopy),false);
 assert.equal(usesFirstCopyAuthor({...task,repairs:2},{...preselection,stage:'copy_review'}),false);
 assert.equal(usesFirstCopyAuthor({...task,feedbackUsed:1},preselection),false);
}

{
 const {default:excerpts}=await import('./fixtures/teaching-layer-receipt-excerpts.json');
 const saved=excerpts.cases[0].threeQuestionReview.groups[0];
 const review:import('./production-teaching-baseline').BaselineReview={feedback_scope:'none',units:[],creator_checks:{
  groups:[{unit_id:saved.unit_id,analogy:{status:'ok',answer:'本组有原片依据。'},checks:[
   {question:'picture_support',status:'unresolved',pending_for:'category_comparison',answer:saved.picture_support.reason},
   {question:'teaching_readback',status:'fix',answer:saved.teaching_readback.reason,line_id:'U-use-L1'}]}],
  film:[{question:'ending_speech',status:'fix',answer:excerpts.cases[0].ending.verdict.reason}]}};
 const original=structuredClone(review);
 const work=teachingRepairWork(review,true,[],'three-layers-v2');
 assert.deepEqual(work.issues.map(issue=>issue.key),['U-use:teaching_readback'],
  'a missing category reference or a film ending cannot dispatch an analysis or a group rewrite');
 assert.deepEqual(work.comparisons,[]);
 assert.ok(work.pause,'the outstanding verdict remains blocking after actionable work');
 assert.deepEqual(review,original,'routing must preserve the full independent verdict');
 const frozen=teachingRepairWork(review,true,[],true);
 assert.deepEqual(frozen.comparisons,['U-use']);
 assert.equal(frozen.pause,undefined);
 const {reviewMessages}=await import('../../shared/clipmentor-review-feedback');
 const {panelReviewIssue}=await import('./production-panel-review');
 const group=review.creator_checks!.groups[0];
 review.creator_checks!.film=[];
 group.checks=group.checks.filter(check=>check.question==='picture_support');
 const comparisonOnly=teachingRepairWork(review,true,[],'three-layers-v2');
 assert.deepEqual(comparisonOnly,{issues:[],comparisons:[],narration:[],pause:reviewMessages.categoryComparisonPending});
 assert.deepEqual(panelReviewIssue(new Error(comparisonOnly.pause)),{kind:'content',message:comparisonOnly.pause});
 group.checks=[{question:'teaching_readback',status:'unresolved',pending_for:'picture',answer:'本句的入点还看不清。'}];
 assert.equal(teachingRepairWork(review,true,[saved.unit_id],'three-layers-v2').pause,undefined,
  'actual picture waits stay on the existing picture review path');
 group.checks=[{question:'evidence_boundary',status:'unresolved',line_id:'U-use-L1',answer:'缺少可核的原片依据。'}];
 review.narration_checks=[{unit_id:saved.unit_id,point_id:'P-use',line_id:'U-use-L1',status:'unresolved',reason:'尚未能判定。'}];
 const evidenceOnly=teachingRepairWork(review,true,[],'three-layers-v2');
 assert.equal(evidenceOnly.pause,reviewMessages.teachingEvidencePending);
 assert.deepEqual([evidenceOnly.issues,evidenceOnly.narration],[[],[]]);
 group.checks=[];
 delete review.narration_checks;
 group.analogy={status:'unresolved',answer:'缺少对照来源。'};
 assert.equal(teachingRepairWork(review,true,[],'three-layers-v2').pause,reviewMessages.teachingEvidencePending);
 group.analogy.reference_only=true;
 assert.equal(teachingRepairWork(review,true,[],'three-layers-v2').pause,undefined);
 group.analogy={status:'fix',answer:'原片实际展示的判断与所选范例不同。'};
 assert.deepEqual(teachingRepairWork(review,true,[],'three-layers-v2').issues.map(issue=>issue.key),[saved.unit_id+':analogy']);
 const fullyPassed=teachingRepairWork({feedback_scope:'none',units:[]},true,[],'three-layers-v2');
 assert.equal(fullyPassed.pause,undefined);

 // The registered JUDYDOLL take was selected correctly, while the spoken line lost its shot-selection decision.
 const {narration,readback}=excerpts.registeredRepair;
 const scope={feedback_scope:'none',units:[{unit_id:saved.unit_id,status:'ok',
  point_checks:[{point_id:narration.point_id,status:'ok'}]}],
  whole_film:{status:'fix',finding_kind:'confirmed_gap',affected_unit_ids:[saved.unit_id],
   baseline_criteria:[{unit_id:saved.unit_id,point_id:narration.point_id,field:'decision',decision_id:'show-tool-and-placement'}]},
  confirmed_teaching_checks:[{status:'missing',id:'show-tool-and-placement'}],
  narration_checks:[narration],creator_checks:{groups:[{unit_id:saved.unit_id,checks:[readback]}]}} as unknown as import('./production-teaching-baseline').BaselineReview;
 assert.ok(wholeFindingLocatedInCopy(scope));
 const unbound=structuredClone(scope);
 unbound.creator_checks!.groups[0].checks[0].line_id='another-line';
 assert.equal(wholeFindingLocatedInCopy(unbound),false);
 const omitted=structuredClone(scope);
 omitted.confirmed_teaching_checks![0].id='uncovered-other-decision';
 assert.equal(wholeFindingLocatedInCopy(omitted),false);
 const selection=structuredClone(scope);
 selection.units[0].point_checks![0].status='fix';
 assert.equal(wholeFindingLocatedInCopy(selection),false);
 const pendingSelection=structuredClone(scope);
 pendingSelection.whole_film!.status='unresolved';
 pendingSelection.whole_film!.reason='第一组画面证据尚待核对。';
 pendingSelection.units[0].status='unresolved';
 pendingSelection.units[0].point_checks![0].status='unresolved';
 const pendingWork=teachingSelectionWork(pendingSelection,true);
 assert.equal(pendingWork.pause,reviewMessages.filmTeachingPending);
 assert.deepEqual(pendingWork.units,[]);assert.equal(pendingWork.whole,undefined);assert.equal(pendingWork.confirmed,undefined);
 const frozenSelection=teachingSelectionWork(pendingSelection,false);
 assert.equal(frozenSelection.units.length,1);assert.equal(frozenSelection.whole,pendingSelection.whole_film!.reason);
 pendingSelection.units.push({...pendingSelection.units[0],unit_id:'bare-group-fix',status:'fix'});
 pendingSelection.units.push({...pendingSelection.units[0],unit_id:'separate-rejected-group',status:'fix',point_checks:selection.units[0].point_checks});
 assert.deepEqual(teachingSelectionWork(pendingSelection,true).units.map(unit=>unit.unit_id),['separate-rejected-group']);
 const groupFix=structuredClone(pendingSelection.units[0]);groupFix.status='fix';groupFix.point_checks![0].status='ok';
 assert.equal(teachingSelectionWork({feedback_scope:'none',units:[groupFix]},true).units.length,1,'a clear group-level selection rejection at pre-review stays actionable');
 selection.whole_film!.reason='已确认的选题确实漏掉。';selection.units[0].status='fix';
 assert.equal(teachingSelectionWork(selection,true).whole,selection.whole_film!.reason);
 const closing=structuredClone(scope);
 closing.whole_film!.frozen_topic_checks={closing_status:'fail'};
 assert.equal(wholeFindingLocatedInCopy(closing),false);
}
const recoveryArtifact=productionGatewayDecisionArtifact({taskId:'fixture',projectId:'fixture',stage:'blueprint',
 input:{budget:{observation:3}}} as import('./production-task').ProductionTask,'v3-fixture','observation',
 {operation_id:'a24963be-10e4-4738-83f8-b15d03f8bc78',action:'retry_charged',reason:'部分上传，保留次数'},2);
assert.equal(isValidAgentArtifactRecord(recoveryArtifact,'fixture',recoveryArtifact.artifactId),true,
 'real worker recovery evidence must satisfy the canonical persisted-artifact codec');
assert.equal(await sha256Text(recoveryArtifact.body),recoveryArtifact.bodySha256);
assert.equal(isValidAgentArtifactRecord({...recoveryArtifact,artifactId:'g_'+'a'.repeat(24)},'fixture','g_'+'a'.repeat(24)),false,
 'the previously emitted 26-character ID really is rejected');
assert(executionMappingDiagnostic(new Error('Actual sequence mapping incomplete: [{"code":"delivery_ending_card_not_preserved:existing_partner"}]')));
for(const error of [new Error('Current review no longer authorizes editing'),new Error('execution_media_changed:source'),new Error('Tool failed'),{},'Actual sequence mapping incomplete: []'])assert.equal(executionMappingDiagnostic(error),undefined);
for(const stage of ['analysis','blueprint','audio','edit'] as const){
 const files:string[]=[];
 const guidance=await loadProductionAuthorGuidance(stage,async file=>{files.push(file);return `fixture:${file}`;});
 assert.deepEqual(files.slice(0,2),['SKILL.md','references/planning.md']);
 assert.equal(files.includes('references/reproduction-lessons.md'),stage==='analysis'||stage==='blueprint');
 assert.equal(guidance.includes('fixture:references/reproduction-lessons.md'),stage==='analysis'||stage==='blueprint');
 assert.equal(new Set(files).size,files.length,'each reference loaded once');
}
for(const stage of ['copy_review','export','self_check'] as const){
 let reads=0;
 await assert.rejects(loadProductionAuthorGuidance(stage,async()=>{reads++;return 'must not send author examples';}),/not_authoring/);
 assert.equal(reads,0,'review and non-author stages cannot receive author examples through this entry');
}
await assert.rejects(loadProductionAuthorGuidance('analysis',async file=>{
 if(file==='references/reproduction-lessons.md')throw new Error('fixture lesson unavailable');
 return 'fixture';
}),/lesson unavailable/,'missing planned guidance must not silently fall back to incomplete instructions');
for(const file of ['SKILL.md','references/planning.md','references/reproduction-lessons.md']){
 await assert.rejects(loadProductionAuthorGuidance('analysis',async current=>current===file?' \n\t ':'valid fixture guidance'),/empty.*guidance|guidance.*empty/,
  'an existing but empty required file must stop before a model is started');
}
const doc=projectDoc();
doc.timelines[0].items=[0,200,100].map(startFrame=>({id:`v${startFrame}`,kind:'video',src:'/media/uploads/source.mp4',sourceAssetId:'source',startFrame,durationInFrames:100,track:'track-v1'})) as never;
const d=makeDraft(doc);
doc.clipMentorAnalysis={source:{asset_id:'source'},source_breakdown:{units:[{unit_id:'U02',placement:{timeline_id:doc.activeTimelineId,original_frames:[0,100],explanation_frames:[100,300]}}]}} as never;
const packet={units:[{unit_id:'U02',points:[{point_id:'P',question:'怎么拍清产品使用？',buying_concern:'使用方式'}]}]} as TeachingPacket;
const {input,executionManifest}=productionPreviewFacts(doc,d.getState(),packet);
assert.deepEqual(executionManifest.scenes.map(s=>s.start_frame),[0,100,200],'actual playback order, not insertion order');
assert.equal(checkTransitionManifest(executionManifest).review_groups.length,0,'valid film can have no mechanical candidates');
assert.equal(input.units[0].unit_id,'U02');
assert.deepEqual(input.units[0].output_range_seconds,[0,10],'teaching unit uses saved output placement');
const bad=structuredClone(executionManifest);bad.scenes[1].start_frame=99;
assert.throws(()=>checkTransitionManifest(bad),/overlapping|discontinuous/,'real overlap remains blocked');
doc.clipMentorAnalysis!.source_breakdown!.units[0].placement!.timeline_id='other';
assert.throws(()=>productionPreviewFacts(doc,d.getState(),packet),/placement/,'stale placement is not guessed');
console.log('production worker projection: unsorted valid clips, teaching IDs, output placement and invalid-range refusal passed; zero provider calls');

// Saved real plans exercise the same message generator used by executeRun, no API call.
const {default:saved}=await import('../../src/clipmentor/fixtures/production-saved-projects-20261028.json');
const {currentExecutionView}=await import('./execution-view');
const task={projectId:'production-worker-message-fixture',stage:'edit',input:{brief:'Implement frozen decisions',sourceAssetId:'d24aef47-f694-4a50-a639-42d80e25d75a'}} as import('./production-task').ProductionTask;
for(const entry of saved.cases){
 const project=entry.doc as unknown as import('../../src/editor/types').ProjectDoc;
 const actual=JSON.parse(JSON.stringify(await productionAuthorTaskData(task,project)));
 assert.deepEqual(actual.frozenBlueprint,await currentExecutionView(project));
 assert.equal(actual.frozenBlueprint.subject.digest,project.clipMentorAnalysis!.production_copy_review!.content_digest);
 assert(actual.frozenBlueprint.packet.units[0].picture_plan.execution_plan.content.composition.detail.includes('measured_audio_bindings'));
}
const planning=await productionAuthorTaskData({...task,stage:'blueprint'},saved.cases[0].doc as unknown as import('../../src/editor/types').ProjectDoc);
assert.equal(planning.frozenBlueprint,null,'a teaching draft must not pretend to be a frozen executable plan');
assert(planning.goal.includes('不固定四组'));
{
 const {default:grouped}=await import('../../src/clipmentor/fixtures/grouped-registration-v1.json');
 const candidate=structuredClone(grouped) as unknown as ProjectDoc;
 const savedUnit=candidate.clipMentorAnalysis!.blueprint[0] as any;
 const internal=savedUnit.internal_review;
 internal[internal.current_picture_plan].phases[1].line_id='missing-copy-line';
 const result=await prepareProductionCopyReview({...task,stage:'copy_review',input:{...task.input,humanBlueprintReview:true}},
  candidate,'saved-picture',undefined,{kind:'opening_comparison',quote:'Confirmed opening comparison'},new AbortController().signal);
 assert('repair' in result && result.repair==='blueprint');
 assert.match(String(result.artifact.blueprint_structure_issue),/picture_plan_phase_line_invalid/);
 assert.match(String(result.artifact.blueprint_structure_issue),/opening_comparison_section_missing_or_duplicate/);
}
const checkDoc=structuredClone(saved.cases[0].doc) as unknown as import('../../src/editor/types').ProjectDoc;
const beforeCheck=JSON.stringify(checkDoc);
const requirements=['这么多人拍这款商品，为什么这支视频取得这个成绩？','用我提供的CTA，不自制商品卡'];
const checkSource=productionAuthorSelfCheckSource(checkDoc,await createProductionPreparation(checkDoc),requirements);
assert.deepEqual(checkSource.originalRequirements,requirements);
requirements[0]='external mutation';
assert.equal(checkSource.originalRequirements[0],'这么多人拍这款商品，为什么这支视频取得这个成绩？');
assert.equal(JSON.stringify(checkDoc),beforeCheck,'self-check projection cannot rewrite source or review');
const failedSourceDoc=structuredClone(checkDoc);
const originalRange=(await createProductionPreparation(checkDoc)).rawPacket.units[0].picture_plan!.original_source_ranges[0];
const failedEvidenceId='unselected-failed-speech';
failedSourceDoc.clipMentorAnalysis!.evidence.push({evidence_id:failedEvidenceId,kind:'original_claim',
 status:'candidate_unverified_speech',text:'Failed observation cannot be proof',call_status:'failed',
 source_range_seconds:[originalRange[0],originalRange[0]+.05],source_ids:[]});
const failedSourcePacket=await createProductionPreparation(failedSourceDoc);
assert(failedSourcePacket.rawPacket.source_evidence.some(e=>e.evidence_id===failedEvidenceId),'unselected original is present in the upstream context');
const filtered=productionAuthorSelfCheckSource(failedSourceDoc,failedSourcePacket,[],true);
assert(!filtered.blueprint.source_evidence.some(e=>e.evidence_id===failedEvidenceId));
assert(filtered.blueprint.units.every(u=>!u.source_context?.evidence_ids.includes(failedEvidenceId)));
assert(!filtered.sourceEvidence?.some(e=>e.evidence_id===failedEvidenceId));
{
 const preparation=await createProductionPreparation(checkDoc);
 const untouched=structuredClone(preparation.rawPacket.units[0]);
 untouched.unit_id='locked-first-group';
 preparation.rawPacket={...preparation.rawPacket,units:[untouched,...preparation.rawPacket.units]};
 const selected=preparation.rawPacket.units.at(-1)!.unit_id;
 const source=productionAuthorSelfCheckSource(checkDoc,preparation,[],true,[selected]);
 assert.deepEqual(source.blueprint.units.map(unit=>unit.unit_id),[selected]);
 assert.deepEqual(source.reportBinding.loaded_unit_ids,preparation.rawPacket.units.map(unit=>unit.unit_id));
 const frozen=preparation.rawPacket.units.filter(unit=>unit.unit_id!==selected);
 assert(frozen.length>0);
 for(const unit of frozen){
  const context=source.reportBinding.frozen_context?.find(entry=>entry.unit_id===unit.unit_id);
  assert.deepEqual(context?.lines,unit.lines.map(({line_id,narration_ms})=>({line_id,narration_ms})));
  assert.deepEqual(context?.phases,unit.picture_plan?.execution_plan?.content.phases);
 }
 const {teachingCaptionLines}=await import('./production-teaching-edits');
 const opening='Produk yang sama pun ada videonya. Kenapa video ini dapat 339.32k tontonan, 135 unit terjual dan Revenue RM5.31k? Jom tengok cara dia rakam.';
 const captions=teachingCaptionLines(opening);
 assert.equal(captions.join(' '),opening);
 assert(captions.some(line=>line.includes('135 unit')));
 assert(captions.some(line=>line.includes('339.32k tontonan')));
}
const {buildCopyTeachingReviewRequest}=await import('../../src/clipmentor/production-gate');
const reviewInput=JSON.stringify(buildCopyTeachingReviewRequest([{case_id:'isolation',packet:checkSource.blueprint}]));
assert(!reviewInput.includes('originalRequirements'),'author-check material cannot leak through the independent review projection');
const effectNames:string[]=[];
const selfCheckStage={effect:async(_kind:string,name:string)=>{effectNames.push(name);return {digest:'fixture',runId:'fixture',checks:[]};}} as unknown as import('./production-task').StageContext;
const preparedCheck=await createProductionPreparation(checkDoc);
await verifyAuthorSelfCheckRecovery(checkDoc, preparedCheck);
await verifyRegisteredRecruitmentPoster();
{
 const guide='S1 no-op recovery fixture';
 const panelSource={...productionAuthorSelfCheckSource(checkDoc,preparedCheck,[task.input.brief],true),
  panelTeachingReview:true,repairReview:[],unchangedReviewedDelivery:[]};
 const newRevision={...task,projectRevision:'changed-unrelated-project-metadata',repairContext:{
  blueprint_digest:preparedCheck.reviewed.subject.digest,author_self_check_source_digest:digestValue({source:panelSource,guide})}};
 const before=effectNames.length;
 await assert.rejects(checkProductionAuthorBlueprint(newRevision,selfCheckStage,checkDoc,preparedCheck,guide,[],undefined,true),/蓝图返修未改变送审内容/);
 assert.equal(effectNames.length,before,'a different project revision alone cannot spend another author call');
}
for(const [currentRequirements,guide] of [[['原始要求'],'guide'],[['原始要求'],'guide'],[['更新要求'],'guide'],[['更新要求'],'updated-guide']] as const){
 await checkProductionAuthorBlueprint(task,selfCheckStage,checkDoc,preparedCheck,guide,[...currentRequirements]);
}
assert.equal(effectNames[0],effectNames[1],'identical self-check inputs reuse the same counted operation');
assert.notEqual(effectNames[1],effectNames[2],'changed original requirements cannot reuse a completed self-check');
assert.notEqual(effectNames[2],effectNames[3],'changed self-check criteria cannot reuse a completed self-check');
await checkProductionAuthorBlueprint({...task,input:{...task.input,brief:'Changed original business request'}},selfCheckStage,checkDoc,preparedCheck,'updated-guide',['更新要求']);
assert.notEqual(effectNames[3],effectNames[4],'the original task request is part of the self-check binding even without visual criteria');
const panelPlanning=await productionAuthorTaskData({...task,stage:'blueprint',input:{...task.input,panelDelivery:{
 productAssetId:'product',productAssetHash:'a'.repeat(64),salesAssetId:'sales',ctaAssetId:'cta',ctaAssetHash:'b'.repeat(64),
}}},saved.cases[0].doc as unknown as import('../../src/editor/types').ProjectDoc);
assert.match(panelPlanning.deliveryRequirements!.instructions,/默认 layout=\{kind:recruitment_card/);
assert.match(panelPlanning.deliveryRequirements!.instructions,/原海报整图等比适配，不自制替代卡/);
assert.match(panelPlanning.deliveryRequirements!.instructions,/只有本项目原话明确要求分裁时/);
assert.match(panelPlanning.deliveryRequirements!.instructions,/参照只比较构图，不作为上屏素材或本项目业绩事实/);
const firstGlanceTask:ProductionTask={...task,stage:'analysis',input:{...task.input,panelDelivery:{
 productAssetId:'product',productAssetHash:'a'.repeat(64),salesAssetId:'sales',ctaAssetId:'cta',ctaAssetHash:'b'.repeat(64),
 firstGlanceWriting:true,blueprintQuality:'v1',
},blueprintGeneration:{qualityRules:'v1',visualReview:'candidate-frames-v1'}}};
const firstGlanceDoc=projectDoc(1080,1920);
const firstGlanceInput=await productionAuthorTaskData(firstGlanceTask,firstGlanceDoc,{policy:null,references:[]});
assert.equal(firstGlanceInput.analysisRegistration,undefined,'paused tasks retain their original registration contract');
const singleRegistration=await productionAuthorTaskData({...firstGlanceTask,input:{...firstGlanceTask.input,
 blueprintGeneration:{...firstGlanceTask.input.blueprintGeneration!,analysisRegistration:'source-breakdown-v1'}}},firstGlanceDoc,{policy:null,references:[]});
assert.match(singleRegistration.analysisRegistration??'',/set_source_breakdown 一次提交/);
assert.match(firstGlanceInput.narrationBrief!.instruction,/用本组主讲点的 teaching_basis\.connection 写 first_glance/u);
assert.match(firstGlanceInput.narrationBrief!.instruction,/分别说清看哪里、用来判断什么/u);
assert.match(firstGlanceInput.narrationBrief!.instruction,/引出问题、揭晓商品和建立选项参照/u);
assert.match(firstGlanceInput.narrationBrief!.instruction,/区分被比较的对象与共同参照/u);
assert.match(firstGlanceInput.narrationBrief!.instruction,/原片只能让人尝试观察时，保留这个限度/u);
const firstGlanceCopy=await productionAuthorTaskData({...firstGlanceTask,stage:'blueprint',input:{...firstGlanceTask.input,
 panelDelivery:{...firstGlanceTask.input.panelDelivery!,audience:'new_contact'}}},firstGlanceDoc,{policy:null,references:[]});
assert.match(firstGlanceCopy.narrationBrief!.instruction,/讲解回看要分别给出这两个对象/u);
const editorialTask:ProductionTask={...firstGlanceTask,stage:'blueprint',input:{...firstGlanceTask.input,
 blueprintGeneration:{...firstGlanceTask.input.blueprintGeneration!,spokenReview:'three-layers-v3'}}};
const lineEditTask:ProductionTask={...editorialTask,input:{...editorialTask.input,panelDelivery:{...editorialTask.input.panelDelivery!,audience:'new_contact'},
 blueprintGeneration:{...editorialTask.input.blueprintGeneration!,spokenReview:'three-layers-v4'}}};
const lineEditInput=await productionAuthorTaskData(lineEditTask,firstGlanceDoc,{policy:null,references:[],firstCopy:true});
assert.doesNotMatch(JSON.stringify(lineEditInput),/用第三人称讲她选了什么镜头|讲解写 creatorLesson：原作者选什么镜头|口播以简明第三人称解释取舍/u);
assert.match(spokenWritingDirection(lineEditTask,false),/拿掉/u);
assert.equal(spokenWritingDirection(lineEditTask,false,[{action:'set_picture_plan'}]),'');
// Older analysis can combine the source choice and our editing plan in the same string.
{
 const {default:fixture}=await import('./fixtures/judydoll-teaching-baseline-r9.json');
 const analysis={...structuredClone(fixture),schema_version:1,analysis_id:'speech-test',revision:1,
  audit:[],reviews:[]} as unknown as NonNullable<ProjectDoc['clipMentorAnalysis']>;
 const baseline=analysis.source_breakdown!;
 const point=baseline.points.find(point=>point.role==='primary')!;
 const unit=baseline.units.find(unit=>unit.coverage.some(c=>c.point_id===point.point_id&&c.treatment==='explain'))!;
 const choice='按部位保留工具落点短动态；用独立总览定位，不把片段拼成一次刷涂。',payoff='观众知道下手在哪一带',limit='只能辨认区域';
 unit.teaching_selection={decision:choice,first_glance:payoff,omission_loss:'少学按部位选短镜头'} as typeof unit.teaching_selection;
 point.teaching_basis={...point.teaching_basis,method:'近拍',connection:payoff,selling_point:'可区分落点',
  claim_limit:limit,must_capture:'能认出工具和脸部位置',evidence_ids:baseline.segments.find(s=>point.segment_ids.includes(s.segment_id))!.visible_evidence_ids} as typeof point.teaching_basis;
 const doc={...firstGlanceDoc,clipMentorAnalysis:analysis};
 const task={...lineEditTask,input:{...lineEditTask.input,
  panelDelivery:{...lineEditTask.input.panelDelivery!,creatorQuality:'v1',editorialPolicy:'exemplar-v1'} as const,
  blueprintGeneration:{...lineEditTask.input.blueprintGeneration!,creatorRules:'creator-teaching-v3',spokenReview:'three-layers-v5'} as const}};
 const writer=await productionAuthorTaskData(task,doc,{policy:null,references:[],firstCopy:true});
 const handoff=writer.narrationBrief!.groups.find(group=>group.unit_id===unit.unit_id)!;
 assert('buyerQuestions' in handoff&&handoff.buyerQuestions);
 assert(writer.teachingPresentation && typeof writer.teachingPresentation==='object' && 'groups' in writer.teachingPresentation);
 const picture=writer.teachingPresentation.groups.find(group=>group.unit_id===unit.unit_id)!;
 assert(!('picturePlan' in handoff));
 assert(!('teachingDecision' in handoff),'the historical editing plan must not become a spoken takeaway');
 assert.equal(picture.picturePlan.choice,choice);
 assert.equal(handoff.omission_loss,'少学按部位选短镜头');
 assert(handoff.buyerQuestions.some(q=>q.teachingQuestion===point.teaching_question));
 const regular=await productionAuthorTaskData(task,doc,{policy:null,references:[]});
 const visual=regular.narrationBrief!.groups.find(group=>group.unit_id===unit.unit_id)!;
 assert(!('picturePlan' in visual));
 assert(regular.teachingPresentation && 'groups' in regular.teachingPresentation);
 assert.equal(regular.teachingPresentation.groups.find(g=>g.unit_id===unit.unit_id)?.picturePlan.choice,choice);
 assert.deepEqual(visual.buyerQuestions,handoff.buyerQuestions);
 assert(!('teachingDecision' in visual));
 assert(!JSON.stringify(handoff).includes(choice));
 assert.equal(picture.first_glance,payoff);
 assert(handoff.buyerQuestions.some(q=>q.point_id===point.point_id&&q.question===point.buying_concern));
 const evidence=picture.picturePlan.evidence.find(d=>d.point_id===point.point_id)!;
 assert.equal(evidence.mustCapture,point.teaching_basis.must_capture);
 assert.equal(evidence.claimLimit,limit);
 assert.equal(writer.creatorQuality,undefined);
 assert.equal(writer.teachingExemplars,undefined);
 assert.equal(writer.narrationBrief!.compositionRule,undefined);
 assert.equal(spokenWritingDirection(task,false,[{action:'set_picture_plan'}]),'');
 // The first writer gets the registered channels in the time range that owns them.
 assert(!('sourceSegments' in handoff),'a paused v5 task retains its author input');
 const segment=baseline.segments.find(s=>s.segment_id===unit.explanation_segment_ids[0])!;
 const [start,end]=segment.source_range_seconds;
 segment.inventory={function:'回应',emphasis:[],tracks:{picture:'持瓶人',captions:'BAPAK WANGI',speech:'unknown',sound:'unknown'}};
 analysis.source_transcription=undefined;
 analysis.transcripts=[{source_id:'local-asr:'+analysis.source.sourceContentHash,provider:'whisper.cpp',origin:'local_source_segments',
  status:'machine_transcript_not_independently_listened',words:[
   {text:'candidate words',start_seconds:start,end_seconds:start+0.1},
   {text:'next segment',start_seconds:end,end_seconds:end}]}];
 const scopedTask={...task,input:{...task.input,sourceAssetId:analysis.source.asset_id,
  blueprintGeneration:{...task.input.blueprintGeneration,authorEvidence:'scoped-source-v1' as const}}};
 const sourceAsset={id:analysis.source.asset_id,kind:'video',name:'fixture source',src:'/media/uploads/fixture.mp4',
  sourceContentHash:analysis.source.sourceContentHash!} as ProjectDoc['assets'][number];
 doc.assets=[sourceAsset];
 const currentInput=()=>productionAuthorTaskData(scopedTask,doc,{policy:null,references:[],firstCopy:true});
 const scoped=await currentInput();
 const scopedGroup=scoped.narrationBrief!.groups.find(g=>g.unit_id===unit.unit_id);
 assert(scopedGroup&&'sourceSegments' in scopedGroup&&scopedGroup.sourceSegments,'missing channel evidence at the writer entry');
 assert.equal(scopedGroup.omission_loss,undefined);
 assert(scoped.teachingPresentation && 'groups' in scoped.teachingPresentation);
 const scopedPicture=scoped.teachingPresentation.groups.find(g=>g.unit_id===unit.unit_id)!;
 assert.equal(scopedPicture.picturePlan.omission_loss,unit.teaching_selection!.omission_loss);
 assert.equal(scopedPicture.first_glance,payoff,'a distinct visual reference remains available');
 assert.deepEqual(scopedGroup.buyerQuestions,handoff.buyerQuestions);
 const note=scopedGroup.sourceSegments.find(note=>note.segment_id===segment.segment_id)!;
 assert.deepEqual(note.analysisTracks,segment.inventory.tracks);
 assert.deepEqual(note.machineTranscripts[0].passages,[{text:'candidate words',range:[start,start+0.1]}]);
 assert.equal(note.machineTranscripts[0].status,'machine_transcript_not_independently_listened');
 // A partial scope may cut through a segment. Only exact, in-scope records can travel.
 const {writingSourceSegments}=await import('./production-source-evidence');
 const {teachingSourceEvidence}=await import('../../src/clipmentor/teaching-source-evidence');
 const scope=structuredClone(analysis), part=scope.source_breakdown!.segments.find(s=>s.segment_id===segment.segment_id)!;
 scope.source_breakdown!.review_scope={kind:'local_ranges',instruction:'inspect two excerpts',source_ranges:[[start,start+0.15],[start+0.4,start+0.6]]};
 scope.transcripts[0].words.push({text:'other excerpt',start_seconds:start+0.4,end_seconds:start+0.6},
  {text:'outside',start_seconds:start+0.16,end_seconds:start+0.3});
 for(const [source_id,status] of [['local-asr:other-file','completed'],['failed-stream','failed']]){
  scope.transcripts.push({...scope.transcripts[0],source_id,status});
  const id='stale-'+status;
  scope.evidence.push({evidence_id:id,kind:'original_claim',source_ids:[source_id],supporting_evidence_ids:[],
   text:'cannot use',status:'candidate_unverified_speech',source_range_seconds:[start,start+0.1]});
  part.claim_evidence_ids.push(id);
 }
 const partial=writingSourceSegments(scope,teachingSourceEvidence(scope)).get(part.segment_id)!;
 const adjacent=structuredClone(scope);
 adjacent.source_breakdown!.review_scope={kind:'local_ranges',instruction:'two adjacent excerpts',source_ranges:[[start,start+0.05],[start+0.05,end]]};
 const joined=writingSourceSegments(adjacent,teachingSourceEvidence(adjacent)).get(part.segment_id)!;
 assert.deepEqual(joined.analysisTracks,segment.inventory.tracks);
 assert(joined.machineTranscripts[0].passages.some(word=>word.text==='candidate words'));

 assert.equal(partial.analysisTracks,undefined);
 assert.equal(partial.registeredClaims.some(c=>c.text==='cannot use'),false);
 assert.deepEqual(partial.machineTranscripts.map(stream=>stream.passages.map(p=>p.text)),[['candidate words','other excerpt']]);
 // The host saves the same ASR operation under its operation ID and its transcript ID.
 const asr=structuredClone(scope.transcripts[0]);asr.source_id='asr:current-operation';
 scope.transcripts.push(asr);
 scope.source_transcription={operation_id:'current-operation',source_hash:scope.source.sourceContentHash,
  model:'fun-asr-flash-2026-06-15',status:'completed',words:asr.words} as NonNullable<NonNullable<ProjectDoc['clipMentorAnalysis']>['source_transcription']>;
 scope.evidence.push({...scope.evidence.at(-1)!,evidence_id:'from-current-asr',source_ids:[asr.source_id],text:'actual ASR candidate'});
 part.claim_evidence_ids.push('from-current-asr');
 const claims=()=>writingSourceSegments(scope,teachingSourceEvidence(scope)).get(part.segment_id)?.registeredClaims??[];
 assert(claims().some(c=>c.text==='actual ASR candidate'));
 scope.source_transcription!.source_hash='other-asset';
 assert(!claims().some(c=>c.text==='actual ASR candidate'));
 sourceAsset.sourceContentHash='different-source-with-same-id';
 const staleWriter=await currentInput();
 assert(staleWriter.narrationBrief!.groups.every(g=>!('sourceSegments' in g)));
 const analyst=await productionAuthorTaskData({...task,stage:'analysis'},doc,{policy:null,references:[]});
 assert(analyst.creatorQuality?.groups?.length);
 assert(analyst.teachingExemplars);
}
const editorialDirection=spokenWritingDirection(editorialTask,false);
assert.match(editorialDirection,/最容易错过什么/u);
assert.equal(spokenWritingDirection(editorialTask,false,[{action:'set_copy_candidate'}]),editorialDirection);
assert.equal(spokenWritingDirection(editorialTask,false,[{action:'set_picture_plan'}]),'');
assert.equal(spokenWritingDirection(editorialTask,true),'');
assert.equal(spokenWritingDirection({...editorialTask,stage:'edit'},false),'');
assert.equal(spokenWritingDirection({...editorialTask,input:firstGlanceTask.input},false),'');
assert.match(firstGlanceInput.narrationBrief!.instruction,/teaching_selection\.hook_curiosity 写 \{point_id,question\}/u);
assert.deepEqual(firstGlanceInput.narrationBrief!.groups,[],'fresh analysis must not import another source\'s teaching choices');
const legacyFirstGlanceInput=await productionAuthorTaskData({...firstGlanceTask,input:{
 ...firstGlanceTask.input,blueprintGeneration:{qualityRules:'v1'},
}},firstGlanceDoc,{policy:null,references:[]});
assert.match(legacyFirstGlanceInput.narrationBrief!.instruction,/^先按原片为每组选定拍法、效果和删去的损失。/u);
assert.doesNotMatch(legacyFirstGlanceInput.narrationBrief!.instruction,/teaching_basis\.connection/u);
// The actual task-message entry must reject a wrong canvas before preparing a handoff.
const wrongCanvas=structuredClone(checkDoc);wrongCanvas.timelines[0].width=1920;wrongCanvas.timelines[0].height=1080;
const formatTask={...task,input:{...task.input,panelDelivery:{productAssetId:'p',salesAssetId:'s',ctaAssetId:'c'}}} as typeof task;
await assert.rejects(productionAuthorTaskData(formatTask,wrongCanvas),/clipmentor_output_canvas_mismatch/);
await productionAuthorTaskData(task,wrongCanvas); // Generic editor tasks are not forced into the panel's product format.
const boundReflow={...formatTask,projectRevision:'exact-old',repairContext:{canvas_reflow:{project_revision:'exact-old',project_digest:digestValue(wrongCanvas),target_width:720,target_height:1280}}};
assert(isBoundCanvasReflow(boundReflow,wrongCanvas));
await productionAuthorTaskData(boundReflow,wrongCanvas);
for(const bad of [{...boundReflow,stage:'export'},{...boundReflow,projectRevision:'other'},{...boundReflow,repairContext:{canvas_reflow:{...boundReflow.repairContext.canvas_reflow,target_width:1280}}}])
 assert.equal(isBoundCanvasReflow(bad as typeof task,wrongCanvas),false);
assert.equal(isBoundCanvasReflow(boundReflow,{...wrongCanvas,activeTimelineId:'other'}),false);
const geometry=structuredClone(wrongCanvas);geometry.timelines[0].width=720;geometry.timelines[0].height=1280;
assertCanvasReflowPreservation(wrongCanvas,geometry);
for(const bad of [(()=>{const d=structuredClone(geometry);d.assets[0].src='/different';return d;})(),
 (()=>{const d=structuredClone(geometry);d.clipMentorAnalysis!.revision++;return d;})()])assert.throws(()=>assertCanvasReflowPreservation(wrongCanvas,bad));
const reflowItems=projectDoc();reflowItems.timelines[0].items=[{id:'t',kind:'text',startFrame:0,durationInFrames:30,track:'track-v1',props:{text:'Frozen copy',fontSize:32}},
 {id:'a',kind:'audio',startFrame:0,durationInFrames:30,track:'track-a',src:'/voice.mp3',volume:1}] as never;
const newGeometry=structuredClone(reflowItems);newGeometry.timelines[0].width=720;newGeometry.timelines[0].height=1280;
newGeometry.timelines[0].items[0].props!.fontSize=40;newGeometry.timelines[0].items[0].props!.paddingX=60;
assertCanvasReflowPreservation(reflowItems,newGeometry);
for(const edit of [(d:typeof newGeometry)=>{d.timelines[0].items[0].props!.text='Rewritten';},
 (d:typeof newGeometry)=>{d.timelines[0].items[1].volume=0;},(d:typeof newGeometry)=>{d.timelines[0].items[0].startFrame++;}]){
 const invalid=structuredClone(newGeometry);edit(invalid);assert.throws(()=>assertCanvasReflowPreservation(reflowItems,invalid));
}
console.log('production worker actual message: two saved plans, subject digests and complete picture/audio instructions survive serialization; draft stage remains separate; no provider requests');

for(const name of ['revise_clipmentor_analysis','submit_voice','observe_clipmentor_source_video'])assert.equal(productionStageToolAllowed('edit',name),false);
assert.equal(productionStageToolAllowed('blueprint','revise_clipmentor_analysis'),true);assert.equal(productionStageToolAllowed('edit','edit_item'),true);


const {validateAuthorSelfCheck,readAuthorCheckAttachment,recoveredAuthorChecks,runAuthorSelfCheckWithFormatRetry,selectAuthorSelfCheckReceipt}=await import('./production-author-self-check');
const source={currentLine:'Perhatikan warna di tangan'};
const checks=Array.from({length:7},(_,index)=>({id:`S${index+1}`,status:'ok',reference:'warna di tangan',reason:'对应当前口播及手背演示'}));
assert.equal(validateAuthorSelfCheck(JSON.stringify(checks),source).length,7);
const damagedReceipt=checks.map(row=>row.id==='S5'?{...row,reference:['僅看','Dentro']}:row);
assert.throws(()=>validateAuthorSelfCheck(JSON.stringify(damagedReceipt),source),error=>{
 const result=error as {issues?:{field:string;value?:string}[];checks?:{id:string}[]};
 assert.deepEqual(result.issues?.map(issue=>[issue.field,issue.value]),[['S5.reference[0]','僅看'],['S5.reference[1]','Dentro']]);
 assert(result.checks?.some(check=>check.id==='S7'),'an independent business caution must remain readable');
 return true;
});
const multipleReferences=[{...checks[0],status:'fix',reference:['Perhatikan warna','warna di tangan']},...checks.slice(1)];
assert.deepEqual(validateAuthorSelfCheck(JSON.stringify(multipleReferences),source)[0],multipleReferences[0]);
const selectableSource={blueprint:{units:[{lines:[{narration_ms:source.currentLine}]}]}};
const picked=checks.map(({reference:_,...check})=>({...check,reference_ids:['blueprint.units.0.lines.0.narration_ms']}));
assert.equal(readAuthorCheckAttachment(JSON.stringify(picked),selectableSource,true).checks[4]?.reference instanceof Array,true);
const injected=picked.map(check=>check.id==='S5'?{...check,reference_ids:['僅看','Dentro']}:check);
const partial=readAuthorCheckAttachment(JSON.stringify(injected),selectableSource,true);
assert.equal(partial.checks.length,6);
assert.deepEqual(partial.referenceIssues?.map(issue=>issue.value),['僅看','Dentro']);
{
 const line={line_id:'line-a',narration_ms:source.currentLine,caption_lines:['Perhatikan','warna di tangan'],labels:['02']};
 const a={unit_id:'group-a',lines:[line],points:[]};
 const b={unit_id:'group-b',lines:[{...line,line_id:'line-b'}],points:[]};
 const material={blueprint:{units:[a,b]},repairReview:[{finding_id:'finding-a',unit_id:a.unit_id,current:a}]};
 const reply=(pick:string)=>picked.map(row=>row.id==='S2'?{...row,repair_resolutions:[{
  finding_id:'finding-a',status:'resolved',reference_ids:[pick],reason:'Current passage checked',
 }]}:row);
 for(const field of ['caption_lines.1','labels.0'])
  assert.equal(readAuthorCheckAttachment(JSON.stringify(reply(`blueprint.units.0.lines.0.${field}`)),material,true).referenceIssues,undefined);
 for(const field of ['narration_ms','labels.0']){
  const crossGroup=readAuthorCheckAttachment(JSON.stringify(reply(`blueprint.units.1.lines.0.${field}`)),material,true);
  assert.equal(crossGroup.referenceIssues?.[0].field,'S2.repair_resolutions.finding-a.reference_ids[0]');
  assert(!crossGroup.checks.some(row=>row.id==='S2'));
 }
}
{
 const incomplete=(hold:boolean)=>readAuthorCheckAttachment(JSON.stringify(injected.map(row=>row.id==='S7'&&hold
  ?{...row,status:'unresolved',reason:'Original ending terms need confirmation.'}:row)),selectableSource,true).checks;
 const first=incomplete(true),retry=incomplete(false);
 const original=structuredClone(first);
 assert.equal(recoveredAuthorChecks(first,retry).find(row=>row.id==='S7')?.status,'unresolved');
 assert.equal(recoveredAuthorChecks(first,retry.filter(row=>row.id!=='S7')).find(row=>row.id==='S7')?.status,'unresolved');
 assert.equal(recoveredAuthorChecks(retry,first).find(row=>row.id==='S7')?.status,'unresolved');
 assert.equal(recoveredAuthorChecks(retry,retry).find(row=>row.id==='S7')?.status,'ok');
 assert.deepEqual(first,original);
}
// Reduced replay of JUDYDOLL v3-8fed2080. The first group names
// visible actions correctly but never teaches the hook-to-product handoff.
{
 const ranges:[[number,number],[number,number],[number,number]]=[[0,29],[29,45.28],[45.28,67.33]];
 const ids=['U-01','U-02','U-03'];
 const evidence=['先看上脸和人物反应，再举盘，两盘同框','盘和刷头同框，随后鼻侧出现棕色','双盘同框，接着用侧脸给人看高光'];
 const copy=['Dia rapatkan wajah ke kamera.','Penonton boleh nampak sepekat mana warna pada sisi hidung.','Kedua-dua palet ditunjukkan bersama supaya beza warna mudah dilihat.'];
 const blueprint={
  source_evidence:[...ids.map((_,i)=>({evidence_id:'raw-'+i,observation:'[visible_action; candidate] '+evidence[i],time_seconds:[ranges[i][0]+1]})),
   {evidence_id:'why',observation:'[expression_analysis_not_verified_causal_effect; candidate] 显示了卖点',time_seconds:[2]},
   {evidence_id:'bare-frame',observation:'[source_frame; frame_extracted_not_interpreted] Source frame extracted and returned; interpretation pending',time_seconds:[2]}],
  units:ids.map((unit_id,i)=>({unit_id,source_context:{evidence_ids:['raw-0','raw-1','raw-2','why','bare-frame']},
   lines:[{line_id:'L'+i,narration_ms:copy[i],caption_lines:[copy[i]],labels:[]}],points:[],
   picture_plan:{original_source_ranges:[ranges[i]],line_source_ranges:[]}})),
 };
 const panelSource={panelTeachingReview:true,blueprint};
 const rows=ids.map((unit_id,i)=>({unit_id,status:'ok',source_role:evidence[i],source_evidence_ids:['raw-'+i],
  takeaway:['用上脸效果和反应抓注意，亮出两盘引出比较','近拍显色让买家自己判断颜色深浅','同框让买家比较两盘色差'][i],reason:'对照本组现行口播',
  delivered:{line_id:'L'+i,quote:copy[i]}}));
 const result=(teaching_units:unknown)=>validateAuthorSelfCheck(JSON.stringify([
  {...checks[0],reference:copy[0],teaching_units},
  ...checks.slice(1).map(check=>({...check,reference:copy[0]})),
 ]),panelSource)[0];
 const bad=structuredClone(rows);bad[0].status='fix';bad[0].reason='讲解只有靠近镜头，漏掉用效果抓注意再引出双盘比较';
 assert.equal(result(bad).status,'fix','an aggregate ok cannot overrule a rejected JUDYDOLL group');
 assert.equal(result([{...rows[0],delivered:[rows[0].delivered]},...rows.slice(1)]).status,'ok');
 assert.throws(()=>result([{...rows[0],delivered:[rows[0].delivered,rows[1].delivered]},...rows.slice(1)]),/invalid:S1:teaching_unit=U-01/);
 assert.throws(()=>result([{...rows[0],delivered:[rows[1].delivered]},...rows.slice(1)]),/invalid:S1:teaching_unit=U-01/);
 assert.throws(()=>result(undefined),/invalid:S1/,'seven valid generic answers still leave every group unchecked');
 assert.throws(()=>result([rows[1],rows[1],rows[2]]),/invalid:S1:teaching_unit=U-01/);
 assert.throws(()=>result([{...rows[0],source_evidence_ids:['why']},...rows.slice(1)]),/invalid:S1:teaching_unit=U-01/);
 assert.throws(()=>result([{...rows[0],source_evidence_ids:['bare-frame']},...rows.slice(1)]),/invalid:S1:teaching_unit=U-01/);
 assert.throws(()=>result([{...rows[0],source_evidence_ids:['raw-1']},...rows.slice(1)]),/invalid:S1:teaching_unit=U-01/);
 assert.throws(()=>result([{...rows[0],delivered:rows[1].delivered},...rows.slice(1)]),/invalid:S1:teaching_unit=U-01/);
 assert.throws(()=>result([{...rows[0],delivered:{line_id:'L0',quote:rows[0].takeaway}},...rows.slice(1)]),/invalid:S1:teaching_unit=U-01/);
 const unknown={...rows[0],status:'unresolved',delivered:undefined,source_evidence_ids:[]};
 assert.equal(result([unknown,...rows.slice(1)]).status,'unresolved');
 const corrected='Dia tunjuk hasil pada wajah dulu, kemudian tunjuk dua palet untuk buka perbandingan.';
 blueprint.units[0].lines[0].narration_ms=corrected;
 blueprint.units[0].lines[0].caption_lines=[corrected];
 copy[0]=corrected;
 assert.equal(result([{...rows[0],delivered:{line_id:'L0',quote:corrected}},...rows.slice(1)]).status,'ok');
 const related=structuredClone(panelSource) as {panelTeachingReview:boolean;blueprint:TeachingPacket};
 related.blueprint.units[0].points=[{point_id:'P0',role:'primary',question:rows[0].takeaway,evidence_ids:['raw-0'],
  teaching_basis:{selling_point:'上脸效果',method:'先展示上脸结果',connection:'用上脸差异引出选盘的理由',evidence_ids:['raw-0']}}];
 related.blueprint.units[0].lines[0].point_ids=['P0'];
 related.blueprint.units[0].source_context!.evidence_ids.push('in-group-other');
 related.blueprint.source_evidence.push({evidence_id:'in-group-other',observation:'[visible_action; candidate] 刷子放在桌上',time_seconds:[2]});
 const relatedResult=(id:string)=>validateAuthorSelfCheck(JSON.stringify([
  {...checks[0],reference:corrected,teaching_units:[{...rows[0],source_evidence_ids:[id],delivered:{line_id:'L0',quote:corrected}},...rows.slice(1)]},
  ...checks.slice(1).map(check=>({...check,reference:corrected})),
 ]),related)[0];
 assert.equal(relatedResult('raw-0').status,'ok');
 assert.throws(()=>relatedResult('in-group-other'),/invalid:S1:teaching_unit=U-01/,'a same-window action cannot stand in for the selected teaching evidence');
 const strictPanel={...related,editorialPolicy:'exemplar-v1'};
 const strictRows=[{...checks[0],reference:corrected,teaching_units:[{...rows[0],status:'fix',delivered:undefined},...rows.slice(1)]},
  ...checks.slice(1).map(check=>({...check,reference:corrected}))];
 const strictChecks=validateAuthorSelfCheck(JSON.stringify(strictRows),strictPanel);
 assert.equal(strictChecks.find(check=>check.id==='S1')?.status,'fix','preserve the original author opinion');
 assert.deepEqual(blockingAuthorBlueprintChecks(strictChecks,true),[]);
 assert.equal(blockingAuthorBlueprintChecks(strictChecks,false)[0].id,'S1');
 assert.deepEqual(validateAuthorSelfCheck(JSON.stringify(strictRows.slice(1)),strictPanel).map(check=>check.id),['S2','S3','S4','S5','S6','S7']);
 const labelOnly={...rows[0],delivered:{line_id:'L0',quote:'仅有短标'}};
 strictPanel.blueprint.units[0].lines[0].labels=['仅有短标'];
 const invalidS1={...strictRows[0],teaching_units:[labelOnly,...rows.slice(1)]};
 assert(!validateAuthorSelfCheck(JSON.stringify([invalidS1,...strictRows.slice(1)]),strictPanel).some(check=>check.id==='S1'));
 const strictS2Fix=strictChecks.map(check=>check.id==='S2'?{...check,status:'fix' as const}:check);
 assert.deepEqual(blockingAuthorBlueprintChecks(strictS2Fix,true).map(check=>check.id),['S2']);
 const visual=structuredClone(panelSource) as {panelTeachingReview:boolean;blueprint:TeachingPacket};
 visual.blueprint.units[0].points=[{point_id:'P0',role:'primary',question:rows[0].takeaway,evidence_ids:['raw-0','bare-frame'],
  treatment:'visual_only',visual_evidence:[{segment_id:'S0',phase:'explanation',source_range_seconds:[0,4],evidence_ids:['raw-0','bare-frame']}]}];
 visual.blueprint.units[0].picture_plan!.line_source_ranges=[{line_id:'L0',source_range_seconds:[0,4],
  context_source_ranges:[{segment_id:'S0',source_range_seconds:[1,1],purpose:'当前明确选中的静帧'}]}];
 const visualResult=(evidence_id:string,source_seconds:number)=>validateAuthorSelfCheck(JSON.stringify([
  {...checks[0],reference:corrected,teaching_units:[{...rows[0],delivered:{evidence_id,source_seconds}},...rows.slice(1)]},
  ...checks.slice(1).map(check=>({...check,reference:corrected})),
 ]),visual)[0];
 assert.equal(visualResult('raw-0',1).status,'ok','deliberately selected exact still remains usable');
 assert.throws(()=>visualResult('raw-0',1+1/30),/invalid:S1:teaching_unit=U-01/);
 assert.throws(()=>visualResult('bare-frame',2),/invalid:S1:teaching_unit=U-01/);
 console.log('JUDYDOLL replay: checked source role and same-unit delivery, caught fake aggregate, omission, wrong group and author-note citations');
}
const translatedLabels={...source,labels:['较浅','较深','06'],note:'请比较颜色深浅'};
const labelReferences=[...checks.slice(0,2),{...checks[2],reference:['较浅','较深','06']},...checks.slice(3)];
assert.deepEqual(validateAuthorSelfCheck(JSON.stringify(labelReferences),translatedLabels)[2],labelReferences[2]);
for(const reference of ['深浅','较浓','较','  ']){
 assert.throws(()=>validateAuthorSelfCheck(JSON.stringify([{...checks[0],reference},...checks.slice(1)]),translatedLabels),/invalid:S1/);
}
for(const reference of [[],['warna di tangan','虚构的文稿'],['warna di tangan',{}],Array(25).fill('warna di tangan')]){
 assert.throws(()=>validateAuthorSelfCheck(JSON.stringify([{...checks[0],reference},...checks.slice(1)]),source),/invalid:S1/);
}
assert.throws(()=>validateAuthorSelfCheck(JSON.stringify(checks.slice(0,6)),source),/incomplete/);
assert.throws(()=>validateAuthorSelfCheck(JSON.stringify([{...checks[0],reference:'虚构的文稿'},...checks.slice(1)]),source),/invalid:S1/);
assert.throws(()=>validateAuthorSelfCheck(JSON.stringify([{...checks[0],id:'S2'},...checks.slice(1)]),source),/invalid:S1/);
const formatAttempts:(string|undefined)[]=[];
const corrected=await runAuthorSelfCheckWithFormatRetry(async error=>{
 formatAttempts.push(error);
 return validateAuthorSelfCheck(error?JSON.stringify(multipleReferences):'{bad json',source);
});
assert.deepEqual(formatAttempts,[undefined,'blueprint_author_self_check_invalid_json']);
assert.equal(corrected[0].status,'fix','format recovery cannot turn a content finding into approval');
let malformedAttempts=0;
await assert.rejects(runAuthorSelfCheckWithFormatRetry(async()=>{
 malformedAttempts++;return validateAuthorSelfCheck('[]',source);
}),/incomplete/);
assert.equal(malformedAttempts,2);
let transportAttempts=0;
await assert.rejects(runAuthorSelfCheckWithFormatRetry(async()=>{
 transportAttempts++;throw new Error('unknown transport outcome');
}),/unknown transport outcome/);
assert.equal(transportAttempts,1);
const selfCheckTask={projectId:'project',taskId:'production',updatedAt:110,input:{author:{model:'fixture'}}} as import('./production-task').ProductionTask;
const lateReceipt={
 version:1,runId:'reserved-operation',projectId:'project',status:'completed',askOnly:true,backend:'api',modelId:'fixture',
 userInputDigest:'same-blueprint',userInputPreview:'',createdAt:105,updatedAt:140,context:{transportStatus:'completed'},
 artifactIds:[],checkpointIds:[],proposalIds:[],events:[],
} satisfies import('../../src/persist/agentRuntimeTypes').AgentRunRecord;
assert.deepEqual(selectAuthorSelfCheckReceipt([lateReceipt],selfCheckTask,'reserved-operation','same-blueprint',100,false),{run:lateReceipt,exact:true});
assert.equal(selectAuthorSelfCheckReceipt([lateReceipt],selfCheckTask,'other-operation','same-blueprint',100,true),undefined);
assert.equal(selectAuthorSelfCheckReceipt([lateReceipt],selfCheckTask,'reserved-operation','different-blueprint',100,true),undefined);
assert.equal(selectAuthorSelfCheckReceipt([{...lateReceipt,projectId:'other-project'}],selfCheckTask,'reserved-operation','same-blueprint',100,true),undefined);

for(const stage of ['analysis','blueprint','audio'] as const)
 for(const tool of ['edit_item','clear_timeline','set_aspect_ratio','submit_render_job'])
  assert.equal(productionStageToolAllowed(stage,tool),false);
assert.equal(productionStageToolAllowed('blueprint','submit_voice'),false);
assert.equal(productionStageToolAllowed('audio','submit_voice'),true);
assert.equal(productionStageToolAllowed('analysis','load_skill'),true);
assert.equal(productionStageToolAllowed('blueprint','observe_clipmentor_source_video'),true);

const {importProductionSourceEvidence}=await import('./production-source-evidence');
const evidenceDoc=structuredClone(saved.cases[0].doc) as unknown as import('../../src/editor/types').ProjectDoc;
const evidenceAnalysis=evidenceDoc.clipMentorAnalysis!;
const evidenceUnit=evidenceAnalysis.source_breakdown!.units[0];
const evidenceSegment=evidenceAnalysis.source_breakdown!.segments.find(segment=>evidenceUnit.original_segment_ids.includes(segment.segment_id))!;
const [evidenceStart,evidenceEnd]=evidenceSegment.source_range_seconds;
const evidenceSourceHash=evidenceAnalysis.source.sourceContentHash!;
const syntheticReceipt={
 operationId:'fixture-operation',projectId:'fixture-project',source_hash:evidenceSourceHash,
 result:{operationId:'fixture-operation',source_hash:evidenceSourceHash,validation:{status:'valid'},
  actual_handoff_verified:false,complete_film_accepted:false,subject:{units:[{unit_id:evidenceUnit.unit_id}]},
  raw_observation:{windows:[{window_id:evidenceUnit.unit_id+':0',evidence:[
   {start_seconds:evidenceStart,end_seconds:evidenceEnd,visible:'Fixture visible action',audible:'模型听写：“Fixture literal quote”'},
   {start_seconds:evidenceEnd,end_seconds:evidenceEnd+1,visible:'Outside current segment',audible:'“Do not attach this quote”'},
  ]}]}}
} as unknown as import('../../shared/clipmentor-source-video').SourceVideoReceipt;
const evidenceImported=importProductionSourceEvidence(evidenceAnalysis,syntheticReceipt,'fixture-project')!;
assert(evidenceImported);
assert.equal(evidenceImported.evidence.filter(item=>item.text==='模型听音记录（可能含概述，非逐字核准）：模型听写：“Fixture literal quote”').length,1);
assert(!evidenceImported.evidence.some(item=>item.text==='Do not attach this quote'));
assert(evidenceImported.source_breakdown!.segments.find(segment=>segment.segment_id===evidenceSegment.segment_id)!.claim_evidence_ids
 .some(id=>evidenceImported.evidence.some(item=>item.evidence_id===id&&item.text==='模型听音记录（可能含概述，非逐字核准）：模型听写：“Fixture literal quote”')));
assert.equal(importProductionSourceEvidence(evidenceImported,syntheticReceipt,'fixture-project'),null);
assert.equal(importProductionSourceEvidence(evidenceAnalysis,syntheticReceipt,'foreign-project'),null);
assert.equal(importProductionSourceEvidence(evidenceAnalysis,{...syntheticReceipt,source_hash:'wrong'},'fixture-project'),null);

// Local evidence routes must remain source-bound, executable and author-only.
const {productionEvidenceInspection}=await import('./production-source-evidence');
const inspectDoc=structuredClone(saved.cases[0].doc) as unknown as import('../../src/editor/types').ProjectDoc;
const ia=inspectDoc.clipMentorAnalysis!;
const inspectAsset=inspectDoc.assets.find(asset=>asset.id===ia.source.asset_id)!;
assert(inspectAsset);
ia.source.sourceContentHash='fixture-source-hash';inspectAsset.sourceContentHash=ia.source.sourceContentHash;
const inspectTask={...task,stage:'blueprint' as const,input:{...task.input,sourceAssetId:ia.source.asset_id},repairContext:{author_self_check:[{id:'S2',reason:'boundary needs observation'}]}};
const untouched=JSON.stringify(inspectDoc);
const route=productionEvidenceInspection(inspectDoc,inspectTask)!;
assert.equal(route.status,'inspection_plan');
assert.equal(JSON.stringify(inspectDoc),untouched);
assert.equal(productionEvidenceInspection(inspectDoc,{...inspectTask,stage:'edit'}),null);
for(const target of route.targets??[])for(const range of ('ranges' in target?target.ranges:[])??[]){
 for(const call of range.local_checks){
  assert(productionStageToolAllowed('blueprint',call.tool));
  assert.equal(call.tool,'observe_clipmentor_source');
  assert(call.args.seconds.length<=8);
  const frames=call.args.seconds.map(t=>Math.floor(t*ia.source.fps));
  assert(frames.every(f=>f/ia.source.fps>=range.source_range_seconds[0]&&f/ia.source.fps<range.source_range_seconds[1]));
 }
}
const projected=await productionAuthorTaskData(inspectTask,inspectDoc);
assert.deepEqual(projected.evidenceInspection,route,'actual author message includes local checks');
const inspectPreparation=await createProductionPreparation(inspectDoc);
const reviewer=JSON.stringify(buildCopyTeachingReviewRequest([{case_id:'inspection-isolation',packet:inspectPreparation.rawPacket}]));
assert(!reviewer.includes('local_checks')&&!reviewer.includes('evidenceInspection'),'no author check instructions in independent review');
const broken=structuredClone(inspectDoc);broken.assets.find(asset=>asset.id===ia.source.asset_id)!.sourceContentHash='different';
assert.equal(productionEvidenceInspection(broken,inspectTask)?.status,'unavailable');
const missing=structuredClone(inspectDoc);missing.clipMentorAnalysis!.source_breakdown!.units[0].original_segment_ids.push('missing-segment');
const missingRoute=productionEvidenceInspection(missing,inspectTask)!;
assert.equal(missingRoute.targets?.[0].status,'unavailable','missing current pointer cannot borrow old intervals');
assert(missingRoute.targets?.slice(1).every(t=>t.status==='ready'));
const stale=productionEvidenceInspection(inspectDoc,{...inspectTask,repairContext:{repair:{status:'receipt_stale'}}});
assert.equal(stale?.status,'unavailable');
const unknown=productionEvidenceInspection(inspectDoc,{...inspectTask,repairContext:{repair:{status:'bound',subject:{revision:ia.revision,digest:ia.production_copy_review!.content_digest},units:[{unit_id:'unknown'}]}}});
assert.deepEqual(unknown?.unresolved_unit_ids,['unknown']);
assert.deepEqual(unknown?.targets,[],'unknown issue is not silently assigned to another group');
console.log('evidence inspection: real author entry, source binding, missing/stale pointers, frame tool contract and reviewer isolation passed');

const {productionSourceObservationAllowed}=await import('./production-source-evidence');
const permission={...inspectTask,input:{...inspectTask.input,budget:{observation:2}},attempts:{observation:1}} as unknown as import('./production-task').ProductionTask;
assert(productionSourceObservationAllowed(permission),'self-check repair can use remaining original authorization');
assert(!productionSourceObservationAllowed(permission,'already-recovered'));
assert(!productionSourceObservationAllowed({...permission,attempts:{...permission.attempts,observation:2}}));
assert(!productionSourceObservationAllowed({...permission,stage:'edit'}));
assert(!productionSourceObservationAllowed({...permission,input:{...permission.input,budget:{...permission.input.budget,observation:0}}}));
assert(!productionSourceObservationAllowed({...permission,attempts:{...permission.attempts,observation:NaN}}));

const outdated=productionEvidenceInspection(inspectDoc,{...inspectTask,repairContext:{repair:{status:'bound',subject:{revision:ia.revision-1,digest:ia.production_copy_review!.content_digest},units:[{unit_id:ia.source_breakdown!.units[0].unit_id}]}}});
assert.equal(outdated?.status,'unavailable','a bound label cannot revive old review locators');

const {execClipMentorAnalysisTool}=await import('../../src/agent/tools/clipmentor-analysis-tools');
assert(route.existing_evidence?.length,'saved example has readable evidence');
for(const read of route.existing_evidence??[]){
 const result=await execClipMentorAnalysisTool(read.tool,read.args,{getDoc:()=>inspectDoc,getCreativeMode:()=>'clipmentor'} as never) as {error?:string;analysis:{evidence:Array<{evidence_id:string}>}};
 assert(!result.error,result.error);
 assert.deepEqual(result.analysis.evidence.map(e=>e.evidence_id).sort(),[...read.args.evidenceIds].sort());
}
console.log('evidence reads executed through actual analysis tool, all requested records returned');

const {needsVisualReviewCompletion}=await import('./execution-view');
const visualMissing={status:'bound',review_approved:false,units:[],delivery_checks:[{verdict:'pass'}],
 visual_criteria_checks:[{answer:'unknown',picture_stage:'',observation:'缺少该段可定位的画面判断'}]};
assert.equal(needsVisualReviewCompletion(visualMissing),true);
for(const patch of [{units:[{verdict:'needs_revision'}]},{delivery_checks:[{verdict:'needs_revision'}]},
 {visual_criteria_checks:[{answer:'no',picture_stage:'product',observation:'wrong picture'}]},
 {visual_criteria_checks:[{answer:'unknown',picture_stage:'product',observation:'cannot see logo'}]},
 {status:'receipt_stale'},{visual_criteria_checks:[]}])assert.equal(needsVisualReviewCompletion({...visualMissing,...patch}),false);
console.log('Missing reviewer-stage labels return to review; negative, real unknown and stale copy still cannot pass.');

// Review findings must survive author self-check detours and cannot be closed using the old quote as evidence.
const {productionRepairContext}=await import('./production-task');
const {productionRepairTargets}=await import('./production-author-self-check');
const originalRepair={status:'bound',units:[{unit_id:'U-04',findings:[{finding_id:'saved:U-04:0',quote:'OLD highlighter 06',reason:'identity unverified'}]},
 {unit_id:'U-05',findings:[{finding_id:'saved:U-05:0',quote:'OLD recommendation 06',reason:'point still exceeds evidence'}]}]};
const firstContext=productionRepairContext(undefined,{repair:originalRepair});
const secondContext=productionRepairContext(firstContext,{author_self_check:[{id:'S7',status:'fix'}]});
assert.deepEqual(secondContext.pending_review_repair,originalRepair);
const repairUnit=(unit_id:string,narration_ms:string,range:[number,number]):TeachingPacket['units'][number]=>({
 unit_id,points:[],lines:[{line_id:unit_id+'-1',narration_ms,caption_lines:[],labels:[],meaning_zh:''}],
 picture_plan:{original_source_ranges:[range],explanation_source_ranges:[],line_source_ranges:[],registered_revisits:[]},
});
const repairTargets=productionRepairTargets({repairContext:secondContext},{units:[
 repairUnit('U-04','current gesture observation',[41,51.5]),
 repairUnit('U-05','current audience recommendation',[51.5,59]),
]});
const repairSource={...source,repairReview:repairTargets,sourceEvidence:[
 {evidence_id:'observed-g4',kind:'visible_action',source_range_seconds:[45,46],text:'new continuous source observation'},
 {evidence_id:'observed-g5',kind:'visible_action',time_seconds:51.5,text:'the separate color comparison is visible'},
 {evidence_id:'translated-g4',kind:'original_claim',time_seconds:45,text:'existing source transcription',meaning_zh:'只有作者改写的译文'},
 {evidence_id:'unlocated',kind:'original_claim',text:'new note with no source time'},
 {evidence_id:'both-groups',kind:'original_claim',source_range_seconds:[42,55],text:'unresolved timing across both groups'}]};
assert.throws(()=>validateAuthorSelfCheck(JSON.stringify(checks),repairSource),/repair_coverage/);
const withRepair=structuredClone(checks) as any[];
withRepair[1].repair_resolutions=repairTargets.map(t=>({finding_id:t.finding_id,status:'resolved',reference:[t.current.lines[0].narration_ms],reason:'current copy and point now agree'}));
assert.equal(validateAuthorSelfCheck(JSON.stringify(withRepair),repairSource)[1].status,'ok');
const unresolved=structuredClone(withRepair);unresolved[1].repair_resolutions[0].status='unresolved';
assert.equal(validateAuthorSelfCheck(JSON.stringify(unresolved),repairSource)[1].status,'fix','unresolved cannot pass despite top-level ok');
const historical=structuredClone(withRepair);historical[1].repair_resolutions[0].reference=['OLD highlighter 06'];
assert.throws(()=>validateAuthorSelfCheck(JSON.stringify(historical),repairSource),/repair_reference/);
const wrongUnit=structuredClone(withRepair);wrongUnit[1].repair_resolutions[0].reference=['current audience recommendation'];
assert.throws(()=>validateAuthorSelfCheck(JSON.stringify(wrongUnit),repairSource),/repair_reference/);
const duplicate=structuredClone(withRepair);duplicate[1].repair_resolutions[1]=duplicate[1].repair_resolutions[0];
assert.throws(()=>validateAuthorSelfCheck(JSON.stringify(duplicate),repairSource),/repair_reference/);
assert.throws(()=>productionRepairTargets({repairContext:secondContext},{units:[]}),/target_missing/);
const evidenceFix=structuredClone(withRepair);evidenceFix[1].repair_resolutions[0].reference=['new continuous source observation'];
assert.equal(validateAuthorSelfCheck(JSON.stringify(evidenceFix),repairSource)[1].status,'ok');
for(const quote of ['the separate color comparison is visible','只有作者改写的译文','new note with no source time','unresolved timing across both groups','U-04']){
 const badEvidence=structuredClone(evidenceFix);
 badEvidence[1].repair_resolutions[0].reference=[quote];
 assert.throws(()=>validateAuthorSelfCheck(JSON.stringify(badEvidence),repairSource),/repair_reference/,quote);
}
const replaced=productionRepairContext(secondContext,{repair:{...originalRepair,units:originalRepair.units.slice(1)}});
assert.equal((replaced.pending_review_repair as any).units.length,1,'new independent receipt supersedes prior pending set');
console.log('PASS repair coverage, preserved findings, current-only references, cross-unit refusal, unresolved blocking and evidence-based response');

// Reopen a completed result through the actual author-check entry. It may be
// read, but an inadmissible citation must not pass or reserve a format retry.
{
 const unit=preparedCheck.rawPacket.units[0];
 const guide='Saved repair reference fixture';
 const repairedTask={...task,stage:'copy_review',repairs:0,effects:{},repairContext:{repair:{status:'bound',units:[{
  unit_id:unit.unit_id,findings:[{finding_id:'saved-finding',quote:'historical disputed copy',reason:'fixture'}],
 }]}}} as import('./production-task').ProductionTask;
 const cachedSource={...productionAuthorSelfCheckSource(checkDoc,preparedCheck,[task.input.brief]),
  repairReview:productionRepairTargets(repairedTask,preparedCheck.rawPacket),unchangedReviewedDelivery:[]};
 const sourceDigest=digestValue({source:cachedSource,guide});
 const name='blueprint-author-self-check:'+sourceDigest;
 const quote=unit.lines[0].narration_ms;
 const answers=checks.map(row=>({...row,reference:quote}));
 const read=(repairQuote:string)=>{
  const result={digest:preparedCheck.reviewed.subject.digest,sourceDigest,runId:'old-complete-operation',checks:
   answers.map(row=>row.id==='S2'?{...row,repair_resolutions:[{
    finding_id:'saved-finding',status:'resolved',reference:[repairQuote],reason:'fixture',
   }]}:row)};
  const receipt={kind:'model',operationId:result.runId,status:'completed',result} as const;
  repairedTask.effects['copy_review:initial:0:'+name]=receipt;
  const before=JSON.stringify(receipt),names:string[]=[];
  const stage={effect:async(_kind:string,effectName:string)=>{
   names.push(effectName);
   assert.equal(effectName,name,'recovery must not dispatch');
   return structuredClone(receipt.result);
  }} as unknown as import('./production-task').StageContext;
  return {before,receipt,names,run:()=>checkProductionAuthorBlueprint(repairedTask,stage,checkDoc,preparedCheck,guide,[])};
 };
 const invalid=read(unit.unit_id);
 await assert.rejects(invalid.run(),/blueprint_author_self_check_saved_result_invalid/);
 assert.deepEqual(invalid.names,[name]);
 assert.equal(JSON.stringify(invalid.receipt),invalid.before);
 const valid=read(quote);
 assert.equal((await valid.run()).checks[1].status,'ok');
 assert.deepEqual(valid.names,[name]);
}
console.log('PASS completed repair recovery rechecks current quotes without rewriting the receipt or repeating a request');

const {unchangedReviewedDelivery}=await import('./production-author-self-check');
const passedSection={section_id:'existing_partner',line:{narration_ms:'Use the original storyboard'},picture:{asset_id:'own-storyboard',sha256:'fixed'}};
const priorDelivery={status:'bound',delivery_sections:[passedSection],delivery_checks:[{section_id:'existing_partner',verdict:'pass'}]};
assert.equal(unchangedReviewedDelivery({repairContext:{pending_review_repair:priorDelivery}},{delivery_sections:[passedSection]}).length,1);
assert.equal(unchangedReviewedDelivery({repairContext:{pending_review_repair:priorDelivery}},{delivery_sections:[{...passedSection,picture:{asset_id:'other',sha256:'changed'}}] as any}).length,0);
assert.equal(unchangedReviewedDelivery({repairContext:{pending_review_repair:{...priorDelivery,status:'receipt_stale'}}},{delivery_sections:[passedSection]}).length,0);
console.log('PASS identical previously reviewed delivery context reuse; changed image and stale receipt refused');

const scopeSource={...source,unchangedReviewedDelivery:[{section_id:'existing_partner',scope:'same_saved_delivery_plan_only_not_current_film_approval',prior_check:{reason:'OLD review interpretation only'}}]};
const scopeChecks=structuredClone(checks) as any[];scopeChecks[3].reference=['warna di tangan','same_saved_delivery_plan_only_not_current_film_approval'];
assert.equal(validateAuthorSelfCheck(JSON.stringify(scopeChecks),scopeSource)[3].status,'ok');
scopeChecks[3].reference=['OLD review interpretation only'];
assert.throws(()=>validateAuthorSelfCheck(JSON.stringify(scopeChecks),scopeSource),/unmatched_reference=.*OLD review/);
console.log('PASS current host-derived reuse scope may be cited; historical reviewer prose still rejected with precise quote diagnostic');

// Raw model audio observations survive without typographic quotation marks.
const contextReceipt=structuredClone(syntheticReceipt);
contextReceipt.result!.observation_task={version:'source-boundaries-v1',contexts:[{context_id:'context',unit_id:evidenceUnit.unit_id,
 source_range_seconds:[evidenceStart,evidenceEnd],boundary_seconds:[],goals:['material_continuity']}]};
contextReceipt.result!.raw_observation.task_observation={boundaries:[],contexts:[{context_id:'context',sequence:[
 {start_seconds:evidenceStart,end_seconds:evidenceEnd,visible:'Neutral visible action',audible:'I suggest kosong...'}],material_ranges:[],limitations:['Speech truncated']}]};
contextReceipt.result!.raw_observation.lines=[{unit_id:evidenceUnit.unit_id,line_id:'x',status:'supported',reason:'DO_NOT_LEAK_OBSERVER_VERDICT',window_ids:[]}];
const contextual=importProductionSourceEvidence(evidenceAnalysis,contextReceipt,'fixture-project')!;
const raw=contextual.evidence.find(e=>e.text.endsWith('I suggest kosong...'))!;
assert(raw);assert.equal(raw.status,'candidate_unverified_speech');assert(!JSON.stringify(contextual).includes('DO_NOT_LEAK_OBSERVER_VERDICT'));
assert(!raw.text.includes('06'));assert.equal(importProductionSourceEvidence(contextual,contextReceipt,'fixture-project'),null);
const {buildSourceContext}=await import('../../src/clipmentor/source-alignment');
const noAsrContext=structuredClone(contextual);noAsrContext.transcripts=[];delete noAsrContext.source_transcription;
const pool:any[]=[];const sc=buildSourceContext(noAsrContext,[[evidenceStart,evidenceEnd]],pool);
assert.equal(sc.speech,'model_observation_not_listening_verified');assert(sc.evidence_ids.includes(raw.evidence_id));
assert(pool.some(e=>e.observation.includes('I suggest kosong...')));
const invalidContext=structuredClone(contextReceipt);invalidContext.result!.observation_task!.contexts[0].context_id='other';
assert(!importProductionSourceEvidence(evidenceAnalysis,invalidContext,'fixture-project')!.evidence.some(e=>e.text.endsWith('I suggest kosong...')));
const failedContext=structuredClone(contextReceipt);failedContext.result!.validation.status='invalid';
assert.equal(importProductionSourceEvidence(evidenceAnalysis,failedContext,'fixture-project'),null);
console.log('PASS raw context audio projection, truncation, source binding, idempotence and observer verdict isolation');

const missingLink=structuredClone(contextual);
for(const segment of missingLink.source_breakdown!.segments)segment.claim_evidence_ids=segment.claim_evidence_ids.filter(id=>id!==raw.evidence_id);
const relinked=importProductionSourceEvidence(missingLink,contextReceipt,'fixture-project')!;
assert(relinked);assert.equal(relinked.evidence.length,missingLink.evidence.length);
assert(relinked.source_breakdown!.segments.some(s=>s.claim_evidence_ids.includes(raw.evidence_id)));
const outside=structuredClone(contextReceipt);outside.result!.raw_observation.task_observation!.contexts[0].sequence[0].end_seconds=evidenceEnd+1;
assert(!importProductionSourceEvidence(evidenceAnalysis,outside,'fixture-project')!.evidence.some(e=>e.text.endsWith('I suggest kosong...')));
console.log('PASS existing raw evidence relinks without duplication; out-of-context speech excluded');

const {completedSourceEvidenceOperations}=await import('./production-source-evidence');
const effectsFixture={effects:{ok:{kind:'observation',status:'completed',operationId:'ok',result:{status:200}},bad:{kind:'observation',status:'completed',operationId:'bad',result:{status:400}},invalid:{kind:'observation',status:'completed',operationId:'invalid',result:{status:422}},pending:{kind:'observation',status:'reserved',operationId:'pending',result:{status:200}}}} as any;
assert.deepEqual(completedSourceEvidenceOperations(effectsFixture),['ok']);
assert.deepEqual(completedSourceEvidenceOperations({...effectsFixture,sourceEvidenceRecoveryOperation:'explicit'}),['ok','explicit']);
assert.equal(effectsFixture.effects.bad.result.status,400,'failed effects remain unchanged');

const {persistProductionGatewayDecision}=await import('./production-worker');
const decisionBodies=new Map<string,any>();let decisionWrites=0;
const decisionDeps={store:async(r:any)=>{if(decisionBodies.has(r.artifactId))return false;decisionBodies.set(r.artifactId,structuredClone(r));decisionWrites++;return true;},load:async(_p:string,id:string)=>decisionBodies.get(id)??null};
await persistProductionGatewayDecision(recoveryArtifact,decisionDeps);await persistProductionGatewayDecision({...recoveryArtifact,createdAt:recoveryArtifact.createdAt+1},decisionDeps);
assert.equal(decisionWrites,1);await assert.rejects(persistProductionGatewayDecision({...recoveryArtifact,runId:'another'},decisionDeps),/not_saved/);
await assert.rejects(persistProductionGatewayDecision({...recoveryArtifact,body:'changed'},decisionDeps),/not_saved/);
console.log('PASS repeated immutable gateway decision is idempotent; changed content/owner still refuse');

// Exercise the worker and project store. Replace only the external review effect.
{
 const root=await mkdtemp(join(tmpdir(),'production-copy-review-'));
 const priorDirectory=process.env.OPENCHATCUT_DATA_DIR,priorFetch=globalThis.fetch;
 process.env.OPENCHATCUT_DATA_DIR=root;
 let network=0;
 globalThis.fetch=async()=>{network++;throw Error('Unexpected network request');};
 try{
  const {productionStageWorker}=await import('./production-worker');
  const {setStoredEntry}=await import('../plugins/project-store');
  const {loadOfflineStoredProject}=await import('../external-agent/offline-project-store');
  const {claimOfflineProjectOwnership,releaseProjectEditOwnership}=await import('../external-agent/project-edit-ownership');
  const projectId='worker-copy-review-fixture';
  const candidate=structuredClone(saved.cases[0].doc) as unknown as ProjectDoc;
  const reviewed=candidate.clipMentorAnalysis!.production_copy_review!;
  delete candidate.clipMentorAnalysis!.production_copy_review;
  await setStoredEntry('projects',[{id:projectId,name:'Worker copy review fixture',updatedAt:1}]);
  await setStoredEntry(`project:${projectId}`,candidate);
  const before=(await loadOfflineStoredProject(projectId))!;
  assert(before);
  const initialTask={
   taskId:'worker-copy-review-task',projectId,projectRevision:before.revision,stage:'copy_review',
   repairs:0,feedbackUsed:false,effects:{},
   input:{sourceAssetId:candidate.clipMentorAnalysis!.source.asset_id,brief:'Copy review fixture',budget:{review:1},
    author:{origin:'http://127.0.0.1:5199'},
    reviewer:{provider:'openai',model:'fixture',origin:'http://127.0.0.1:5199',apiMode:'chat'}},
  } satisfies Partial<ProductionTask> as ProductionTask;
  const keys:string[]=[];
  const bodies=new Map<string,{body:{operationId:string;requestsAttempted:number;receipt:typeof reviewed};status:number}>();
  let submissions=0;
  let staleReceipt=true;
  let reviewRemaining=1;
  const stage:StageContext={
   signal:new AbortController().signal,
   remaining:()=>reviewRemaining,
   hasEffect:(kind,key)=>kind==='review'&&bodies.has(key),
   async effect<T>(kind:Parameters<StageContext['effect']>[0],key:string){
    assert.equal(kind,'review');
    keys.push(key);
    const retained=bodies.get(key);
    if(retained)return {...retained,body:{...retained.body,cached:true}} as T;
    submissions++;
    const competing=await claimOfflineProjectOwnership(projectId,'while-reviewing');
    if(competing.status==='claimed')await releaseProjectEditOwnership(competing.claim);
    assert.notEqual(competing.status,'claimed','review must hold the editor lease across the awaited effect');
    const receipt={...reviewed,author_run_id:initialTask.taskId,reviewer_run_id:`clipmentor-review:${key}`,
     analysis_revision:reviewed.analysis_revision-(staleReceipt?1:0)};
    const result={body:{operationId:key,requestsAttempted:1,receipt},status:200};
    if(!staleReceipt)bodies.set(key,result);
    return result as T;
   },
  };
  await assert.rejects(productionStageWorker({...initialTask,projectRevision:'v3-stale'},stage),/production_project_changed/);
  assert.equal(keys.length,0,'stale task revision must stop before reserving an effect');
  await assert.rejects(productionStageWorker(initialTask,stage),/Review could not be completed or bound/);
  assert.deepEqual(await loadOfflineStoredProject(projectId),before,'old receipt must not change the current project');
  assert.equal(submissions,1,'the stale receipt must actually reach the worker once');
  staleReceipt=false;
  const currentTask={...initialTask,repairs:1};
  const current=await productionStageWorker(currentTask,stage);
  assert.equal(current.repair,undefined);
  assert.equal((current.artifact.gate as {allowed:boolean}).allowed,true);
  const stored=(await loadOfflineStoredProject(projectId))!;
  assert.notEqual(stored.revision,before.revision);
  assert.equal(current.artifact.revision,stored.revision);
  const operationId=keys[1];
  const receipt=current.artifact.receipt as {operationId:string;requestsSent:number;saved:boolean;projectRevision:string};
  assert.deepEqual([receipt.operationId,receipt.requestsSent,receipt.saved,receipt.projectRevision],[operationId,1,true,stored.revision]);
  assert.deepEqual(stored.doc.clipMentorAnalysis!.production_copy_review,bodies.get(operationId)!.body.receipt);

  reviewRemaining=0;
  await assert.rejects(productionStageWorker({...currentTask,repairs:2,projectRevision:stored.revision},stage),/review budget exhausted/);
  assert.equal(keys.length,2,'a new operation cannot dispatch on exhausted budget');
  const replay=await productionStageWorker({...currentTask,projectRevision:stored.revision},stage);
  const replayReceipt=replay.artifact.receipt as {operationId:string;requestsSent:number;cached:boolean};
  assert.deepEqual([replayReceipt.operationId,replayReceipt.requestsSent,replayReceipt.cached],[operationId,0,true]);
  assert.deepEqual(await loadOfflineStoredProject(projectId),stored);
  assert.equal(keys.length,3,'only the two fresh cases and a replay enter the review effect');
  assert.notEqual(keys[0],operationId,'repair epochs have distinct effect keys');
  assert.equal(keys[2],operationId,'the same stage and repair resume the original effect');
  assert.equal(submissions,2,'one fake submission per fresh review, none on stale start or replay');
  assert.equal(network,0);
  console.log('PASS real copy_review worker: stale task and receipt refused, lease held, fresh review saved/read back, exhausted-budget replay submits zero times');
 }finally{
  globalThis.fetch=priorFetch;
  if(priorDirectory===undefined)delete process.env.OPENCHATCUT_DATA_DIR;
  else process.env.OPENCHATCUT_DATA_DIR=priorDirectory;
  await rm(root,{recursive:true,force:true});
 }
}
