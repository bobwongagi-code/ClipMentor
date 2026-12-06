import {productionAuthorCriteria} from './production-opening-policy';
import {
 authorStageGoal,creatorConfirmedDecisions,exemplarReference,firstCopyGoal,loadProductionAuthorGuidance,
 productionAuthorTaskData,productionFirstCopyRequest,referenceAuthorFields,shotSelectionCopy,spokenWritingDirection,
} from './stage-author-brief';
import {prepareMissingPartnerEnding,productionAuthorToolExecutor,productionStageToolAllowed} from './stage-author-tools';
import {createTeachingAnalysisStage,resumeTeachingAnalysis} from './stage-analysis';
import {createBlueprintPublication,prepareProductionCopyReview,runProductionCopyReview} from './stage-blueprint';
import {
 assertCanvasReflowPreservation,assertProductionEditAudio,checkProductionOutputApproval,isBoundCanvasReflow,
 prepareProductionEditParameters,prepareProductionEditPublication,runProductionExport,
 runProductionPreviewReview,runSavedProductionAudio,
} from './stage-audio-edit-export';
import {usesFirstCopyAuthor,usesListenerBrief} from './production-stage-policy';
import {creatorQualityRepair,scopedBlueprintFollowup,teachingReviewRouting} from './teaching-review-router';
import {productionRepairRecord,readProductionRepairContext} from './production-repair-state';
import {assertEditorLocks} from './production-editor-groups';

import {spokenTeachingView} from './source-viewer-lesson';
import {teachingSourceEvidence} from '../../src/clipmentor/teaching-source-evidence';
import {applyEndingWords,inheritedEndingWords} from './production-ending-copy';
import {requiresTeachingLine,usesCreatorRubric} from './production-generation';
import {creatorSharedTeaching,creatorWorksheetGaps} from './production-creator-quality';
import {productionWorkDeadline} from './production-shared-clock';
import {recoveredAnalysisWrite,sourceBreakdownFailures} from './production-analysis-recovery';
import {prepareAuthorPictures} from './production-author-pictures';
import {firstCopyAuthor,materializeVisualOnlyCopy,firstCopyFrameSchema,firstCopySchemaForModel} from './production-first-copy';
import {reusePairedToolFrames} from './author-frame-reuse';
import {prepareTeachingEdit,recordTeachingWriteFailure,resolveTeachingEdit,stopTeachingWrite,teachingEditMaterial,teachingEditSchema,teachingEditTargets,uneditedTeachingTargets} from './production-teaching-edits';
import {productionReferenceSelection,productionReferenceTool,productionReferenceKinds} from './production-references';
import {assertReferenceRepairTeaching,frozenTeachingTopics,retainedReferenceRepairTeaching} from './production-source-policy';
import {compactProductionTaskHistory,findArchivedProductionGatewayDecision} from './production-task-history';
import {blueprintFindingKeys,blueprintFindings,productionAuthorDecision,repairableBlueprintIssue} from './production-decisions';




import {primarySpokenPoints,spokenRegistrationGaps} from '../../src/clipmentor/teaching-selection';
import {BlueprintReviewSourceError,blueprintSourceSample,blueprintReviewPictures} from './blueprint-review-board';

import {productionTeachingPresentation} from './production-teaching-presentation';
import {feedbackProjectDigest,captureBlueprintFeedbackSummary} from './production-feedback';
import {guardBlueprintOpinionWrite} from './production-blueprint-opinions';
import {assertTeachingRepairProgress,assertTeachingRepairScope,copyTeachingRepairScope,mergeTeachingRepairBreakdown,repairReflectionInput,selectionRepairSchema,selectionTeachingRepairScope,teachingSelectionReviewScope,teachingRepairScopeNeedsUpgrade,unlocatedTeachingRepair,upgradeTeachingRepairScope,writableTeachingUnits,type TeachingRepairScope} from './production-teaching-repair-scope';
import {currentExecutionPreparation} from './execution-view';
import {createHash} from 'node:crypto';
import {digestValue} from '../agent-runs/store-values';
import {analogyEvidenceWriteFailure,approvedTeachingSelection,blueprintTeachingSelection,boundNarrationCriterion,checkTeachingBaseline,confirmedTeachingDigest,creatorPictureReview,interruptedClosingPlanUnit,newlyChangedTeaching,qualifiedTeachingDigest,staleRebuiltTeaching,teachingBaselineSource,teachingDraftPointersDigest,teachingPointGaps,unchangedRejectedTeaching,unchangedWholeFilmTeaching,type BaselineReview} from './production-teaching-baseline';

import {revisionOf} from '../../src/agent/external-edit-session';
import {createRun,flushRunPersistence} from '../agent-runs/store';
import {executeRun} from '../agent-runs/executor';
import {canonicalServerRunToolCatalog} from '../agent-runs/tool-policy';
import {type SourceVideoReceipt,type SourceVideoTask,type SourceVideoRequest} from '../../shared/clipmentor-source-video';
import {loadAgentArtifact,storeAgentArtifact} from '../../src/persist/agentRuntimeStore';
import {currentAgentSessionGeneration} from '../../src/persist/agentSessionGeneration';
import {copyTeachingPacketFromDoc,copyReviewSubject} from '../../src/clipmentor/production-gate';
import {handoffDigest} from '../../shared/clipmentor-handoff';

import {openingSpokenMetrics} from '../../src/clipmentor/opening-spoken-metrics';
import {deliverySectionsFromDoc} from '../../src/clipmentor/delivery-bindings';
import {picturePhaseLineIds} from '../../src/clipmentor/blueprint-picture-notices';
import {copyPreparationReady,checkSourceBreakdown,visualOnlyTeachingUnit} from '../../src/clipmentor/source-breakdown';
import {completedSourceEvidenceOperations,importProductionSourceEvidence,productionSourceObservationAllowed,productionReviewObservation,verifiedUnavailableSourceObservation} from './production-source-evidence';
import {invalidateChangedReviews,isClipMentorAnalysis} from '../../src/clipmentor/analysis';
import {isExternalServerDirectTool} from '../../src/agent/external-tool-policy';
import {resolveUploadFile} from '../media-dir';
import {sha256File} from '../../shared/node-content-hash';
import {setTimeout as sleep} from 'node:timers/promises';
import {readSourceVideoReceipt,recoverSourceVideoReceipt,sourceVideoDependencies} from './source-video';
import {productionLocalSpeech,registerProductionLocalSpeech} from './production-local-speech';
import {recoverProductionGateway,type GatewayRecoveryDecision} from './production-recovery';
import {preparePanelStoryboardForAuthor,panelStoryboardAsset,panelSalesEvidence,panelEndingEvidence,preparePanelPartnerCard,panelPartnerPicture,partnerStoryboardRequired} from './production-panel-delivery';

import {currentCreatorDocument} from './creator-storyboard-document';
import {storyboardRowFrameInstruction,storyboardRowInputFailure,storyboardRowMenu,storyboardRowSchema} from './production-storyboard-rows';
import {productionBoardPhaseIssues,verifyProductionNarrationFiles,prepareProductionBlueprint,productionBlueprintReadiness} from './production-readiness';
import {openHeadlessEditor} from './headless-editor';
import {loadOfflineProjectVersion,loadOfflineStoredProject} from '../external-agent/offline-project-store';
import type {ProjectDoc} from '../../src/editor/types';

import {productionOpeningComparison,productionReviewRequirements,productionTeachingBrief,assertConfirmedReviewGroups} from './production-task';
import {publishedProductionParent,selectProductionAudience} from './production-continuation';
import {confirmedOutputCopyLocks} from './production-blueprint-opinions';

import {boundVisualCriteria,teachingReferenceInputs} from './visual-done-criteria';
import {assertProductionCanvas} from './production-format';
export {productionPreviewFacts} from './production-preview-facts';
export {reconcileBlockedBlueprint} from './production-blueprint-recovery';
export {productionBoardPhaseIssues} from './production-readiness';

/** Use the existing artifact contract, including its 20-character ID bound. */
export function productionGatewayDecisionArtifact(task:ProductionTask,revision:string,kind:'review'|'preview_review'|'observation',
 decision:GatewayRecoveryDecision,remaining:number){
 const body=JSON.stringify({type:'clipmentor-gateway-recovery/v1',taskId:task.taskId,stage:task.stage,
  revision,decision,remaining,hardLimit:task.input.budget[kind]??0});
 const sha=createHash('sha256').update(body).digest('hex');
 return {version:1 as const,artifactId:'g_'+sha.slice(0,18),projectId:task.projectId,runId:task.taskId,
  kind:'checkpoint-source' as const,toolName:'clipmentor-gateway-recovery',body,bodySha256:sha,
  originalBytes:Buffer.byteLength(body),originalChars:body.length,createdAt:Date.now(),redacted:false,binaryOmitted:false};
}
/** Re-reading a live or losslessly archived decision is not another write.
 * Diagnostics retain the existing quota; they cannot crowd out task checkpoints. */
export async function persistProductionGatewayDecision(record:ReturnType<typeof productionGatewayDecisionArtifact>,
 deps:{store:typeof storeAgentArtifact;load:typeof loadAgentArtifact;archived?:typeof findArchivedProductionGatewayDecision;compact?:typeof compactProductionTaskHistory}=
 {store:storeAgentArtifact,load:loadAgentArtifact,archived:findArchivedProductionGatewayDecision,compact:compactProductionTaskHistory}){
 let envelope;try{envelope=JSON.parse(record.body);}catch{throw Error('gateway_recovery_decision_not_saved');}
 if(envelope?.type!=='clipmentor-gateway-recovery/v1'||envelope.taskId!==record.runId)throw Error('gateway_recovery_decision_not_saved');
 const matches=(existing:Awaited<ReturnType<typeof loadAgentArtifact>>)=>!!existing&&existing.projectId===record.projectId&&existing.runId===record.runId&&existing.kind===record.kind
  &&existing.toolName===record.toolName&&existing.bodySha256===record.bodySha256&&existing.body===record.body
  &&existing.originalBytes===record.originalBytes&&existing.originalChars===record.originalChars
  &&existing.redacted===record.redacted&&existing.binaryOmitted===record.binaryOmitted;
 const existing=await deps.load(record.projectId,record.artifactId)??await deps.archived?.(record);
 if(existing){if(!matches(existing))throw Error('gateway_recovery_decision_not_saved');return;}
 if(deps.compact)for(let batch=0;batch<64&&await deps.compact(record.projectId,record.runId);batch++){ /* existing lossless low-water mark */ }
 if(await deps.store(record))return;
 const saved=await deps.load(record.projectId,record.artifactId)??await deps.archived?.(record);
 if(!matches(saved??null))throw Error('gateway_recovery_decision_not_saved');
}
import {recordProductionDecision,isPanelBlueprintDraft,panelBlueprintRequirementsDigest,pendingBlueprintRepairPublication,type StageWorker,type StageResult,type ProductionTask} from './production-task';

const hostNames=new Set(['load_skill','edit_item','edit_asset','read_clipmentor_analysis','revise_clipmentor_analysis','observe_clipmentor_source',
 'observe_clipmentor_source_video','read_clipmentor_source_video','view_asset_frames','view_timeline_frames','save_clipmentor_source_frame','submit_voice']);

function writingSelectionDigest(doc:ProjectDoc,creatorQuality:boolean){
 const selection=qualifiedTeachingDigest(doc);
 const baseline=doc.clipMentorAnalysis?.source_breakdown;
 return creatorQuality?digestValue({selection,film:baseline?.creator_quality,groups:baseline?.units.map(unit=>unit.teaching_selection?.creator_quality)}):selection;
}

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
 const executeWithRecovery=(name:string,args:Record<string,unknown>,id:string)=>{
  const execute=(next:Record<string,unknown>)=>editor.execute(name,next,id);
  if(!task.input.humanBlueprintReview&&task.input.gatewayRecovery!=='bounded')return execute(args);
  const kind=name==='request_clipmentor_copy_review'?'review':name==='review_clipmentor_preview'?'preview_review':'observation';
  return recoverProductionGateway(name,args,task.projectId,next=>!stage.signal.aborted&&((stage.remaining?.(kind)??0)>0||stage.hasEffect?.(kind,next)===true),
   execute,ms=>sleep(ms,undefined,{signal:stage.signal}),task.input.budget.routine?(task.input.budget[kind]??0):2,{
    // Old explicitly bounded/no-retry batches are not migrated into automatic recovery.
    allowRetry:kind!=='observation'&&task.input.gatewayRecovery==='bounded'&&!task.input.budget.firstPassOnly,
    ...(name==='request_clipmentor_copy_review'?{}:{readOriginal:(operationId:string)=>
     name==='observe_clipmentor_source_video'
      ?editor.execute('read_clipmentor_source_video',{operationId},'gateway-read:'+operationId)
      :editor.execute('review_clipmentor_preview',{action:'read',operationId,videoSha256:args.videoSha256},'gateway-read:'+operationId)}),
    recordDecision:async decision=>{
     await persistProductionGatewayDecision(productionGatewayDecisionArtifact(task,editor.revision,kind,decision,stage.remaining?.(kind)??0));
    },
   });
 };
 const operation=(scope:string)=>{const h=createHash('sha256').update(`${task.taskId}:${task.stage}:${task.repairs}:${task.feedbackUsed}:${scope}`).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;};
 const blueprint=task.stage==='copy_review'&&panelDraft&&!opinions&&!repairScope?task.completed.blueprint:undefined;
 const reviewEpoch=`copy_review:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:`;
 const unsubmittedBlueprint=blueprint&&blueprint.artifact.revision===task.projectRevision&&!blueprint.artifact.teaching_edit
  &&!Object.keys(task.effects).some(key=>key.startsWith(reviewEpoch))?blueprint:undefined;
 const mergedSourceEvidence=async(before:NonNullable<ProjectDoc['clipMentorAnalysis']>,savedAudit?:typeof before.audit)=>{
  let next=before;
  for(const id of completedSourceEvidenceOperations(task)){
   const receipt=await readSourceVideoReceipt(id,task.projectId,sourceVideoDependencies());
   const at=savedAudit?.find(entry=>entry.action==='import_source_video_evidence'&&entry.target_id===id&&entry.revision===next.revision+1)?.at;
   if(savedAudit&&at===undefined)continue;
   next=importProductionSourceEvidence(next,receipt,task.projectId,at)??next;
  }
  return next===before?undefined:next;
 };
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
    &&await mergedSourceEvidence(previous.clipMentorAnalysis,current.clipMentorAnalysis.audit);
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
  const saveSourceEvidence=async(next:ProjectDoc['clipMentorAnalysis']|null)=>{
   if(!next)return false;
   await invalidateChangedReviews(next);
   const withEvidence={...editor.getDoc(),clipMentorAnalysis:next};
   if(!isClipMentorAnalysis(next)||!copyPreparationReady(withEvidence))
    throw new Error('source_evidence_import_did_not_validate');
   editor.context.commands.applyDoc(withEvidence);
   await editor.commit();
   task.projectRevision=editor.revision;
   return true;
  };
  const continuation=task.stage==='blueprint'?task.sourceObservationContinuation:undefined;
  if(continuation){
   const doc=editor.getDoc(),analysis=doc.clipMentorAnalysis!;
   if(!panelDraft||!task.input.budget.firstPassOnly||task.input.budget.maxRepairs!==0||task.repairs!==0
    ||!task.projectRevision||analysis.revision!==continuation.analysisRevision)
    throw Error('source_observation_continuation_draft_mismatch');
   if(continuation.localEvidence){
    const next=structuredClone(analysis);
    for(const {segmentId,evidence} of continuation.localEvidence){
     const segment=next.source_breakdown?.segments.find(item=>item.segment_id===segmentId);
     if(!segment||next.evidence.some(item=>item.evidence_id===evidence.evidence_id))throw Error('source_observation_continuation_local_evidence_invalid');
     next.evidence.push(evidence);
     segment.visible_evidence_ids.push(evidence.evidence_id);
    }
    next.revision++;
    next.audit.push({revision:next.revision,action:'attach_local_visual_evidence',target_id:continuation.priorOperationId,
     actor:{operator:'task_operator',executor:'production_host',instruction:'attach authorized local original-frame observations',identity:'local_declared_not_authenticated'},
     at:Date.now(),reason:continuation.reason});
    await prepareProductionBlueprint({...doc,clipMentorAnalysis:next});
    // The ordinary project commit also saves the untouched pre-evidence draft as a version.
    await saveSourceEvidence(next);
    return {artifact:{revision:editor.revision,analysisRevision:next.revision,
     priorSourceObservationOperation:continuation.priorOperationId,
     localSourceEvidenceIds:continuation.localEvidence.map(({evidence})=>evidence.evidence_id),semantic_quality:'not_certified_by_structure'}};
   }
   const {subject}=await prepareProductionBlueprint(doc);
   const result=await executeWithRecovery('observe_clipmentor_source_video',{
    operationId:continuation.operationId,maxRequests:1,expectedRevision:analysis.revision,
   },'source-observation-continuation') as {ok?:boolean;current_binding?:string;receipt?:SourceVideoReceipt};
   if(result.ok!==true||result.current_binding!=='current')
    throw Error(result.receipt?.upstream_http_status===502?'source_observation_continuation_repeated_502':'source_observation_continuation_failed');
   const receipt=await readSourceVideoReceipt(continuation.operationId,task.projectId,sourceVideoDependencies());
   if(receipt.status!=='completed'||receipt.result?.validation.status!=='valid'||receipt.result.source_hash!==analysis.source.sourceContentHash
    ||receipt.subject.revision!==subject.revision||receipt.subject.digest!==subject.digest)
    throw Error('source_observation_continuation_result_unverified');
   // Import neutral evidence before the normal copy-review stage, so it can
   // review the saved draft without returning it to the author.
   await saveSourceEvidence(importProductionSourceEvidence(analysis,receipt,task.projectId));
   return {artifact:{revision:editor.revision,analysisRevision:editor.getDoc().clipMentorAnalysis!.revision,
    blueprintReadiness:await productionBlueprintReadiness(editor.getDoc(),task.input.voice),sourceObservationOperation:receipt.operationId,
    semantic_quality:'not_certified_by_structure'}};
  }
  // Keep the evidence used by a submitted review, a scoped repair or an approved output intact.
  if(!approvedOutput&&!opinions&&!editTargets&&!localCopyReview&&!repairScope
   &&(task.stage==='blueprint'||task.stage==='copy_review'&&(!panelDraft||unsubmittedBlueprint))){
   const next=await mergedSourceEvidence(editor.getDoc().clipMentorAnalysis!);
   if(next){
    await saveSourceEvidence(next);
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
  // A cold worker can see the settled effect before the next stage checkpoint.
  // Restore the no-dispatch fence from the original durable receipt.
  async function recoverUnavailableObservation(value:unknown,expectedOperation:unknown):Promise<string|undefined>{
   const receipt=(value as {receipt?:SourceVideoReceipt}|undefined)?.receipt;
   if(!panelDraft||!receipt||receipt.operationId!==expectedOperation||receipt.status!=='failed')return;
   const saved=await readSourceVideoReceipt(receipt.operationId,task.projectId,sourceVideoDependencies()).catch(()=>null);
   if(!verifiedUnavailableSourceObservation(receipt,saved,{projectId:task.projectId,sourceHash:a.source.sourceContentHash,revision:editor.getDoc().clipMentorAnalysis!.revision}))return;
   task.sourceObservationUnavailableOperation=receipt.operationId;
   return receipt.operationId;
  }
  if(panelDraft&&!task.sourceObservationUnavailableOperation){
   for(const effect of Object.values(task.effects)){
    if(effect.kind==='observation'&&effect.status==='completed'&&await recoverUnavailableObservation((effect.result as {body?:unknown}|undefined)?.body,effect.operationId))break;
   }
  }
  const requestObservation=async(args:Record<string,unknown>,id:string)=>{
   if(task.sourceObservationUnavailableOperation)return {status:'source_observation_unavailable',
    operationId:task.sourceObservationUnavailableOperation,observation_submitted:false,local_speech:localSpeech};
   const result=await executeWithRecovery('observe_clipmentor_source_video',args,id);
   const unavailable=await recoverUnavailableObservation(result,args.operationId);
   if(!unavailable)return result;
   return {status:'source_observation_unavailable',operationId:unavailable,local_speech:localSpeech,
    instruction:'保留原观察失败回执。继续用本地抽帧和机器听写候选完成蓝图。未知内容留空或收窄；不要再次提交连续观察。',production_approved:false};
  };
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
  const selectionScope=(scope:TeachingRepairScope,sourceDoc:ProjectDoc)=>{
   if(scope.stage==='blueprint')return scope;
   const previous=approvedTeachingSelection(task,baselineSource(sourceDoc,{...task,stage:'blueprint'}),
    baselinePolicyDigest,writingSelectionDigest(sourceDoc,task.input.panelDelivery?.creatorQuality==='v1'));
   if(!previous)throw Error('teaching_selection_review_contract_changed');
   return selectionTeachingRepairScope(scope,{review:previous.review,operationId:previous.operationId});
  };
  if(repairScope?.stage==='copy_review'&&(task.stage==='analysis'
   ||task.stage==='blueprint'&&repairScope.revision!==editor.revision&&task.completed.analysis?.artifact.revision===editor.revision)){
   const original=editor.revision===repairScope.revision?doc:await loadOfflineProjectVersion(task.projectId,repairScope.revision);
   if(!original)throw Error(unlocatedTeachingRepair);
   repairScope=selectionScope(repairScope,original);
  }
  let teachingDigest:string|undefined;
  let selectedMainPoint:string|undefined;
  let selectedMainOperation:string|undefined;
  let alternativeMainPoint:BaselineReview['whole_film'];
  let approvedClaims:Record<string,unknown[]>|undefined;
  let teachingDefinition:string|undefined;
  let pictureReviewPending:string[]|undefined;
  let copyInput:Awaited<ReturnType<typeof prepareProductionCopyReview>>|undefined;
  let copyReviewScope:TeachingRepairScope|undefined;
  const boundMainPoint=(task.completed?.blueprint?.artifact.teaching_main_point as {pointId?:string}|undefined)?.pointId;
  const copyStructureReturn=(result:StageResult)=>{
   if(result.repair!=='blueprint'||!restructure||result.artifact.teaching_repair_scope)return result;
   const selection=blueprintTeachingSelection(task,baselineSource(doc,{...task,stage:'blueprint'}),editor.revision);
   return scopedBlueprintFollowup(result,repairScope,doc,editor.revision,boundMainPoint,selection);
  };
  const creatorDecisions=task.input.panelDelivery?.creatorQuality==='v1'?creatorConfirmedDecisions(doc,task):undefined;
  if(panelDraft&&['blueprint','copy_review'].includes(task.stage)){
   const repairBaseline=(issue:string,nextRebuild=rebuild)=>({artifact:{revision:editor.revision,
    teaching_baseline_issue:issue,...(nextRebuild?{teaching_rebuild:nextRebuild}:{})},repair:'analysis' as const});
   const repairGaps=(gaps:string[])=>{
    const issue=[...new Set(gaps)].sort().join('；');
    if(task.repairContext?.diagnostics?.teaching_baseline_issue===issue)throw Error('teaching_baseline_repair_no_progress: '+issue);
    return repairBaseline(issue);
   };
   if(a.source_breakdown&&usesListenerBrief(task)&&usesFirstCopyAuthor(task,repairScope,a)){
    const breakdown=a.source_breakdown;
    const writable=repairScope&&writableTeachingUnits(repairScope,true);
    const gaps=breakdown.units.filter(unit=>!writable||writable.includes(unit.unit_id))
     .flatMap(unit=>spokenRegistrationGaps(unit,primarySpokenPoints(breakdown,unit)));
    if(gaps.length)return repairGaps(gaps);
   }
   if(!copyPreparationReady(doc)||a.source_breakdown?.review_scope?.kind!=='full_source')
    return repairBaseline('原片教学基线的范围、重点或来源引用不完整。');
   if(task.stage==='copy_review'){
    const invalidReplay=checkSourceBreakdown(doc).issues.filter(issue=>issue.code==='picture_plan_replay_outside_evidence'
     ||issue.code==='copy_picture_outside_explanation'||phaseOwnedRevisits&&issue.code.startsWith('picture_plan_'));
    if(invalidReplay.length)return copyStructureReturn({artifact:{revision:editor.revision,
     blueprint_structure_issue:`blueprint_stage_incomplete:${JSON.stringify(invalidReplay)}`},repair:'blueprint'});
   }
   if(creatorDecisions){
    const gaps=creatorWorksheetGaps(doc,creatorDecisions,new Set(teachingSourceEvidence(a).map(item=>item.id)),usesCreatorRubric(task.input));
    if(gaps.length)return creatorQualityRepair(task,doc,editor.revision,'worksheet','analysis',gaps.map(key=>({key,reason:'补齐当前组的达人问卷或本片证据'})));
   }
   const source=baselineSource(doc);
   const pointGaps=teachingPointGaps(source,doc);
   if(pointGaps.length)return repairGaps(pointGaps);
   const interrupted=task.stage==='copy_review'?interruptedClosingPlanUnit(doc,source):undefined;
   if(interrupted)return copyStructureReturn({artifact:{revision:editor.revision,blueprint_structure_issue:`blueprint_stage_incomplete:${JSON.stringify([{
    code:'picture_plan_closing_playback_interrupted',id:interrupted}])}`},repair:'blueprint'});
   teachingDefinition=writingSelectionDigest(doc,!!creatorDecisions);
   const unchanged=rebuild?unchangedRejectedTeaching(source,rebuild,repairScope):[];
   if(unchanged.length)throw Error('teaching_baseline_repair_no_progress: '+unchanged.map(unit=>unit.unitId+' '+unit.reason).join('；'));
   if(rebuild?.wholeFilm&&!repairScope?.balance&&unchangedWholeFilmTeaching(source,rebuild)){
    // A copy-only checkpoint may retain the original rejection after a film-only re-review.
    // Match the saved approval to today's selection and requirements; group and stale-copy checks still run.
    const selected=repairScope?.stage==='copy_review' && approvedTeachingSelection(task,
     task.stage==='blueprint'?source:baselineSource(doc,{...task,stage:'blueprint'}),baselinePolicyDigest,teachingDefinition);
    if(!selected)throw Error('teaching_baseline_repair_no_progress: 整片选题 '+rebuild.wholeFilm.reason);
   }
   type NarrationReview=Awaited<ReturnType<typeof checkTeachingBaseline>>['review']['narration_checks'];
   const relationshipGroups=new Map(source.creatorWorksheet?.copy?.flatMap(group=>
    group.required_relationship?[[group.unit_id,group] as const]:[])??[]);
   const normalizeCopy=(line:string)=>line.normalize('NFKC').trim().replace(/\s+/gu,' ');
   const rejectedNarrationDigest=(findings:NarrationReview)=>findings?.length&&source.narrationTargets
    ?digestValue({requirements:baselinePolicyDigest,criteria:task.input.doneCriteria,feedback:task.blueprintFeedback,
     ...(source.selection?.timingRisks?{replay:source.selection.timingRisks.filter(risk=>findings.some(finding=>
      finding.unit_id===risk.unit_id&&finding.line_id===risk.line_id))}:{}),
     targets:source.narrationTargets.flatMap(target=>{
      const finding=findings.find(entry=>entry.unit_id===target.unit_id&&entry.point_id===target.point_id);
      if(!finding)return [];
      const lines=finding.baseline_criterion?.field==='claim_limit'
       ?target.lines.filter(line=>line.line_id===finding.line_id):target.lines;
      const group=finding.baseline_criterion?.field==='connection'?relationshipGroups.get(target.unit_id):undefined;
      const conclusion=group?.lines.find(line=>line.id===group.conclusion)?.narration;
      return [[target.unit_id,target.point_id,lines.map(line=>normalizeCopy(line.narration)),
       ...(group?[normalizeCopy(conclusion??'')]:[])]];
     })})
    :undefined;
   const priorNarration=task.repairContext?.activeRepair?.narration_repair_findings;
   const priorNarrationDigest=rejectedNarrationDigest(priorNarration);
   const narrationScope=digestValue({purpose:source.purpose,evidence:source.evidenceBinding,requirements:baselinePolicyDigest,
    criteria:task.input.doneCriteria,brief:source.task,feedback:source.feedback});
   const narrationRepairArtifact=(findings:NonNullable<NarrationReview>)=>({
    revision:editor.revision,narration_repair_digest:rejectedNarrationDigest(findings),narration_repair_scope:narrationScope,
    narration_repair_findings:findings,teaching_baseline_issue:findings.map(answer=>answer.unit_id+' '+answer.reason).join('；'),
    instruction:'保留已成立的选题。按独立核验逐条把具体拍摄决定和买家多得到的判断依据写进现行口播，核对字幕和回看。',
   });
   const sameNarrationScope=task.repairContext?.activeRepair?.narration_repair_scope===narrationScope;
   if(priorNarrationDigest&&task.repairContext?.activeRepair?.narration_repair_digest===priorNarrationDigest
    &&(sameNarrationScope||!task.repairContext.activeRepair?.narration_repair_scope))
    throw Error('teaching_final_narration_repair_no_progress: 现行口播未变');
   if(task.stage==='copy_review'&&task.input.panelDelivery?.blueprintQuality==='v1'){
    copyInput=await prepareProductionCopyReview(task,doc,editor.revision,criteria,openingComparison,stage.signal);
    if(!('prepared' in copyInput)){
     if(copyInput.pause)return copyInput;
     if(creatorDecisions){
      const gaps=blueprintFindings(copyInput.artifact.blueprint_structure_issue).filter(finding=>finding.code.startsWith('creator_')||finding.code.startsWith('picture_plan_creator_'));
      if(gaps.length){
       const descriptions:Record<string,string>={
        creator_conclusion_missing:'回读本组现行马来语原句、所讲的主点和当前画面计划，核对主讲行指向。正文确实缺少该决定时才改稿。',
        creator_narration_relationship_missing:'把已确认的关系写进现行马来语正文，并选择本组承载这层关系的主讲句编号。',
        creator_copy_buyer_term:'需要称呼买家时用 pembeli。',
        picture_plan_creator_stage_visual_invalid:'阶段条放在顶部，原片使用默认蓝底白字，讲解使用默认暖金底深棕字。',
        picture_plan_creator_still_annotation_missing:'为这句的定格登记对应短标，使观众知道停下时看哪里。',
       };
       const rubric=usesCreatorRubric(task.input);
       const findings=gaps.flatMap(gap=>{
        const reason=descriptions[gap.code]??gap.code;
        return rubric
         ?blueprintFindingKeys(gap).map(key=>({key,repeatKey:key,reason}))
         :[{key:gap.id+':'+gap.code,reason:reason.replace(/。$/u,'')}];
       });
       const result=creatorQualityRepair(task,doc,editor.revision,'regression','blueprint',findings,
        gaps.some(gap=>gap.code==='creator_opening_metrics_unconfirmed')?'creator_opening_metrics_unconfirmed: 待维护侧核实并登记本片三项成绩':undefined);
       return copyStructureReturn({...result,artifact:{...copyInput.artifact,...result.artifact}});
      }
     }
     return copyStructureReturn(copyInput);
    }
   }
   let checked:Awaited<ReturnType<typeof checkTeachingBaseline>>;
   const reviewScope=task.stage==='copy_review'?(copyReviewScope=copyTeachingRepairScope(repairScope,doc)):teachingSelectionReviewScope(repairScope);
   if(reviewScope?.stage===task.stage)assertTeachingRepairProgress(reviewScope,doc,task.stage as 'blueprint'|'copy_review',boundMainPoint);
   const visualReview=panelDraft&&task.stage==='copy_review'&&task.input.blueprintGeneration?.visualReview==='candidate-frames-v1';
   const loadUnits=(ids?:readonly string[])=>blueprintReviewPictures(doc,AbortSignal.any([stage.signal,AbortSignal.timeout(30_000)]),ids,task.input.blueprintGeneration?.claimReview);
   const visuals=visualReview?{revision:editor.revision,loadUnits,sampleEarlier:(frames:number[])=>blueprintSourceSample(doc,frames,stage.signal),frames:await loadUnits(reviewScope?.reviewUnits).catch(error=>{
    if(stage.signal.aborted||error instanceof BlueprintReviewSourceError)throw error;
    return [];
   })}:undefined;
   try{checked=await checkTeachingBaseline(task,stage,source,baselinePolicyDigest,teachingDefinition,visuals,reviewScope,doc);}
   catch(error){
    if(!creatorDecisions||!(error instanceof Error)||error.message!=='creator_review_criteria_invalid')throw error;
    const prefix=`${task.stage}:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:teaching-baseline:`;
    const effect=Object.entries(task.effects).find(([key,record])=>key.startsWith(prefix)&&record.status==='failed'
     &&record.error==='Error: creator_review_criteria_invalid')?.[0];
    if(!effect)throw error;
    const repair=task.stage as 'blueprint'|'copy_review';
    const result=creatorQualityRepair(task,doc,editor.revision,'receipt-'+repair,repair,[{key:'film:review_receipt',reason:error.message}]);
    return {...result,artifact:{...result.artifact,creator_receipt_retry:{effect,revision:editor.revision,epoch:task.repairs}}};
   }
   if(panelBlueprintRequirementsDigest(await productionReviewRequirements(task.projectId))!==baselinePolicyDigest)
    return {artifact:{revision:editor.revision,review_contract_recheck:true,reason:'review_requirements_changed'},repair:task.stage as 'blueprint'|'copy_review'};
   if(source.narrationTargets?.length&&checked.review.units.some(unit=>unit.status!=='ok'&&
    !unit.point_checks?.some(point=>point.status!=='ok')))
     throw Error('teaching_final_narration_unit_finding_unbound');
   const currentLayers=source.creatorWorksheet?.layerVersion==='three-layers-v2';
   const selectionSource=task.stage==='copy_review'?baselineSource(doc,{...task,stage:'blueprint'}):undefined;
   const selected=selectionSource&&currentLayers?(blueprintTeachingSelection(task,selectionSource,editor.revision)
    ??approvedTeachingSelection(task,selectionSource,baselinePolicyDigest,teachingDefinition)):undefined;
   if(reviewScope&&!checked.review.whole_film_alternative&&selected?.review.whole_film_alternative
    &&checked.review.whole_film?.main_point_id===selected.review.whole_film?.main_point_id)
    checked={...checked,review:{...checked.review,whole_film_alternative:selected.review.whole_film_alternative}};
   const route=teachingReviewRouting({task,doc,revision:editor.revision,baselinePolicyDigest,checked,source,selected,
    confirmedMain:!!teachingBrief?.confirmedGroups?.length||!!source.confirmedDecisions?.length,visualReview,creatorDecisions,
    picture:creatorDecisions&&visuals?creatorPictureReview(source.units,checked.review.creator_checks,checked.reviewFrames):undefined,
    rebuild,reviewScope,repairScope,restructure,opinions,reselecting:!!analyzedAgain,requiredGallery:copyInput&&'prepared' in copyInput?copyInput.requiredGallery:undefined,
    priorNarration,sameNarrationScope,narrationRepairArtifact,selectionScope,copyStructureReturn});
   switch(route.kind){
    case 'pause':case 'repair_selection':case 'repair_copy':case 'review_dependencies':case 'replan_group':case 'arbitrate_main':
     return route.result;
    case 'pass':
     repairScope=route.scope;
     alternativeMainPoint=route.alternative;
     pictureReviewPending=route.pendingPictures.length?route.pendingPictures:undefined;
   }
   teachingDigest=checked.digest;
   if(task.stage==='copy_review' && task.input.blueprintGeneration?.claimReview){
    approvedClaims=Object.fromEntries((checked.review.creator_checks?.groups??[]).map(group=>{
     const claims=group.checks.find(check=>check.question==='evidence_boundary')?.claim_checks??[];
     return [group.unit_id,claims.filter(c=>c.status==='ok' && c.verdictValidity==='valid' && c.kind!=='none')
      .map(c=>({line_id:c.line_id,quote:c.quote,kind:c.kind,...(c.kind==='timing'?{anchor:c.basis}:{}),
       ...(c.basis==='source_entry' && c.seconds!==undefined ? {source_frame:{source_hash:c.sourceHash,seconds:c.seconds}} : {}),
       ...(c.earlierSources?.length ? {earlier:c.earlierSources.map(ref=>({source_unit:ref.source_unit??group.unit_id,
        source_hash:c.sourceHash,source_frame:ref.frame}))} : {})}))];
    }));
   }
   if(task.stage==='blueprint'&&panelScope){
    selectedMainPoint=checked.review.whole_film?.main_point_id??undefined;
    selectedMainOperation=checked.operationId;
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
        teaching_main_point:{pointId:selectedMainPoint,operationId:checked.operationId}});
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

  }
  if(task.stage==='copy_review'){
   // Keep the editor lease through review and receipt publication.
   copyInput??=await prepareProductionCopyReview(task,doc,editor.revision,criteria,openingComparison,stage.signal);
   if(!('prepared' in copyInput))return copyStructureReturn(copyInput);
   const result=await runProductionCopyReview({task,stage,editor,doc,policy,criteria,prepared:copyInput.prepared,teachingBriefDigest,
    baselinePolicyDigest,confirmedSelection:!!teachingBrief?.confirmedGroups,approvedDraft,
    teachingDigest,pictureReviewPending,panelScope,panelDraft,strictEditorial,executeWithRecovery,operation,reviewScope:copyReviewScope});
   if(alternativeMainPoint)result.artifact.alternative_main_point=alternativeMainPoint;
   if(approvedClaims && !result.repair && !result.pause)result.artifact.approved_claims=approvedClaims;
   return copyStructureReturn(result);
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
  const prefix=`${task.stage}:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:`;
  if(Object.entries(task.effects).some(([id,e])=>id.startsWith(prefix+'author-')&&e.kind==='model'))throw new Error('author_stage_already_attempted; inspect saved run before explicit reconciliation, no repeat submission');
  const operatorRevision=!repairScope&&task.stage==='blueprint'&&!!task.blueprintFeedback&&(!!rebuild||(task.blueprintFeedbackRepair??(task.blueprintFeedbackRevision===openedRevision?task.repairs:-1))===task.repairs);
  const authorDecision=productionAuthorDecision(task,!!reflowBaseline,operatorRevision);
  const {pictureOnly:pictureOnlyRepair,independent:repairingIndependent,selfCheck:fixingSelfCheck}=authorDecision;
  await recordProductionDecision(task,{scope:'author',action:'select',reason:authorDecision.mode});
  const localizedFinal=task.repairContext?.activeRepair?.final_feedback;
  const finalScope=task.stage==='blueprint'&&localizedFinal?.kind==='content'&&localizedFinal.unit_ids?.length
   ?'只修改终审意见所列教学组的口播、字幕和回看方案。保留原有选题、其他组、已审片头片尾和现有素材。若无法局部满足，报告缺口。'
   :task.stage==='edit'&&localizedFinal?.item_ids?.length
    ?'根据终审意见只修改所选成片区间。保留区间外的实际实例、音轨、画面和字幕；不能通过扩大范围来凑足时长。'
    :undefined;
  const goal=finalScope??(operatorRevision?'按网页提交的现行原话逐项返修，并复核整套仍适用的交付要求。使用原片和当前中马稿、实际画面找对应缺口。既有审核指出的问题仍需保留及核对。用户明确要求修改的片头、片尾和教学组纳入本轮，保留其余已通过内容。先保存再回读新候选，按现有自检和审核继续。不能补写未确认事实或覆盖原审核回执。':reflowBaseline?'修复现存横版误用：先只读现有工程和已审蓝图，再用原set_aspect_ratio将活动画布设为9:16；第一笔保存起就必须满足竖版。随后逐段重新安排原生实例，不能仅裁横片或只改画布尺寸交差。保持全部现有实例ID、源窗、时间位置、原声/旁白音量、稿件、字幕原文、短标及9条音频；只调整视觉几何和排版。原片完整竖版主体、讲解参照关系、原片/讲解标识与下方实底字幕区均须在竖版清楚可读。片头仍为压暗原片铺底+成绩前景，片尾完整使用已审商品+Storyboard整卡。图片裁切参数必须在改成竖版后从现行原入口回读，不沿用横版像素换算；不修改蓝图或素材。不要新增配音/审核/观察，不自行导出。用实际组合帧检查片头、每组、片尾后保存，由宿主使用剩余渲染额度导出。':pictureOnlyRepair?'仅修复任务 audio_picture_repair 中的画面承载问题。读取现行稿、原片证据和实测音频，按整组而不是锁死单句短窗安排画面。只用 set_picture_plan 给受影响组登记新画面计划（必须沿用 current_script_candidate），保留原有交付段、结构、口播、字幕与短标文字。可读取或保存原片证据帧，不新增配音或观察。每段必须有实际信息任务，不循环、慢放或空长定格凑秒数。现行稿、音频和实测锚点随任务附带。保存后交现有审核，不自签通过。':repairingIndependent
   ? '只修独立审核回执列出的未通过项；逐项同步口播、字幕、教学重点、画面计划和证据边界。仅换候选版本、改说明或收窄口播却保留旧教学断言不算完成；补证则登记实际来源与支持关系，不把观察等同审核批准。保留原判、已通过单元、片头片尾及实际素材。旁白若在原片和明确登记的短标或关系卡之外没有独立教学损失，撤掉重复旁白和其同文字幕，保留画面承载及教学重点，回读对应计划。当前稿件和画面安排保存后交重新自检及审核。'
   : fixingSelfCheck
   ? '修订已保存的蓝图，逐项回应任务附带的作者自检。根据已有原片证据核实混色、色号、晕染及促单，证据不足就收窄或标未知；保留未受影响的教学。只修实际缺项。凡同一对象、色号或动作无法从已登记证据确认，就收窄口播和短标，避免反复补证。口播指到的动作必须在当句选材范围实际可见。字幕分卡按意群拆分且保持同文。正文 phases 使用 {mode:"original",source_range_seconds:[起,止],picture:"画面"} 或 {mode:"explanation",line_id:"单句ID",source_range_seconds:[起,止],picture:"画面"}；不用 kind、line_ids 或 source_ranges。每条讲解跟对应原声，先逐个点名现行稿件里的所有 line_id，每句均覆盖，使用本点原片证据。以画面阶段安排实际播放，宿主会同步回看。viewer_stage_cues.original 用 text/enter/exit，revisit 为逐句关联的 {line_ids,text,enter,exit} 数组。片头片尾留在各自交付段，不塞进正文 phases。字幕分卡不改口播文字。保存后用 read_clipmentor_analysis 的 current_copy/单元 ID 回读。保留现有版本和失败回执，不配音、不剪辑。'
   : task.stage==='analysis'&&rebuild?'按原始反馈及需重选的教学组，先修原片购买关注、手法、作用、证据及前后承接。用 set_source_breakdown 保存基线并逐点填写 change_reason。可重划教学组；合并时沿用已有片头或片尾绑定的组ID。现行稿件和旧回执留作历史，本阶段不得改字幕、口播或画面方案。对未影响教学的版式意见留到蓝图阶段。'
   : authorStageGoal(task));
  const beforeExecution=task.stage==='edit'?structuredClone(doc):undefined;

  if(task.stage==='edit')await prepareProductionEditParameters(task,editor,doc,!!reflowBaseline);
  const evidenceTask=productionReviewObservation(doc,task);
  let priorSourceOperation:string|undefined;
  let currentSourceOperation:string|undefined;
  if(fixingSelfCheck&&!editTargets){
   const dependencies=sourceVideoDependencies();
   for(const effect of Object.values(task.effects).reverse()){
    if(effect.kind!=='observation'||effect.status!=='completed')continue;
    const receipt=await readSourceVideoReceipt(effect.operationId,task.projectId,dependencies).catch(()=>null);
    if(receipt?.result?.validation.status==='valid'&&receipt.source_hash===a.source.sourceContentHash){
     priorSourceOperation??=receipt.operationId;
     if(evidenceTask&&receipt.subject.revision===a.revision&&receipt.subject.digest===a.production_copy_review?.content_digest
      &&digestValue(receipt.observation_task??null)===digestValue(evidenceTask)){
      currentSourceOperation=receipt.operationId;break;
     }
    }
   }
  }
  const recoveryTask=!editTargets&&!approvedOutput&&task.stage==='blueprint'&&!pictureOnlyRepair&&!task.sourceObservationUnavailableOperation?(task.repairContext?.activeRepair?.source_observation_recovery
   ??(!currentSourceOperation&&productionSourceObservationAllowed(task)?evidenceTask:undefined)):undefined;
  let recoveredSourceOperation:string|undefined=currentSourceOperation;
  if(recoveryTask){
   const observed=await requestObservation({
    operationId:operation('source-boundary-context-recovery'),maxRequests:1,expectedRevision:a.revision,
    observationTask:recoveryTask,
   },'source-boundary-context-recovery') as {ok?:boolean;operationId?:string;current_binding?:string;error?:string;receipt?:SourceVideoReceipt};
   if(observed.ok===true&&observed.current_binding==='current'&&observed.operationId){
    recoveredSourceOperation=observed.operationId;
   }else if(observed.receipt?.validation?.issues.length===1
    &&observed.receipt.validation.issues[0]?.code==='missing_task_observation'){
    const asset=doc.assets.find(item=>item.id===a.source.asset_id);
    const subject=await copyReviewSubject(doc);
    if(!asset||!a.source.sourceContentHash||asset.sourceContentHash!==a.source.sourceContentHash)
     throw new Error('source_recovery_asset_binding_mismatch');
    const request:SourceVideoRequest={operationId:observed.receipt.operationId,maxRequests:1,projectId:task.projectId,authorRunId:task.taskId,
     source:{src:asset.src,hash:a.source.sourceContentHash,fps:a.source.fps,duration:a.source.duration_seconds},
     subject:{revision:subject.revision,digest:subject.digest,units:subject.units.map(({unit_id,candidate_id})=>({unit_id,candidate_id}))},
     packet:await copyTeachingPacketFromDoc(doc),observationTask:recoveryTask as SourceVideoTask};
    const revalidated=await recoverSourceVideoReceipt(request,undefined,sourceVideoDependencies());
    if(revalidated.validation?.status!=='valid'||!revalidated.result)throw new Error('source_recovery_validation_failed');
    recoveredSourceOperation=revalidated.operationId;
   }else if(!task.sourceObservationUnavailableOperation)throw new Error(`原片观察仍未取得有效回执（${observed.receipt?.error??observed.error??'unknown'}）`);
  }
  if(recoveredSourceOperation){
   const savedObservation=await readSourceVideoReceipt(recoveredSourceOperation,task.projectId,sourceVideoDependencies());
   if(savedObservation?.result?.validation.status!=='valid'||savedObservation.source_hash!==a.source.sourceContentHash
    ||savedObservation.subject.revision!==a.revision)throw new Error('source_observation_saved_binding_mismatch');
  }
  const outstanding=fixingSelfCheck?[...checkSourceBreakdown(doc).issues,
   ...(task.input.panelDelivery?productionBoardPhaseIssues(doc):[])]:[];
  const affected=new Set(outstanding.map(issue=>issue.id));
  const repairTargets=fixingSelfCheck&&a.source_breakdown?a.blueprint.flatMap(unit=>{
   if(!affected.has(unit.unit_id))return [];
   const review=(unit as unknown as {internal_review?:Record<string,any>}).internal_review;
   const candidate=review?.[review.current_script_candidate];
   const plan=review?.[review.current_picture_plan];
   const registered=a.source_breakdown!.units.find(row=>row.unit_id===unit.unit_id);
   return [{unit_id:unit.unit_id,issues:outstanding.filter(issue=>issue.id===unit.unit_id),
    current_lines:candidate?.lines??[],phases:plan?.phases??[],
    registered_segments:a.source_breakdown!.segments.filter(segment=>registered?.original_segment_ids.includes(segment.segment_id)
     ||registered?.explanation_segment_ids.includes(segment.segment_id)).map(({segment_id,source_range_seconds})=>({segment_id,source_range_seconds}))}];
  }):[];
  const picturePairing=task.stage==='blueprint'&&task.input.authorPicturePairing;
  const writingFirstCopy=usesFirstCopyAuthor(task,repairScope,a);
  const writeDelivery=!restructure&&!(writingFirstCopy&&repairScope?.priorCopy);
  const registeredTopics=writingFirstCopy?frozenTeachingTopics(editor.getDoc(),task):undefined;
  const requiredViews=registeredTopics&&'reviewViews' in registeredTopics&&registeredTopics.reviewViews&&registeredTopics.reviewViewsDecisionId
   ?{decisionId:registeredTopics.reviewViewsDecisionId,views:registeredTopics.reviewViews}:undefined;
  const inheritedEndings=panelDraft&&task.stage==='blueprint'&&!task.feedbackUsed&&(!repairScope||writingFirstCopy)
   ?inheritedEndingWords(editor.getDoc(),task.input):{};
  const scopedAuthorEvidence=task.input.blueprintGeneration?.authorEvidence==='scoped-source-v1';
  const savedDelivery = writingFirstCopy && !editTargets && !pictureOnlyRepair && !task.blueprintFeedback && panelScope
    ? deliverySectionsFromDoc(editor.getDoc()).map(section=>section.section_id) : undefined;
  const finishPartner = writeDelivery && !!savedDelivery && partnerStoryboardRequired(panelScope) && savedDelivery.includes('opening')
    && savedDelivery.includes('new_contact') && !savedDelivery.includes('existing_partner') && a.blueprint.length > 0
    && a.blueprint.every(unit=>{
      const current=(unit as {internal_review?:Record<string,unknown>}).internal_review;
      return current?.current_script_candidate && current.current_picture_plan;
    });
  if(finishPartner&&panelScope&&!generatedPartnerPicture){
   const current=editor.getDoc();
   generatedPartnerPicture=panelPartnerPicture(current,panelScope,await currentCreatorDocument(current));
  }
  const firstCopy=writingFirstCopy&&!finishPartner?firstCopyAuthor(editor.getDoc,requiredViews,inheritedEndings,
   scopedAuthorEvidence,usesListenerBrief(task)?task:undefined,requiresTeachingLine(task.input),selectedMainPoint,writeDelivery,
   openingComparison?.results&&openingSpokenMetrics(openingComparison.results)):undefined;
  let storyboardMenu=panelDraft&&task.stage==='blueprint'&&(!repairScope||writingFirstCopy)&&writeDelivery&&!editTargets&&!pictureOnlyRepair
   &&panelScope?.audience!=='new_contact'&&!await currentCreatorDocument(editor.getDoc())
   ?storyboardRowMenu(editor.getDoc()):undefined;
  const storyboardRows=!!storyboardMenu;
  const partnerTools=storyboardRows
   ?new Set(['read_clipmentor_analysis','read_clipmentor_references','revise_clipmentor_analysis','view_asset_frames','edit_asset'])
   :new Set(['revise_clipmentor_analysis']);
  const partnerGoal='各组正文和现有交付段已保存。'
   +(storyboardRows
    ?'先用 storyboard/draft_rows 回读尚未写的本片 Storyboard 行，用 edit_asset 完成。'
    :'本片 Storyboard 已完成，宿主会绑定同源附件。')
   +' 用 set_picture_plan 只交 narration_ms 和 meaning_zh，邀请已合作达人收到本品后参考分镜、按自己的风格拍。保存后结束。';
  const storyboardReads=new Set<string>();
  const {deliveryRequirements,...baseAuthorData}=await productionAuthorTaskData(task,editor.getDoc(),{
   policy,references,firstCopy:!!firstCopy,storyboardRows,localSpeech});
  const taskData={...baseAuthorData,goal:firstCopy?firstCopyGoal(task):goal,
   ...(writeDelivery&&deliveryRequirements?{deliveryRequirements}:{}),
   ...(opinions?{blueprintOpinions:{
    entries:opinions.opinions.filter(entry=>entry.edits&&(!repairScope||entry.unitId&&repairScope.editable.includes(entry.unitId)))
     .map(({unitId,label,text,keep,change})=>({unitId,label,text,keep,change})),
    instruction:'意见指向由入口绑定。整体意见只改整体内容和片头片尾，组内意见只改对应组。句子按现行口播顺序，确认保留的句子原样收录。用户没有指定的组和整体信息原样保留。'} }:{}),
   ...(panelDraft?{doneCriteria:baseAuthorData.doneCriteria??[]}:{}),
   ...(panelDraft&&task.stage==='analysis'?{teachingFeedback:repairScope?null:task.blueprintFeedback??null,
    ...(repairScope?.groupPlayback?{groupPlayback:{mainPointId:repairScope.groupPlayback.mainPointId,
     goal:'沿用现行主讲。决定点名组的镜头取舍和先后。只需交代实物或过渡时设为 visual_only，保留已登记的原片画面。'}}:{}),
    ...(repairScope?.mainArbitration?{mainTeachingArbitration:task.repairContext?.history?.teaching_main_arbitration,
     mainTeachingGoal:'先决定整片真正值得讲的买家顾虑及拍法。仅需出画面的点设为 visual_only，仍保留已登记的原片播放。短铺垫只有能承接主讲时才保留口播。'}:{}),
    ...(retainedReferenceTeaching?{editorDecisionsRetained:retainedReferenceTeaching.units.map(({unit_id,teaching_selection})=>({unit_id,decision:teaching_selection?.decision})),
     technicalContinuation:'保留编辑已确认的全部组、顺序和决定句。新发现作为原片补证或选题建议，不改已登记选材和口播。'}:{}),
    ...(rebuild?{teachingFindings:rebuild.rejected.map(({unitId,reason})=>({unitId,reason})),
     ...(rebuild.wholeFilm?{wholeFilmFinding:{reason:rebuild.wholeFilm.reason,evidenceId:rebuild.wholeFilm.evidenceId,unitIds:rebuild.wholeFilm.unitIds}}:{}),
     beforeCopy:'分析只改基线；先证明整片主线和每组的证据能回答任务，再写稿。'}:{})}:{}),
   ...(panelDraft&&task.stage==='blueprint'&&rebuild?{teachingRebuild:rebuild.affected.map(({unitId,pointIds})=>({unitId,pointIds})),
    beforeCopy:'新教学基线已核。按受影响组原子保存新口播、同文字幕、短标和画面；只换标题、说明或候选ID无法交审。保持其余组已核内容。'}:{}),
   ...((task.stage==='analysis'||task.stage==='blueprint')&&panelDraft&&!(writingFirstCopy&&usesListenerBrief(task))?{sourceObservationPlan:'宿主将在蓝图结构校验完成后，负责提交一次原片连续观察。当前先用本地抽帧和本机听写候选还原全片表达。每组的主要点是该段实际承担、达人可复用的表达作用。原作者的开场或转折若承担关键教学作用，可以成为主要点。只作过渡的片段并入同一教学关系。'+(task.stage==='analysis'&&task.input.blueprintGeneration?.claimReview?'先找改变买家理解的转折。即使画面没切，听到从顾虑转到推荐，也要在现有原声登记中保留这层关系。把已登记原声对回教学点；不教的转折在已有主次说明交代理由，过场可合并。':'')}:{}),
   ...(task.stage==='blueprint'&&task.sourceObservationUnavailableOperation?{savedObservation:{operationId:task.sourceObservationUnavailableOperation,
    instruction:'用 read_clipmentor_source_video 回读这次观察。无法取得连续视听时，依靠实际上传素材与本地画面证据完成整份蓝图。无法核实的原声、色号或动作留未知或缩窄稿件，不补写原话。优先用 set_picture_plan 逐组补齐现行稿的 phases，再分别登记片头和两种片尾。沿用已准备好的 Storyboard 及正式图片绑定。'}}:{}),
   ...(pictureOnlyRepair?{measuredExecution:await currentExecutionPreparation(doc,task.input.voice)}:{}),
   ...(fixingSelfCheck?{deliveryContract:'先修复无效旧 delivery_sections：用 set_picture_plan 保存该组的新计划，去掉未成功登记的旧无效段，并保留其口播及历史。之后可用 save_clipmentor_source_frame 保存当前原片中已经核实的商品帧供片头或片尾使用，不能把视频 ID 和秒数塞入图片字段。最终用 set_copy_candidate 同时移出正文的交付句、保留其原文并绑定 plan.delivery_sections。每项是 {section_id,kind:performance_opening 或 creator_invitation,line:{line_id,narration_ms,caption_lines,meaning_zh,labels},evidence_ids:[实际业务事实ID],picture:{asset_id,src,sha256,description},voice:{provider,voiceId,speed:1}}。业务事实必须真实且 source_ids 含实际图片 ID，可登记用户已确认的限制与用途，不能把画面推断写成用户事实。没有销量归属就只做学习过渡。'}:{}),
   ...(fixingSelfCheck?{phaseSelectionContract:'在 phases 安排原声和回看，宿主会把计划投影到回看登记。同一句要用多个镜头时可接连写同一 line_id 的解释阶段。更窄的实际选材可在对应阶段写 context_source_ranges:[{segment_id,source_range_seconds:[开始,结束],purpose}]，只能引用登记的同组真实段落。逐句 source_seconds 覆盖所选子窗但不意味着播间隙。不要只把子窗写在 picture 散文里。若两句任务不同，分别写自己的选材和短标。caption_lines 拆成同文的短意群，每项一张卡，并明确分页约定。若计划用关系卡，登记要上屏的确切短标文案；没有依据的绝对说法收窄。'}:{}),
   ...(task.repairContext?.activeRepair?.source_evidence_import?{evidenceRepair:'已从有效原片回执按现行段落登记 source-av 证据。先读 evidence 和 source_breakdown；给确有原话的 original_claim 补准确的中文意思 meaning_zh，引用现有证据，不伪造 transcript 或人工听审。逐句对照同组已登记原话和动作，无法证实的色号、动作完成或购买邀请改成有依据的说法；无法确认的保留未知。同步实际逐句画面范围与原片拆解、画面阶段、字幕分卡。保留已登记片头片尾及实际图片。'}:{}),
   ...(repairTargets.length?{repairTargets,instruction:'只处理列出的单元。片头过渡和达人行动邀请归 plan.delivery_sections，用真实素材和业务证据绑定；正文只放教学句。无法确认销量归属时省略数字。回看可以在本组现有证据内选更窄的窗。证据确实不够时再补证。保存后回读，确认列出的缺口实际消失。'}:{}),
   ...(priorSourceOperation?{sourceObservation:{operationId:priorSourceOperation,instruction:'读已保存回执，按原片时间核实原话和动作。回执对应旧稿，只可用作同一原片的证据，不能证明现行蓝图或剪辑已通过。'}}:{}),
   ...(recoveredSourceOperation?{sourceObservation:{operationId:recoveredSourceOperation,instruction:'已完成修正后的连续原片观察。用 read_clipmentor_source_video 读取这份回执，核对现有五组；只按证据修正，不重写全部稿件。'}}:{})};
  let exemplarRead:{file:string;sha256:string}|undefined;
  // The full production manual also briefs selection, editing, layout and delivery.
  // Keep its original audience and voice paragraph for a first-copy writer.
  const guidance=writingFirstCopy&&usesListenerBrief(task)
   ? undefined
   : await loadProductionAuthorGuidance(task.stage,file=>editor.loadSkill('clipmentor',file),(file,body)=>{
   if(file===exemplarReference)exemplarRead={file,sha256:createHash('sha256').update(body).digest('hex')};
  },task.input.panelDelivery?.creatorQuality==='v1');
  const feedbackSource=!repairScope&&task.stage==='blueprint'?task.blueprintFeedback:undefined;
  const breakdownStop=new AbortController();
  const inheritsDeclaration=task.stage==='analysis'&&!!task.input.panelDelivery?.creatorReference;
  const hasNewFeedback=!!(task.feedback||task.blueprintFeedback||task.blueprintOpinions);
  const referenceSelection=task.input.panelDelivery?.blueprintQuality==='v1'||firstCopy
   ?productionReferenceSelection(editor.getDoc,task.input.sourceAssetId,breakdownStop,!inheritsDeclaration||hasNewFeedback,
    !!taskData.analysisRegistration,phaseOwnedRevisits):undefined;
  const run=createRun({projectId:task.projectId,sessionGeneration:await currentAgentSessionGeneration(task.projectId),backend:task.input.authorBackend??'api',provider:task.input.author.provider,model:task.input.author.model,context:{productionTaskId:task.taskId,stage:task.stage}});
  await flushRunPersistence(run);
  const edits:Record<string,unknown>[]=[];
  const editBase=editor.revision;
  const previousWriteFailures=task.teachingWriteFailures;
  if((editTargets||picturePairing||firstCopy||storyboardRows)&&previousWriteFailures?.epoch===task.repairs&&previousWriteFailures.feedbackUsed===task.feedbackUsed){
   const stopped=stopTeachingWrite(previousWriteFailures);
   if(stopped)throw stopped;
  }
  const sourceObservationAllowed=!approvedOutput&&!panelDraft&&productionSourceObservationAllowed(task,recoveredSourceOperation);
  const tools=canonicalServerRunToolCatalog(false,true).filter(s=>s.name===productionReferenceTool?!!referenceSelection:
   (hostNames.has(s.name)||isExternalServerDirectTool(s.name))&&productionStageToolAllowed(task.stage,s.name,restructure)
   &&(sourceObservationAllowed||s.name!=='observe_clipmentor_source_video')).filter(s=>!finishPartner||partnerTools.has(s.name)).filter(s=>!editTargets
     ||['read_clipmentor_analysis','read_clipmentor_references','revise_clipmentor_analysis','load_skill','view_asset_frames'].includes(s.name));
  const executeTool=productionAuthorToolExecutor({task,editor,panelDraft,panelScope,pictureOnlyRepair,sourceObservationAllowed,
   source:a.source,hasQualifiedTeaching:()=>writingSelectionDigest(editor.getDoc(),!!creatorDecisions)===teachingDefinition,
   checkAnalysisEvidence:teachingAnalysis&&creatorDecisions&&referenceSelection
    ?record=>analogyEvidenceWriteFailure(editor.getDoc(),record,phaseOwnedRevisits,referenceSelection.evidenceChoices,repairScope):undefined,
   executeWithRecovery,requestObservation,preparePanelAssets});
  const writableUnits=repairScope&&writableTeachingUnits(repairScope,task.stage==='blueprint');
  const copyWrites=['set_copy_candidate','set_picture_plan','select_copy_lines'];
  const editBrief=editTargets&&taskData.narrationBrief?.groups.filter(group=>editTargets.some(target=>target.unitId===group.unit_id));
  const suppliedPresentation=taskData.teachingPresentation;
  const presentation=suppliedPresentation && typeof suppliedPresentation==='object' && 'groups' in suppliedPresentation ? suppliedPresentation : undefined;
  const editPictures=presentation?.groups.filter(group=>editTargets
   ?editTargets.some(target=>target.unitId===group.unit_id):writableUnits?.includes(group.unit_id));
  const repairDoc=editor.getDoc();
  const selectionRepair=task.stage==='analysis'&&repairScope?.stage==='blueprint'?repairScope:undefined;
  const analysisStage=teachingAnalysis?createTeachingAnalysisStage({
   task,stage,editor,policy,requirementsDigest:baselinePolicyDigest,selectionRepair,baselineSource,
   frozenCopyDigest:analysisCopyDigest,setCopyDigest:digest=>{analysisCopyDigest=digest;},
   retainedReferenceTeaching,runId:run.id,exemplarRead,
  }):undefined;
  const decisionFor=repairScope&&task.stage==='blueprint'?spokenTeachingView(repairDoc,task).decisionFor:undefined;
  const scopedAuthorData=editTargets&&repairScope?{
   goal:'按整组证据和播放顺序，只提交点名句的新马来语和中文大意，或点名窗口的新起止秒数。'
    +(editPictures?'registered_evidence 给编辑核实依据。':'')+(editPictures&&!editTargets.some(t=>t.action==='set_copy_candidate')?'':shotSelectionCopy(task)),
   teachingRepair:repairReflectionInput(repairScope,repairDoc,true,decisionFor),
   groups:teachingEditMaterial(repairDoc,editTargets,decisionFor),
   ...(editTargets.some(target=>target.action==='set_copy_candidate') && taskData.filmEmphasis
    ? {filmEmphasis:taskData.filmEmphasis} : {}),
   ...(taskData.narrationBrief?.questions?{questions:taskData.narrationBrief.questions}:{}),
   ...(editPictures?{teachingPresentation:{groups:editPictures}}:{}),
   narrationBrief:editPictures?{instruction:taskData.narrationBrief!.instruction,groups:editBrief}:editBrief,
  }:repairScope?{...taskData,feedback:null,teachingRepair:repairReflectionInput(repairScope,repairDoc,task.stage==='blueprint',decisionFor),
   goal:task.stage==='analysis'?'按 teachingRepair 的退回原因和当前拍法完成点名改动，按该工具的局部格式写入。'
    :firstCopy?firstCopyGoal(task):'只修 teachingRepair 中的待修组口播、字幕及画面。按已核选题保留其他组，尚无首稿的组可首次写稿。',
   ...(taskData.narrationBrief?{narrationBrief:{...taskData.narrationBrief,groups:taskData.narrationBrief.groups.filter(group=>writableUnits?.includes(group.unit_id))}}:{}),
   ...(editPictures?{teachingPresentation:{...presentation,groups:editPictures}}:{}),
   ...(taskData.creatorQuality?{creatorQuality:{...taskData.creatorQuality,groups:taskData.creatorQuality.groups?.filter(group=>writableUnits?.includes(group.unit_id))}}:{})}:taskData;
  const authorPictures=picturePairing
   ?await prepareAuthorPictures(editor.getDoc(),picturePairing,stage.signal,writableUnits,editTargets):undefined;
  const chatSourceFrames=panelDraft&&(task.stage==='analysis'||task.stage==='blueprint')
   &&task.input.authorBackend!=='codex'&&task.input.author.provider==='openai'&&task.input.author.apiMode==='chat';
  const sourceVisualGuidance=chatSourceFrames
   ?' 本轮刚抽的原片图随工具回执显示。后续请求保留帧号和时点，需再次辨认画面时按原片位置回查。':'';
  const copyChoices=firstCopy?.choices.filter(group=>group.spokenRole==='visual_only'||!writableUnits||writableUnits.includes(group.unit_id));
  const firstRequest=firstCopy&&copyChoices?await productionFirstCopyRequest(task,scopedAuthorData,copyChoices,
   file=>editor.loadSkill('clipmentor',file),referenceSelection,taskData.deliveryRequirements,sourceVisualGuidance,guidance):undefined;
  const authorInput=firstRequest?.input??{...scopedAuthorData,...referenceAuthorFields(referenceSelection,inheritsDeclaration&&!hasNewFeedback)};
  const sentBrief='narrationBrief' in authorInput ? authorInput.narrationBrief : undefined;
  const sentLessons=sentBrief && 'groups' in sentBrief ? sentBrief.groups : undefined;
  type PictureSelections=NonNullable<ReturnType<NonNullable<typeof authorPictures>['resolve']>['selections']>;
  const pendingPictureSelections=new Map<string,PictureSelections>();
  let savedPictureSelections:PictureSelections=[];
  const recordSavedPictureSelections=(id:string,args:Record<string,unknown>,result:unknown)=>{
   const next=pendingPictureSelections.get(id);
   pendingPictureSelections.delete(id);
   if(!authorPictures||!result||typeof result!=='object'||!('saved' in result)||result.saved!==true)return;
   const draft=args.record as {line_ids?:unknown[];plan?:{phases?:Array<Record<string,unknown>>}}|undefined;
   const activeLines=draft?.line_ids;
   if(args.action==='select_copy_lines'&&Array.isArray(activeLines))
    savedPictureSelections=savedPictureSelections.filter(selection=>selection.unit_id!==args.id||activeLines.includes(selection.line_id));
   if(draft?.plan?.phases)savedPictureSelections=savedPictureSelections.map(selection=>{
    if(selection.unit_id!==args.id||!selection.line_id)return selection;
    const index=draft.plan!.phases!.findIndex(phase=>phase.mode==='explanation'&&picturePhaseLineIds(phase).includes(String(selection.line_id)));
    return index<0?selection:{...selection,phase_index:index+1};
   });
   if(!next)return;
   savedPictureSelections=savedPictureSelections.filter(selection=>selection.unit_id!==args.id
    ||args.action!=='set_copy_candidate'&&!next.some(change=>change.line_id===selection.line_id));
   savedPictureSelections.push(...next);
  };
  const authorStarted=performance.now(),authorAttempts=task.attempts.model;
  let authorElapsedMs=0,authorModelRequests=0;
  const pictureArtifact=()=>authorPictures?{authorPicturePairing:{...authorPictures.audit,selections:savedPictureSelections,
   authorElapsedMs,authorModelRequests}}:{};
  const repairArtifact=()=>({runId:run.id,...pictureArtifact(),teaching_baseline_digest:teachingDigest,
   teaching_main_point:{pointId:selectedMainPoint,operationId:selectedMainOperation}});
  await executeRun(run,{backend:task.input.authorBackend??'api',provider:task.input.author.provider,model:task.input.author.model,openAiApiMode:task.input.author.apiMode,cacheMode:'short',maxOutputTokens:8192,
   autonomousAcceptance:false,maxAcceptanceIterations:1,origin:task.input.author.origin,tools,
   messages:[finishPartner?{role:'user',content:JSON.stringify({goal:partnerGoal,task:task.input.brief,
    ...(storyboardMenu?{rows:storyboardMenu.choices,frameInstruction:storyboardRowFrameInstruction}:{}),
    inheritedWords:inheritedEndings.existing_partner,endingRequest:panelScope?.endingNarrationRequests?.existing_partner})}:firstRequest?.message??{role:'user',content:authorPictures?.content(authorInput)??JSON.stringify(authorInput)}],
   instructions:finishPartner?partnerGoal:firstRequest&&!editTargets?firstRequest.instructions:(editTargets?'读整组的拍摄决定、马来语、实际播放顺序与证据。让达人明白下一条怎么拍和为什么。只用工具清单里的局部写入格式。给出点名位置和实际改动，现行画面、字幕和证据由宿主继承或派生。可用备注说明取舍，不自行送审或宣布通过。'+sourceVisualGuidance
    :`${guidance}\n服务端制作任务；只使用可用工具。临时网关故障由系统在额度内处理；不要自行换服务或重提同一技术故障。不要等待逐阶段人工指令，不能调用本机Codex、文件脚本或自签审核。先读当前工程与现行稿，不读旧稿替代当前指针。阶段目标：${scopedAuthorData.goal}${sourceVisualGuidance}${recoveredSourceOperation?' 本轮已经完成连续观察，直接使用任务所附的只读回执。':''}${feedbackSource?' 完成本轮后，在最终回复末尾附 <feedback_summary>["位置：用户希望的效果", "另一位置：另一项要求"]</feedback_summary>。用中文归并本次意见的独立修改目标，通常2至5点，每点短句；保留范围、否定和条件，不逐句照抄口语，不添加要求或声称已解决。只用于页面显示，原始意见始终是修改与审核依据。不要为摘要追加模型调用或工具。':''}`)+spokenWritingDirection(task,pictureOnlyRepair,editTargets),
   ...(task.input.humanBlueprintReview&&task.input.authorBackend==='codex'?{localProductionCodex:true as const}:{}),
   host:{signal:teachingAnalysis||referenceSelection||editTargets||authorPictures||firstCopy||storyboardRows?AbortSignal.any([stage.signal,breakdownStop.signal]):stage.signal,
    ...(firstCopy&&task.input.authorBackend==='codex'?{codexDirectTools:true as const}:{}),
    ...(chatSourceFrames?{chatSourceFrames:true as const}:{}),
    ...(picturePairing==='images'?{prepareModelMessages:reusePairedToolFrames}:{}),
    ...(teachingAnalysis?{afterFailure:sourceBreakdownFailures(breakdownStop)}:{}),
    ...(editTargets||authorPictures||firstCopy||storyboardRows?{afterFailure:async(name,args,result,submittedArgs)=>{
     const storyboardWrite=storyboardRows&&name==='edit_asset'&&Object.hasOwn(submittedArgs,'storyboard_row');
     if(!storyboardWrite&&name!=='revise_clipmentor_analysis')return;
     pendingPictureSelections.clear();
     const firstCopyWrite=firstCopy&&copyWrites.includes(String(submittedArgs.action));
     if(!storyboardWrite&&!firstCopyWrite&&!editTargets&&!String((result as {code?:string}|undefined)?.code??'').startsWith('picture_pairing_'))return;
     const request=storyboardWrite?{...submittedArgs,action:'storyboard_row'}:
      firstCopyWrite?{...submittedArgs,id:firstCopy.groupId(submittedArgs)??args.id}:submittedArgs;
     const failure=firstCopyWrite&&result&&typeof result==='object'&&'field' in result&&typeof result.field==='string'
      ?{...result,fields:[result.field]}:result;
     const failures=recordTeachingWriteFailure(task.teachingWriteFailures,task.repairs,task.feedbackUsed,task.stage,editor.revision,request,failure);
     if(!failures)return;
     const stop=stopTeachingWrite(failures);
     if(stop)breakdownStop.abort(stop);
     try{await stage.checkpointTeachingWriteFailure?.(failures);}
     catch(error){breakdownStop.abort(error);throw error;}
     task.teachingWriteFailures=failures;
    }}:{}),
    ...(referenceSelection||editTargets||authorPictures||firstCopy||storyboardRows||selectionRepair?{modelSchema:schema=>{
     if(editTargets&&schema.name==='revise_clipmentor_analysis')return teachingEditSchema(schema,editTargets,authorPictures?.localChoices);
     const selected=referenceSelection?.modelSchema(schema)??schema;
     if(selectionRepair&&schema.name==='revise_clipmentor_analysis')return selectionRepairSchema(selected,selectionRepair);
     if(storyboardRows&&schema.name==='edit_asset')return storyboardRowSchema(selected);
     if(storyboardRows&&schema.name==='read_clipmentor_analysis'){
      const fields=selected.input_schema.properties;
      const part=fields?.boardPart as {enum:string[];description:string};
      const withRows={...selected,input_schema:{...selected.input_schema,properties:{...fields,
       boardPart:{...part,enum:[...part.enum,'draft_rows'],description:part.description+' draft_rows lists the editable rows of the separate creator Storyboard.'}}}};
      return firstCopy ? firstCopySchemaForModel(withRows,inheritedEndings,usesListenerBrief(task),scopedAuthorEvidence,firstCopy.limits) : withRows;
     }
     if(finishPartner&&schema.name==='revise_clipmentor_analysis'){
      const required=inheritedEndings.existing_partner?['action']:['action','narration_ms','meaning_zh'];
      return {...schema,description:partnerGoal,input_schema:{type:'object',properties:{action:{const:'set_picture_plan'},
       narration_ms:{type:'string',minLength:1},meaning_zh:{type:'string',minLength:1}},required,additionalProperties:false}};
     }
     if(firstCopy&&schema.name==='view_asset_frames')return firstCopyFrameSchema(selected,scopedAuthorEvidence);
     if(firstCopy)return firstCopySchemaForModel(selected,inheritedEndings,usesListenerBrief(task),scopedAuthorEvidence,firstCopy.limits,writeDelivery);
     if(!writableUnits||schema.name!=='revise_clipmentor_analysis')return selected;
     const prior=selected.input_schema.allOf;
     return {...selected,input_schema:{...selected.input_schema,allOf:[...(Array.isArray(prior)?prior:[]),{
      if:{required:['action'],properties:{action:{enum:copyWrites}}},
      then:{required:['id'],properties:{id:{type:'string',enum:writableUnits}}},
     }]}};
    },resolveReferences:(name,args,id)=>{
     if(storyboardRows&&name==='edit_asset'&&Object.hasOwn(args,'storyboard_row')){
      const failure=storyboardRowInputFailure(args);
      return failure?{args,failure}:{args:{...args,assetId:task.input.sourceAssetId}};
     }
     if(storyboardRows&&name==='edit_asset'&&args.action==='update'&&Object.hasOwn(args,'props')&&!Object.hasOwn(args,'assetId')){
      const resolved=referenceSelection?.resolveReferences(name,args,id)??{args};
      if('failure' in resolved&&resolved.failure)return resolved;
      return {...resolved,args:{...resolved.args,assetId:task.input.sourceAssetId}};
     }
     if(storyboardRows&&name==='read_clipmentor_analysis'&&args.view==='storyboard'&&args.boardPart==='draft_rows'){
      if(Object.keys(args).some(field=>!['view','boardPart'].includes(field)))
       return {args,failure:{error:'回读待写分镜只需 view 和 boardPart。'}};
      storyboardReads.add(id);
      return {args:{view:'storyboard',boardPart:'summary'}};
     }
     if(firstCopy&&usesListenerBrief(task)&&name==='read_clipmentor_analysis'&&args.view==='draft_length')return firstCopy.prepareLengthRead(args,id);
     if(firstCopy&&name==='view_asset_frames'&&firstCopy.isWindowRequest(args))return {args};
     if(finishPartner&&panelScope&&name==='revise_clipmentor_analysis')
      return prepareMissingPartnerEnding(editor.getDoc(),args,taskData.actor,panelScope,task.input.voice,generatedPartnerPicture,inheritedEndings);
     if(firstCopy&&name==='revise_clipmentor_analysis')
      return firstCopy.resolve(args,id,taskData.actor,task.input.voice,referenceSelection?.resolveReferences,
       sentLessons?.find(group=>group.unit_id===firstCopy.groupId(args)));
     if(name==='revise_clipmentor_analysis')args=applyEndingWords(args,inheritedEndings,false);
     if(name==='revise_clipmentor_analysis'&&authorPictures){
      const pairing=authorPictures.resolve(args,editor.getDoc(),savedPictureSelections);
      if(pairing.failure)return pairing;
      args=pairing.args;
      if(pairing.selections?.length)pendingPictureSelections.set(id,pairing.selections);
     }
     return editTargets&&name==='revise_clipmentor_analysis'
      ?resolveTeachingEdit(args,editTargets,editor.getDoc(),task.input.brief,authorPictures?.localChoices)
      :referenceSelection?.resolveReferences(name,args,id)??{args};
    }}:{}),
    maxTurns:Math.max(1,task.input.budget.model-task.attempts.model),deadlineAt:productionWorkDeadline(task),
    normalizeArgs:(name,args)=>name==='load_skill'&&typeof args.limit==='number'&&Number.isSafeInteger(args.limit)&&args.limit>48000
     ?{...args,limit:48000}:args,
    beforeRequest:()=>{
     if(opinionStop)throw opinionStop;
     return stage.effect('model',`author-${task.attempts.model}`,async()=>null).then(()=>undefined);
    },
    execute:async(name,args,id)=>{
     if(firstCopy&&name==='read_clipmentor_analysis'){
      const length=firstCopy.takeLengthRead(id);
      if(length)return length;
     }
     if(firstCopy&&name==='view_asset_frames'&&firstCopy.isWindowRequest(args))
      return firstCopy.inspectWindow(args,stage.signal);
     if(name==='edit_asset'&&Object.hasOwn(args,'storyboard_row')&&!storyboardRows)
      return {error:'原片分镜行只在当前首稿写入入口可编辑。'};
     if(name==='read_clipmentor_analysis'&&storyboardReads.delete(id)){
      storyboardMenu=storyboardRowMenu(editor.getDoc());
      return {rows:storyboardMenu?.choices,instruction:storyboardRowFrameInstruction,status:'storyboard_draft',production_approved:false};
     }
     if(storyboardRows&&name==='edit_asset'&&Object.hasOwn(args,'storyboard_row')){
      const row=(args.storyboard_row as {row?:number}|undefined)?.row;
      const binding=typeof row==='number'?storyboardMenu?.bindings[row-1]:undefined;
      return executeTool(name,{...args,storyboardBinding:binding},id);
     }
     if(name===productionReferenceTool&&referenceSelection)return referenceSelection.list(args.kind as typeof productionReferenceKinds[number],
      Number(args.offset??0),args.timelineId as string|undefined,args.referenceRetry as number|undefined,args.evidenceKind as Parameters<typeof referenceSelection.list>[4]);
     if(name==='revise_clipmentor_analysis'&&authorPictures?.evidenceWriteChangesChoices(args,editor.getDoc()))
      return {error:'本次写稿已按登记证据窗口配对，保留这些组的原片窗口。',code:'picture_pairing_evidence_changed',location:'原片拆解'};
     if(editTargets&&name==='revise_clipmentor_analysis'){
      const prepared=prepareTeachingEdit(editor.getDoc(),args,editTargets,authorPictures?.localChoices);
      if('failure' in prepared)return prepared.failure;
      assertLocalTeachingWrite=prepared.assertWrite;
      try{
       const result=await executeTool(name,prepared.write,id);
       if(result&&typeof result==='object'&&'saved' in result&&result.saved===true){
        recordSavedPictureSelections(id,args,result);
        edits.push(prepared.change);
        task.repairContext=readProductionRepairContext({...task.repairContext&&productionRepairRecord(task.repairContext),teaching_edit:{baseRevision:editBase,revision:editor.revision,changes:edits}});
        return {...result,change:prepared.change};
       }
       return result;
      }finally{assertLocalTeachingWrite=undefined;}
     }
     if(repairScope&&name==='revise_clipmentor_analysis'){
      if(task.stage==='analysis'&&repairScope.balance&&!repairScope.editable.length&&args.action!=='set_source_breakdown')
       return {error:'本轮只允许写入整片主次。'};
      if(copyWrites.includes(String(args.action))&&!writableUnits?.includes(String(args.id)))return {error:'此组已冻结，不能写入。'};
      if(args.action==='set_source_breakdown'){
       if(task.stage!=='analysis')return {error:'口播返修只能沿用已核选题。'};
       if(!args.record||typeof args.record!=='object'||Array.isArray(args.record))
        return {code:'teaching_selection_scope_invalid',error:'请把待修组的局部改动放在 record 对象中。'};
       try{args={...args,record:mergeTeachingRepairBreakdown(repairScope,editor.getDoc(),args.record as Record<string,unknown>)};}
       catch(error){return {code:'teaching_selection_scope_invalid',error:error instanceof Error?error.message:unlocatedTeachingRepair};}
      }
     }
     const result=await executeTool(name,args,id);
     recordSavedPictureSelections(id,args,result);
     if(restructure&&task.stage==='blueprint'&&name==='revise_clipmentor_analysis'
      &&copyWrites.includes(String(args.action))&&(result as {ok?:boolean}|undefined)?.ok===true
      &&writingSelectionDigest(editor.getDoc(),!!creatorDecisions)===teachingDefinition){
      try{await blueprintPublication.checkpoint(editor.getDoc(),repairArtifact(),true);}
      catch(error){breakdownStop.abort(error);throw error;}
     }
     if(analysisStage&&stage.checkpointTeachingAnalysis&&name==='revise_clipmentor_analysis'
       &&args.action==='set_source_breakdown'&&(result as {ok?:boolean}|undefined)?.ok===true){
      const pending=await analysisStage.checkpointWrite(editor.getDoc(),breakdownStop);
      if(pending?.length)return {...result as object,pendingSelectionTargets:pending};
     }
     if(firstCopy&&name==='revise_clipmentor_analysis'&&args.action==='set_copy_candidate'
       &&result&&typeof result==='object'&&'error' in result&&'next_step' in result&&!('issue' in result))
      return {...result,next_step:'核对本组选中的证据、口播和画面安排。仍按首稿工具格式提交，内部绑定由宿主生成。'};
     return result;
    }}});
  authorElapsedMs=Math.round(performance.now()-authorStarted);
  authorModelRequests=task.attempts.model-authorAttempts;
  if(authorPictures)attemptedAuthorPictures=pictureArtifact();
  breakdownStop.signal.throwIfAborted();
  if(opinionStop)throw opinionStop;
  if(panelDraft&&task.stage==='blueprint'&&writingSelectionDigest(editor.getDoc(),!!creatorDecisions)!==teachingDefinition){
   if(restructure)throw Error('teaching_baseline_changed_before_copy');
   const changed=newlyChangedTeaching(baselineSource(doc),baselineSource(editor.getDoc()),doc,rebuild);
   await editor.commit();
   return {artifact:{revision:editor.revision,teaching_baseline_issue:'教学选点在写稿途中改变，需重新核对后再写。',
    ...(changed?{teaching_rebuild:changed}:{})},repair:'blueprint'};
  }
  const recoveredWrite=teachingAnalysis&&run.status==='failed'&&!stage.signal.aborted
   ?recoveredAnalysisWrite(editor.getDoc(),run.events,run.error??'',baselineSource):undefined;
  if(run.status!=='completed'&&!recoveredWrite)throw new Error(run.error??'Author stage failed');
  if(recoveredWrite)await stage.assertCurrent?.();
  captureBlueprintFeedbackSummary(task,feedbackSource,run.events.filter(event=>event.type==='text-delta').map(event=>(event.data as {text?:string}).text??'').join(''));
  let next=editor.getDoc();const analysis=next.clipMentorAnalysis;
  if(repairScope)assertTeachingRepairScope(repairScope,next,task.stage!=='analysis',generatedPartnerEvidence);
  if(!isClipMentorAnalysis(analysis)||!analysis.points.length||!analysis.blueprint.length||!analysis.evidence.length)throw new Error('analysis_stage_incomplete');
  if(editTargets&&repairScope){
   const missing=uneditedTeachingTargets(editTargets,edits);
   if(missing.length)throw Error('teaching_final_narration_repair_no_progress: 点名内容未写入。'+missing.map(target=>target.location).join('、'));
   const saved=await loadOfflineStoredProject(task.projectId);
   if(saved?.revision!==editor.revision)throw Error('production_saved_readback_mismatch');
   return {artifact:{revision:saved.revision,analysisRevision:analysis.revision,runId:run.id,...pictureArtifact(),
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
    task,editor,stage,next,beforeExecution:beforeExecution!,analysisRevision:analysis.revision,runId:run.id,policy,styleTeaching,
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
  return {artifact:{revision:editor.revision,analysisRevision:analysis.revision,runId:run.id,blueprintReadiness,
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

/** Completion probe, not an approval: missing audio falls through to normal authoring. */
