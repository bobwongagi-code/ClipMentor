import {productionBlueprintReadiness} from './production-readiness';
import {
 teachingRepairScopeNeedsUpgrade,unlocatedTeachingRepair,upgradeTeachingRepairScope,assertTeachingRepairScope,
} from './production-teaching-repair-scope';
import {loadOfflineProjectVersion,loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {revisionOf} from '../../src/agent/external-edit-session';
import {
 panelPartnerPicture,panelEndingEvidence,panelSalesEvidence,preparePanelStoryboardForAuthor,
 partnerStoryboardRequired,preparePanelPartnerCard,panelStoryboardAsset,
} from './production-panel-delivery';
import {currentCreatorDocument} from './creator-storyboard-document';
import {retainedReferenceRepairTeaching} from './production-source-policy';
import {resumeTeachingAnalysis} from './stage-analysis';
import {productionOpeningComparison} from './production-opening-policy';
import {
 panelBlueprintRequirementsDigest,productionReviewRequirements,productionTeachingBrief,
} from './production-review-requirements';
import {digestValue} from '../agent-runs/store-values';
import {feedbackProjectDigest} from './production-feedback';
import {
 mergedSourceEvidence,resumeSourceObservation,saveSourceEvidence,prepareSourceObservation,
} from './stage-source-observation';
import {invalidateChangedReviews,isClipMentorAnalysis} from '../../src/clipmentor/analysis';
import {boundNarrationCriterion} from './teaching-baseline-validator';
import {isBoundCanvasReflow} from './stage-audio-edit-export';
import {assertProductionCanvas} from './production-format';
import {boundVisualCriteria,teachingReferenceInputs} from './visual-done-criteria';
import {teachingEditTargets} from './production-teaching-edits';
import {resolveUploadFile} from '../media-dir';
import {sha256File} from '../../shared/node-content-hash';
import type {ProjectDoc} from '../../src/editor/types';
import {productionLocalSpeech,registerProductionLocalSpeech} from './production-local-speech';
import {handoffDigest} from '../../shared/clipmentor-handoff';
import {productionAuthorCriteria} from './production-opening-policy';
import {teachingBaselineSource} from './teaching-baseline-source';
import type {ProductionTask,StageContext,StageResult} from './production-types';
import type {openProductionStageProject} from './stage-project-session';
import type {createBlueprintPublication} from './stage-blueprint';
import type {createProductionGatewayEffects} from './production-gateway-effects';

type ProjectPreparation = {
 task:ProductionTask;
 stage:StageContext;
 project:Awaited<ReturnType<typeof openProductionStageProject>>;
 gateway:ReturnType<typeof createProductionGatewayEffects>;
 blueprintPublication:ReturnType<typeof createBlueprintPublication>;
};

const finish=(result:StageResult)=>({kind:'finished' as const,result});

export async function prepareProductionStageProject({
 task,stage,project,gateway:{executeWithRecovery},blueprintPublication,
}:ProjectPreparation){
 const {editor,locks,panelDraft,restructure,repairPublication,savedNarrationFindings,approvedOutput,
  assertConfirmedTeaching,teachingAnalysis,opinions}=project;
 let generatedPartnerPicture:ReturnType<typeof panelPartnerPicture>;
 const blueprint=task.stage==='copy_review'&&panelDraft&&!opinions&&!locks.repairScope?task.completed.blueprint:undefined;
 const reviewEpoch=`copy_review:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:`;
 const unsubmittedBlueprint=blueprint&&blueprint.artifact.revision===task.projectRevision&&!blueprint.artifact.teaching_edit
  &&!Object.keys(task.effects).some(key=>key.startsWith(reviewEpoch))?blueprint:undefined;
 const bindImportedBlueprint=async(artifact:NonNullable<typeof blueprint>,analysisRevision:number)=>{
  const blueprintReadiness=await productionBlueprintReadiness(editor.getDoc(),task.input.voice);
  task.projectRevision=editor.revision;
  artifact.artifact={...artifact.artifact,revision:editor.revision,analysisRevision,blueprintReadiness};
 };
 if(locks.repairScope){
  if(!repairPublication&&teachingRepairScopeNeedsUpgrade(locks.repairScope)){
   const original=editor.revision===locks.repairScope.revision?editor.getDoc():await loadOfflineProjectVersion(task.projectId,locks.repairScope.revision);
   if(!original)throw Error(unlocatedTeachingRepair);
   locks.repairScope=upgradeTeachingRepairScope(locks.repairScope,original,revisionOf(original));
  }
  if(locks.repairScope.balance&&task.stage!=='analysis'&&task.input.panelDelivery){
   const opened=editor.getDoc(),scope=task.input.panelDelivery;
   const picture=panelPartnerPicture(opened,scope,await currentCreatorDocument(opened));
   generatedPartnerPicture=picture;
   if(picture)locks.generatedPartnerEvidence=panelEndingEvidence('existing_partner',[picture.asset_id,scope.productAssetId,picture.layout.storyboard.asset_id]);
  }
  assertTeachingRepairScope(locks.repairScope,editor.getDoc(),task.stage!=='analysis',locks.generatedPartnerEvidence);
 }
 if(teachingAnalysis)locks.retainedReferenceTeaching=retainedReferenceRepairTeaching(editor.getDoc(),task);
 assertConfirmedTeaching(editor.getDoc());
 const teachingPublication=teachingAnalysis?task.teachingAnalysisPublication:undefined;
 if(teachingPublication){
  return finish(await resumeTeachingAnalysis(task,stage,editor,teachingPublication,digest=>{locks.analysisCopyDigest=digest;}));
 }
 if(repairPublication)return finish(await blueprintPublication.commit(repairPublication));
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
  return finish({artifact:publication.artifact});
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
 if(isBoundCanvasReflow(task,editor.getDoc()))locks.reflowBaseline=structuredClone(editor.getDoc());
 else if(task.input.panelDelivery)assertProductionCanvas(editor.getDoc());
 const policy=await productionReviewRequirements(task.projectId),criteria=boundVisualCriteria(policy);
 const analyzedAgain=locks.repairScope&&locks.repairScope.revision!==editor.revision&&task.completed.analysis?.artifact.revision===editor.revision;
 const editTargets=task.stage==='blueprint'&&locks.repairScope&&!analyzedAgain&&!locks.repairScope.mainArbitration&&!locks.repairScope.groupPlayback?teachingEditTargets(locks.repairScope,editor.getDoc()):undefined;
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
 if(continuation)return finish(await resumeSourceObservation(task,editor,panelDraft,continuation,executeWithRecovery));
 // Keep the evidence used by a submitted review, a scoped repair or an approved output intact.
 if(!approvedOutput&&!opinions&&!editTargets&&!localCopyReview&&!locks.repairScope
  &&(task.stage==='blueprint'||task.stage==='copy_review'&&(!panelDraft||unsubmittedBlueprint))){
  const next=await mergedSourceEvidence(task,editor.getDoc().clipMentorAnalysis!);
  if(next){
   await saveSourceEvidence(task,editor,next);
   if(unsubmittedBlueprint)await bindImportedBlueprint(unsubmittedBlueprint,next.revision);
   else if(task.stage==='copy_review'){
    return finish({artifact:{revision:editor.revision,source_evidence_import:'saved_receipts'},repair:'blueprint'});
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
   locks.generatedPartnerEvidence=binding;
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
 if(locks.repairScope&&locks.repairScope.requirements!==baselinePolicyDigest)throw Error(unlocatedTeachingRepair);
 const baselineSource=(next:ProjectDoc,reviewTask=task)=>teachingBaselineSource(next,reviewTask,baselineRequirements,policy?.brief.objective,
  references.length?digestValue(references):undefined);
 return {kind:'ready' as const,doc,policy,criteria,openingComparison,teachingBrief,teachingBriefDigest,analyzedAgain,
  editTargets,requestObservation,references,localSpeech,rebuild,baselinePolicyDigest,baselineSource,
  panelAssets:{prepare:preparePanelAssets,picture:()=>generatedPartnerPicture,recordPicture:(picture:ReturnType<typeof panelPartnerPicture>)=>{
   generatedPartnerPicture=picture;
  }},
 };
}
