import type {ProjectDoc} from '../../src/editor/types';
import type {AgentToolSchema} from '../../src/agent/tool-schema';
import {deliverySectionsFromDoc,type DeliverySection} from '../../src/clipmentor/delivery-bindings';
import {picturePhaseLineIds} from '../../src/clipmentor/blueprint-picture-notices';
import {originalPlaybackRanges,type SourceBreakdown} from '../../src/clipmentor/source-breakdown';
import {revisionOf} from '../../src/agent/external-edit-session';
import {digestValue} from '../agent-runs/store-values';
import type {BaselineReview} from './teaching-baseline-validator';
import type {BlueprintRepairPublication,ProductionTask} from './production-types';
import {bridgeCopyMaxSentences,creatorReviewIssues,firstCopySpokenSentences} from './production-spoken-text';
import {reviewMessages,supplementalWholeFilmFinding} from '../../shared/clipmentor-review-feedback';

export const unlocatedTeachingRepair=reviewMessages.repairScopeUnlocated;
export type TeachingRepairFinding={unitId:string;reason:string;spokenEditKey?:string;selectionChecks?:string[];narrationKey?:string};
type Finding=TeachingRepairFinding;
type Frame={unit:string;index?:number};
type ReviewFrame=Omit<Awaited<ReturnType<typeof import('./blueprint-review-board').blueprintReviewPictures>>[number],'base64'>&{index:number};

const words=(text:string|undefined)=>text?.normalize('NFKC').replace(/[\p{P}\s]+/gu,' ').trim()??'';
export const reviewFindingReason=(reason:string)=>reason.normalize('NFKC').trim().replace(/\s+/gu,' ').replace(/[。.!！]+$/u,'');

export function assertTeachingDependencies(ids:readonly string[],reviewUnits:readonly string[],affected:readonly string[]){
 const positions=reviewUnits.map(id=>ids.indexOf(id));
 if(affected.some(id=>{
  const index=ids.indexOf(id);
  return index<0||!positions.some(position=>Math.abs(index-position)<=1);
 }))throw Error(unlocatedTeachingRepair);
}

// The first teaching group also stores the two invitations. Keep their pictures and
// identities locked, but leave the independently reviewed invitation copy editable.
function teachingLockPlan(plan:unknown){
 const picture=plan as {delivery_sections?:DeliverySection[]}|undefined;
 if(!Array.isArray(picture?.delivery_sections))return plan;
 return {...picture,delivery_sections:picture.delivery_sections.map(section=>section.kind==='creator_invitation'
  ?{...section,line:{...section.line,narration_ms:undefined,meaning_zh:undefined,caption_lines:undefined}}:section)};
}

export function currentGroupMaterial(doc:ProjectDoc,reviewed?:BaselineReview,unitId?:string,teachingLock=false){
 const analysis=doc.clipMentorAnalysis!;
 const baseline=analysis.source_breakdown!;
 const evidenceById=new Map(analysis.evidence.map(entry=>[entry.evidence_id,entry]));
 const assetsById=new Map(doc.assets.map(asset=>[asset.id,asset]));
 return (unitId?baseline.units.filter(unit=>unit.unit_id===unitId):baseline.units).map(unit=>{
  const {revisits,original_source_ranges,placement,...selection}=unit;
  const points=baseline.points.filter(point=>unit.coverage.some(entry=>entry.point_id===point.point_id));
  const segments=baseline.segments.filter(segment=>unit.original_segment_ids.includes(segment.segment_id)
   ||unit.explanation_segment_ids.includes(segment.segment_id)||points.some(point=>point.segment_ids.includes(segment.segment_id)));
  const linked=new Set([...segments.flatMap(segment=>[...segment.visible_evidence_ids,...segment.claim_evidence_ids,...segment.interpretation_evidence_ids]),
   ...points.flatMap(point=>point.teaching_basis?.evidence_ids??[]),...(unit.teaching_selection?.creator_quality?.analogy.evidence_ids??[])]);
  const boundEvidence=(ids=linked)=>{
   for(const id of ids)for(const frame of evidenceById.get(id)?.supporting_evidence_ids??[])ids.add(frame);
   const evidence=[...ids].sort().map(id=>evidenceById.get(id));
   const sources=new Set(evidence.flatMap(entry=>entry?.source_ids??[]));
   const observations=new Set(evidence.flatMap(entry=>entry?.observation_id?[entry.observation_id]:[]));
   return {evidence,transcripts:analysis.transcripts.filter(entry=>sources.has(entry.source_id)),
    observations:analysis.observations?.filter(entry=>observations.has(entry.observation_id))};
  };
  const selectionEvidence=boundEvidence();
  const blueprint=analysis.blueprint.find(entry=>entry.unit_id===unit.unit_id);
  const review=(blueprint as {internal_review?:Record<string,unknown>}|undefined)?.internal_review;
  const candidateId=review?.current_script_candidate;
  const planId=review?.current_picture_plan;
  const candidate=typeof candidateId==='string'?review?.[candidateId] as {lines?:Array<{id?:string;narration_ms?:string;caption_lines?:string[]}>}:undefined;
  const originalPlan=typeof planId==='string'?review?.[planId]:undefined;
  const plan=teachingLock?teachingLockPlan(originalPlan):originalPlan;
  const assets=new Set<string>([analysis.source.asset_id]);
  const bindReferences=(value:unknown):void=>{
   if(typeof value==='string'){
    if(evidenceById.has(value))linked.add(value);
    if(assetsById.has(value))assets.add(value);
   }else if(value&&typeof value==='object'){
    Object.values(value).forEach(bindReferences);
   }
  };
  bindReferences(candidate);
  bindReferences(plan);
  const draftEvidence=boundEvidence();
  for(const id of draftEvidence.evidence.flatMap(entry=>entry?.source_ids??[]))if(assetsById.has(id))assets.add(id);
  const assetBindings=[...assets].sort().map(id=>{
   const asset=assetsById.get(id);
   return [id,asset?.kind,asset?.src,asset?.sourceContentHash,asset?.width,asset?.height];
  });
  const lines=candidate?.lines?.map(line=>({id:line.id,text:line.narration_ms,captions:line.caption_lines}))??[];
  const judgment=reviewed?.units.find(entry=>entry.unit_id===unit.unit_id);
  const reviewIds=[...(judgment?.evidence_ids??[]),...(judgment?.point_checks?.map(point=>point.source_evidence_id)??[]),
   ...(reviewed?.confirmed_teaching_checks?.filter(check=>check.unit_id===unit.unit_id).map(check=>check.evidence_id)??[]),
   reviewed?.creator_checks?.groups.find(group=>group.unit_id===unit.unit_id)?.analogy.evidence_id,
   ...(points.some(point=>point.point_id===reviewed?.whole_film?.main_point_id)?[reviewed?.whole_film?.evidence_id]:[])]
   .filter((id):id is string=>typeof id==='string');
  const reviewEvidence=reviewIds.length?digestValue(boundEvidence(new Set(reviewIds))):undefined;
  const {status:_status,review_status:_review,production_allowed:_production,base_analysis_revision:_revision,
   script_candidate_id:_script,selected_narration:_lines,...currentPicture}=plan as Record<string,unknown>|undefined??{};
  const coverageRoles=digestValue(unit.coverage.map(({point_id,treatment,merged_into_point_id})=>({point_id,treatment,merged_into_point_id}))
   .sort((left,right)=>left.point_id.localeCompare(right.point_id)));
  // The explanation segment list is an inventory. Only the selected playback sequence is ordered.
  const playbackSelection=digestValue({original:originalPlaybackRanges(baseline,unit),explanation:[...unit.explanation_segment_ids].sort(),
   coverage:coverageRoles,
   revisits:revisits.map(({from_segment_id,to_segment_id})=>({from_segment_id,to_segment_id}))});
  const playbackPhases=Array.isArray(currentPicture.phases)?currentPicture.phases as Array<Record<string,unknown>|null>:[];
  const playedPicture=digestValue(playbackPhases.map(phase=>phase&&({
   mode:phase.mode,source:phase.source_asset_id??analysis.source.asset_id,range:phase.source_range_seconds??phase.source_seconds,
   sentences:picturePhaseLineIds(phase).map(id=>lines.findIndex(line=>line.id===id)),
   details:['detail_source_ranges','context_source_ranges'].map(field=>(Array.isArray(phase[field])?phase[field] as Array<{source_range_seconds:unknown}|null>:[])
    .map(detail=>detail?.source_range_seconds)),
  })));
  return {id:unit.unit_id,lines,playbackSelection,playedPicture,coverageRoles,selectionDecision:words(unit.teaching_selection?.decision),
   spokenText:words(lines.map(line=>line.text).join(' ')),
   playback:digestValue({revisits,original_source_ranges}),selection:digestValue({selection,points,segments,...selectionEvidence,
   intent:blueprint?.intent_zh,pointsInBlueprint:blueprint?.point_ids}),
   content:candidate&&plan?digestValue({lines:candidate.lines,picture:currentPicture}):undefined,reviewEvidence,
   evidenceContent:candidate&&plan?digestValue({assetBindings,draftEvidence}):undefined,
   draft:candidate&&plan?digestValue({candidateId,planId,candidate,plan,assetBindings,draftEvidence,revisits,original_source_ranges,placement,guidance:blueprint?.line_guidance}):undefined};
 });
}

function repairSharedMaterial(doc:ProjectDoc,editBalance=false){
 const analysis=doc.clipMentorAnalysis!;
 const film=analysis.source_breakdown?.creator_quality;
 return digestValue({source:analysis.source,product:analysis.product,scope:analysis.source_breakdown?.review_scope,
  closing:analysis.source_breakdown?.source_closing,film:editBalance?{...film,balance:undefined}:film});
}

function balanceEvidence(doc:ProjectDoc,withoutLast=false){
 const {evidence,observations,transcripts}=doc.clipMentorAnalysis!;
 return digestValue({evidence:withoutLast?evidence.slice(0,-1):evidence,observations,transcripts});
}

function selectionWithoutBalance(doc:ProjectDoc){
 const a=doc.clipMentorAnalysis!,plan=a.source_breakdown!;
 return digestValue({plan:{...plan,creator_quality:{...plan.creator_quality,balance:undefined}},points:a.points,blueprint:a.blueprint});
}

type FrozenTeachingSource={sourceBasis:string;sourceEvidenceCount:number};
export type TeachingRepairScope={
 revision:string;requirements:string;stage:'blueprint'|'copy_review';review:BaselineReview;
 operationId:string;frames:ReviewFrame[];editable:string[];reviewUnits:string[];
 findings:Finding[];seen:Finding[];groups:ReturnType<typeof currentGroupMaterial>;shared:string;delivery?:string;
 reviewedOnRevision?:string[];blueprintUnits?:string[];pendingDrafts?:string[];blueprintFollowup?:true;
 playbackLocks?:Record<string,string>;
 balance?:{before:string;reason:string;contextUnits:string[];basis:string;frozenSelection?:string};
 mainArbitration?:FrozenTeachingSource&{balanceBefore?:string;previousMainUnitId?:string;binding?:{
  pointId:string;operationId:string;selectionReviewUnits?:string[];affectedUnitIds?:string[];
 }};
 groupPlayback?:FrozenTeachingSource&{mainPointId:string;mainUnitId:string;mainTreatment?:'explain'|'visual_only'};
 priorCopy?:Pick<TeachingRepairScope,'review'|'operationId'|'frames'|'reviewUnits'>;
 priorSelection?:Pick<TeachingRepairScope,'review'|'operationId'>;
};

export function createTeachingRepairScope(doc:ProjectDoc,revision:string,requirements:string,stage:TeachingRepairScope['stage'],
 review:BaselineReview,operationId:string,frames:readonly ReviewFrame[],findings:Finding[],previous?:TeachingRepairScope,reviewOnly=false,includeWholeFinding=true){
 const groups=currentGroupMaterial(doc,review);
 const ids=groups.map(group=>group.id);
 const affected=review.affected_unit_ids??[];
 const finding=review.whole_film;
 const whole=includeWholeFinding&&finding&&finding.status!=='ok'&&!supplementalWholeFilmFinding(finding)?finding.affected_unit_ids:[];
 const film=doc.clipMentorAnalysis!.source_breakdown!.creator_quality;
 const balanceIssue=review.creator_checks?.film.find(check=>check.question==='balance'&&check.status==='fix');
 // A location in the film finding supplies context. Only separate group findings grant group edits.
 const balance=stage==='blueprint'&&!reviewOnly&&finding?.main_point_id&&film?.balance&&balanceIssue
  &&(finding.status==='ok'||whole.length>0&&whole.every(id=>ids.includes(id)))&&finding.frozen_topic_checks?.closing_status!=='fail'&&finding.frozen_topic_checks?.main_scope!=='fail'
  &&!finding.baseline_criteria?.length&&!review.confirmed_teaching_checks?.some(check=>check.status==='missing')
  &&!review.creator_checks!.film.some(check=>check.question!=='balance'&&check.status!=='ok')
  ?{before:film.balance,reason:balanceIssue.answer,contextUnits:[...whole],basis:balanceEvidence(doc),...(!findings.length?{frozenSelection:selectionWithoutBalance(doc)}:{})}:undefined;
 if(balance&&previous?.balance&&previous.balance.before!==balance.before)
  throw Error('整片主次调整后仍被退回，已保留本次预审原判。');
 if(!balance&&whole.length)findings=[...findings,...whole.map(unitId=>({unitId,reason:review.whole_film!.reason}))];
 if((!balance&&!findings.length&&(!reviewOnly||!affected.length))||findings.some(finding=>!ids.includes(finding.unitId))||affected.some(id=>!ids.includes(id)))
  throw Error(unlocatedTeachingRepair);
 const seen=previous?.seen??[];
 const repeated=findings.find(finding=>{
  if(stage==='blueprint'&&finding.selectionChecks?.length&&previous?.stage==='blueprint'){
   const last=previous.findings.find(old=>old.unitId===finding.unitId)?.selectionChecks;
   if(last?.length)return last.every(check=>finding.selectionChecks!.includes(check));
  }
  return seen.some(old=>old.unitId===finding.unitId&&old.spokenEditKey===finding.spokenEditKey&&old.narrationKey===finding.narrationKey
   &&reviewFindingReason(old.reason)===reviewFindingReason(finding.reason));
 });
 if(repeated)throw Error(stage==='blueprint'
  ?'teaching_baseline_repair_no_progress: '+repeated.unitId+' '+repeated.reason
  :'teaching_final_narration_repair_no_progress: 同一讲解缺口重复出现，已保留候选和回执，待维护侧核对。'+repeated.unitId+' '+repeated.reason);
 const editable=ids.filter(id=>findings.some(finding=>finding.unitId===id));
 assertTeachingDependencies(ids,reviewOnly?previous?.reviewUnits??[]:editable,affected);
 const delivery=deliverySectionsFromDoc(doc);
 const priorCopy=stage==='blueprint'&&previous?.stage==='copy_review'
  ?{review:previous.review,operationId:previous.operationId,frames:previous.frames,reviewUnits:previous.reviewUnits}
  :stage==='blueprint'?previous?.priorCopy:undefined;
 const reviewedOnRevision=reviewOnly&&previous?.stage===stage
  ?[...new Set([...(previous.revision===revision?previous.reviewedOnRevision??[]:[]),...previous.reviewUnits])]:undefined;
 const pendingDrafts=stage==='blueprint'&&previous?.stage==='blueprint'
  ?[...new Set([...(previous.pendingDrafts??[]),...previous.editable])]:undefined;
 return {revision,requirements,stage,review,operationId,frames:[...frames],editable,reviewUnits:ids.filter(id=>editable.includes(id)||affected.includes(id)),
  findings,seen:[...seen,...findings],groups,...(balance?{balance}:{}),shared:repairSharedMaterial(doc,!!balance),...(delivery.length?{delivery:digestValue(delivery)}:{}),
  blueprintUnits:doc.clipMentorAnalysis!.blueprint.map(unit=>unit.unit_id),
  ...(reviewedOnRevision?{reviewedOnRevision}:{}),
  ...(pendingDrafts?.length?{pendingDrafts}:{}),
  ...(priorCopy?{priorCopy}:{})} satisfies TeachingRepairScope;
}

function frozenTeachingSource(doc:ProjectDoc):FrozenTeachingSource{
 return {sourceBasis:frozenSourceBasis(doc),sourceEvidenceCount:doc.clipMentorAnalysis!.evidence.length};
}

export function mainTeachingArbitrationScope(scope:TeachingRepairScope,doc:ProjectDoc):TeachingRepairScope{
 const breakdown=doc.clipMentorAnalysis!.source_breakdown!;
 const point=scope.priorSelection?.review.whole_film?.main_point_id;
 const previousMain=point?mainTeachingGroup(breakdown.units,point):undefined;
 const balance=breakdown.creator_quality?.balance;
 return {...scope,mainArbitration:{...frozenTeachingSource(doc),...(balance===undefined?{}:{balanceBefore:balance}),
  ...(previousMain?{previousMainUnitId:previousMain.unitId}:{})},
  shared:repairSharedMaterial(doc,true),delivery:digestValue(deliverySectionsFromDoc(doc))};
}

export function groupPlaybackRepairScope(scope:TeachingRepairScope,doc:ProjectDoc,mainPointId:string):TeachingRepairScope{
 const main=mainTeachingGroup(doc.clipMentorAnalysis!.source_breakdown!.units,mainPointId);
 if(!main)throw Error(unlocatedTeachingRepair);
 return {...scope,shared:repairSharedMaterial(doc),delivery:digestValue(deliverySectionsFromDoc(doc)),
  groupPlayback:{...frozenTeachingSource(doc),mainPointId,mainUnitId:main.unitId,mainTreatment:main.treatment}};
}

export function mainTeachingGroup(units:readonly Pick<SourceBreakdown['units'][number],'unit_id'|'coverage'>[],pointId:string){
 for(const treatment of ['explain','visual_only'] as const){
  const matches=units.filter(unit=>unit.coverage.some(row=>row?.point_id===pointId&&row.treatment===treatment));
  if(matches.length)return matches.length===1?{unitId:matches[0].unit_id,treatment}:undefined;
 }
}

function assertGroupPlaybackMain(scope:NonNullable<TeachingRepairScope['groupPlayback']>,units:SourceBreakdown['units']){
 const main=mainTeachingGroup(units,scope.mainPointId);
 if(main?.unitId!==scope.mainUnitId||main.treatment!==(scope.mainTreatment??'explain'))
  throw Error('本轮须保留已核定的主讲组。');
}

export function restoreBlueprintRepair(task:ProductionTask,publication:BlueprintRepairPublication,doc:ProjectDoc,revision:string,requirements:string){
 const scope=task.repairContext?.activeRepair?.teaching_repair_scope;
 const main=publication.artifact.teaching_main_point as {pointId?:string;operationId?:string}|undefined;
 const binding=scope?.mainArbitration?.binding;
 if(task.stage!=='blueprint'||(!scope?.groupPlayback&&!scope?.mainArbitration)||scope.requirements!==requirements
  ||publication.repairEpoch!==task.repairs||publication.scopeDigest!==digestValue(scope)
  ||publication.artifact.revision!==publication.revision
  ||!main?.pointId||!main.operationId||scope.groupPlayback&&main.pointId!==scope.groupPlayback.mainPointId
  ||scope.mainArbitration&&(!binding||main.pointId!==binding.pointId||main.operationId!==binding.operationId)
  ||task.projectRevision!==publication.baseRevision&&task.projectRevision!==publication.revision
  ||revision!==publication.baseRevision&&revision!==publication.revision)return;
 const restored={...doc,clipMentorAnalysis:publication.analysis};
 if(revisionOf(restored)!==publication.revision||digestValue(restored)!==publication.outputDigest
  ||revision===publication.revision&&digestValue(doc)!==publication.outputDigest)return;
 return restored;
}

function playbackDependents(scope:TeachingRepairScope,changed:readonly string[]){
 const prior=scope.priorCopy?.review??scope.review;
 return prior.creator_checks?.groups.filter(group=>group.checks.some(check=>
  check.claim_checks?.some(claim=>claim.earlierSources?.some(source=>source.source_unit&&changed.includes(source.source_unit)))))
  .map(group=>group.unit_id)??[];
}

function affectedTeachingUnits(scope:TeachingRepairScope,changed:string[],named:readonly string[]=[]){
 const prior=scope.priorCopy?.review??scope.review;
 return [...new Set([...changed,...named,...prior.affected_unit_ids??[],...prior.whole_film?.affected_unit_ids??[],
  ...prior.whole_film_alternative?.affected_unit_ids??[],...playbackDependents(scope,changed)])];
}

export function rebindMainTeachingScope(scope:TeachingRepairScope,doc:ProjectDoc,approval:NonNullable<TeachingRepairScope['priorSelection']>):TeachingRepairScope{
 const arbitration=scope.mainArbitration;
 if(!arbitration)return scope;
 const pointId=approval.review.whole_film?.main_point_id;
 if(!pointId||approval.review.whole_film?.status!=='ok')throw Error(unlocatedTeachingRepair);
 const units=doc.clipMentorAnalysis!.source_breakdown!.units;
 const main=mainTeachingGroup(units,pointId);
 const previousPoint=scope.priorSelection?.review.whole_film?.main_point_id;
 const previousMain=arbitration.previousMainUnitId??(previousPoint?mainTeachingGroup(units,previousPoint)?.unitId:undefined);
 const current=currentGroupMaterial(doc,scope.review);
 const changed=current.filter((group,index)=>mainSelectionChanged(scope.groups[index],group)).map(group=>group.id);
 if(!main||!scope.editable.includes(main.unitId)||arbitration.binding&&
   (arbitration.binding.pointId!==pointId||arbitration.binding.operationId!==approval.operationId))throw Error(unlocatedTeachingRepair);
 const writes=new Set([...changed,...(previousMain?[previousMain]:[]),main.unitId]);
 return {...scope,editable:scope.editable.filter(id=>writes.has(id)),
  mainArbitration:{...arbitration,...(previousMain?{previousMainUnitId:previousMain}:{}),binding:{pointId,operationId:approval.operationId,
   ...(approval.review.affected_unit_ids?.length?{affectedUnitIds:approval.review.affected_unit_ids}:{})}}};
}

function frozenSourceBasis(doc:ProjectDoc,evidenceCount?:number){
 const analysis=doc.clipMentorAnalysis!;
 const breakdown=analysis.source_breakdown!;
 return digestValue({source:analysis.source,segments:breakdown.segments,points:breakdown.points,
  evidence:analysis.evidence.slice(0,evidenceCount??analysis.evidence.length),transcripts:analysis.transcripts});
}

export function copyTeachingRepairScope(scope:TeachingRepairScope|undefined,saved:ProjectDoc):TeachingRepairScope|undefined{
 if(!scope||scope.stage==='copy_review')return scope;
 if(!scope.priorCopy)return;
 const {balance:_selectionBalance,...rest}=scope;
 const binding=scope.mainArbitration?.binding;
 if(!scope.blueprintFollowup&&(scope.groupPlayback||binding)){
  const material=currentGroupMaterial(saved,scope.review);
  const changed=material.filter((group,index)=>{
   const before=scope.groups[index];
   return mainSelectionChanged(before,group)||before.content!==group.content||before.evidenceContent!==group.evidenceContent;
  }).map(group=>group.id);
  if(binding){
   const main=mainTeachingGroup(saved.clipMentorAnalysis!.source_breakdown!.units,binding.pointId);
   if(!main)throw Error(unlocatedTeachingRepair);
   changed.push(main.unitId);
   if(scope.mainArbitration?.previousMainUnitId)changed.push(scope.mainArbitration.previousMainUnitId);
  }
  return {...rest,...scope.priorCopy,stage:'copy_review',reviewUnits:affectedTeachingUnits(scope,changed,binding?.affectedUnitIds)};
 }
 return {...rest,...scope.priorCopy,stage:'copy_review',reviewUnits:[...new Set([...scope.reviewUnits,...scope.priorCopy.reviewUnits,...scope.pendingDrafts??[]])]};
}

export function selectionTeachingRepairScope(scope:TeachingRepairScope,priorSelection?:TeachingRepairScope['priorSelection']):TeachingRepairScope{
 if(scope.stage==='blueprint')return scope;
 const {review,operationId,frames,reviewUnits}=scope;
 return {...scope,stage:'blueprint',...(priorSelection?{priorSelection}:{}),priorCopy:{review,operationId,frames,reviewUnits}};
}

export function teachingSelectionReviewScope(scope:TeachingRepairScope|undefined){
 return scope?.priorSelection?{...scope,...scope.priorSelection,frames:[],
  reviewUnits:scope.mainArbitration?.binding?.selectionReviewUnits??scope.reviewUnits}:scope;
}

export function teachingRepairScopeNeedsUpgrade(scope:TeachingRepairScope){
 return !scope.blueprintUnits||!!(scope.groupPlayback||scope.mainArbitration)&&scope.groups.some(group=>group.playedPicture===undefined);
}

function playbackSelectionMaterial(scope:TeachingRepairScope,doc:ProjectDoc,id:string){
 const breakdown=doc.clipMentorAnalysis!.source_breakdown!;
 const unit=breakdown.units.find(item=>item.unit_id===id)!;
 const points=new Set(scope.review.units.find(item=>item.unit_id===id)?.point_checks
  ?.filter(point=>point.repair_owner==='group_playback').map(point=>point.point_id));
 const segments=new Set([...unit.original_segment_ids,...unit.explanation_segment_ids]);
 const definitions=breakdown.points.filter(point=>points.has(point.point_id));
 definitions.forEach(point=>point.segment_ids.forEach(segment=>segments.add(segment)));
 return digestValue({original:originalPlaybackRanges(breakdown,unit),explanation:[...unit.explanation_segment_ids].sort(),
  revisits:unit.revisits,placement:unit.placement,coverage:unit.coverage.filter(item=>points.has(item.point_id)),definitions,
  segments:breakdown.segments.filter(segment=>segments.has(segment.segment_id))});
}

export function lockPlaybackDuringSelection(scope:TeachingRepairScope,doc:ProjectDoc){
 const groups=scope.review.creator_checks?.groups.filter(group=>scope.editable.includes(group.unit_id)
  &&group.checks.some(check=>check.picture_repair==='group_playback'))??[];
 return groups.length?{...scope,playbackLocks:Object.fromEntries(groups.map(({unit_id})=>[unit_id,playbackSelectionMaterial(scope,doc,unit_id)]))}:scope;
}

export function upgradeTeachingRepairScope(scope:TeachingRepairScope,doc:ProjectDoc,revision:string){
 if(!teachingRepairScopeNeedsUpgrade(scope))return scope;
 if(scope.revision!==revision)throw Error(unlocatedTeachingRepair);
 assertTeachingRepairScope(scope,doc);
 return {...scope,groups:currentGroupMaterial(doc,scope.review),blueprintUnits:doc.clipMentorAnalysis!.blueprint.map(unit=>unit.unit_id)};
}

export function assertTeachingRepairScope(scope:TeachingRepairScope,doc:ProjectDoc,drafting=false,partnerEvidence?:NonNullable<ProjectDoc['clipMentorAnalysis']>['evidence'][number]){
 const groups=currentGroupMaterial(doc,scope.review);
 const blueprintUnits=doc.clipMentorAnalysis!.blueprint.map(unit=>unit.unit_id);
 if(groups.length!==scope.groups.length||groups.some((group,index)=>scope.groups[index]?.id!==group.id)
  ||scope.blueprintUnits&&(blueprintUnits.length!==scope.blueprintUnits.length||blueprintUnits.some((id,index)=>scope.blueprintUnits?.[index]!==id)))
  throw Error('分组返修不可改变组数或顺序。');
 for(const [id,before] of Object.entries(scope.playbackLocks??{}))
  if(playbackSelectionMaterial(scope,doc,id)!==before)throw Error('本轮选题返修不可改动另行裁决的播放安排。');
 for(const [index,before] of scope.groups.entries()){
  const after=groups[index];
  if(scope.editable.includes(before.id))continue;
  const pendingDraft=drafting&&scope.pendingDrafts?.includes(before.id);
  if(pendingDraft&&!scope.balance)continue;
  if(before.selection===after.selection&&(pendingDraft||!before.draft||before.draft===after.draft)
   &&(!before.reviewEvidence||before.reviewEvidence===after.reviewEvidence))continue;
  const line=before.lines.find((entry,i)=>digestValue(entry)!==digestValue(after.lines[i]));
  throw Error('第 '+(index+1)+' 组 '+before.id+(line?.id?' '+line.id:'')+' 已冻结，口播、画面或证据发生变化。');
 }
 if(!drafting&&scope.balance?.frozenSelection&&scope.balance.frozenSelection!==selectionWithoutBalance(doc))
  throw Error('整片主次返修不可改动已通过的组、教学点或画面窗。');
 if(scope.balance&&scope.balance.basis!==balanceEvidence(doc)){
  const added=doc.clipMentorAnalysis!.evidence.at(-1);
  const binding=drafting&&partnerEvidence&&added&&digestValue(added)===digestValue(partnerEvidence);
  if(!binding||scope.balance.basis!==balanceEvidence(doc,true))throw Error('整片主次返修不可改写原片证据。');
 }
 const frozenSource=scope.mainArbitration??scope.groupPlayback;
 if(frozenSource&&(frozenSource.sourceBasis!==frozenSourceBasis(doc,frozenSource.sourceEvidenceCount)
  ||doc.clipMentorAnalysis!.evidence.slice(frozenSource.sourceEvidenceCount).some(entry=>entry.kind!=='source_frame')))
  throw Error('重排不可改动原片段落、原话和事实依据。');
 if(scope.groupPlayback)assertGroupPlaybackMain(scope.groupPlayback,doc.clipMentorAnalysis!.source_breakdown!.units);
 const delivery=scope.delivery??(scope.mainArbitration?digestValue([]):undefined);
 if(scope.shared!==repairSharedMaterial(doc,!!scope.balance||!!scope.mainArbitration)||delivery!==undefined&&delivery!==digestValue(deliverySectionsFromDoc(doc)))
  throw Error('分组返修不可改动共同素材、片头或片尾。');
}

export function unreviewedTeachingDependencies(scope:TeachingRepairScope,revision:string,affected:readonly string[]=[]){
 const previouslyReviewed=scope.revision===revision?scope.reviewedOnRevision??[]:[];
 return affected.filter(id=>!scope.reviewUnits.includes(id)&&!previouslyReviewed.includes(id));
}

export function writableTeachingUnits(scope:TeachingRepairScope,drafting=false){
 if(scope.groupPlayback||scope.mainArbitration)return scope.editable;
 return scope.groups.filter(group=>scope.editable.includes(group.id)||drafting&&scope.pendingDrafts?.includes(group.id)||!group.draft).map(group=>group.id);
}

function mainSelectionChanged(before:TeachingRepairScope['groups'][number]|undefined,after:TeachingRepairScope['groups'][number]){
 return before?.selectionDecision!==after.selectionDecision||before?.playbackSelection!==after.playbackSelection;
}

export function assertTeachingRepairProgress(scope:TeachingRepairScope,doc:ProjectDoc,stage:TeachingRepairScope['stage'],boundMainPoint?:string){
 if(stage==='blueprint'&&!scope.blueprintFollowup&&(scope.groupPlayback||scope.mainArbitration)){
  if(pendingSelectionRepair(scope,doc).length)throw Error(scope.groupPlayback
   ?'组内重排没有改变已登记的播放或教学职责。':'teaching_baseline_repair_no_progress: 整片主讲没有改变。');
  return;
 }
 const groups=currentGroupMaterial(doc,scope.review);
 if(scope.blueprintFollowup){
  if(stage==='copy_review'&&!groups.some((group,index)=>scope.editable.includes(group.id)
   &&group.content!==scope.groups[index]?.content))
   throw Error('teaching_final_narration_repair_no_progress: 本轮点名的蓝图内容未改变。');
  return;
 }
 if(scope.groupPlayback){
  if(scope.groups.some((before,index)=>{
   const after=groups[index];
   return scope.editable.includes(before.id)&&before.playedPicture===after?.playedPicture
    &&(before.coverageRoles===after.coverageRoles||before.spokenText===after.spokenText);
  }))throw Error('teaching_final_narration_repair_no_progress: 组内重排没有兑现到实际播放或讲解。');
  return;
 }
 if(scope.mainArbitration){
  const binding=scope.mainArbitration.binding;
  if(binding&&binding.pointId!==boundMainPoint)throw Error(unlocatedTeachingRepair);
  const changed=scope.groups.some((before,index)=>{
   const after=groups[index];
   return scope.editable.includes(before.id)&&(before.spokenText!==after?.spokenText||before.playedPicture!==after?.playedPicture);
  });
  const priorPoint=scope.priorSelection?.review.whole_film?.main_point_id;
  const mainChanged=priorPoint&&boundMainPoint&&boundMainPoint!==priorPoint;
  const promoted=binding&&mainChanged?mainTeachingGroup(doc.clipMentorAnalysis!.source_breakdown!.units,binding.pointId)?.unitId:undefined;
  const previousMain=scope.mainArbitration.previousMainUnitId;
  const bridge=promoted&&previousMain!==promoted?groups.find(group=>group.id===previousMain):undefined;
  if(bridge&&bridge.lines.flatMap(line=>firstCopySpokenSentences(line.text??'')).length>bridgeCopyMaxSentences)
   throw Error('teaching_final_narration_repair_no_progress: 原主讲组转为承接后只保留一句讲解。');
  if(!changed&&!mainChanged)
   throw Error('teaching_final_narration_repair_no_progress: 整片主讲重裁没有改变主讲或实际讲解。');
  if(scope.groups.some((before,index)=>{
   const after=groups[index];
   if(before.id===promoted&&before.spokenText===after?.spokenText&&before.playedPicture===after?.playedPicture)return true;
   return scope.editable.includes(before.id)&&before.spokenText&&before.spokenText===after?.spokenText
    &&(before.coverageRoles!==after.coverageRoles||before.selectionDecision!==after.selectionDecision);
  }))throw Error('teaching_final_narration_repair_no_progress: 整片重裁仍沿用改选前的口播。');
  return;
 }
 if(scope.balance&&stage==='blueprint'&&doc.clipMentorAnalysis?.source_breakdown?.creator_quality?.balance.trim()===scope.balance.before.trim())
  throw Error('teaching_baseline_repair_no_progress: 整片主次未改变。');
 const unchanged=scope.groups.find((before,index)=>{
  const after=groups[index];
  return scope.editable.includes(before.id)&&before.selection===after?.selection
   &&(stage==='blueprint'||before.content===after.content
    &&(!before.evidenceContent||before.evidenceContent===after.evidenceContent)
    &&(!before.reviewEvidence||before.reviewEvidence===after.reviewEvidence));
 });
 if(unchanged)throw Error('teaching_final_narration_repair_no_progress: 第 '+(scope.groups.indexOf(unchanged)+1)+' 组 '+unchanged.id+' 的返修内容未改变，已停止复审。');
}

export function pendingSelectionRepair(scope:TeachingRepairScope,doc:ProjectDoc){
 const current=currentGroupMaterial(doc,scope.review);
 if(scope.groupPlayback)return scope.groups.filter((before,index)=>scope.editable.includes(before.id)
  &&before.playbackSelection===current[index]?.playbackSelection).map(group=>group.id);
 if(scope.mainArbitration){
  const changed=current.some((group,index)=>scope.editable.includes(group.id)&&mainSelectionChanged(scope.groups[index],group));
  const balance=doc.clipMentorAnalysis?.source_breakdown?.creator_quality?.balance;
  return changed||words(balance)!==words(scope.mainArbitration.balanceBefore)?[]:['整片主讲'];
 }
 const pending=scope.groups.filter((before,index)=>scope.editable.includes(before.id)
  &&current[index]?.selection===before.selection).map(group=>group.id);
 if(scope.balance&&doc.clipMentorAnalysis?.source_breakdown?.creator_quality?.balance.trim()===scope.balance.before.trim())
  pending.push('整片主次');
 return pending;
}

function selectionRepairFields(scope:TeachingRepairScope){
 if(scope.groupPlayback)return ['units'];
 if(scope.mainArbitration)return ['units','creator_quality'];
 return [...(scope.editable.length?['units','points','segments']:[]),...(scope.balance?['creator_quality']:[])];
}

function selectionRepairInstruction(scope:TeachingRepairScope){
 return '用 set_source_breakdown 提交 record 中的局部改动。允许字段为 '+selectionRepairFields(scope).join('、')+'。'
  +(scope.editable.length?'units 只交待修组 '+scope.editable.join('、')+'。':'')
  +(scope.groupPlayback?'只为点名组重排镜头或改成画面承接，沿用整片主讲、其他组和原片证据。'
    :scope.mainArbitration?'按原判重排现有组的教学职责和播放，沿用原片段落及证据。全片说明写入 creator_quality.balance。'
    :(scope.editable.length?'points 和 segments 只交改动的行，未改可省。改动现行教学点时填 change_reason。':'')
      +(scope.balance?'整片只改 creator_quality.balance。':''))
  +'其余内容由宿主继承。回执仍列有待改项时，完成这些项再结束。';
}

export function selectionRepairSchema(schema:AgentToolSchema,scope:TeachingRepairScope):AgentToolSchema{
 const input=schema.input_schema;
 const fields=input.properties??{};
 const original=fields.record as {properties?:Record<string,unknown>}|undefined;
 const properties:Record<string,unknown>={};
 for(const name of selectionRepairFields(scope)){
  properties[name]=name==='creator_quality'
   ?{type:'object',properties:{balance:{type:'string',minLength:1}},required:['balance'],additionalProperties:false}
   :original?.properties?.[name]??{type:'array',items:{type:'object'}};
 }
 const repairRecord={type:'object',properties,minProperties:1,additionalProperties:false};
 const description=selectionRepairInstruction(scope);
 if(!scope.editable.length)return {...schema,description,input_schema:{...input,properties:{
  ...fields,action:{type:'string',enum:['set_source_breakdown']},record:repairRecord,
 }}};
 return {...schema,description,input_schema:{...input,properties:{...fields,record:{...original,description}},
  allOf:[...(Array.isArray(input.allOf)?input.allOf:[]),{
   if:{required:['action'],properties:{action:{const:'set_source_breakdown'}}},
   then:{required:['record'],properties:{record:repairRecord}},
  }]}};
}

/** The analysis tool still publishes one complete source breakdown. An author
 * repairing one group supplies only that group's rows; the host keeps the rest. */
export function mergeTeachingRepairBreakdown(scope:TeachingRepairScope,doc:ProjectDoc,record:Record<string,unknown>){
 const prior=doc.clipMentorAnalysis!.source_breakdown!;
 const allowed=selectionRepairFields(scope);
 const invalid=Object.keys(record).find(field=>!allowed.includes(field));
 if(invalid)throw Error('本轮不能写入 record.'+invalid+'。'+selectionRepairInstruction(scope));
 let film=prior.creator_quality;
 if((scope.balance||scope.mainArbitration)&&Object.hasOwn(record,'creator_quality')){
  const patch=record.creator_quality;
  if(!film||!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('请提交 creator_quality.balance。');
  const fields=patch as Record<string,unknown>;
  if(typeof fields.balance!=='string'||!fields.balance.trim()||Object.entries(fields).some(([k,v])=>k!=='balance'
   &&(!Object.hasOwn(film!,k)||v!==film![k as keyof typeof film])))throw Error('整片只允许修改主次，片头和其他字段已冻结。');
  film={...film,balance:fields.balance.trim()};
 }
 const rows=(name:string,id:string)=>{
  const value=Object.hasOwn(record,name)?record[name]:[];
  if(!Array.isArray(value)||value.some(item=>!item||typeof item!=='object'||typeof item[id]!=='string')
   ||new Set(value.map(item=>item[id])).size!==value.length)throw Error('请核对 record.'+name+'，每行须包含唯一的 '+id+'。');
  return value as Record<string,unknown>[];
 };
 const units=rows('units','unit_id'),points=rows('points','point_id'),segments=rows('segments','segment_id');
 if(!scope.balance&&!scope.mainArbitration&&!units.length||units.some(unit=>!scope.editable.includes(String(unit.unit_id))))throw Error('分组返修只能提交待修组选题。');
 const locked=prior.units.filter(unit=>!scope.editable.includes(unit.unit_id));
 const lockedPoints=new Set(locked.flatMap(unit=>unit.coverage.map(coverage=>coverage.point_id)));
 const lockedSegments=new Set([...locked.flatMap(unit=>[...unit.original_segment_ids,...unit.explanation_segment_ids]),
  ...prior.points.filter(point=>lockedPoints.has(point.point_id)).flatMap(point=>point.segment_ids)]);
 if(points.some(point=>lockedPoints.has(String(point.point_id)))||segments.some(segment=>lockedSegments.has(String(segment.segment_id))))
  throw Error('分组返修不可改动通过组所用的教学点或证据窗。');
 const pointIds=new Set(units.flatMap(unit=>Array.isArray(unit.coverage)?unit.coverage.map(entry=>entry?.point_id):[]));
 const segmentIds=new Set([...units.flatMap(unit=>[unit.original_segment_ids,unit.explanation_segment_ids].flat()),
  ...points.flatMap(point=>Array.isArray(point.segment_ids)?point.segment_ids:[])]);
 if(points.some(point=>!pointIds.has(point.point_id))||segments.some(segment=>!segmentIds.has(segment.segment_id)))
  throw Error('分组返修只可登记本次待修组实际引用的教学点与证据窗。');
 const merge=(existing:object[],changed:Record<string,unknown>[],id:string)=>{
  const changes=new Map(changed.map(item=>[item[id],item]));
  const original=existing.map(item=>{
   const key=(item as Record<string,unknown>)[id];
   const replacement=changes.get(key);
   changes.delete(key);
   return replacement??item;
  });
  return [...original,...changes.values()];
 };
 if(scope.balance&&!units.length&&film?.balance===prior.creator_quality?.balance)throw Error('整片主次未改变。');
 const nextUnits=merge(prior.units,units,'unit_id') as typeof prior.units;
 if(scope.groupPlayback)assertGroupPlaybackMain(scope.groupPlayback,nextUnits);
 return {...prior,...(scope.balance||scope.mainArbitration?{creator_quality:film}:{}),units:nextUnits,points:merge(prior.points,points,'point_id'),
  segments:merge(prior.segments,segments,'segment_id')};
}

export function repairReflectionInput(scope:TeachingRepairScope,doc:ProjectDoc,drafting=false,decisionFor?:(id:string)=>string|undefined){
 const creatorIssues=creatorReviewIssues(scope.review.creator_checks,true);
 const editable=drafting?[...new Set([...scope.editable,...scope.pendingDrafts??[]])]:scope.editable;
 const exampleReview=scope.review.units.find(unit=>unit.status==='ok'&&!scope.reviewUnits.includes(unit.unit_id)
  &&!editable.includes(unit.unit_id)
  &&!scope.review.narration_checks?.some(check=>check.unit_id===unit.unit_id&&check.status!=='ok')
  &&!creatorIssues.some(issue=>issue.key.startsWith(unit.unit_id+':')));
 const example=scope.groups.find(group=>group.id===exampleReview?.unit_id);
 return {
  groups:editable.map(id=>({unitId:id,findings:scope.findings.filter(item=>item.unitId===id).map(item=>item.reason),
   ...(!drafting&&scope.stage==='blueprint'?{failedChecks:scope.review.creator_checks?.groups.find(group=>group.unit_id===id)?.checks
    .filter(check=>check.status==='fix'&&!(scope.playbackLocks?.[id]&&check.picture_repair==='group_playback'))
    .map(({question,answer})=>({question,answer}))}:{}),
   lines:scope.groups.find(group=>group.id===id)?.lines,
   decision:decisionFor?.(id)??doc.clipMentorAnalysis?.source_breakdown?.units.find(unit=>unit.unit_id===id)?.teaching_selection?.decision})),
  ...(example&&exampleReview?{passedExample:{unitId:example.id,lines:example.lines,reason:exampleReview.reason,
   decision:decisionFor?.(example.id)??doc.clipMentorAnalysis?.source_breakdown?.units.find(unit=>unit.unit_id===example.id)?.teaching_selection?.decision}}:{}),
  ...(scope.balance&&!drafting?{filmBalance:{current:scope.balance.before,reason:scope.balance.reason,contextUnits:scope.balance.contextUnits}}:{}),
  instruction:scope.stage==='blueprint'&&!drafting?selectionRepairInstruction(scope):'逐组对照一处通过和一处退回，先用一两句话说明证据、口播或画面为什么产生差异，再修本组。把反思写在现有工具调用的 reason 或最终说明。反思不参与放行。已通过的组及片头片尾锁定。若通过组尚无首稿，按冻结的选题首次写稿。'
 };
}

export function scopedReviewFrames<T extends Frame>(retained:readonly T[],fresh:readonly T[],scope:TeachingRepairScope){
 return [...fresh,...retained.filter(frame=>!scope.reviewUnits.includes(frame.unit))]
  .map((frame,index)=>({...frame,index:index+1}));
}
