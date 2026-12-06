import {isPanelBlueprintDraft, pendingBlueprintRepairPublication} from './production-task';
import {assertConfirmedReviewGroups} from './production-review-requirements';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {publishedProductionParent,selectProductionAudience} from './production-output-authority';
import {confirmedOutputCopyLocks,guardBlueprintOpinionWrite} from './production-blueprint-opinions';
import {confirmedTeachingDigest,teachingDraftPointersDigest} from './teaching-baseline-source';
import {digestValue} from '../agent-runs/store-values';
import {creatorSharedTeaching} from './production-creator-quality';
import {type retainedReferenceRepairTeaching,assertReferenceRepairTeaching} from './production-source-policy';
import {openHeadlessEditor} from './headless-editor';
import {productionTeachingPresentation} from './production-teaching-presentation';
import {assertProductionCanvas} from './production-format';
import {assertEditorLocks} from './production-editor-groups';
import {assertCanvasReflowPreservation} from './stage-audio-edit-export';
import {assertTeachingRepairScope} from './production-teaching-repair-scope';
import {requiresTeachingLine} from './production-generation';
import type {ProjectDoc} from '../../src/editor/types';
import type {ProductionTask,StageContext} from './production-types';
import type {TeachingRepairScope} from './production-teaching-repair-scope';
import type {panelEndingEvidence} from './production-panel-delivery';

type WriteCheck=(doc:ProjectDoc)=>void;

type ProjectWriteLocks={
 repairScope?:TeachingRepairScope;
 reflowBaseline?:ProjectDoc;
 generatedPartnerEvidence?:ReturnType<typeof panelEndingEvidence>;
 retainedReferenceTeaching?:ReturnType<typeof retainedReferenceRepairTeaching>;
 analysisCopyDigest?:string;
 assertQualifiedWrite?:WriteCheck;
 assertLocalTeachingWrite?:WriteCheck;
 opinionStop?:Error;
};

export async function openProductionStageProject(task:ProductionTask,stage:StageContext){
 const panelDraft=isPanelBlueprintDraft(task);
 const locks:ProjectWriteLocks={repairScope:panelDraft?task.repairContext?.activeRepair?.teaching_repair_scope:undefined};
 const restructure=!!(locks.repairScope?.groupPlayback||locks.repairScope?.mainArbitration);
 const repairPublication=task.stage==='blueprint'?pendingBlueprintRepairPublication(task):undefined;
 const savedNarrationFindings=task.repairContext?.activeRepair?.narration_repair_findings;
 if(panelDraft&&task.stage==='blueprint'&&Array.isArray(savedNarrationFindings)
  &&savedNarrationFindings.some(finding=>!finding?.baseline_criterion))
   throw Error('teaching_final_narration_baseline_criterion_missing_in_saved_review');
 const strictEditorial=task.input.panelDelivery?.editorialPolicy==='exemplar-v1';
 const approvedOutput=strictEditorial&&task.input.panelDelivery?.audience?task.blueprintApproval:undefined;
 let frozenTeaching=approvedOutput?.confirmedTeachingDigest;
 let approvedDraft:ProjectDoc|undefined,assertLockedCopy:((doc:ProjectDoc)=>void)|undefined;
 if(task.stage==='copy_review')assertConfirmedReviewGroups(task);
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
 const teachingAnalysis=panelDraft&&task.stage==='analysis';
 const phaseOwnedRevisits=task.input.blueprintGeneration?.revisitPolicy==='picture-phases-v1';
 const opinions=task.repairContext?.activeRepair?.pending_blueprint_feedback?undefined:task.blueprintOpinions;
 const styleTeaching=()=>!!task.input.panelDelivery&&!locks.reflowBaseline
  &&!task.sharedProduction?.prepared&&!task.repairContext?.activeRepair?.final_feedback;
 const editor=await openHeadlessEditor({creatorStoryboardDraft:task.stage==='blueprint'&&!!task.input.panelDelivery,projectId:task.projectId,runId:task.taskId,origin:task.input.author.origin,review:task.input.reviewer,reviewBackend:task.input.reviewerBackend,retryGateway:task.input.humanBlueprintReview,voice:task.input.voice,signal:stage.signal,finalFeedback:task.repairContext?.activeRepair?.final_feedback,
  ...(task.stage==='edit'&&task.input.panelDelivery?{projectForTimelinePreview:(doc:ProjectDoc)=>
   styleTeaching()?productionTeachingPresentation(doc,{apply:true}).doc:doc}:{}),
  ...(task.input.panelDelivery||opinions?{assertCanvas:(next:ProjectDoc)=>{
   if(task.input.panelDelivery)assertProductionCanvas(next);
   if(task.stage==='analysis'||task.stage==='blueprint'||task.stage==='copy_review')assertEditorLocks(next,task);
   if(locks.reflowBaseline)assertCanvasReflowPreservation(locks.reflowBaseline,next);
   assertConfirmedTeaching(next);
   assertReferenceRepairTeaching(locks.retainedReferenceTeaching,next);
   if(locks.opinionStop)throw locks.opinionStop;
   if(opinions){
    try{guardBlueprintOpinionWrite(opinions,next);}
    catch(error){
     if(error instanceof Error&&error.message.startsWith('blueprint_repair_no_progress '))locks.opinionStop=error;
     throw error;
    }
   }
   if(locks.repairScope)assertTeachingRepairScope(locks.repairScope,next,task.stage!=='analysis',locks.generatedPartnerEvidence);
   locks.assertLocalTeachingWrite?.(next);
   if(locks.analysisCopyDigest&&teachingDraftPointersDigest(next)!==locks.analysisCopyDigest)throw Error('teaching_baseline_analysis_cannot_write_copy');
   locks.assertQualifiedWrite?.(next);
  }}:{}),
  stageEditWrites:task.stage==='edit'||teachingAnalysis||task.stage==='blueprint'&&restructure,
  registerInitialBreakdown:teachingAnalysis&&task.input.blueprintGeneration?.analysisRegistration==='source-breakdown-v1',
  requireRevisitPurpose:phaseOwnedRevisits,requireTeachingLine:requiresTeachingLine(task.input),
  assertCurrent:stage.assertCurrent,effect:(kind,key,work,recover)=>stage.effect(kind,key,work,recover)});
 return {
  editor,locks,panelDraft,restructure,repairPublication,savedNarrationFindings,strictEditorial,approvedOutput,approvedDraft,
  assertConfirmedTeaching,teachingAnalysis,phaseOwnedRevisits,opinions,styleTeaching,
 };
}
