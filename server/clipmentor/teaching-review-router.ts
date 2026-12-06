import {wholeFilmIssue,confirmedTeachingIssue,locatedBalanceFinding,waitingOnTeachingPicture} from './teaching-baseline-validator';
import {teachingRebuild,staleRebuiltTeaching,type TeachingRebuild} from './teaching-baseline-rebuild';
import type {checkTeachingBaseline,approvedTeachingSelection} from './production-teaching-baseline';
import type {teachingBaselineSource} from './teaching-baseline-source';
import type {BaselineReview,creatorPictureReview} from './teaching-baseline-validator';
import {reviewMessages} from '../../shared/clipmentor-review-feedback';
import {type TeachingRepairFinding,createTeachingRepairScope,mainTeachingArbitrationScope,selectionTeachingRepairScope,groupPlaybackRepairScope,type TeachingRepairScope,reviewFindingReason,unlocatedTeachingRepair,unreviewedTeachingDependencies,lockPlaybackDuringSelection,rebindMainTeachingScope,mainTeachingGroup,currentGroupMaterial} from './production-teaching-repair-scope';
import {digestValue} from '../agent-runs/store-values';
import type {ProductionTask,StageResult} from './production-types';
import type {ProjectDoc} from '../../src/editor/types';
import {blueprintFindings} from './production-decisions';
import {isPanelBlueprintDraft,usesCreatorRubric,usesFirstCopyAuthor,usesListenerBrief} from './production-stage-policy';
import {creatorReviewIssues} from './production-creator-quality';

/** A whole-film rejection can point entirely to how already-approved points were written. */
export function wholeFindingLocatedInCopy(review:BaselineReview){
 const whole=review.whole_film;
 if(whole?.status!=='fix'||whole.finding_kind!=='confirmed_gap'||!whole.baseline_criteria?.length
  ||whole.frozen_topic_checks?.main_scope==='fail'||whole.frozen_topic_checks?.closing_status==='fail')return false;
 const anchors=whole.baseline_criteria;
 if(review.confirmed_teaching_checks?.some(check=>check.status==='missing'&&!anchors.some(anchor=>anchor.decision_id===check.id)))return false;
 return anchors.every(anchor=>{
  const group=review.units.find(unit=>unit.unit_id===anchor.unit_id);
  const selected=group?.point_checks?.find(check=>check.point_id===anchor.point_id);
  const line=review.narration_checks?.find(check=>check.unit_id===anchor.unit_id&&check.point_id===anchor.point_id);
  if(group?.status!=='ok'||selected?.status!=='ok'||line?.status!=='fix'||!line.line_id||!line.baseline_criterion)return false;
  const fact=anchor.field==='claim_limit';
  if(fact!==(line.baseline_criterion.field==='claim_limit'))return false;
  return review.creator_checks?.groups.find(group=>group.unit_id===anchor.unit_id)?.checks.some(check=>
   check.question===(fact?'evidence_boundary':'teaching_readback')&&check.status==='fix'&&check.line_id===line.line_id);
 });
}

/** A pending selection stays on the original review. Only judged defects grant an edit. */
export function teachingSelectionWork(review:BaselineReview,current:boolean){
 const whole=wholeFilmIssue(review.whole_film),confirmed=confirmedTeachingIssue(review);
 if(confirmed&&!whole)throw Error('teaching_confirmed_scope_requires_maintenance:'+confirmed);
 const units=review.units.filter(group=>current
  ?group.status==='fix'&&(!group.point_checks?.some(point=>point.status==='unresolved')||group.point_checks.some(point=>point.status==='fix'))
  :group.status!=='ok');
 const pending=current&&review.whole_film?.status==='unresolved';
 const canEditWhole=!current||!pending&&!wholeFindingLocatedInCopy(review);
 return {units,whole:canEditWhole?whole:undefined,confirmed:canEditWhole?confirmed:undefined,
  pause:pending?reviewMessages.filmTeachingPending:
   current&&review.units.some(group=>group.status!=='ok'&&!units.includes(group))?reviewMessages.teachingEvidencePending:undefined};
}

type TeachingReviewReceipt=Pick<Awaited<ReturnType<typeof checkTeachingBaseline>>,'review'|'operationId'|'reviewFrames'>;

type ApprovedSelection=ReturnType<typeof approvedTeachingSelection>;

function narrationFinding(answer:NonNullable<BaselineReview['narration_checks']>[number]):TeachingRepairFinding{
 const field=answer.baseline_criterion?.field;
 return {unitId:answer.unit_id,reason:answer.reason,
  narrationKey:digestValue([answer.point_id,field,field==='claim_limit'?answer.line_id:undefined])};
}

export function routeMainTeachingReview(task:ProductionTask,doc:ProjectDoc,revision:string,requirements:string,
 selected:ApprovedSelection,checked:TeachingReviewReceipt,confirmedMain=false):
 {ownsWhole:boolean;result?:StageResult;alternative?:BaselineReview['whole_film']}|undefined{
 const bound=task.completed.blueprint?.artifact.teaching_main_point as {pointId:string;operationId:string}|undefined;
 const oldMain=bound?.pointId??selected?.review.whole_film?.main_point_id;
 const proposed=checked.review.whole_film_alternative??checked.review.whole_film;
 if(!oldMain||!proposed?.main_point_id||oldMain===proposed.main_point_id||proposed.status==='unresolved')return;
 if(proposed.finding_kind==='confirmed_gap'||proposed.status==='fix'&&proposed.frozen_topic_checks?.main_scope==='fail'
  ||proposed.frozen_topic_checks?.closing_status==='fail')return;
 const ownsWhole=proposed===checked.review.whole_film;
 if(!ownsWhole&&checked.review.whole_film&&checked.review.whole_film.status!=='ok')return {alternative:proposed,ownsWhole};
 const analysis=doc.clipMentorAnalysis!;
 const isMainUnit=(unit:NonNullable<NonNullable<ProjectDoc['clipMentorAnalysis']>['source_breakdown']>['units'][number])=>
  unit.coverage.some(entry=>entry.point_id===oldMain||entry.point_id===proposed.main_point_id);
 const registered=analysis.source_breakdown!.units;
 const locked=task.editorDecisions?.locks;
 if(confirmedMain||task.blueprintApproval||task.blueprintRequests?.direction?.adopted
  ||registered.some(unit=>locked?.[unit.unit_id]&&isMainUnit(unit)))return {alternative:proposed,ownsWhole};
 const units=registered.filter(unit=>!locked?.[unit.unit_id]&&(isMainUnit(unit)||unit.coverage.some(entry=>entry.treatment==='explain')));
 if(task.repairContext?.history?.teaching_main_arbitration||task.input?.budget?.firstPassOnly||!selected||bound&&bound.operationId!==selected.operationId)
  return {result:{artifact:{revision,alternative_main_point:proposed},pause:reviewMessages.filmTeachingPending},ownsWhole,alternative:proposed};
 const scope=createTeachingRepairScope(doc,revision,requirements,'copy_review',checked.review,checked.operationId,
  checked.reviewFrames??[],units.map(unit=>({unitId:unit.unit_id,reason:proposed.reason})),undefined,false,false);
 const arbitration=mainTeachingArbitrationScope(selectionTeachingRepairScope(scope,{
  review:selected.review,operationId:selected.operationId}),doc);
 return {ownsWhole,result:{repair:'analysis',artifact:{revision,teaching_repair_scope:arbitration,
  teaching_main_arbitration:{revision,sourceHash:analysis.source.sourceContentHash,
   priorOperation:selected.operationId,reviewOperation:checked.operationId,oldPointId:oldMain,
   proposedPointId:proposed.main_point_id,reason:proposed.reason,evidenceId:proposed.evidence_id,quote:proposed.source_quote}}}};
}

function playbackReviewFindings(review:BaselineReview){
 return review.creator_checks?.groups.flatMap(group=>group.checks.flatMap(check=>
  check.question==='picture_support'&&check.status==='fix'&&check.picture_repair==='group_playback'
   ?[{unitId:group.unit_id,reason:check.answer}]:[]))??[];
}

export function routeGroupPlaybackReview(task:ProductionTask,doc:ProjectDoc,revision:string,requirements:string,
 selected:ApprovedSelection,checked:TeachingReviewReceipt,findings:TeachingRepairFinding[],confirmedMain=false):StageResult|undefined{
 const structural=playbackReviewFindings(checked.review).filter(owned=>findings.some(finding=>
  finding.unitId===owned.unitId&&finding.reason===owned.reason));
 if(!structural.length)return;
 const groups=structural.map(finding=>finding.unitId);
 const retainedMainPoint=selected?.review.whole_film?.main_point_id;
 const previous=task.repairContext?.history?.teaching_playback_replan;
 if(!selected||!retainedMainPoint||checked.review.whole_film?.main_point_id!==retainedMainPoint
  ||confirmedMain||!isPanelBlueprintDraft(task)||task.blueprintRequests?.direction?.adopted
  ||task.input.blueprintGeneration?.revisitPolicy!=='picture-phases-v1'||task.input.authorPicturePairing||task.feedbackUsed
  ||task.input.budget.firstPassOnly)
  return {artifact:{revision},pause:reviewMessages.filmTeachingPending};
 const eligible=groups.filter(id=>!task.editorDecisions?.locks[id]&&!previous?.includes(id));
 if(!eligible.length)return {artifact:{revision},pause:reviewMessages.filmTeachingPending};
 const scope=createTeachingRepairScope(doc,revision,requirements,'copy_review',checked.review,checked.operationId,
  checked.reviewFrames??[],structural.filter(finding=>eligible.includes(finding.unitId)),undefined,false,false);
 return {repair:'analysis',artifact:{revision,teaching_playback_replan:[...(previous??[]),...scope.editable],
  teaching_repair_scope:groupPlaybackRepairScope(selectionTeachingRepairScope(scope,selected),doc,retainedMainPoint)}};
}

type RepairRouteKind='repair_selection'|'repair_copy'|'review_dependencies'|'replan_group'|'arbitrate_main';

type TeachingReviewRoute=
 |{kind:'pass';alternative?:BaselineReview['whole_film'];pendingPictures:string[];scope?:TeachingRepairScope}
 |{kind:'pause';result:StageResult&{pause:string}}
 |{kind:RepairRouteKind;result:StageResult&{repair:NonNullable<StageResult['repair']>}};

type TeachingRouteInput={
 task:ProductionTask;doc:ProjectDoc;revision:string;baselinePolicyDigest:string;checked:TeachingReviewReceipt&{digest:string};
 source:ReturnType<typeof teachingBaselineSource>;selected?:ApprovedSelection;confirmedMain:boolean;visualReview:boolean;
 creatorDecisions?:string[];picture?:ReturnType<typeof creatorPictureReview>;rebuild?:TeachingRebuild;
 reviewScope?:TeachingRepairScope;repairScope?:TeachingRepairScope;restructure:boolean;
 opinions?:NonNullable<ProductionTask['blueprintOpinions']>;
 requiredGallery?:{decisionId:string;unitIds:string[]};reselecting:boolean;
 priorNarration?:BaselineReview['narration_checks'];sameNarrationScope:boolean;
 narrationRepairArtifact:(findings:NonNullable<BaselineReview['narration_checks']>)=>Record<string,unknown>;
 selectionScope:(scope:TeachingRepairScope,sourceDoc:ProjectDoc)=>TeachingRepairScope;
 copyStructureReturn:(result:StageResult)=>StageResult;
};

/** The validated teaching verdict has one owner. No stage transition is performed here. */
export function teachingReviewRouting(input:TeachingRouteInput):TeachingReviewRoute{
 const {task,doc,revision,baselinePolicyDigest,checked,source,selected,confirmedMain,visualReview,creatorDecisions,picture,rebuild,
  reviewScope,repairScope,restructure,opinions,requiredGallery,reselecting,priorNarration,sameNarrationScope,narrationRepairArtifact,
  selectionScope,copyStructureReturn}=input;
 const worksheet=source.creatorWorksheet;
 const currentLayers=worksheet?.layerVersion==='three-layers-v2';
 const modernCopy=currentLayers&&task.stage==='copy_review';
 const unresolvedPictures=picture?.pending??[];
 const selection=teachingSelectionWork(checked.review,currentLayers);
 const initialWork=teachingRepairWork(checked.review,visualReview,unresolvedPictures,worksheet?.layerVersion??!!worksheet?.threeLayers,task.stage==='blueprint');
 const a=doc.clipMentorAnalysis!;
 const finish=(kind:'pause'|RepairRouteKind,result:StageResult):TeachingReviewRoute=>{
  const artifact={...result.artifact,teaching_baseline_digest:checked.digest,...(alternative?{alternative_main_point:alternative}:{})};
  if(result.pause)return {kind:'pause',result:{artifact,pause:result.pause}};
  if(kind==='pause'||!result.repair)throw Error('teaching_review_route_invalid');
  return {kind,result:{artifact,repair:result.repair}};
 };
 const main=modernCopy?routeMainTeachingReview(task,doc,revision,baselinePolicyDigest,selected,checked,confirmedMain):undefined;
 const alternative=main?.alternative;
 const deferredMain=main?.result??(alternative&&main?.ownsWhole
  ?{artifact:{revision,alternative_main_point:alternative},pause:reviewMessages.filmTeachingPending}:undefined);
 const currentFilm=checked.review.whole_film?.status==='ok'&&!main?.ownsWhole;
 if(main?.result?.repair)return finish('arbitrate_main',main.result);
 if(modernCopy&&checked.review.whole_film_alternative&&!checked.review.whole_film)
  return finish('pause',deferredMain??{artifact:{revision,alternative_main_point:checked.review.whole_film_alternative},
   pause:reviewMessages.filmTeachingPending});

 const structural=modernCopy?playbackReviewFindings(checked.review):[];
 const selectionWork={...selection,whole:main?.ownsWhole?undefined:selection.whole,
  units:selection.units.flatMap(unit=>{
   if(!unit.point_checks?.some(point=>point.repair_owner==='group_playback')
    ||!structural.some(finding=>finding.unitId===unit.unit_id))return [unit];
   const point_checks=unit.point_checks.filter(point=>point.repair_owner!=='group_playback');
   const first=point_checks.find(point=>point.status==='fix');
   return first?[{...unit,point_checks,reason:`${first.point_id} ${first.connection}`}]:[];
  })};
 const playback=structural.length&&!selectionWork.whole&&!selectionWork.confirmed
  ?(visualReview&&!picture?.unlocatedFixes.length
   ?routeGroupPlaybackReview(task,doc,revision,baselinePolicyDigest,selected,checked,structural,confirmedMain):undefined)
   ??{artifact:{revision},pause:reviewMessages.teachingEvidencePending}:undefined;
 const work={...initialWork,issues:initialWork.issues.filter(issue=>
  !structural.some(finding=>issue.key===finding.unitId+':picture_support')&&
  !(main?.ownsWhole&&issue.key==='film:balance'&&reviewFindingReason(issue.reason)===reviewFindingReason(checked.review.whole_film!.reason)))};
 if(playback?.repair)return finish('replan_group',playback);
 const deferred=(!currentFilm||main?.result?deferredMain:undefined)??playback;
 const scopedRepair=(kind:RepairRouteKind,result:StageResult,findings:TeachingRepairFinding[],reviewOnly=false):TeachingReviewRoute=>{
  const artifact=result.artifact;
  if(task.input.blueprintGeneration?.visualReview!=='candidate-frames-v1'||result.pause)return finish(kind,result);
  if(task.stage==='blueprint'&&restructure)
   return finish('pause',{artifact,pause:reviewMessages.filmTeachingPending});
  try{
   if(source.creatorWorksheet&&!checked.review.creator_checks)throw Error(unlocatedTeachingRepair);
   const report=reviewOnly&&reviewScope?{...checked.review,affected_unit_ids:unreviewedTeachingDependencies(reviewScope,revision,checked.review.affected_unit_ids)}:checked.review;
   const scope=createTeachingRepairScope(doc,revision,baselinePolicyDigest,
    task.stage==='copy_review'?'copy_review':'blueprint',report,checked.operationId,checked.reviewFrames??[],findings,reviewOnly?reviewScope:repairScope,reviewOnly,
    !currentLayers||result.repair==='analysis'&&!!selectionWork.whole);
   if(opinions&&scope.editable.some(id=>!opinions.opinions.some(opinion=>opinion.edits&&opinion.unitId===id)))
    throw Error(unlocatedTeachingRepair);
   return finish(kind,{...result,artifact:{...artifact,teaching_repair_scope:result.repair==='analysis'
    ?lockPlaybackDuringSelection(selectionScope(scope,doc),doc):scope}});
  }catch(error){
   const ending=checked.review.creator_checks?.film.find(check=>check.question==='ending_speech'&&check.status!=='ok');
   if(ending&&error instanceof Error&&error.message===unlocatedTeachingRepair)
    return finish('pause',{artifact,pause:reviewMessages.endingSpeechPending});
   return finish('pause',{artifact,pause:error instanceof Error?error.message:unlocatedTeachingRepair});
  }
 };
 const topicIssues=[selectionWork.whole,selectionWork.confirmed].filter(issue=>!!issue).map(issue=>'整片选题 '+issue);
 const issues=[...topicIssues,...selectionWork.units.map(unit=>unit.unit_id+' '+unit.reason)];
 if(issues.length){
  const result={repair:'analysis' as const,artifact:{revision,teaching_baseline_issue:issues.join('；'),
   teaching_rebuild:teachingRebuild(source,doc,checked.review,rebuild,selectionWork)}};
  return scopedRepair('repair_selection',result,selectionWork.units.map(unit=>{
   const checks=task.stage==='blueprint'
    ?checked.review.creator_checks?.groups.find(group=>group.unit_id===unit.unit_id)?.checks
     .filter(check=>check.status==='fix').map(check=>check.question)
    :undefined;
   const rejectedPoints=unit.point_checks?.filter(point=>point.status==='fix').map(point=>point.point_id)??[];
   const selectionChecks=checks?.flatMap(check=>rejectedPoints.length
    ?rejectedPoints.map(point=>point+':'+check):[check]);
   return {unitId:unit.unit_id,reason:unit.reason,...(selectionChecks?.length?{selectionChecks}:{})};
  }));
 }
 const narrationIssues=work.narration;
 if(creatorDecisions){
  const relationshipKeys=new Map((worksheet?.copy??[]).filter(group=>group.required_relationship).flatMap(({unit_id:unitId})=>{
   const decision=a.source_breakdown?.units.find(unit=>unit.unit_id===unitId)?.teaching_selection?.creator_quality?.confirmed_decision_id;
   return decision?[[unitId+':narration_why','narration-relationship:'+decision] as const]:[];
  }));
  const blockingIssues=work.issues.map(issue=>({...issue,repeatKey:relationshipKeys.get(issue.key)}));
  if(picture?.unlocatedFixes.length)
   return finish('pause',{artifact:{revision:revision,
    creator_quality_findings:picture.unlocatedFixes.map(({unitId,reason})=>({key:unitId+':picture_support',reason}))},
    pause:'blueprint_picture_finding_unlocated'});
  const incorrectBindings=checked.review.confirmed_teaching_checks?.filter(check=>check.status==='covered'
   &&a.source_breakdown?.units.find(unit=>unit.unit_id===check.unit_id)?.teaching_selection?.creator_quality?.confirmed_decision_id!==check.id)??[];
  for(const check of incorrectBindings)blockingIssues.push({key:'film:confirmed_decision:'+check.id,reason:'已确认的教学决定与独立审核定位到的实际组不一致',repeatKey:undefined});
  if(blockingIssues.length){
   const result=creatorQualityRepair(task,doc,revision,task.stage,
    incorrectBindings.length||work.comparisons.length||task.stage==='blueprint'||blockingIssues.some(issue=>issue.key.endsWith(':analogy'))?'analysis':'blueprint',blockingIssues);
   if((usesCreatorRubric(task.input)||blockingIssues.some(issue=>issue.repeatKey))&&narrationIssues.length&&narrationIssues.every(answer=>answer.baseline_criterion))
    Object.assign(result.artifact,narrationRepairArtifact(narrationIssues));
   const returningToSelection=task.stage==='copy_review'&&result.repair==='analysis';
   const relevantIssues=returningToSelection?blockingIssues.filter(issue=>issue.key.endsWith(':analogy')||issue.key.startsWith('film:')
    ||work.comparisons.some(id=>issue.key===id+':picture_support')):blockingIssues;
   const balance=task.stage==='copy_review'&&!returningToSelection?locatedBalanceFinding(checked.review):undefined;
   return scopedRepair(returningToSelection||result.repair==='analysis'?'repair_selection':'repair_copy',result,[
    ...relevantIssues.filter(issue=>!(task.stage==='blueprint'&&issue.key==='film:balance'&&checked.review.whole_film?.status==='ok')).map(issue=>({
     unitId:issue.key==='film:balance'?balance?.unitId??'':source.units.find(unit=>issue.key.startsWith(unit.unit_id+':'))?.unit_id??'',
     reason:issue.reason,...(issue.key.includes(':spoken_edit:')?{spokenEditKey:issue.key}:{}),
    })),
   ...(returningToSelection?[]:narrationIssues.map(narrationFinding)),
   ]);
  }
 }
 if(requiredGallery){
  const gallery=requiredGallery;
  const teaching=checked.review.confirmed_teaching_checks?.find(check=>check.id===gallery.decisionId);
  if(!teaching?.unit_id||!gallery.unitIds.includes(teaching.unit_id)){
   const finding={code:'picture_plan_demonstration_views_wrong_group',id:'teaching',targets:[gallery.decisionId]};
   return finish('repair_copy',copyStructureReturn({artifact:{revision:revision,blueprint_structure_issue:'blueprint_stage_incomplete:'+JSON.stringify([finding])},repair:'blueprint'}));
  }
 }
 if(narrationIssues.length){
  if(narrationIssues.some(answer=>!answer.baseline_criterion))
   throw Error('teaching_final_narration_baseline_criterion_missing_in_saved_review');
  const repeated=sameNarrationScope&&narrationIssues.find(answer=>priorNarration?.some(old=>
   old.unit_id===answer.unit_id&&old.status===answer.status&&narrationFinding(old).narrationKey===narrationFinding(answer).narrationKey
   &&reviewFindingReason(old.reason)===reviewFindingReason(answer.reason)));
  const artifact=narrationRepairArtifact(narrationIssues);
  if(repeated)return finish('pause',{artifact,
   pause:'teaching_final_narration_repair_no_progress: 同一讲解缺口重复出现，已保留候选和回执，待维护侧核对。'+repeated.unit_id+' '+repeated.reason});
  return scopedRepair('repair_copy',{artifact,repair:'blueprint'},narrationIssues.map(narrationFinding));
 }
 if(reviewScope?.stage===task.stage&&unreviewedTeachingDependencies(reviewScope,revision,checked.review.affected_unit_ids).length)
  return scopedRepair('review_dependencies',{artifact:{revision:revision},repair:task.stage as 'blueprint'|'copy_review'},[],true);
 const waiting=deferred?.pause??selectionWork.pause??work.pause;
 if(waiting)return finish('pause',deferred??{artifact:{revision},pause:waiting});
 const point=checked.review.whole_film?.main_point_id;
 let scope=repairScope;
 if(task.stage==='blueprint'){
  if(scope?.groupPlayback&&point!==scope.groupPlayback.mainPointId)
   return finish('pause',{artifact:{revision},pause:reviewMessages.filmTeachingPending});
  if(scope?.mainArbitration&&reselecting){
   try{scope=rebindMainTeachingScope(scope,doc,checked);}
   catch(error){
    if(!(error instanceof Error)||error.message!==unlocatedTeachingRepair)throw error;
    return finish('pause',{artifact:{revision},pause:reviewMessages.filmTeachingPending});
   }
  }
  if(usesFirstCopyAuthor(task,scope,a)&&usesListenerBrief(task)&&point&&mainTeachingGroup(a.source_breakdown?.units??[],point)?.treatment!=='explain')
   return finish('repair_selection',{repair:'analysis',artifact:{revision,teaching_baseline_issue:'整片主讲需要有且只有一个实际承担口播的组。',...(rebuild?{teaching_rebuild:rebuild}:{})}});
 }else if(rebuild){
  const stale=staleRebuiltTeaching(source,doc,rebuild,scope);
  if(stale.length)return finish('repair_copy',copyStructureReturn({
   artifact:{revision,teaching_baseline_issue:'教学点已纠偏，仍需成组重写口播、字幕、短标和画面：'+stale.join(', ')},repair:'blueprint',
  }));
 }
 return {kind:'pass',alternative,scope,pendingPictures:creatorDecisions?unresolvedPictures:[]};
}

/** Structural checks can send this candidate back to fix its current picture/copy. */
export function scopedBlueprintFollowup(result:StageResult,scope:TeachingRepairScope|undefined,doc:ProjectDoc,revision:string,mainPointId?:string,
 priorSelection?:TeachingRepairScope['priorSelection']):StageResult{
 if(result.repair!=='blueprint'||result.artifact.teaching_repair_scope||(!scope?.groupPlayback&&!scope?.mainArbitration))return result;
 const editable=[...new Set(blueprintFindings(result.artifact.blueprint_structure_issue).map(finding=>finding.id))];
 const main=mainPointId??scope.groupPlayback?.mainPointId;
 const selection=priorSelection??scope.priorSelection;
 if(!main||selection?.review.whole_film?.main_point_id!==main||!editable.length||editable.some(id=>!scope.editable.includes(id)))
  return {artifact:result.artifact,pause:reviewMessages.repairScopeUnlocated};
 const {mainArbitration:_arbitration,...prior}=scope;
 const followup=groupPlaybackRepairScope({...prior,revision,editable,priorSelection:selection,
  blueprintFollowup:true,groups:currentGroupMaterial(doc,scope.review)},doc,main);
 return {...result,artifact:{...result.artifact,teaching_repair_scope:followup}};
}

/** Determine which independent findings can be assigned to the author of a group. */
export function teachingRepairWork(review:BaselineReview,visualReview:boolean,pendingPictures:readonly string[],layers:boolean|'three-layers-v2',selection=false){
 const checks=review.creator_checks;
 const issues=creatorReviewIssues(checks,visualReview).filter(issue=>layers
  ?!waitingOnTeachingPicture(issue,pendingPictures,checks)
  :!pendingPictures.some(id=>issue.key===id+':picture_support'));
 const comparisons=checks?.groups.filter(group=>group.checks.some(check=>
  check.question==='picture_support'&&check.pending_for==='category_comparison')).map(group=>group.unit_id)??[];
 const narration=review.narration_checks?.filter(answer=>answer.status!=='ok')??[];
 if(layers!=='three-layers-v2')return {issues,comparisons,narration,pause:undefined};

 // Only an editorial rejection authorizes a rewrite. An open question stays with the reviewer.
 const held=new Map<string,string>();
 for(const group of checks?.groups??[]){
  if(group.analogy.status==='unresolved'&&!group.analogy.reference_only){
   held.set(group.unit_id+':analogy',reviewMessages.teachingEvidencePending);
  }
  for(const check of group.checks){
   if(check.status!=='unresolved')continue;
   held.set(group.unit_id+':'+check.question,check.pending_for==='category_comparison'
    ?reviewMessages.categoryComparisonPending:reviewMessages.teachingEvidencePending);
  }
 }
 for(const check of checks?.film??[]){
  if(check.status==='ok'||check.question==='balance'&&(locatedBalanceFinding(review)
   ||selection&&check.status==='fix'&&review.whole_film?.status==='ok'))continue;
  held.set('film:'+check.question,check.question==='ending_speech'?reviewMessages.endingSpeechPending:reviewMessages.filmTeachingPending);
 }
 const pending=issues.find(issue=>held.has(issue.key));
 const pause=pending?held.get(pending.key):narration.some(check=>check.status==='unresolved')?reviewMessages.teachingEvidencePending:undefined;
 return {issues:issues.filter(issue=>!held.has(issue.key)),comparisons:[],narration:narration.filter(check=>check.status==='fix'),pause};
}

export function creatorQualityRepair(task:ProductionTask,doc:ProjectDoc,revision:string,gate:string,repair:'analysis'|'blueprint'|'copy_review',
 findings:{key:string;reason:string;repeatKey?:string}[],pause?:string):StageResult{
 const scope=digestValue({gate,source:doc.clipMentorAnalysis?.source.sourceContentHash,criteria:task.input.doneCriteria,feedback:task.blueprintFeedback,feedbackEpoch:task.blueprintFeedbackEpoch,feedbackRevision:task.blueprintFeedbackRevision});
 const keys=findings.map(finding=>digestValue(finding.repeatKey??[finding.key,finding.reason.normalize('NFKC').replace(/\s+/gu,' ').trim().replace(/[。.!！]+$/u,'')]));
 const previous=task.repairContext?.history?.creator_quality_seen;
 const seen=previous?.[scope]??[];
 const repeated=keys.findIndex(key=>seen.includes(key));
 const artifact={revision,creator_quality_seen:{...previous,[scope]:[...new Set([...seen,...keys])]},
  creator_quality_findings:findings.map(({key,reason})=>({key,reason}))};
 if(pause||repeated>=0)return {artifact,pause:pause??'creator_quality_repair_no_progress 待维护侧核对 '+findings[repeated].key};
 return {artifact,repair};
}
