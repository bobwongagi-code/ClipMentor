import {prepareProductionStageProject} from './stage-project-preparation';
import {openProductionStageProject} from './stage-project-session';
import {publishAuthoredStage} from './stage-author-publication';
import {runProductionAuthorStage} from './stage-author';
import {runTeachingQualification} from './stage-teaching-qualification';
import {createProductionGatewayEffects} from './production-gateway-effects';
import {createBlueprintPublication} from './stage-blueprint';
import {
 assertProductionEditAudio,checkProductionOutputApproval,
 runProductionExport,
 runProductionPreviewReview,runSavedProductionAudio,
} from './stage-audio-edit-export';
import {usesFirstCopyAuthor} from './production-stage-policy';
import {productionRepairRecord,readProductionRepairContext} from './production-repair-state';

import {materializeVisualOnlyCopy} from './production-first-copy';

import {writableTeachingUnits} from './production-teaching-repair-scope';
import {teachingDraftPointersDigest,writingSelectionDigest} from './teaching-baseline-source';

import {visualOnlyTeachingUnit} from '../../src/clipmentor/source-breakdown';

import {loadOfflineStoredProject} from '../external-agent/offline-project-store';

export {productionPreviewFacts} from './production-preview-facts';
export {reconcileBlockedBlueprint} from './production-blueprint-recovery';
export {productionBoardPhaseIssues} from './production-readiness';

import {type StageWorker} from './production-task';

/** The same service worker is used by the HTTP task and by zero-provider regression fixtures. */
export const productionStageWorker:StageWorker=async(task,stage)=>{
 let attemptedAuthorPictures:Record<string,unknown>|undefined;
 const project=await openProductionStageProject(task,stage);
 const {editor,locks,panelDraft,restructure,strictEditorial,approvedOutput,approvedDraft,phaseOwnedRevisits,opinions,styleTeaching}=project;
 const openedRevision=editor.revision;
 const blueprintPublication=createBlueprintPublication({task,stage,editor,restructure,getScope:()=>locks.repairScope});
 if(panelDraft&&task.stage==='analysis')locks.analysisCopyDigest=teachingDraftPointersDigest(editor.getDoc());
 editor.context.getAgentRunSignal=()=>stage.signal;
 const gateway=createProductionGatewayEffects(task,stage,editor);
 const {executeWithRecovery,operation}=gateway;
 try{
  const prepared=await prepareProductionStageProject({task,stage,project,gateway,blueprintPublication});
  if(prepared.kind==='finished')return prepared.result;
  const {
   doc,policy,criteria,openingComparison,teachingBrief,teachingBriefDigest,analyzedAgain,editTargets,requestObservation,
   references,localSpeech,rebuild,baselinePolicyDigest,baselineSource,panelAssets,
  }=prepared;
  const a=doc.clipMentorAnalysis!;
  const qualification=await runTeachingQualification({
   task,stage,editor,doc,policy,criteria,openingComparison,panelDraft,strictEditorial,approvedDraft,phaseOwnedRevisits,
   rebuild,repairScope:locks.repairScope,restructure,opinions,analyzedAgain:!!analyzedAgain,baselineSource,baselinePolicyDigest,teachingBrief,teachingBriefDigest,
   gateway,
  });
  if(qualification.kind==='finished')return qualification.result;
  locks.repairScope=qualification.repairScope;
  if(qualification.kind==='copy_review')return await qualification.run();
  const {creatorDecisions,teachingDigest,teachingDefinition,draftQualification}=qualification;
  const selectedMainPoint=draftQualification?.pointId;
  const selectedMainOperation=draftQualification?.operationId;
  if(draftQualification){
   if(usesFirstCopyAuthor(task,locks.repairScope,a)){
    const visualDoc=materializeVisualOnlyCopy(editor.getDoc(),locks.repairScope&&writableTeachingUnits(locks.repairScope,true));
    if(visualDoc!==editor.getDoc()){
     editor.context.commands.applyDoc(visualDoc);
     if(!restructure)await editor.commit();
    }
    if(restructure&&locks.repairScope&&selectedMainPoint&&analyzedAgain){
     const groups=visualDoc.clipMentorAnalysis!.source_breakdown!.units;
     const writable=writableTeachingUnits(locks.repairScope,true);
     if(writable.length&&writable.every(id=>visualOnlyTeachingUnit(groups.find(unit=>unit.unit_id===id))))
      return await blueprintPublication.publish(visualDoc,{teaching_baseline_digest:teachingDigest,
       teaching_main_point:{pointId:selectedMainPoint,operationId:draftQualification.operationId}});
    }
   }
   let qualifiedCopy=teachingDraftPointersDigest(doc);
   locks.assertQualifiedWrite=next=>{
    const copy=teachingDraftPointersDigest(next);
    if(writingSelectionDigest(next,!!creatorDecisions)===teachingDefinition)qualifiedCopy=copy;
    else if(locks.repairScope||copy!==qualifiedCopy)throw Error('teaching_baseline_changed_before_copy');
   };
   if(!editTargets&&!restructure)await panelAssets.prepare();
  }
  if(['audio','edit','export','self_check'].includes(task.stage)){
   const recheck=await checkProductionOutputApproval({task,doc,revision:editor.revision,policy,criteria,
    openingComparison,strictEditorial,teachingBriefDigest});
   if(recheck)return recheck;
   switch(task.stage){
    case 'audio': {
     const reusedAudio=await runSavedProductionAudio(task,editor,doc,a.revision);
     if(reusedAudio)return reusedAudio;
     break;
    }
    case 'edit':
     await assertProductionEditAudio(task,doc);
     break;
    case 'export':
     return await runProductionExport(task,editor,doc,stage.signal);
    case 'self_check':
     return await runProductionPreviewReview({task,editor,doc,stage,policy,criteria,operation,executeWithRecovery});
   }
  }
  // Only these author stages may call the API model; review/export have separate host paths.
  const authored=await runProductionAuthorStage({
   task,stage,editor,doc,policy,openingComparison,openedRevision,reflowBaseline:locks.reflowBaseline,panelDraft,approvedOutput,repairScope:locks.repairScope,editTargets,
   restructure,rebuild,baselineSource,baselinePolicyDigest,creatorDecisions,teachingDefinition,teachingDigest,selectedMainPoint,
   selectedMainOperation,opinions,retainedReferenceTeaching:locks.retainedReferenceTeaching,references,localSpeech,requestObservation,gateway,blueprintPublication,
   panelAssets,
   writeGuards:{
    analysisCopyDigest:locks.analysisCopyDigest,setAnalysisCopyDigest:digest=>{locks.analysisCopyDigest=digest;},
    setLocalTeachingWrite:guard=>{locks.assertLocalTeachingWrite=guard;},opinionStop:()=>locks.opinionStop,
   },
   recordPictureAudit:artifact=>{attemptedAuthorPictures=artifact;},
  });
  if(authored.kind==='repair')return authored.result;
  return await publishAuthoredStage({
   task,stage,editor,authored,policy,panelDraft,repairScope:locks.repairScope,editTargets,restructure,baselineSource,rebuild,teachingDigest,
   selectedMainPoint,selectedMainOperation,generatedPartnerEvidence:locks.generatedPartnerEvidence,preparePanelAssets:panelAssets.prepare,requestObservation,operation,blueprintPublication,
   styleTeaching,
  });
 }catch(error){
  if(attemptedAuthorPictures)task.repairContext=readProductionRepairContext({...task.repairContext&&productionRepairRecord(task.repairContext),...attemptedAuthorPictures});
  // A later failure leaves earlier tool commits intact. Keep the draft pointer
  // only when it started current and disk still holds this editor's revision.
  if((task.stage==='audio'||task.stage==='edit'||panelDraft&&task.stage==='blueprint')
   &&task.projectRevision===openedRevision&&editor.revision!==openedRevision){
   const committed=await loadOfflineStoredProject(task.projectId);
   if(committed?.revision===editor.revision)task.projectRevision=editor.revision;
  }
  throw error;
 }finally{await editor.close();}
};
