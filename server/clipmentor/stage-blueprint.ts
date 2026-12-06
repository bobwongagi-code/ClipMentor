import {revisionOf} from '../../src/agent/external-edit-session';
import {migrateProjectDoc} from '../../src/persist/projectStore';
import {assertEditorLocks} from './production-editor-groups';
import type {BlueprintRepairPublication,ProductionTask,StageResult,StageContext} from './production-types';
import type {ProjectDoc} from '../../src/editor/types';
import {boundVisualCriteria,assertVisualCriteriaPlan,visualCriteriaPlanReceiptMatches} from './visual-done-criteria';
import {
 panelBlueprintRequirementsDigest,pendingBlueprintRepairPublication,productionOpeningComparison,productionReviewRequirements,
} from './production-task';
import {createProductionPreparation,productionBoardPhaseIssues,prepareProductionBlueprint,productionBlueprintReadiness} from './production-readiness';
import {blueprintFindings,pictureRepairFindings} from './production-decisions';
import {deliverySectionsFromDoc,openingPerformanceHeadlines} from '../../src/clipmentor/delivery-bindings';
import {confirmedOpeningResultsMatch,deliveryPictureBindings} from '../../src/clipmentor/delivery-sections';
import {frozenTeachingTopics} from './production-source-policy';
import {requiresTeachingLine,usesCreatorRubric} from './production-generation';
import {creatorOpeningMetricsValid,creatorNarrationRelationships,creatorBlueprintFacts,creatorRegressionGaps,creatorRubricFindings} from './production-creator-quality';
import {digestValue} from '../agent-runs/store-values';
import {planReviewBoards,requiredReviewViewIssues} from './blueprint-review-board';
import {currentCreatorDocument} from './creator-storyboard-document';
import {panelDeliveryIssues,panelPartnerCardIssue,partnerStoryboardRequired} from './production-panel-delivery';
import {pendingTeachingLine} from '../../src/clipmentor/teaching-line-binding';
import type {openHeadlessEditor} from './headless-editor';
import {assertTeachingRepairScope,assertTeachingRepairProgress,restoreBlueprintRepair,type TeachingRepairScope} from './production-teaching-repair-scope';
import {priorAuthorCheckForOpeningAdjustment} from './production-continuation';
import {usesProductionAuthorCheck,checkProductionAuthorBlueprint,blockingAuthorBlueprintChecks} from './production-author-self-check';
import {creatorStoryboard} from './creator-storyboard';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {checkCopyProduction} from '../../src/clipmentor/production-gate';
import {confirmedCopyReviewScopeConflict,currentReviewRepair,needsVisualReviewCompletion} from './execution-view';
import {productionBlueprintDifferences} from './production-blueprint-opinions';
import {openingComparisonCriterion} from '../../shared/clipmentor-handoff';

/** Check delivery and picture input together before self-check or copy production review. */
export async function prepareProductionCopyReview(
 task:ProductionTask,doc:ProjectDoc,revision:string,criteria:ReturnType<typeof boundVisualCriteria>,
 openingComparison:ReturnType<typeof productionOpeningComparison>,signal:AbortSignal,
):Promise<{prepared:Awaited<ReturnType<typeof createProductionPreparation>>;
 requiredGallery?:{decisionId:string;unitIds:string[]}}|(StageResult&({repair:'blueprint'}|{pause:string}))>{
 const issues:ReturnType<typeof blueprintFindings>=task.input.panelDelivery?productionBoardPhaseIssues(doc):[];
 const add=(code:string,id='delivery',targets?:string[])=>issues.push({code,id,...(targets?.length?{targets}:{})});
 let prepared:Awaited<ReturnType<typeof createProductionPreparation>>|undefined;
 let requiredGallery:{decisionId:string;unitIds:string[]}|undefined;
 try{prepared=await createProductionPreparation(doc);}
 catch(error){
  if(!task.input.humanBlueprintReview||!(error instanceof Error))throw error;
  const findings=blueprintFindings(error.message);
  if(!findings.length||pictureRepairFindings(error.message).length!==findings.length)throw error;
  issues.push(...findings);
 }
 const sections=()=>{
  if(prepared)return prepared.rawPacket.delivery_sections;
  try{return deliverySectionsFromDoc(doc);}
  catch(error){
   if(!(error instanceof Error)||!/^delivery_[a-z_]+(?::|$)/.test(error.message))throw error;
   add('delivery_sections_invalid');
   return null;
  }
 };
 const delivery=sections();
 if(task.input.panelDelivery&&(prepared?prepared.rawPacket.units.some(unit=>unit.source_context?.scope!=='frozen_task_scope')
  :doc.clipMentorAnalysis?.source_breakdown?.review_scope?.kind!=='full_source'))
  add('source_review_scope_missing','analysis');
 if(delivery!==null){
  const openings=delivery?.filter(section=>section.kind==='performance_opening')??[];
  if(openingComparison&&openings.length!==1)add('opening_comparison_section_missing_or_duplicate');
  if(openingComparison?.results&&openings.length===1){
   if(!confirmedOpeningResultsMatch(openings[0],openingComparison.results))add('opening_results_missing_or_changed');
   if(task.input.panelDelivery?.blueprintQuality==='v1'){
    const layout=openings[0].picture.layout;
    const expected=openingPerformanceHeadlines(openingComparison.results);
    if(layout?.kind!=='original_underlay'||!layout.show_sales
     ||layout.headline.length!==expected.length||layout.headline.some((line,index)=>line.trim()!==expected[index]))
     add('opening_performance_card_requires_three_readable_metrics','delivery',expected);
   }
  }
  const topics=task.input.panelDelivery?.blueprintQuality==='v1'?frozenTeachingTopics(doc,task):undefined;
  if(requiresTeachingLine(task.input)){
   if(!creatorOpeningMetricsValid(openingComparison?.results))add('creator_opening_metrics_unconfirmed');
   const reference=task.input.panelDelivery?.creatorReference;
   if(reference&&reference.originalSha256!==doc.clipMentorAnalysis?.source.sourceContentHash)
    throw Error('creator_confirmed_reference_source_changed');
   const relationships=creatorNarrationRelationships(topics&&'guidance' in topics?topics.guidance:undefined);
   const facts=creatorBlueprintFacts(doc);
   const copyFormAdvisory=task.input.blueprintGeneration?.visualReview==='candidate-frames-v1';
   for(const gap of creatorRegressionGaps(facts,reference,relationships,copyFormAdvisory))add(gap.code,gap.id);
   if(usesCreatorRubric(task.input)){
    for(const gap of creatorRubricFindings(doc,facts,copyFormAdvisory))add(gap.code,gap.id,gap.targets);
   }
  }
  if(prepared&&topics&&'reviewViews' in topics&&topics.reviewViews?.length){
   try{
    const input={value:doc,sha256:digestValue(doc),hashMode:'project' as const,assertUnchanged:async()=>{},
     embedded:true,qualityRules:'v1' as const};
    const {plans}=planReviewBoards(input);
    const gallery=requiredReviewViewIssues(plans,topics.reviewViews);
    if(gallery.missing.length)add('picture_plan_required_demonstration_views_missing','teaching',gallery.missing);
    if(topics.reviewViewsDecisionId)requiredGallery={decisionId:topics.reviewViewsDecisionId,unitIds:gallery.unitIds};
   }catch(error){
    if(!(error instanceof Error)||!error.message.startsWith('INPUT: '))throw error;
    add('picture_plan_required_demonstration_board_unavailable','teaching',[error.message.slice(7)]);
   }
  }
  try{
   const units=prepared?.rawPacket.units??doc.clipMentorAnalysis?.source_breakdown?.units??[];
   assertVisualCriteriaPlan(criteria,delivery,units.map(unit=>unit.unit_id),doc.activeTimelineId);
  }catch(error){
   if(!(error instanceof Error))throw error;
   const [code,...targets]=error.message.split(':');
   add(code,'delivery',targets);
  }
  if(task.input.panelDelivery){
   const content=await currentCreatorDocument(doc);
   const deliveryIssues=panelDeliveryIssues(doc,{...task.input.panelDelivery,bookends:'layered-v1'},content);
   deliveryIssues.forEach(code=>add(code));
   if(!deliveryIssues.length){
    const partnerIssue=await panelPartnerCardIssue(doc,task.input.panelDelivery,content,undefined,signal);
    if(partnerIssue==='existing_partner_composition_verifier_unavailable')throw Error(partnerIssue);
    if(partnerIssue)add(partnerIssue);
   }
  }
 }
 if(issues.length){
  const unique=[...new Map(issues.map(issue=>[digestValue(issue),issue])).values()];
  const artifact={revision,blueprint_structure_issue:`blueprint_stage_incomplete:${JSON.stringify(unique)}`};
  // A saved manuscript needing only a line choice does not consume a content rewrite.
  const choices=unique.flatMap(issue=>{
   if(issue.code!=='creator_conclusion_missing'&&issue.code!=='creator_narration_relationship_missing')return [];
   const pending=pendingTeachingLine(doc,issue.id);
   if(!pending)return [];
   if(issue.code==='creator_narration_relationship_missing'){
    const units=doc.clipMentorAnalysis!.source_breakdown!.units;
    const decision=units.find(unit=>unit.unit_id===issue.id)?.teaching_selection?.creator_quality?.confirmed_decision_id;
    if(!decision||units.filter(unit=>unit.teaching_selection?.creator_quality?.confirmed_decision_id===decision).length!==1)return [];
   }
   return [{unit:issue.id,lines:pending.options.map(({number,narration})=>({number,narration}))}];
  });
  if(choices.length===unique.length)return {artifact:{...artifact,teaching_line_choices:choices},
   pause:'现行口播已保存，待补选承载各组教学决定的口播行。'};
  return {artifact,repair:'blueprint'};
 }
 if(!prepared)throw Error('blueprint_execution_plan_missing');
 return {prepared,requiredGallery};
}

export async function runProductionCopyReview({
 task,stage,editor,doc,policy,criteria,prepared,teachingBriefDigest,baselinePolicyDigest,confirmedSelection,approvedDraft,
 teachingDigest,pictureReviewPending,panelScope,panelDraft,strictEditorial,executeWithRecovery,operation,reviewScope,
}:{
 task:ProductionTask;
 stage:StageContext;
 editor:Awaited<ReturnType<typeof openHeadlessEditor>>;
 doc:ProjectDoc;
 policy:Awaited<ReturnType<typeof productionReviewRequirements>>;
 criteria:ReturnType<typeof boundVisualCriteria>;
 prepared:Awaited<ReturnType<typeof createProductionPreparation>>;
 teachingBriefDigest:string|undefined;
 baselinePolicyDigest:string;
 confirmedSelection:boolean;
 approvedDraft?:ProjectDoc;
 teachingDigest:string|undefined;
 pictureReviewPending:string[]|undefined;
 panelScope:ProductionTask['input']['panelDelivery'];
 panelDraft:boolean;
 strictEditorial:boolean;
 executeWithRecovery:(name:string,args:Record<string,unknown>,id:string)=>Promise<unknown>;
 operation:(scope:string)=>string;
 reviewScope?:TeachingRepairScope;
}):Promise<StageResult>{
 const a=doc.clipMentorAnalysis!;
 const authorCriteria=productionAuthorCriteria(task,policy,doc),authorCriteriaDigest=digestValue(authorCriteria);
 const repairRequirements=()=>({artifact:{revision:editor.revision,review_contract_recheck:true,reason:'review_requirements_changed'},repair:'copy_review' as const});
 const digest=prepared.reviewed.subject.digest;
 const priorAuthorCheck=task.input.humanBlueprintReview&&!panelDraft
  ?await priorAuthorCheckForOpeningAdjustment(task,doc,prepared.rawPacket,teachingBriefDigest):undefined;
 if(usesProductionAuthorCheck(task,panelDraft)&&!priorAuthorCheck){
  const pictures=panelScope&&!(panelDraft&&strictEditorial)?deliveryPictureBindings(doc,prepared.rawPacket.delivery_sections):undefined;
  const hostDeliveryEvidence:Record<string,unknown>|undefined=pictures?{
   pictureBindings:pictures,
   referenceText:pictures.flatMap(binding=>{
    if(binding.status!=='ready'||!('roles' in binding)||!binding.roles)return [];
    return Object.entries(binding.roles).map(([role,{source_rect:r}])=>
     `${binding.section_id} ${role} 原图实际裁切 ${r.x}, ${r.y}, ${r.width} × ${r.height} 像素`);
   }),
  }:undefined;
  if(hostDeliveryEvidence&&partnerStoryboardRequired(panelScope)){
   const pdf=await creatorStoryboard(doc,stage.signal);
   hostDeliveryEvidence.storyboardAttachment={mediaType:'application/pdf',pages:pdf.pages,
    inputDigest:pdf.inputDigest,status:'complete_pdf_bytes_verified_for_this_source',
    note:'交付布局的 attachment 素材字段标识绑定的原片 Storyboard。独立 PDF 已由宿主读取，成片确认时经随片附件入口交付。'};
  }
  const check=await checkProductionAuthorBlueprint(task,stage,doc,prepared,await editor.loadSkill('clipmentor','references/blueprint-self-check.md'),authorCriteria,hostDeliveryEvidence,panelDraft,reviewScope?.reviewUnits);
  if(check.digest!==digest)throw new Error('blueprint_author_self_check_stale');
  const issues=blockingAuthorBlueprintChecks(check.checks,panelDraft,strictEditorial);
  if(issues.length)return {artifact:{revision:editor.revision,blueprint_digest:digest,
   author_self_check_source_digest:check.sourceDigest,author_self_check:issues},repair:'blueprint'};
  if(panelDraft){
   const currentPolicy=await productionReviewRequirements(task.projectId);
   if(panelBlueprintRequirementsDigest(currentPolicy)!==baselinePolicyDigest)return repairRequirements();
   const current=await loadOfflineStoredProject(task.projectId);
   if(current?.revision!==editor.revision)throw Error('blueprint_author_self_check_stale');
   return {artifact:{revision:editor.revision,blueprint_digest:digest,
    authorSelfCheck:'passed',
    author_self_check:check.checks,
    ...(check.referenceIssues?.length?{authorSelfCheckReferenceIssues:check.referenceIssues}:{}),
    teaching_baseline_digest:teachingDigest,
    ...(pictureReviewPending?.length?{blueprint_picture_review_pending:pictureReviewPending}:{}),
    author_self_check_source_digest:check.sourceDigest,requirementsDigest:panelBlueprintRequirementsDigest(currentPolicy),
    ...(task.input.doneCriteria?.length?{sourceCriteriaDigest:digestValue(task.input.doneCriteria)}:{})},awaitBlueprintFeedback:true};
  }
 }
 const submitPolicy=await productionReviewRequirements(task.projectId);
 if(panelBlueprintRequirementsDigest(submitPolicy)!==baselinePolicyDigest
  ||digestValue(productionAuthorCriteria(task,submitPolicy,editor.getDoc()))!==authorCriteriaDigest)return repairRequirements();
 if((stage.remaining?.('review')??1)<=0&&!stage.hasEffect?.('review',operation('independent-review')))
  throw new Error('review budget exhausted');
 const result=await (task.input.budget.routine?executeWithRecovery:editor.execute)('request_clipmentor_copy_review',{operationId:operation('independent-review'),maxRequests:1,expectedRevision:a.revision},'copy-review') as Record<string,unknown>;
 if(result.error){
  const diagnostic=result.diagnostic as {code?:string;requestsAttempted?:number}|undefined;
  if(diagnostic?.code==='opening_comparison_section_missing'&&diagnostic.requestsAttempted===0)
   return {artifact:{revision:editor.revision,blueprint_structure_issue:'blueprint_stage_incomplete:[{"code":"opening_comparison_section_missing_or_duplicate","id":"delivery"}]'},repair:'blueprint'};
  if(diagnostic?.code==='review_requirements_changed')
   return {artifact:{revision:editor.revision,receipt:result,review_contract_recheck:true},repair:'copy_review'};
  if(task.input.budget.routine&&(stage.remaining?.('review')??0)<=0
   &&diagnostic?.requestsAttempted===1)throw new Error('review budget exhausted');
  throw new Error(String(result.error));
 }
 if(criteria&&!visualCriteriaPlanReceiptMatches(criteria,editor.getDoc().clipMentorAnalysis?.production_copy_review))
  throw Error('handoff_visual_criteria_review_missing_or_stale');
 const currentPolicy=await productionReviewRequirements(task.projectId);
 if(panelBlueprintRequirementsDigest(currentPolicy)!==baselinePolicyDigest
  ||digestValue(productionAuthorCriteria(task,currentPolicy,editor.getDoc()))!==authorCriteriaDigest)return repairRequirements();
 const gate=await checkCopyProduction(editor.getDoc(),'clipmentor',undefined,productionOpeningComparison(task,currentPolicy,editor.getDoc()),strictEditorial,teachingBriefDigest);
 if(confirmedSelection&&confirmedCopyReviewScopeConflict(editor.getDoc(),prepared.rawPacket))
  throw Error('copy_review_confirmed_selection_conflict');
 if(!gate.allowed){
  if(gate.code==='copy_teaching_brief_review_stale')return repairRequirements();
  if('delivery_issues' in gate&&gate.delivery_issues?.some(issue=>['opening_comparison_review_missing_or_stale','ending_picture_review_missing_or_stale'].includes(issue)))
   return {artifact:{revision:editor.revision,receipt:result,review_contract_recheck:true},repair:'copy_review'};
  const repair=await currentReviewRepair(editor.getDoc());
  if(confirmedSelection&&repair.status==='bound'&&repair.units.some(unit=>unit.group_validation?.layer==='L1'
   &&'issues' in unit.group_validation&&unit.group_validation.issues?.some(issue=>issue.endsWith(':l1_evidence_does_not_match_group'))))
   throw Error('confirmed_copy_review_reference_binding_invalid');

  if(task.input.humanBlueprintReview&&(repair.status!=='bound'||
   !/^copy_(?:(?:group|teaching|narration|delivery)_)?review_not_passed$/.test(gate.code))){
   throw new Error(`独立审核门禁无法推进：${gate.code}`);
  }
  if(task.input.budget.routine&&needsVisualReviewCompletion(repair))
   return {artifact:{receipt:result,revision:editor.revision,blueprint_digest:digest,repair,review_contract_recheck:true},repair:'copy_review'};
  if(priorAuthorCheck)throw Error('opening_picture_adjustment_review_not_passed:'+gate.code);
  return {artifact:{receipt:result,revision:editor.revision,blueprint_digest:digest,repair},repair:'blueprint'};
 }
 const productionDifferences=approvedDraft?productionBlueprintDifferences(approvedDraft,editor.getDoc()):undefined;
 return {artifact:{revision:editor.revision,gate,receipt:result,blueprint_digest:digest,requirementsDigest:digestValue(policy?.brief.doneCriteria??[]),...(task.input.humanBlueprintReview?{authorSelfCheck:'passed'}:{}),
  ...(priorAuthorCheck?{priorAuthorCheck}:{}),
  ...(productionDifferences?{productionDifferences}:{}),
  ...(task.input.panelDelivery?{panelDeliveryVerified:true}:{})}};
}

/** Only a host's located native-mapping failure is an execution repair. Review,
 * protected-media and general tool failures cannot be recast as permission. */

/** The actual model message is generated from the saved plan, never from a path-only handoff. */
export function productionAuthorCriteria(task:ProductionTask,policy:Awaited<ReturnType<typeof productionReviewRequirements>>,doc:ProjectDoc){
 const criteria=policy?.brief.doneCriteria??[];
 const opening=productionOpeningComparison(task,policy,doc);
 const registered=openingComparisonCriterion(criteria);
 return opening&&opening!==registered?[...criteria.filter(entry=>entry!==registered),opening]:criteria;
}

export function createBlueprintPublication({
 task,stage,editor,restructure,getScope,
}:{
 task:ProductionTask;
 stage:StageContext;
 editor:Awaited<ReturnType<typeof openHeadlessEditor>>;
 restructure:boolean;
 getScope:()=>TeachingRepairScope|undefined;
}){
 const commit=async(publication:BlueprintRepairPublication)=>{
  const scope=getScope();
  const requirements=panelBlueprintRequirementsDigest(await productionReviewRequirements(task.projectId));
  const next=restoreBlueprintRepair(task,publication,editor.getDoc(),editor.revision,requirements);
  if(!scope||!next)throw Error('production_blueprint_repair_publication_unconfirmed');
  assertTeachingRepairScope(scope,next,true);
  assertEditorLocks(next,task);
  await stage.assertCurrent?.();
  if(editor.revision!==publication.revision){
   editor.context.commands.applyDoc(next);
   await editor.commit();
  }
  const saved=await loadOfflineStoredProject(task.projectId);
  if(saved?.revision!==publication.revision||digestValue(saved.doc)!==publication.outputDigest)
   throw Error('production_saved_readback_mismatch');
  return {artifact:publication.artifact};
 };
 const checkpoint=async(doc:ProjectDoc,artifact:Record<string,unknown>,deferIncomplete=false)=>{
  const repairScope=getScope();
  if(!stage.checkpointBlueprintRepair||!repairScope||!restructure)throw Error('production_blueprint_repair_checkpoint_unavailable');
  const next=migrateProjectDoc(doc);
  if(!next?.clipMentorAnalysis)throw Error('Invalid saved project');
  assertTeachingRepairScope(repairScope,next,true);
  const main=artifact.teaching_main_point as {pointId?:string;operationId?:string}|undefined;
  if(!main?.pointId||!main.operationId)throw Error('production_blueprint_repair_main_unbound');
  try{
   assertTeachingRepairProgress(repairScope,next,'copy_review',main.pointId);
   await prepareProductionBlueprint(next);
   if(repairScope.blueprintFollowup){
    const policy=await productionReviewRequirements(task.projectId);
    const check=await prepareProductionCopyReview(task,next,revisionOf(next),boundVisualCriteria(policy),
     productionOpeningComparison(task,policy,next),stage.signal);
    if(!('prepared' in check)){
     const required=blueprintFindings(task.repairContext?.diagnostics?.blueprint_structure_issue);
     const remaining=blueprintFindings(check.artifact.blueprint_structure_issue)
      .filter(issue=>required.some(original=>original.id===issue.id&&original.code===issue.code));
     if(remaining.length)throw Error('blueprint_stage_incomplete:'+JSON.stringify(remaining));
    }
   }
  }catch(error){
   if(deferIncomplete&&error instanceof Error&&/^(?:teaching_final_narration_repair_no_progress:|blueprint_stage_incomplete:|Invalid teaching review packet)/u.test(error.message))
    return;
   throw error;
  }
  const base=await loadOfflineStoredProject(task.projectId);
  if(base?.revision!==editor.revision||digestValue({...base.doc,clipMentorAnalysis:next.clipMentorAnalysis})!==digestValue(next))
   throw Error('production_blueprint_repair_changed_frozen_project');
  const revision=revisionOf(next);
  const scopeDigest=digestValue(repairScope),outputDigest=digestValue(next);
  const pending=pendingBlueprintRepairPublication(task);
  if(pending?.scopeDigest===scopeDigest&&pending.outputDigest===outputDigest)return pending;
  const publication={baseRevision:editor.revision,revision,repairEpoch:task.repairs,scopeDigest,
   outputDigest,analysis:next.clipMentorAnalysis,artifact:{...artifact,revision,
    analysisRevision:next.clipMentorAnalysis.revision,blueprintReadiness:await productionBlueprintReadiness(next,task.input.voice),
    semantic_quality:'not_certified_by_structure'}};
  await stage.checkpointBlueprintRepair(publication,repairScope);
  return publication;
 };
 const publish=async(doc:ProjectDoc,artifact:Record<string,unknown>)=>{
  const publication=await checkpoint(doc,artifact);
  if(!publication)throw Error('production_blueprint_repair_checkpoint_unavailable');
  return commit(publication);
 };
 return {commit,checkpoint,publish};
}
