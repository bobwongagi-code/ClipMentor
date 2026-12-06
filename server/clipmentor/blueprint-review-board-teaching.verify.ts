import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import fixture from './fixtures/blueprint-review-board-20261031.json';
import corrections from './source-lesson-corrections.json';
import {parseProductionSourceCriteria} from '../../shared/clipmentor-handoff';
import type {ProjectDoc} from '../../src/editor/types';

const root=await mkdtemp(join(tmpdir(),'board-teaching-'));
process.env.OPENCHATCUT_DATA_DIR=root;
process.env.OPENCHATCUT_DEV_PROFILE_ID=randomUUID();
try {
 const {setStoredEntry}=await import('../plugins/project-store');
 (await import('../external-agent/agent-runtime-persistence')).activateOfflineAgentRuntimeBackend();
 const {loadReviewBoardInput}=await import('./blueprint-review-board');
 const {reviewBoardLessonFile}=await import('./blueprint-review-board-artifacts');
 const {archiveDetachedBoardTeaching,loadProjectBoardTeaching}=await import('./blueprint-review-board-teaching');
 const {createProductionTask}=await import('./production-task');
 const {productionTaskStore}=await import('./production-task-store');
 const {pendingReviewTeachingGoal}=await import('./source-viewer-lesson');
 const doc=structuredClone(fixture.cases.newBinding) as unknown as ProjectDoc;
 const analysis=doc.clipMentorAnalysis!, units=analysis.source_breakdown!.units;
 const edit=corrections[0], goal={...edit.previous,...edit.updated}, sourceAssetId=analysis.source.asset_id;
 analysis.source.sourceContentHash=edit.sourceHash;
 doc.assets.find(a=>a.id===sourceAssetId)!.sourceContentHash=edit.sourceHash;
 const groups=units.slice(0,2);
 for(const unit of groups)unit.teaching_selection={decision:'旧分析',basis:'observed',buyer_roles:['interest'],omission_loss:'旧取舍',
  creator_quality:{confirmed_decision_id:goal.confirmedDecisionId,next_decision:'旧结论',narration_why:'旧用途',still_focus:'旧依据',
   analogy:{entry:'JD-2-E',application:'示范',difference:'动态',evidence_ids:[analysis.evidence[0].evidence_id]}}};
 const [reg]=parseProductionSourceCriteria([{kind:'source_teaching',source:{assetId:sourceAssetId,sha256:edit.sourceHash},quote:'编辑已确认',
  closing:{status:'none',note:'无片尾组',evidenceRange:[0,1]},guidance:[goal]}]);
 assert(reg.kind==='source_teaching');
 const id=randomUUID();
 await setStoredEntry('project:'+id,doc);
 const input=await loadReviewBoardInput(id),file=reviewBoardLessonFile(id,input.sha256);
 const sent={unit_id:groups[0].unit_id,buyerQuestions:[{teachingQuestion:goal.text}],requiredRelationship:goal.narrationRelationship};
 assert.equal(await loadProjectBoardTeaching(id,input),undefined);
 await assert.rejects(archiveDetachedBoardTeaching(id,input,reg,[{...sent,buyerQuestions:[]}]),/作者收到/);
 await assert.rejects(archiveDetachedBoardTeaching(randomUUID(),input,reg,[sent]),/缺少候选/);
 await archiveDetachedBoardTeaching(id,input,reg,[sent]);
 await archiveDetachedBoardTeaching(id,input,reg,[sent]);
 const resolved=await loadProjectBoardTeaching(id,input);
 assert.deepEqual([...resolved!.keys()],[sent.unit_id]);
 assert.equal(resolved!.get(sent.unit_id)?.takeaway,edit.reviewTakeaway);
 const bytes=await readFile(file,'utf8');
 for(const broken of ['{',JSON.stringify({...JSON.parse(bytes),revision:'another-revision'})]){
  await writeFile(file,broken);
  assert.equal((await loadProjectBoardTeaching(id,input))?.get(sent.unit_id),pendingReviewTeachingGoal);
 }
 await writeFile(file,bytes);
 const api={provider:'openai' as const,model:'fixture',apiMode:'responses' as const,origin:'http://127.0.0.1:1'};
 const task=await createProductionTask({projectId:id,sourceAssetId,product:{name:'Fixture',category:'test'},
  author:api,reviewer:api,brief:'Fixture',
  budget:{model:1,observation:0,review:0,tts:0,render:0,preview_review:0,maxElapsedMs:120000,maxRepairs:0}});
 await assert.rejects(archiveDetachedBoardTeaching(id,input,reg,[sent]),/隔离候选/);
 assert.equal((await loadProjectBoardTeaching(id,input))?.get(sent.unit_id),pendingReviewTeachingGoal);
 task.input.humanBlueprintReview=true;
 task.projectRevision='another-revision';
 await productionTaskStore.save(task);
 assert.equal((await loadProjectBoardTeaching(id,input))?.get(sent.unit_id),pendingReviewTeachingGoal);
 await assert.rejects(archiveDetachedBoardTeaching(id,input,reg,[sent]),/隔离候选/);
 task.projectRevision=input.projectRevision;
 await productionTaskStore.save(task);
 assert.equal((await loadProjectBoardTeaching(id,input))?.get(sent.unit_id),pendingReviewTeachingGoal,
  'a task that only opened an existing project did not write this candidate');
 task.completed.blueprint={at:Date.now(),artifact:{revision:input.projectRevision}};
 task.input.doneCriteria=[reg];
 await productionTaskStore.save(task);
 assert.deepEqual([...(await loadProjectBoardTeaching(id,input))!.keys()],groups.map(u=>u.unit_id));
 assert.equal((await loadReviewBoardInput(id)).sha256,input.sha256);
 const {configureSharedKvBackend}=await import('../../src/persist/sharedKv');
 configureSharedKvBackend({get:async()=>{throw Error('index unreadable');},set:async()=>{},delete:async()=>{},keys:async()=>[]});
 assert.equal((await loadProjectBoardTeaching(id,input))?.get(sent.unit_id),pendingReviewTeachingGoal);
 console.log('PASS frozen owner, detached written-group scope, idempotence, mismatched author and degraded archive');
} finally {await rm(root,{recursive:true,force:true});}
