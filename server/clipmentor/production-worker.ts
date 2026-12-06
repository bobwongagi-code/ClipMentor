import {runProductionAuthorStage} from './stage-author';
import {runTeachingQualification} from './stage-teaching-qualification';
import {createProductionGatewayEffects} from './production-gateway-effects';
import {
 mergedSourceEvidence,prepareSourceObservation,resumeSourceObservation,saveSourceEvidence,
} from './stage-source-observation';
import {productionAuthorCriteria} from './production-opening-policy';
import {resumeTeachingAnalysis} from './stage-analysis';
import {createBlueprintPublication} from './stage-blueprint';
import {
 assertCanvasReflowPreservation,assertProductionEditAudio,checkProductionOutputApproval,isBoundCanvasReflow,
 prepareProductionEditPublication,runProductionExport,
 runProductionPreviewReview,runSavedProductionAudio,
} from './stage-audio-edit-export';
import {usesFirstCopyAuthor} from './production-stage-policy';
import {productionRepairRecord,readProductionRepairContext} from './production-repair-state';
import {assertEditorLocks} from './production-editor-groups';

import {requiresTeachingLine} from './production-generation';
import {creatorSharedTeaching} from './production-creator-quality';
import {materializeVisualOnlyCopy} from './production-first-copy';
import {teachingEditMaterial,teachingEditTargets,uneditedTeachingTargets} from './production-teaching-edits';
import {assertReferenceRepairTeaching,retainedReferenceRepairTeaching} from './production-source-policy';
import {repairableBlueprintIssue} from './production-decisions';

import {productionTeachingPresentation} from './production-teaching-presentation';
import {feedbackProjectDigest} from './production-feedback';
import {guardBlueprintOpinionWrite} from './production-blueprint-opinions';
import {assertTeachingRepairScope,teachingRepairScopeNeedsUpgrade,unlocatedTeachingRepair,upgradeTeachingRepairScope,writableTeachingUnits} from './production-teaching-repair-scope';
import {digestValue} from '../agent-runs/store-values';
import {boundNarrationCriterion,staleRebuiltTeaching} from './production-teaching-baseline';
import {confirmedTeachingDigest,teachingBaselineSource,teachingDraftPointersDigest,writingSelectionDigest} from './teaching-baseline-source';

import {revisionOf} from '../../src/agent/external-edit-session';
import {copyTeachingPacketFromDoc} from '../../src/clipmentor/production-gate';
import {handoffDigest} from '../../shared/clipmentor-handoff';

import {deliverySectionsFromDoc} from '../../src/clipmentor/delivery-bindings';
import {visualOnlyTeachingUnit} from '../../src/clipmentor/source-breakdown';
import {productionSourceObservationAllowed} from './production-source-evidence';
import {invalidateChangedReviews,isClipMentorAnalysis} from '../../src/clipmentor/analysis';
import {resolveUploadFile} from '../media-dir';
import {sha256File} from '../../shared/node-content-hash';
import {productionLocalSpeech,registerProductionLocalSpeech} from './production-local-speech';
import {preparePanelStoryboardForAuthor,panelStoryboardAsset,panelSalesEvidence,panelEndingEvidence,preparePanelPartnerCard,panelPartnerPicture,partnerStoryboardRequired} from './production-panel-delivery';

import {currentCreatorDocument} from './creator-storyboard-document';
import {verifyProductionNarrationFiles,prepareProductionBlueprint,productionBlueprintReadiness} from './production-readiness';
import {openHeadlessEditor} from './headless-editor';
import {loadOfflineProjectVersion,loadOfflineStoredProject} from '../external-agent/offline-project-store';
import type {ProjectDoc} from '../../src/editor/types';

import {productionOpeningComparison,productionReviewRequirements,productionTeachingBrief,assertConfirmedReviewGroups} from './production-task';
import {publishedProductionParent,selectProductionAudience} from './production-output-authority';
import {confirmedOutputCopyLocks} from './production-blueprint-opinions';

import {boundVisualCriteria,teachingReferenceInputs} from './visual-done-criteria';
import {assertProductionCanvas} from './production-format';
export {productionPreviewFacts} from './production-preview-facts';
export {reconcileBlockedBlueprint} from './production-blueprint-recovery';
export {productionBoardPhaseIssues} from './production-readiness';

import {isPanelBlueprintDraft,panelBlueprintRequirementsDigest,pendingBlueprintRepairPublication,type StageWorker} from './production-task';

/** The same service worker is used by the HTTP task and by zero-provider regression fixtures. */
export const productionStageWorker:StageWorker=async(task,stage)=>{
 let reflowBaseline:ProjectDoc|undefined;
 let attemptedAuthorPictures:Record<string,unknown>|undefined;
 const panelDraft=isPanelBlueprintDraft(task);
 let generatedPartnerPicture:ReturnType<typeof panelPartnerPicture>;
 let generatedPartnerEvidence:ReturnType<typeof panelEndingEvidence>|undefined;
 let repairScope=panelDraft
  ?task.repairContext?.activeRepair?.teaching_repair_scope:undefined;
 const restructure=!!(repairScope?.groupPlayback||repairScope?.mainArbitration);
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
 let analysisCopyDigest:string|undefined;
 let retainedReferenceTeaching:ReturnType<typeof retainedReferenceRepairTeaching>;
 let assertQualifiedWrite:((doc:ProjectDoc)=>void)|undefined;
 let assertLocalTeachingWrite:((doc:ProjectDoc)=>void)|undefined;
 const opinions=task.repairContext?.activeRepair?.pending_blueprint_feedback?undefined:task.blueprintOpinions;
 let opinionStop:Error|undefined;
 const styleTeaching=()=>!!task.input.panelDelivery&&!reflowBaseline
  &&!task.sharedProduction?.prepared&&!task.repairContext?.activeRepair?.final_feedback;
 const editor=await openHeadlessEditor({creatorStoryboardDraft:task.stage==='blueprint'&&!!task.input.panelDelivery,projectId:task.projectId,runId:task.taskId,origin:task.input.author.origin,review:task.input.reviewer,reviewBackend:task.input.reviewerBackend,retryGateway:task.input.humanBlueprintReview,voice:task.input.voice,signal:stage.signal,finalFeedback:task.repairContext?.activeRepair?.final_feedback,
  ...(task.stage==='edit'&&task.input.panelDelivery?{projectForTimelinePreview:(doc:ProjectDoc)=>
   styleTeaching()?productionTeachingPresentation(doc,{apply:true}).doc:doc}:{}),
  ...(task.input.panelDelivery||opinions?{assertCanvas:(next:ProjectDoc)=>{
   if(task.input.panelDelivery)assertProductionCanvas(next);
   if(task.stage==='analysis'||task.stage==='blueprint'||task.stage==='copy_review')assertEditorLocks(next,task);
   if(reflowBaseline)assertCanvasReflowPreservation(reflowBaseline,next);
   assertConfirmedTeaching(next);
   assertReferenceRepairTeaching(retainedReferenceTeaching,next);
   if(opinionStop)throw opinionStop;
   if(opinions){
    try{guardBlueprintOpinionWrite(opinions,next);}
    catch(error){
     if(error instanceof Error&&error.message.startsWith('blueprint_repair_no_progress '))opinionStop=error;
     throw error;
    }
   }
   if(repairScope)assertTeachingRepairScope(repairScope,next,task.stage!=='analysis',generatedPartnerEvidence);
   assertLocalTeachingWrite?.(next);
   if(analysisCopyDigest&&teachingDraftPointersDigest(next)!==analysisCopyDigest)throw Error('teaching_baseline_analysis_cannot_write_copy');
   assertQualifiedWrite?.(next);
  }}:{}),
  stageEditWrites:task.stage==='edit'||teachingAnalysis||task.stage==='blueprint'&&restructure,
  registerInitialBreakdown:teachingAnalysis&&task.input.blueprintGeneration?.analysisRegistration==='source-breakdown-v1',
  requireRevisitPurpose:phaseOwnedRevisits,requireTeachingLine:requiresTeachingLine(task.input),
  assertCurrent:stage.assertCurrent,effect:(kind,key,work,recover)=>stage.effect(kind,key,work,recover)});
 const openedRevision=editor.revision;
 const blueprintPublication=createBlueprintPublication({task,stage,editor,restructure,getScope:()=>repairScope});
 if(panelDraft&&task.stage==='analysis')analysisCopyDigest=teachingDraftPointersDigest(editor.getDoc());
 editor.context.getAgentRunSignal=()=>stage.signal;
 const gateway=createProductionGatewayEffects(task,stage,editor);
 const {executeWithRecovery,operation}=gateway;
 const blueprint=task.stage==='copy_review'&&panelDraft&&!opinions&&!repairScope?task.completed.blueprint:undefined;
 const reviewEpoch=`copy_review:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:`;
 const unsubmittedBlueprint=blueprint&&blueprint.artifact.revision===task.projectRevision&&!blueprint.artifact.teaching_edit
  &&!Object.keys(task.effects).some(key=>key.startsWith(reviewEpoch))?blueprint:undefined;
 const bindImportedBlueprint=async(artifact:NonNullable<typeof blueprint>,analysisRevision:number)=>{
  const blueprintReadiness=await productionBlueprintReadiness(editor.getDoc(),task.input.voice);
  task.projectRevision=editor.revision;
  artifact.artifact={...artifact.artifact,revision:editor.revision,analysisRevision,blueprintReadiness};
 };
 try{
  if(repairScope){
   if(!repairPublication&&teachingRepairScopeNeedsUpgrade(repairScope)){
    const original=editor.revision===repairScope.revision?editor.getDoc():await loadOfflineProjectVersion(task.projectId,repairScope.revision);
    if(!original)throw Error(unlocatedTeachingRepair);
    repairScope=upgradeTeachingRepairScope(repairScope,original,revisionOf(original));
   }
   if(repairScope.balance&&task.stage!=='analysis'&&task.input.panelDelivery){
    const opened=editor.getDoc(),scope=task.input.panelDelivery;
    const picture=panelPartnerPicture(opened,scope,await currentCreatorDocument(opened));
    generatedPartnerPicture=picture;
    if(picture)generatedPartnerEvidence=panelEndingEvidence('existing_partner',[picture.asset_id,scope.productAssetId,picture.layout.storyboard.asset_id]);
   }
   assertTeachingRepairScope(repairScope,editor.getDoc(),task.stage!=='analysis',generatedPartnerEvidence);
  }
  if(teachingAnalysis)retainedReferenceTeaching=retainedReferenceRepairTeaching(editor.getDoc(),task);
  assertConfirmedTeaching(editor.getDoc());
  const teachingPublication=teachingAnalysis?task.teachingAnalysisPublication:undefined;
  if(teachingPublication){
   return await resumeTeachingAnalysis(task,stage,editor,teachingPublication,digest=>{analysisCopyDigest=digest;});
  }
  if(repairPublication)return await blueprintPublication.commit(repairPublication);
  const publication=task.stage==='edit'?task.editPublication:undefined;
  if(publication){
   const saved=await loadOfflineStoredProject(task.projectId);
   const requirements=await productionReviewRequirements(task.projectId);
   if(!saved||publication.repairEpoch!==task.repairs||publication.feedbackUsed!==task.feedbackUsed
    ||task.projectRevision!==undefined&&task.projectRevision!==publication.baseRevision&&task.projectRevision!==saved.revision
    ||publication.requirementsDigest!==digestValue(requirements?.brief.doneCriteria??[])
    ||publication.artifact.revision!==saved.revision||saved.revision!==editor.revision
    ||publication.outputDigest!==feedbackProjectDigest(saved.doc)||publication.outputDigest!==feedbackProjectDigest(editor.getDoc()))
    throw Error('production_edit_publication_unconfirmed');
   await stage.assertCurrent?.();
   return {artifact:publication.artifact};
  }
  if(task.projectRevision&&editor.revision!==task.projectRevision){
   // A restart can see only the project commit if review has not yet reserved its first effect.
   const previous=unsubmittedBlueprint&&await loadOfflineProjectVersion(task.projectId,task.projectRevision);
   const current=editor.getDoc();
   const recovered=previous&&previous.clipMentorAnalysis&&current.clipMentorAnalysis
    &&await mergedSourceEvidence(task,previous.clipMentorAnalysis,current.clipMentorAnalysis.audit);
   if(recovered)await invalidateChangedReviews(recovered);
   if(!unsubmittedBlueprint||!previous||!recovered
    ||revisionOf({...previous,clipMentorAnalysis:recovered})!==editor.revision)
    throw new Error('production_project_changed; reconcile the saved project before resuming');
   await bindImportedBlueprint(unsubmittedBlueprint,recovered.revision);
  }
  if(panelDraft&&task.stage==='blueprint'&&Array.isArray(savedNarrationFindings)){
   const baseline=editor.getDoc().clipMentorAnalysis?.source_breakdown;
   for(const finding of savedNarrationFindings){
    const covered=baseline?.units.find(unit=>unit.unit_id===finding.unit_id)?.coverage.some(
     item=>item.point_id===finding.point_id&&item.treatment==='explain');
    const point=covered?baseline?.points.find(item=>item.point_id===finding.point_id&&item.role==='primary'):undefined;
    if(!boundNarrationCriterion(finding.baseline_criterion,point?.teaching_basis))
     throw Error('teaching_final_narration_baseline_criterion_stale_in_saved_review');
   }
  }
  if(isBoundCanvasReflow(task,editor.getDoc()))reflowBaseline=structuredClone(editor.getDoc());
  else if(task.input.panelDelivery)assertProductionCanvas(editor.getDoc());
  const policy=await productionReviewRequirements(task.projectId),criteria=boundVisualCriteria(policy);
  const analyzedAgain=repairScope&&repairScope.revision!==editor.revision&&task.completed.analysis?.artifact.revision===editor.revision;
  const editTargets=task.stage==='blueprint'&&repairScope&&!analyzedAgain&&!repairScope.mainArbitration&&!repairScope.groupPlayback?teachingEditTargets(repairScope,editor.getDoc()):undefined;
  if(editTargets&&!editTargets.length)throw Error(unlocatedTeachingRepair);
  const localCopyReview=task.stage==='copy_review'
   &&task.completed?.blueprint?.artifact.revision===editor.revision&&!!task.completed.blueprint.artifact.teaching_edit;
  if(!editor.getDoc().clipMentorAnalysis){
   const doc=editor.getDoc(),source=doc.assets.find(a=>a.id===task.input.sourceAssetId);
   if(!source||source.kind!=='video')throw new Error('Original video asset missing');
   const file=resolveUploadFile(source.src.replace(/^\/media\/uploads\//,''));if(!file)throw new Error('Original upload unavailable');
   const hash=await sha256File(file);
   if(source.sourceContentHash&&source.sourceContentHash!==hash)throw new Error('Original source changed');
   editor.context.commands.applyDoc({...doc,assets:doc.assets.map(a=>a.id===source.id?{...a,sourceContentHash:hash}:a),clipMentorAnalysis:{
    schema_version:1,analysis_id:`production:${task.taskId}`,revision:1,source:{asset_id:source.id,sourceContentHash:hash,duration_seconds:source.durationInFrames/editor.context.getState().fps,fps:editor.context.getState().fps},
    product:task.input.product,import_origin:'production_source_facts_only',evidence:task.input.panelDelivery?[
     ...(task.input.panelDelivery.salesEvidenceId?[panelSalesEvidence(source.id,task.input.panelDelivery.salesAssetId,productionOpeningComparison(task,policy,editor.getDoc())?.results)]:[]),
     panelEndingEvidence('new_contact',[task.input.panelDelivery.ctaAssetId]),
    ]:[],points:[],blueprint:[],transcripts:[],reviews:[],audit:[]}});
   if(!teachingAnalysis)await editor.commit();
  }
  const continuation=task.stage==='blueprint'?task.sourceObservationContinuation:undefined;
  if(continuation)return await resumeSourceObservation(task,editor,panelDraft,continuation,executeWithRecovery);
  // Keep the evidence used by a submitted review, a scoped repair or an approved output intact.
  if(!approvedOutput&&!opinions&&!editTargets&&!localCopyReview&&!repairScope
   &&(task.stage==='blueprint'||task.stage==='copy_review'&&(!panelDraft||unsubmittedBlueprint))){
   const next=await mergedSourceEvidence(task,editor.getDoc().clipMentorAnalysis!);
   if(next){
    await saveSourceEvidence(task,editor,next);
    if(unsubmittedBlueprint)await bindImportedBlueprint(unsubmittedBlueprint,next.revision);
    else if(task.stage==='copy_review'){
     return {artifact:{revision:editor.revision,source_evidence_import:'saved_receipts'},repair:'blueprint'};
    }
   }
  }
  const panelScope=task.input.panelDelivery;
  const preparePanelAssets=async():Promise<{issue?:string}>=>{
   if(restructure||panelScope?.audience==='new_contact')return {};
   const initial=editor.getDoc();
   const prepared=await preparePanelStoryboardForAuthor(initial,stage.signal,partnerStoryboardRequired(panelScope));
   if(prepared.issue)return prepared;
   const withAsset=(doc:ProjectDoc,asset:ProjectDoc['assets'][number],prefix:string)=>{
    const assets=doc.assets.filter(prior=>prior.id!==asset.id);
    const index=assets.findIndex(prior=>prior.kind==='image'&&prior.id.startsWith(prefix));
    assets.splice(index<0?assets.length:index,0,asset);
    return {...doc,assets};
   };
   const withStoryboard=prepared.asset?withAsset(initial,prepared.asset,'clipmentor-storyboard-'):initial;
   const card=panelScope?await preparePanelPartnerCard(withStoryboard,panelScope,stage.signal):undefined;
   if(card&&panelScope){
    const storyboard=panelStoryboardAsset(withStoryboard,await currentCreatorDocument(withStoryboard));
    if(!storyboard)throw Error('existing_partner_storyboard_binding_changed');
    const next=withAsset(withStoryboard,card,'clipmentor-partner-');
    const analysis=next.clipMentorAnalysis!;
    const binding=panelEndingEvidence('existing_partner',[card.id,panelScope.productAssetId,storyboard.id]);
    generatedPartnerPicture=panelPartnerPicture(next,panelScope,await currentCreatorDocument(next));
    generatedPartnerEvidence=binding;
    if(!analysis.evidence.some(entry=>entry.evidence_id===binding.evidence_id))next.clipMentorAnalysis={...analysis,evidence:[...analysis.evidence,binding]};
    editor.context.commands.applyDoc(next);
   }else if(prepared.asset)editor.context.commands.applyDoc(withStoryboard);
   if(card||prepared.asset)await editor.commit();
   return prepared;
  };
  if(task.stage==='blueprint'&&panelScope&&!panelDraft&&editor.getDoc().clipMentorAnalysis?.source_breakdown?.units.length)await preparePanelAssets();
  const localSpeech=panelDraft&&['analysis','blueprint'].includes(task.stage)&&!editTargets&&!restructure
   ?await productionLocalSpeech(editor.getDoc(),task.taskId,stage.signal):undefined;
  if(localSpeech){
   const previous=editor.getDoc(),withSpeech=registerProductionLocalSpeech(previous.clipMentorAnalysis!,localSpeech);
   if(withSpeech){
    await invalidateChangedReviews(withSpeech);
    if(!isClipMentorAnalysis(withSpeech))throw Error('local_source_speech_invalid');
    editor.context.commands.applyDoc({...previous,clipMentorAnalysis:withSpeech});
    if(!teachingAnalysis)await editor.commit();
   }
  }
  const doc=editor.getDoc(),a=doc.clipMentorAnalysis!;
  if(a.source.asset_id!==task.input.sourceAssetId)throw new Error('Task/source binding changed');
  const requestObservation=await prepareSourceObservation(task,editor,panelDraft,a.source.sourceContentHash,localSpeech,executeWithRecovery);
  const references=['analysis','blueprint','copy_review'].includes(task.stage)
   ?await teachingReferenceInputs(doc,criteria,{resolve:resolveUploadFile,hash:sha256File}):[];
  const openingComparison=productionOpeningComparison(task,policy,doc);
  const teachingBrief=productionTeachingBrief(task,policy,doc);
  const teachingBriefDigest=teachingBrief?await handoffDigest(teachingBrief):undefined;
  const rebuild=panelDraft?task.repairContext?.activeRepair?.teaching_rebuild:undefined;
  const baselineRequirements=productionAuthorCriteria(task,policy,doc);
  const baselinePolicyDigest=panelBlueprintRequirementsDigest(policy);
  if(repairScope&&repairScope.requirements!==baselinePolicyDigest)throw Error(unlocatedTeachingRepair);
  const baselineSource=(next:ProjectDoc,reviewTask=task)=>teachingBaselineSource(next,reviewTask,baselineRequirements,policy?.brief.objective,
   references.length?digestValue(references):undefined);
  const qualification=await runTeachingQualification({
   task,stage,editor,doc,policy,criteria,openingComparison,panelDraft,strictEditorial,approvedDraft,phaseOwnedRevisits,
   rebuild,repairScope,restructure,opinions,analyzedAgain:!!analyzedAgain,baselineSource,baselinePolicyDigest,teachingBrief,teachingBriefDigest,
   gateway,
  });
  if(qualification.kind==='finished')return qualification.result;
  repairScope=qualification.repairScope;
  if(qualification.kind==='copy_review')return await qualification.run();
  const {creatorDecisions,teachingDigest,teachingDefinition,draftQualification}=qualification;
  const selectedMainPoint=draftQualification?.pointId;
  const selectedMainOperation=draftQualification?.operationId;
  if(draftQualification){
   if(usesFirstCopyAuthor(task,repairScope,a)){
    const visualDoc=materializeVisualOnlyCopy(editor.getDoc(),repairScope&&writableTeachingUnits(repairScope,true));
    if(visualDoc!==editor.getDoc()){
     editor.context.commands.applyDoc(visualDoc);
     if(!restructure)await editor.commit();
    }
    if(restructure&&repairScope&&selectedMainPoint&&analyzedAgain){
     const groups=visualDoc.clipMentorAnalysis!.source_breakdown!.units;
     const writable=writableTeachingUnits(repairScope,true);
     if(writable.length&&writable.every(id=>visualOnlyTeachingUnit(groups.find(unit=>unit.unit_id===id))))
      return await blueprintPublication.publish(visualDoc,{teaching_baseline_digest:teachingDigest,
       teaching_main_point:{pointId:selectedMainPoint,operationId:draftQualification.operationId}});
    }
   }
   let qualifiedCopy=teachingDraftPointersDigest(doc);
   assertQualifiedWrite=next=>{
    const copy=teachingDraftPointersDigest(next);
    if(writingSelectionDigest(next,!!creatorDecisions)===teachingDefinition)qualifiedCopy=copy;
    else if(repairScope||copy!==qualifiedCopy)throw Error('teaching_baseline_changed_before_copy');
   };
   if(!editTargets&&!restructure)await preparePanelAssets();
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
   task,stage,editor,doc,policy,openingComparison,openedRevision,reflowBaseline,panelDraft,approvedOutput,repairScope,editTargets,
   restructure,rebuild,baselineSource,baselinePolicyDigest,creatorDecisions,teachingDefinition,teachingDigest,selectedMainPoint,
   selectedMainOperation,opinions,retainedReferenceTeaching,references,localSpeech,requestObservation,gateway,blueprintPublication,
   panelAssets:{prepare:preparePanelAssets,picture:()=>generatedPartnerPicture,recordPicture:picture=>{generatedPartnerPicture=picture;}},
   writeGuards:{
    analysisCopyDigest,setAnalysisCopyDigest:digest=>{analysisCopyDigest=digest;},
    setLocalTeachingWrite:guard=>{assertLocalTeachingWrite=guard;},opinionStop:()=>opinionStop,
   },
   recordPictureAudit:artifact=>{attemptedAuthorPictures=artifact;},
  });
  if(authored.kind==='repair')return authored.result;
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
