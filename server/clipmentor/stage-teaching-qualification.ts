import {loadOfflineProjectVersion} from '../external-agent/offline-project-store';
import {digestValue} from '../agent-runs/store-values';
import type {ProjectDoc} from '../../src/editor/types';
import type {HandoffPolicy} from '../../shared/clipmentor-handoff';
import {primarySpokenPoints,spokenRegistrationGaps} from '../../src/clipmentor/teaching-selection';
import {copyPreparationReady,checkSourceBreakdown} from '../../src/clipmentor/source-breakdown';
import {teachingSourceEvidence} from '../../src/clipmentor/teaching-source-evidence';
import {blueprintSourceSample,blueprintReviewPictures,BlueprintReviewSourceError} from './blueprint-review-board';
import {blueprintFindingKeys,blueprintFindings} from './production-decisions';
import {creatorWorksheetGaps} from './production-creator-quality';
import {usesCreatorRubric} from './production-generation';
import {usesFirstCopyAuthor,usesListenerBrief} from './production-stage-policy';
import type {BlueprintOpinionRecord} from './production-blueprint-opinions';
import type {openHeadlessEditor} from './headless-editor';
import type {createProductionGatewayEffects} from './production-gateway-effects';
import type {productionOpeningComparison} from './production-opening-policy';
import type {boundVisualCriteria} from './visual-done-criteria';
import {panelBlueprintRequirementsDigest,productionReviewRequirements} from './production-review-requirements';
import type {FrozenTeachingBrief,ProductionTask,StageContext,StageResult} from './production-types';
import {
 assertTeachingRepairProgress,copyTeachingRepairScope,selectionTeachingRepairScope,teachingSelectionReviewScope,
 unlocatedTeachingRepair,writableTeachingUnits,type TeachingRepairScope,
} from './production-teaching-repair-scope';
import {approvedTeachingSelection,blueprintTeachingSelection,checkTeachingBaseline} from './production-teaching-baseline';
import {creatorPictureReview,type BaselineReview} from './teaching-baseline-validator';
import {unchangedRejectedTeaching,unchangedWholeFilmTeaching,type TeachingRebuild} from './teaching-baseline-rebuild';
import {interruptedClosingPlanUnit,teachingPointGaps,writingSelectionDigest,type BaselineSource} from './teaching-baseline-source';
import {creatorQualityRepair,scopedBlueprintFollowup,teachingReviewRouting} from './teaching-review-router';
import {creatorConfirmedDecisions} from './stage-author-brief';
import {prepareProductionCopyReview,runProductionCopyReview} from './stage-blueprint';

type Qualification = {
 task: ProductionTask;
 stage: StageContext;
 editor: Awaited<ReturnType<typeof openHeadlessEditor>>;
 doc: ProjectDoc;
 policy: HandoffPolicy | null;
 criteria: ReturnType<typeof boundVisualCriteria>;
 openingComparison: ReturnType<typeof productionOpeningComparison>;
 panelDraft: boolean;
 strictEditorial: boolean;
 approvedDraft?: ProjectDoc;
 phaseOwnedRevisits: boolean;
 rebuild?: TeachingRebuild;
 repairScope?: TeachingRepairScope;
 restructure: boolean;
 opinions?: BlueprintOpinionRecord;
 analyzedAgain: boolean;
 baselineSource: (doc:ProjectDoc,reviewTask?:ProductionTask)=>BaselineSource;
 baselinePolicyDigest: string;
 teachingBrief?: FrozenTeachingBrief;
 teachingBriefDigest?: string;
 gateway: ReturnType<typeof createProductionGatewayEffects>;
};

const finish=(result:StageResult)=>({kind:'finished' as const,result});

export async function runTeachingQualification({
 task,stage,editor,doc,policy,criteria,openingComparison,panelDraft,strictEditorial,approvedDraft,phaseOwnedRevisits,
 rebuild,repairScope,restructure,opinions,analyzedAgain,baselineSource,baselinePolicyDigest,teachingBrief,teachingBriefDigest,
 gateway:{executeWithRecovery,operation},
}:Qualification){
 const a=doc.clipMentorAnalysis!;
 const panelScope=task.input.panelDelivery;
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
 let draftQualification:{pointId:string|undefined;operationId:string}|undefined;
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
   if(gaps.length)return finish(repairGaps(gaps));
  }
  if(!copyPreparationReady(doc)||a.source_breakdown?.review_scope?.kind!=='full_source')
   return finish(repairBaseline('原片教学基线的范围、重点或来源引用不完整。'));
  if(task.stage==='copy_review'){
   const invalidReplay=checkSourceBreakdown(doc).issues.filter(issue=>issue.code==='picture_plan_replay_outside_evidence'
    ||issue.code==='copy_picture_outside_explanation'||phaseOwnedRevisits&&issue.code.startsWith('picture_plan_'));
   if(invalidReplay.length)return finish(copyStructureReturn({artifact:{revision:editor.revision,
    blueprint_structure_issue:`blueprint_stage_incomplete:${JSON.stringify(invalidReplay)}`},repair:'blueprint'}));
  }
  if(creatorDecisions){
   const gaps=creatorWorksheetGaps(doc,creatorDecisions,new Set(teachingSourceEvidence(a).map(item=>item.id)),usesCreatorRubric(task.input));
   if(gaps.length)return finish(creatorQualityRepair(task,doc,editor.revision,'worksheet','analysis',gaps.map(key=>({key,reason:'补齐当前组的达人问卷或本片证据'}))));
  }
  const source=baselineSource(doc);
  const pointGaps=teachingPointGaps(source,doc);
  if(pointGaps.length)return finish(repairGaps(pointGaps));
  const interrupted=task.stage==='copy_review'?interruptedClosingPlanUnit(doc,source):undefined;
  if(interrupted)return finish(copyStructureReturn({artifact:{revision:editor.revision,blueprint_structure_issue:`blueprint_stage_incomplete:${JSON.stringify([{
   code:'picture_plan_closing_playback_interrupted',id:interrupted}])}`},repair:'blueprint'}));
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
    if(copyInput.pause)return finish(copyInput);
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
      return finish(copyStructureReturn({...result,artifact:{...copyInput.artifact,...result.artifact}}));
     }
    }
    return finish(copyStructureReturn(copyInput));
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
   return finish({...result,artifact:{...result.artifact,creator_receipt_retry:{effect,revision:editor.revision,epoch:task.repairs}}});
  }
  if(panelBlueprintRequirementsDigest(await productionReviewRequirements(task.projectId))!==baselinePolicyDigest)
   return finish({artifact:{revision:editor.revision,review_contract_recheck:true,reason:'review_requirements_changed'},repair:task.stage as 'blueprint'|'copy_review'});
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
   rebuild,reviewScope,repairScope,restructure,opinions,reselecting:analyzedAgain,requiredGallery:copyInput&&'prepared' in copyInput?copyInput.requiredGallery:undefined,
   priorNarration,sameNarrationScope,narrationRepairArtifact,selectionScope,copyStructureReturn});
  switch(route.kind){
   case 'pause':case 'repair_selection':case 'repair_copy':case 'review_dependencies':case 'replan_group':case 'arbitrate_main':
    return finish(route.result);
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
   draftQualification={pointId:checked.review.whole_film?.main_point_id??undefined,operationId:checked.operationId};
  }

 }
 if(task.stage==='copy_review'){
  // Keep the editor lease through review and receipt publication.
  copyInput??=await prepareProductionCopyReview(task,doc,editor.revision,criteria,openingComparison,stage.signal);
  if(!('prepared' in copyInput))return finish(copyStructureReturn(copyInput));
  const {prepared}=copyInput;
  return {kind:'copy_review' as const,repairScope,async run(){
   const result=await runProductionCopyReview({task,stage,editor,doc,policy,criteria,prepared,teachingBriefDigest,
    baselinePolicyDigest,confirmedSelection:!!teachingBrief?.confirmedGroups,approvedDraft,
    teachingDigest,pictureReviewPending,panelScope,panelDraft,strictEditorial,executeWithRecovery,operation,reviewScope:copyReviewScope});
   if(alternativeMainPoint)result.artifact.alternative_main_point=alternativeMainPoint;
   if(approvedClaims && !result.repair && !result.pause)result.artifact.approved_claims=approvedClaims;
   return copyStructureReturn(result);
  }};
 }
 return {kind:'continue' as const,repairScope,creatorDecisions,teachingDigest,teachingDefinition,draftQualification};
}
