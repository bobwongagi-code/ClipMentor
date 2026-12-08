import {assertConfirmedReviewGroups} from './production-review-requirements';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {publishedProductionParent,selectProductionAudience} from './production-output-authority';
import {confirmedOutputCopyLocks} from './production-blueprint-opinions';
import {confirmedTeachingDigest} from './teaching-baseline-source';
import {digestValue} from '../agent-runs/store-values';
import {creatorSharedTeaching} from './production-creator-quality';
import {openHeadlessEditor} from './headless-editor';
import {productionTeachingPresentation} from './production-teaching-presentation';
import {assertProductionCanvas} from './production-format';
import {assertCanvasReflowPreservation} from './stage-audio-edit-export';
import type {ProjectDoc} from '../../src/editor/types';
import type {ProductionTask,StageContext} from './production-types';

export async function openProductionStageProject(task:ProductionTask,stage:StageContext){
 const locks:{reflowBaseline?:ProjectDoc}={};
 const strictEditorial=task.input.panelDelivery?.editorialPolicy==='exemplar-v1';
 const approvedOutput=strictEditorial&&task.input.panelDelivery?.audience?task.blueprintApproval:undefined;
 let frozenTeaching=approvedOutput?.confirmedTeachingDigest;
 let approvedDraft:ProjectDoc|undefined,assertLockedCopy:((doc:ProjectDoc)=>void)|undefined;
 if(approvedOutput?.teachingBrief?.confirmedGroups&&task.input.panelDelivery?.audience){
  const source=await loadOfflineStoredProject(approvedOutput.sourceProjectId);
  if(source?.revision===approvedOutput.sourceRevision){
   assertConfirmedReviewGroups(task,source.doc);
   const parent=await publishedProductionParent(task);
   approvedDraft=selectProductionAudience(source.doc,task.input.panelDelivery.audience);
   assertLockedCopy=confirmedOutputCopyLocks(parent?.blueprintOpinions,source.doc,approvedDraft);
  }else throw Error('production_confirmed_blueprint_source_stale');
 }
 if(approvedOutput&&!frozenTeaching){
  const source=await loadOfflineStoredProject(approvedOutput.sourceProjectId);
  if(source?.revision===approvedOutput.sourceRevision)frozenTeaching=confirmedTeachingDigest(source.doc);
 }
 const confirmedCreator=approvedDraft&&task.input.panelDelivery?.creatorQuality==='v1'
  ?digestValue(creatorSharedTeaching(approvedDraft)):undefined;
 const assertConfirmedTeaching=(doc:ProjectDoc)=>{
  if(approvedOutput&&(!frozenTeaching||confirmedTeachingDigest(doc)!==frozenTeaching))
   throw Error('production_confirmed_teaching_baseline_changed');
  if(confirmedCreator&&!task.repairContext?.activeRepair?.final_feedback&&digestValue(creatorSharedTeaching(doc))!==confirmedCreator)
   throw Error('production_confirmed_creator_narration_changed');
  assertLockedCopy?.(doc);
 };
 const styleTeaching=()=>!!task.input.panelDelivery&&!locks.reflowBaseline
  &&!task.sharedProduction?.prepared&&!task.repairContext?.activeRepair?.final_feedback;
 const editor=await openHeadlessEditor({projectId:task.projectId,runId:task.taskId,origin:task.input.author.origin,review:task.input.reviewer,reviewBackend:task.input.reviewerBackend,retryGateway:task.input.humanBlueprintReview,voice:task.input.voice,signal:stage.signal,finalFeedback:task.repairContext?.activeRepair?.final_feedback,
  ...(task.stage==='edit'&&task.input.panelDelivery?{projectForTimelinePreview:(doc:ProjectDoc)=>
   styleTeaching()?productionTeachingPresentation(doc,{apply:true}).doc:doc}:{}),
  ...(task.input.panelDelivery?{assertCanvas:(next:ProjectDoc)=>{
   if(task.input.panelDelivery)assertProductionCanvas(next);
   if(locks.reflowBaseline)assertCanvasReflowPreservation(locks.reflowBaseline,next);
   assertConfirmedTeaching(next);
  }}:{}),
  stageEditWrites:task.stage==='edit',
  assertCurrent:stage.assertCurrent,effect:(kind,key,work,recover)=>stage.effect(kind,key,work,recover)});
 return {editor,locks,styleTeaching};
}
