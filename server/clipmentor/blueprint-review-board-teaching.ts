import {link, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {dirname} from 'node:path';
import {sourceTeachingCriterion, type SourceTeachingCriterion} from '../../shared/clipmentor-handoff';
import {loadAgentRuntimeSidecar} from '../../src/persist/agentRuntimeStore';
import type {ProjectDoc} from '../../src/editor/types';
import type {BoardInput} from './blueprint-review-board';
import {reviewBoardLessonFile} from './blueprint-review-board-artifacts';
import {runtimeProfile} from '../runtime-profile';
import {readableSourceObservationDraft} from './production-observation-continuation';
import {latestPanelProductionTask} from './production-task-store';
import {pendingReviewTeachingGoal, spokenTeachingView} from './source-viewer-lesson';

type SavedGroup = {unit_id:string; buyerQuestions:readonly {teachingQuestion?:string}[]; requiredRelationship?:string};
type Archive = {projectId:string; revision:string; sha256:string; unitIds:string[]; registration:SourceTeachingCriterion};

function archiveGoals(archive:Archive, projectId:string, input:BoardInput) {
 const registration=sourceTeachingCriterion([archive?.registration]);
 if (!registration || archive.projectId!==projectId || archive.revision!==input.projectRevision || archive.sha256!==input.sha256
   || !Array.isArray(archive.unitIds) || !archive.unitIds.length) return;
 const goals=spokenTeachingView(input.value as ProjectDoc,{input:{sourceAssetId:registration.source.assetId,
   doneCriteria:[registration],blueprintGeneration:{spokenReview:'three-layers-v5'}}}).reviewGoals;
 if (!archive.unitIds.every(id=>goals.has(id))) return;
 return new Map([...goals].filter(([id])=>archive.unitIds.includes(id)));
}

/** Used by offline replays with no task checkpoint. Pass just the groups actually saved in this run. */
export async function archiveDetachedBoardTeaching(projectId:string, input:BoardInput, registration:SourceTeachingCriterion, written:readonly SavedGroup[]) {
 if (runtimeProfile().mode!=='isolated-dev' || (await loadAgentRuntimeSidecar(projectId)).artifacts.some(a=>a.toolName==='clipmentor-production-task'))
  throw Error('仅支持没有制作任务的隔离候选');
 if (input.hashMode!=='project' || input.projectId!==projectId || !input.projectRevision || !('guidance' in registration))
  throw Error('缺少候选或教学登记');
 const doc=input.value as ProjectDoc, groups=doc.clipMentorAnalysis?.source_breakdown?.units;
 for (const group of written) {
  const unit=groups?.find(unit=>unit.unit_id===group.unit_id);
  const id=unit?.teaching_selection?.creator_quality?.confirmed_decision_id;
  const goal=registration.guidance.find(g=>g.category==='teaching_decision' && id && g.confirmedDecisionId===id);
  if (!goal || !group.buyerQuestions.some(q=>q.teachingQuestion===goal.text) || group.requiredRelationship!==goal.narrationRelationship)
   throw Error('本组作者收到的教学决定与登记不一致');
 }
 const archive:Archive={projectId,revision:input.projectRevision,sha256:input.sha256,unitIds:written.map(g=>g.unit_id),registration};
 if (!archiveGoals(archive,projectId,input)) throw Error('本版教学登记与候选不一致');
 await input.assertUnchanged();
 const file=reviewBoardLessonFile(projectId,input.sha256), temp=file+'.'+randomUUID(), bytes=JSON.stringify(archive,null,2);
 await mkdir(dirname(file),{recursive:true});
 try {
  await writeFile(temp,bytes,{flag:'wx'});
  try {await link(temp,file);}
  catch(error) {if ((error as NodeJS.ErrnoException).code!=='EEXIST' || await readFile(file,'utf8')!==bytes) throw error;}
 } finally {await rm(temp,{force:true});}
}

export async function loadProjectBoardTeaching(projectId:string,input:BoardInput){
 if(input.hashMode!=='project'||input.projectId!==projectId||!input.projectRevision)return;
 const doc=input.value as ProjectDoc;
 const pending=()=>new Map(doc.clipMentorAnalysis?.blueprint.map(group=>[group.unit_id,pendingReviewTeachingGoal]));
 try {
  const sidecar=await loadAgentRuntimeSidecar(projectId);
  if (sidecar.artifacts.some(a=>a.toolName==='clipmentor-production-task')) {
   const task=await latestPanelProductionTask(projectId,sidecar);
   if (task && (task.completed.blueprint?.artifact.revision===input.projectRevision
     || await readableSourceObservationDraft(task,{projectId,doc,revision:input.projectRevision})))
    return spokenTeachingView(doc,task).reviewGoals;
   return pending();
  }
 } catch {return pending();}
 if(runtimeProfile().mode!=='isolated-dev')return;
 let bytes:string;
 try {bytes=await readFile(reviewBoardLessonFile(projectId,input.sha256),'utf8');}
 catch(error) {return (error as NodeJS.ErrnoException).code==='ENOENT' ? undefined : pending();}
 try {return archiveGoals(JSON.parse(bytes),projectId,input) ?? pending();}
 catch {return pending();}
}
