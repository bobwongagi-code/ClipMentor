import type {DirectorPlan} from './director-plan-types';
import {assertVisualCriteriaPlan,visualCriteriaPlanApproved,type boundVisualCriteria} from './visual-done-criteria';
import type {HandoffPolicy} from '../../shared/clipmentor-handoff';
import {sha256File} from '../../shared/node-content-hash';
import {checkCopyProduction,copyTeachingPacketFromDoc} from '../../src/clipmentor/production-gate';
import {frozenParameterEdits} from '../../src/clipmentor/execution-parameters';
import {checkSourceBreakdown} from '../../src/clipmentor/source-breakdown';
import {revisionOf} from '../../src/agent/external-edit-session';
import {migrateProjectDoc} from '../../src/persist/projectStore';
import type {ProjectDoc} from '../../src/editor/types';
import {digestValue} from '../agent-runs/store-values';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {resolveUploadFile} from '../media-dir';
import type {openHeadlessEditor,RenderSnapshotBinding} from './headless-editor';
import {usesGroupReviewDisposition} from './blueprint-review-board-disposition';
import {openingUnderlayShortfall} from './production-capacity-repair';
import {assertSharedProduction} from './production-continuation';
import {productionDeliverables} from './production-deliverables';
import {assertLocalFeedbackPreservation,feedbackProjectDigest} from './production-feedback';
import {assertProductionCanvas,verifyProductionOutput} from './production-format';
import {
 assertPreviewExportBinding,productionPreviewFacts,productionPreviewReviewInput,previewFactsDigest,
} from './production-preview-facts';
import type {GatewayRecoveryDecision} from './production-recovery';
import {hasPreviewVideoTokens,previewRetryKind,previewRetryReadback,priorPreviewRetryKind,
 unavailablePreviewReceiptReason} from './production-preview-retry';
import {productionBlueprintReadiness,productionExecutionReport,verifyProductionNarrationFiles} from './production-readiness';
import {localSharedEndingRepair,sharedPreviewReviewPause} from './production-shared-review';
import {productionTeachingPresentation} from './production-teaching-presentation';
import type {ProductionTask,StageContext,StageResult} from './production-types';
import {previewBlueprintAlignmentDigest,previewReviewRepairBlock} from './preview-review';
import {collectSavedPreviewVisualEvidence} from './preview-visual-evidence';
import {hasMobileTeaching,verifyTeachingEdit} from './production-teaching-checks';

type StageEditor=Awaited<ReturnType<typeof openHeadlessEditor>>;

function approvedClaimContract(task:ProductionTask, scenes:ReturnType<typeof productionPreviewFacts>['executionManifest']['scenes']) {
 const version=task.input.blueprintGeneration?.claimReview;
 return version && {version,scenes,groups:task.completed.blueprint?.artifact.approved_claims ?? task.completed.copy_review?.artifact.approved_claims};
}

export async function runProductionExport(task:ProductionTask,editor:Awaited<ReturnType<typeof openHeadlessEditor>>,doc:ProjectDoc,signal:AbortSignal):Promise<StageResult>{
 const sharedEnd=assertSharedProduction(task,doc);
 const measured=await verifyProductionNarrationFiles(doc,task.input.voice);
 const packet=await copyTeachingPacketFromDoc(doc);
 if(hasMobileTeaching(doc,packet)){
  const binding=checkSourceBreakdown(doc,true);
  if(binding.status!=='structurally_ready')throw Error('Actual sequence mapping incomplete: '+JSON.stringify(binding.issues).slice(0,1600));
  const edit=task.completed.edit?.artifact;
  const report=edit?.executionReport as {captions?:{status?:string;scope?:string}}|undefined;
  // A saved edit already validated the paint on this exact revision.
  const paintVerified=edit?.revision===revisionOf(doc)&&report?.captions?.status==='matches'
   &&report.captions.scope==='native_caption_cards';
  await verifyTeachingEdit(doc,packet,binding.bindings,measured,paintVerified?Infinity:sharedEnd);
 }
 const facts=productionPreviewFacts(doc,editor.context.getState(),packet,{claimReview:task.input.blueprintGeneration?.claimReview});
 const alignmentDigest=previewBlueprintAlignmentDigest(productionPreviewReviewInput(doc,facts.input,packet,approvedClaimContract(task,facts.executionManifest.scenes)));
 const exportedRevision=editor.revision,factsDigest=previewFactsDigest(facts);
 const deliveryProfile=task.input.panelDelivery?'whatsapp':undefined;
 const result=await editor.execute('submit_render_job',{format:'video',codec:'h264',resolution:'720p',
  videoBitrate:3000000,deliveryProfile,name:'ClipMentor-review-preview.mp4'},'export') as RenderSnapshotBinding;
 if(!result.renderId)throw new Error('Missing render ID');
 await editor.close(); // The queued export owns its snapshot, not the editable project.
 for(;;){
  signal.throwIfAborted();const snapshot=await editor.readExport(result.renderId,result,deliveryProfile) as {status:string;result?:Record<string,unknown>;error?:string};
  if(['succeeded','completed'].includes(snapshot.status)&&snapshot.result){
   let outputDimensions:{width:number;height:number}|undefined;
   let videoSha256:string|undefined;
   if(task.input.panelDelivery){
    const src=snapshot.result.path??snapshot.result.downloadUrl;
    const file=typeof src==='string'?resolveUploadFile(src.replace(/^\/media\/uploads\//,'')):null;
    if(!file)throw Error('Preview missing');
    outputDimensions=await verifyProductionOutput(file,signal);
    videoSha256=await sha256File(file);
   }
   return {artifact:{renderId:result.renderId,...snapshot.result,...(outputDimensions?{outputDimensions,videoSha256}:{}),revision:exportedRevision,facts_digest:factsDigest,blueprint_alignment_input_sha256:alignmentDigest,feedback_project_digest:feedbackProjectDigest(doc)}};
  }
  if(['failed','cancelled'].includes(snapshot.status))throw new Error(snapshot.error??'Render failed; committed editing retained');
  await new Promise<void>((resolve,reject)=>{const stop=()=>{clearTimeout(timer);reject(signal.reason);};const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},1000);signal.addEventListener('abort',stop,{once:true});});
 }
}

export function executionMappingDiagnostic(error:unknown):string|undefined{
 return error instanceof Error&&error.message.startsWith('Actual sequence mapping incomplete: ')?error.message:undefined;
}

/** A recovery may read the frozen landscape snapshot. Writes still require the portrait canvas. */
export function isBoundCanvasReflow(task:ProductionTask,doc:ProjectDoc):boolean{
 const recovery=task.repairContext?.activeRepair?.canvas_reflow;
 return task.stage==='edit'&&!!task.input.panelDelivery&&!!recovery
  &&recovery.project_revision===task.projectRevision&&recovery.project_digest===digestValue(doc)
  &&recovery.target_width===720&&recovery.target_height===1280;
}

export function assertCanvasReflowPreservation(before:ProjectDoc,after:ProjectDoc){
 const project=(doc:ProjectDoc)=>{const {timelines:_timelines,...rest}=doc;return rest;};
 if(digestValue(project(before))!==digestValue(project(after)))throw Error('canvas_reflow_changed_content_or_assets');
 const strip=(doc:ProjectDoc)=>doc.timelines.map(t=>{
  if(t.id!==before.activeTimelineId)return t;
  const {width:_width,height:_height,fit:_fit,selectedId:_selection,selectedIds:_selections,items,...rest}=t;
  return {...rest,items:items.map(i=>{
   if(i.kind==='audio')return i;
   const {width:_w,height:_h,transform:_transform,props,...fixed}=i;
   const layout=new Set(['fontSize','lineHeight','letterSpacing','textAlign','verticalAlign','width','height','maxWidth','maxHeight',
    'paddingLeft','paddingRight','paddingTop','paddingBottom','padding','paddingX','paddingY','x','y']);
   return {...fixed,...(props?{props:Object.fromEntries(Object.entries(props).filter(([key])=>!layout.has(key)))}:{})};
  })};
 });
 if(digestValue(strip(before))!==digestValue(strip(after)))throw Error('canvas_reflow_changed_timing_copy_or_audio');
}

export async function savedProductionAudioReady(doc:ProjectDoc,voice?:{provider:string;voiceId:string}){
 const gate=await checkCopyProduction(doc,'clipmentor');
 if(!gate.allowed)throw new Error('Current review no longer authorizes audio');
 try{return (await verifyProductionNarrationFiles(doc,voice)).length>0;}catch{return false;}
}

export async function runSavedProductionAudio(
 task:ProductionTask,editor:StageEditor,doc:ProjectDoc,analysisRevision:number,
):Promise<StageResult|undefined>{
 // A recovered stage may already have durably saved every voice file.
 // Reuse the same verifier used after author execution; never infer completion
 // from a tool receipt or a successful provider request alone.
 const ready=await savedProductionAudioReady(doc,task.input.voice);
 if(ready){
  const saved=await loadOfflineStoredProject(task.projectId);
  if(!saved||saved.revision!==editor.revision)throw new Error('production_saved_readback_mismatch');
  await verifyProductionNarrationFiles(saved.doc,task.input.voice);
  return {artifact:{revision:saved.revision,analysisRevision,reusedSavedAudio:true,
   blueprintReadiness:await productionBlueprintReadiness(saved.doc,task.input.voice),semantic_quality:'not_certified_by_structure'}};
 }
}

export async function assertProductionEditAudio(task:ProductionTask,doc:ProjectDoc){
 const shortfall=openingUnderlayShortfall(doc);
 if(shortfall)throw Error(`production_opening_underlay_shortfall:${shortfall.sectionId}:${shortfall.measured}:${shortfall.available}`);
 if(task.input.humanBlueprintReview&&(doc.clipMentorAnalysis?.import_origin==='blueprint_v2'||usesGroupReviewDisposition(task))){
  await verifyProductionNarrationFiles(doc,task.input.voice);
 }
}

export async function runProductionPreviewReview({
 task,editor,doc,stage,policy,criteria,operation,executeWithRecovery,recordGatewayDecision,
}:{
 task:ProductionTask;
 editor:StageEditor;
 doc:ProjectDoc;
 stage:StageContext;
 policy:HandoffPolicy|null;
 criteria:{digest:string}|undefined;
 operation:(scope:string)=>string;
 recordGatewayDecision?:(kind:'preview_review',decision:GatewayRecoveryDecision)=>Promise<void>;
 executeWithRecovery:(name:string,args:Record<string,unknown>,id:string)=>Promise<unknown>;
}):Promise<StageResult>{
 const exported=task.completed.export?.artifact,src=exported?.path??exported?.downloadUrl;
 if(typeof src!=='string')throw new Error('Exported preview path missing');
 const file=resolveUploadFile(src.replace(/^\/media\/uploads\//,''));if(!file)throw new Error('Preview missing');
 if(task.input.panelDelivery)await verifyProductionOutput(file,stage.signal);
 const packet=await copyTeachingPacketFromDoc(doc),t=editor.context.getState();
 const alignmentDigest=exported?.blueprint_alignment_input_sha256;
 const facts=productionPreviewFacts(doc,t,packet,alignmentDigest===undefined?{legacyExport:true}:{claimReview:task.input.blueprintGeneration?.claimReview});
 assertPreviewExportBinding(exported,editor.revision,facts);
 const deliverables=(await productionDeliverables(doc,undefined,task.completed.export?.at,task.input.panelDelivery)).map(({bytes:_bytes,...output})=>output);
 const {executionManifest}=facts;
 const alignedInput=alignmentDigest===undefined?undefined:productionPreviewReviewInput(doc,facts.input,packet,approvedClaimContract(task,facts.executionManifest.scenes));
 if(alignedInput&&previewBlueprintAlignmentDigest(alignedInput)!==alignmentDigest)throw Error('preview_blueprint_alignment_binding_stale');
 const input=alignedInput??facts.input;
 const videoSha256=await sha256File(file);
 if(exported?.videoSha256!==undefined&&exported.videoSha256!==videoSha256)throw Error('preview_export_file_changed');
 const retry=task.previewReviewRetry?.renderId===exported?.renderId?task.previewReviewRetry:undefined;
 const reviewOperation=retry?.operationId??operation('independent-review');
 let reviewed:Record<string,unknown>|undefined;
 let mediaRetry=retry&&priorPreviewRetryKind(task,retry.priorOperationId)==='upstream_media_missing';
 if(retry){
  if(retry.videoSha256!==videoSha256)throw Error('preview_retry_export_changed');
  if(!stage.hasEffect?.('preview_review',reviewOperation)){
   const saved=await editor.execute('review_clipmentor_preview',{action:'read',operationId:retry.priorOperationId,videoSha256},'preview-retry-read') as Record<string,unknown>;
   const readback=previewRetryReadback(task,saved);
   if(readback==='stop')
    return {artifact:{receipt:saved,revision:editor.revision},pause:'preview_retry_original_outcome_unavailable'};
   if(readback==='reuse')reviewed=saved;
  }
 }
 const request=async(operationId:string,id:string)=>await executeWithRecovery('review_clipmentor_preview',{
  action:'request',operationId,maxRequests:1,src,videoSha256,input,executionManifest,
 },id) as Record<string,unknown>;
 const checkReceipt=async(receipt:Record<string,unknown>)=>{
  if(receipt.error||receipt.status!=='completed')return {unavailable:receipt} as const;
  if(criteria&&receipt.visualCriteriaDigest!==criteria.digest)throw Error('handoff_visual_criteria_preview_missing_or_stale');
  const result=await collectSavedPreviewVisualEvidence(receipt,args=>editor.execute('review_clipmentor_preview',args,'preview-visual-evidence'));
  const gate=result.effective_review as {can_use_as_pass?:boolean;blueprint_alignment_input_sha256?:string}|undefined;
  if(alignmentDigest!==undefined&&gate?.blueprint_alignment_input_sha256!==alignmentDigest)
   throw Error('preview_blueprint_alignment_receipt_missing_or_stale');
  return {result,gate} as const;
 };
 let checked=await checkReceipt(reviewed??await request(reviewOperation,'preview-review'));
 let reviewRetry:{prior_operation_id:string;retry_operation_id:string;reason:string}|undefined;
 const kind=previewRetryKind(checked.result);
 if(kind&&!retry&&!task.input.budget.firstPassOnly&&!stage.signal.aborted){
  const suffix=kind==='upstream_media_missing'?'media':'schema';
  const retryOperation=operation(`independent-review-${suffix}-retry`);
  const recorded=stage.hasEffect?.('preview_review',retryOperation)===true;
  if(recorded||(stage.remaining?.('preview_review')??0)>0){
   if(!recorded){
    if(!recordGatewayDecision)throw Error('gateway_recovery_decision_not_saved');
    await recordGatewayDecision('preview_review',{operation_id:reviewOperation,action:'retry_charged',
     reason:`preview_review_${kind}_retry`,next_operation_id:retryOperation});
   }
   stage.signal.throwIfAborted();
   reviewRetry={prior_operation_id:reviewOperation,retry_operation_id:retryOperation,reason:`preview_review_${kind}`};
   mediaRetry=kind==='upstream_media_missing';
   checked=await checkReceipt(await request(retryOperation,`preview-review-${suffix}-retry`));
  }
 }
 const trace=reviewRetry?{schema_retry:reviewRetry}:{};
 if(checked.unavailable)return {artifact:{receipt:checked.unavailable,revision:editor.revision,...trace},
  pause:unavailablePreviewReceiptReason(checked.unavailable)};
 const {result,gate}=checked;
 // A retry without video cannot justify either acceptance or an edit.
 if(mediaRetry&&!hasPreviewVideoTokens(result)){
  return {artifact:{receipt:result,revision:editor.revision,...trace},pause:'preview_review_evidence_unverified'};
 }
 if(!gate?.can_use_as_pass){
  const artifact={receipt:result,revision:editor.revision,...trace};
  const reason=previewReviewRepairBlock(result)??sharedPreviewReviewPause(task,result);
  if(reason==='preview_shared_ending_requires_local_repair'&&!retry){
   const scope=await localSharedEndingRepair(task,doc,result);
   if(scope)return {artifact:{...artifact,final_feedback:scope},repair:'edit'};
  }
  return reason||retry?{artifact,pause:reason??'preview_retry_content_review_required'}:{artifact,repair:'edit'};
 }
 return {artifact:{receipt:result,...trace,preview:src,deliverables,requirementsDigest:digestValue(policy?.brief.doneCriteria??[]),...(criteria?{visualCriteriaDigest:criteria.digest}:{}),executionReport:task.completed.edit?.artifact.executionReport??null,language_review:'final_operator_required',complete_film_accepted:false}};
}

export async function prepareProductionEditParameters(
 task:ProductionTask,editor:StageEditor,doc:ProjectDoc,reflow:boolean,
){
 const readiness=await productionBlueprintReadiness(doc,task.input.voice);
 if(!readiness.ready)throw new Error(`production_edit_not_ready:${readiness.code}`);
 const fixed=reflow?{updates:[]}:frozenParameterEdits(doc);
 const feedback=task.repairContext?.activeRepair?.final_feedback;
 if(feedback?.kind==='execution')fixed.updates=(fixed.updates as Array<Record<string,unknown>>).filter(e=>feedback.item_ids?.includes(String(e.itemId)));
 if((fixed.updates as unknown[]).length){const applied=await editor.execute('edit_item',fixed,'frozen-native-parameters') as Record<string,unknown>;if(applied.error)throw new Error(`frozen_native_parameters_conflict:${applied.error}`);}
}

type EditStagePublication=
 |{kind:'publish';doc:ProjectDoc;artifact:Record<string,unknown>}
 |{kind:'repair';result:StageResult};

export async function prepareProductionEditPublication({
 task,editor,stage,next,beforeExecution,analysisRevision,runId,directorPlan,policy,styleTeaching,
}:{
 task:ProductionTask;
 editor:StageEditor;
 stage:StageContext;
 next:ProjectDoc;
 beforeExecution:ProjectDoc;
 analysisRevision:number;
 runId:string|undefined;
 directorPlan?:DirectorPlan;
 policy:HandoffPolicy|null;
 styleTeaching:()=>boolean;
}):Promise<EditStagePublication>{
 const normalized=migrateProjectDoc(next);if(!normalized)throw Error('Invalid saved project');next=normalized;
 const presentation=task.input.panelDelivery?productionTeachingPresentation(next,{apply:styleTeaching()}):{doc:next,units:[]};
 if(presentation.doc!==next){next=presentation.doc;editor.context.commands.applyDoc(next);}
 if(task.input.panelDelivery)assertProductionCanvas(next);
 const sharedEnd=assertSharedProduction(task,next);
 let executionReport:Awaited<ReturnType<typeof productionExecutionReport>>;
 try{executionReport=await productionExecutionReport(beforeExecution,next,task.input.voice,sharedEnd);}catch(error){
  const diagnostic=executionMappingDiagnostic(error);
  if(!diagnostic)throw error;
  return {kind:'repair',result:{artifact:{revision:editor.revision,runId,execution_validation_error:diagnostic,
   instruction:'上轮草稿未发布。先读现存工程，再针对实际摆放校验指出的差异完成本轮。保留已审计划、稿件或音频。整张已审片尾卡须原样完整显示，按实际组合帧自查。宿主验证并保存后才导出。'},repair:'edit'}};
 }
 assertLocalFeedbackPreservation(beforeExecution,next,task.repairContext?.activeRepair?.final_feedback);
 const editArtifact={revision:revisionOf(next),analysisRevision,...(runId?{runId}:{hostAssembled:true}),
  blueprintReadiness:await productionBlueprintReadiness(next,task.input.voice),executionReport,semantic_quality:'not_certified_by_structure',
  ...(directorPlan?{directorPlan,directorPlanSummary:directorPlan.summary}:{}),
  ...(presentation.units.length?{teachingPresentation:presentation.units}:{})};
 await stage.checkpointEditPublication?.({baseRevision:editor.revision,repairEpoch:task.repairs,feedbackUsed:task.feedbackUsed,
  outputDigest:feedbackProjectDigest(next),requirementsDigest:digestValue(policy?.brief.doneCriteria??[]),artifact:editArtifact});
 return {kind:'publish',doc:next,artifact:editArtifact};
}

export async function checkProductionOutputApproval({
 task,doc,revision,policy,criteria,openingComparison,strictEditorial,teachingBriefDigest,
}:{
 task:ProductionTask;
 doc:ProjectDoc;
 revision:string;
 policy:HandoffPolicy|null;
 criteria:ReturnType<typeof boundVisualCriteria>;
 openingComparison:Parameters<typeof checkCopyProduction>[3];
 strictEditorial:boolean;
 teachingBriefDigest?:string;
}):Promise<StageResult|undefined>{
 assertSharedProduction(task,doc);
 if(openingComparison||strictEditorial||teachingBriefDigest){
  const gate=await checkCopyProduction(doc,'clipmentor',undefined,openingComparison,strictEditorial,teachingBriefDigest);
  if(gate.code==='copy_teaching_brief_review_stale')return {artifact:{revision,review_contract_recheck:true,reason:gate.code},repair:'copy_review'};
  if(!gate.allowed)throw Error('handoff_opening_comparison_review_missing_or_stale');
 }
 if(policy&&task.input.humanBlueprintReview&&task.completed.copy_review?.artifact.requirementsDigest!==digestValue(policy.brief.doneCriteria))
  throw Error('handoff_original_requirements_review_missing_or_stale');
 if(criteria){
  const packet=await copyTeachingPacketFromDoc(doc);
  assertVisualCriteriaPlan(criteria,packet.delivery_sections,packet.units.map(u=>u.unit_id),doc.activeTimelineId);
  if(!visualCriteriaPlanApproved(criteria,doc.clipMentorAnalysis!.production_copy_review))
   throw Error('handoff_visual_criteria_review_missing_or_stale');
 }
}
