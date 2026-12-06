import {assertTeachingRepairScope,type TeachingRepairScope} from './production-teaching-repair-scope';
import {isClipMentorAnalysis} from '../../src/clipmentor/analysis';
import {uneditedTeachingTargets,teachingEditMaterial,type teachingEditTargets} from './production-teaching-edits';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {deliverySectionsFromDoc} from '../../src/clipmentor/delivery-bindings';
import {staleRebuiltTeaching,type TeachingRebuild} from './teaching-baseline-rebuild';
import {prepareProductionBlueprint,verifyProductionNarrationFiles,productionBlueprintReadiness} from './production-readiness';
import {copyTeachingPacketFromDoc} from '../../src/clipmentor/production-gate';
import {repairableBlueprintIssue} from './production-decisions';
import {productionSourceObservationAllowed} from './production-source-evidence';
import {prepareProductionEditPublication} from './stage-audio-edit-export';
import {feedbackProjectDigest} from './production-feedback';
import type {runProductionAuthorStage} from './stage-author';
import type {prepareSourceObservation} from './stage-source-observation';
import type {createProductionGatewayEffects} from './production-gateway-effects';
import type {createBlueprintPublication} from './stage-blueprint';
import type {BaselineSource} from './teaching-baseline-source';
import type {panelEndingEvidence} from './production-panel-delivery';
import type {ProductionTask,StageContext,StageResult} from './production-types';
import type {openHeadlessEditor} from './headless-editor';
import type {ProjectDoc} from '../../src/editor/types';
import type {HandoffPolicy} from '../../shared/clipmentor-handoff';

type AuthoredStage = Extract<Awaited<ReturnType<typeof runProductionAuthorStage>>,{kind:'written'}>;

type AuthorPublication = {
 task:ProductionTask;
 stage:StageContext;
 editor:Awaited<ReturnType<typeof openHeadlessEditor>>;
 authored:AuthoredStage;
 policy:HandoffPolicy|null;
 panelDraft:boolean;
 repairScope?:TeachingRepairScope;
 editTargets:ReturnType<typeof teachingEditTargets>;
 restructure:boolean;
 baselineSource:(doc:ProjectDoc,task?:ProductionTask)=>BaselineSource;
 rebuild?:TeachingRebuild;
 teachingDigest?:string;
 selectedMainPoint?:string;
 selectedMainOperation?:string;
 generatedPartnerEvidence?:ReturnType<typeof panelEndingEvidence>;
 preparePanelAssets:()=>Promise<{issue?:string}>;
 requestObservation:Awaited<ReturnType<typeof prepareSourceObservation>>;
 operation:ReturnType<typeof createProductionGatewayEffects>['operation'];
 blueprintPublication:ReturnType<typeof createBlueprintPublication>;
 styleTeaching:()=>boolean;
};

export async function publishAuthoredStage({
 task,stage,editor,authored,policy,panelDraft,repairScope,editTargets,restructure,baselineSource,rebuild,teachingDigest,
 selectedMainPoint,selectedMainOperation,generatedPartnerEvidence,preparePanelAssets,requestObservation,operation,blueprintPublication,
 styleTeaching,
}:AuthorPublication):Promise<StageResult>{
 const {runId,editBase,edits,exemplarRead,beforeExecution,analysisStage,recoveredWrite,pictureArtifact,repairArtifact}=authored;
 let next=editor.getDoc();const analysis=next.clipMentorAnalysis;
 if(repairScope)assertTeachingRepairScope(repairScope,next,task.stage!=='analysis',generatedPartnerEvidence);
 if(!isClipMentorAnalysis(analysis)||!analysis.points.length||!analysis.blueprint.length||!analysis.evidence.length)throw new Error('analysis_stage_incomplete');
 if(editTargets&&repairScope){
  const missing=uneditedTeachingTargets(editTargets,edits);
  if(missing.length)throw Error('teaching_final_narration_repair_no_progress: 点名内容未写入。'+missing.map(target=>target.location).join('、'));
  const saved=await loadOfflineStoredProject(task.projectId);
  if(saved?.revision!==editor.revision)throw Error('production_saved_readback_mismatch');
  return {artifact:{revision:saved.revision,analysisRevision:analysis.revision,runId,...pictureArtifact(),
   teaching_baseline_digest:teachingDigest,teaching_edit:{baseRevision:editBase,changes:edits,
    frozenGroups:repairScope.groups.filter(group=>!editTargets.some(target=>target.unitId===group.id)).map(group=>group.id),
    inheritedDelivery:deliverySectionsFromDoc(saved.doc).map(section=>section.section_id),
    groups:teachingEditMaterial(saved.doc,editTargets)}}};
 }
 if(task.stage==='blueprint'){
  if(restructure)return await blueprintPublication.publish(next,repairArtifact());
  if(panelDraft){
   const source=baselineSource(next);
   const stale=rebuild?staleRebuiltTeaching(source,next,rebuild,repairScope):[];
   if(stale.length){
    await editor.commit();
    return {artifact:{revision:editor.revision,teaching_baseline_issue:'仍需成组更新讲解和画面：'+stale.join(', ')},repair:'blueprint'};
   }
  }
  if(task.input.panelDelivery){
   const document=await preparePanelAssets();
   if(document.issue){await editor.commit();return {artifact:{revision:editor.revision,blueprint_structure_issue:document.issue,...pictureArtifact()},repair:'blueprint'};}
   next=editor.getDoc();
  }
  try{await prepareProductionBlueprint(next);}catch(error){
   let issue=error instanceof Error?error.message:'';
   if(panelDraft&&issue==='Invalid teaching review packet'){
    const packet=await copyTeachingPacketFromDoc(next);
    const missing=packet.units.filter(unit=>!unit.points.some(point=>point.role==='primary'));
    issue=`blueprint_stage_incomplete:${JSON.stringify(missing.length
     ?missing.map(unit=>({code:'teaching_unit_primary_point_missing',id:unit.unit_id}))
     :[{code:'teaching_review_packet_invalid',id:'analysis'}])}`;
   }
   if(!task.input.humanBlueprintReview||!repairableBlueprintIssue(issue))throw error;
   await editor.commit();
   const saved=await loadOfflineStoredProject(task.projectId);
   if(saved?.revision!==editor.revision)throw new Error('production_saved_readback_mismatch');
   return {artifact:{revision:saved.revision,blueprint_structure_issue:issue,...pictureArtifact()},repair:'blueprint'};
  }
  // Submit the full initial source once after the structural packet is usable,
  // even when the author already completed the draft using local evidence.
  if(panelDraft&&!task.attempts.observation&&!task.sourceObservationUnavailableOperation&&productionSourceObservationAllowed(task)){
   const result=await requestObservation({operationId:operation('initial-source'),maxRequests:1,expectedRevision:analysis.revision},'initial-source') as {ok?:boolean;error?:string};
   if(result.ok!==true&&!task.sourceObservationUnavailableOperation&&task.attempts.observation>0)
    throw Error(result.error??'未取得可恢复的原片观察回执');
  }
 }
 if(task.stage==='audio')await verifyProductionNarrationFiles(next,task.input.voice);
 if(analysisStage)return await analysisStage.publish(next,recoveredWrite);
 let editArtifact:Record<string,unknown>|undefined;
 if(task.stage==='edit'){
  const publication=await prepareProductionEditPublication({
   task,editor,stage,next,beforeExecution:beforeExecution!,analysisRevision:analysis.revision,runId,policy,styleTeaching,
  });
  if(publication.kind==='repair')return publication.result;
  next=publication.doc;
  editArtifact=publication.artifact;
 }
 await editor.commit();
 const saved=await loadOfflineStoredProject(task.projectId);
 if(!saved||saved.revision!==editor.revision
  ||task.stage==='edit'&&feedbackProjectDigest(saved.doc)!==feedbackProjectDigest(editor.getDoc()))
  throw new Error('production_saved_readback_mismatch');
 if(editArtifact){
  if(editArtifact.revision!==saved.revision||feedbackProjectDigest(next)!==feedbackProjectDigest(saved.doc))
   throw Error('production_saved_readback_mismatch');
  return {artifact:editArtifact};
 }
 const blueprintReadiness=await productionBlueprintReadiness(saved.doc,task.input.voice);
 return {artifact:{revision:editor.revision,analysisRevision:analysis.revision,runId,blueprintReadiness,
  ...pictureArtifact(),
  ...(exemplarRead?{exemplarRead}:{}),
  ...(teachingDigest?{teaching_baseline_digest:teachingDigest}:{}),
  ...(selectedMainPoint&&selectedMainOperation?{teaching_main_point:{pointId:selectedMainPoint,operationId:selectedMainOperation}}:{}),
  semantic_quality:'not_certified_by_structure'}};
}
