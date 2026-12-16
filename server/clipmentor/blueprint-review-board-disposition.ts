import {visualOnlyTeachingUnit} from '../../src/clipmentor/source-breakdown';
import type {ProjectDoc} from '../../src/editor/types';
import {blueprintNotices} from '../../shared/clipmentor-review-feedback';
import {digestValue} from '../agent-runs/store-values';
import type {ProductionTask} from './production-task';
import {array,object,string} from './blueprint-review-board-human-context';

export function candidateTeachingReview(task:ProductionTask,revision:string){
  if(task.projectRevision!==revision||task.completed.blueprint?.artifact.revision!==revision)return;
  const published=task.completed.blueprint.artifact;
  const publishedDigest=published.authorSelfCheck?published.teaching_baseline_digest:undefined;
  const pendingDigest=task.repairContext?.diagnostics?.revision===revision?task.repairContext.diagnostics?.teaching_baseline_digest:undefined;
  const epoch=`copy_review:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:teaching-baseline:`;
  const matches=Object.entries(task.effects).flatMap(([key,effect])=>{
    if(!key.startsWith('copy_review:')||effect.kind!=='model')return [];
    const locator={operationId:effect.operationId,effectKey:key};
    if(effect.status==='completed'){
      const result=effect.result as {digest?:string;runId?:string;visualBinding?:{revision?:string}}|undefined;
      return result?.digest&&result.runId===effect.operationId&&key.endsWith(':teaching-baseline:'+result.digest)
        &&(!result.visualBinding||result.visualBinding.revision===revision)
        ?[{...locator,digest:result.digest,current:key.startsWith(epoch)
          &&(result.visualBinding?.revision===revision||task.repairContext?.diagnostics?.revision===revision),completed:true}]:[];
    }
    if(!key.startsWith(epoch))return [];
    const submission=effect.submission as {narrationSubject?:string;visualBinding?:{revision?:string;baselineDigest?:string;frames?:unknown[]}}|undefined;
    const binding=submission?.visualBinding;
    if(binding?.revision!==revision||typeof binding.baselineDigest!=='string'||!Array.isArray(binding.frames))return [];
    const submissionDigest=digestValue({baselineDigest:binding.baselineDigest,narrationSubject:submission?.narrationSubject,visualBinding:binding});
    return key===epoch+submissionDigest?[{...locator,digest:submissionDigest,current:true,completed:false}]:[];
  });
  // A targeted review can supersede a completed review on this exact revision.
  // Only follow an explicit parent link; two independent answers remain ambiguous.
  const candidates=matches.filter(match=>match.current);
  const parents=new Set(candidates.filter(match=>match.completed).map(match=>
    (task.effects[match.effectKey].result as {previousReview?:string}).previousReview).filter(Boolean));
  const current=candidates.filter(match=>!parents.has(match.operationId));
  const digest=task.status==='blocked'?pendingDigest??publishedDigest:publishedDigest??pendingDigest;
  const preferred=task.status==='blocked'&&current.length?current
    :typeof digest==='string'?matches.filter(match=>match.completed&&match.digest===digest):current;
  if(preferred.length===1){
    const [{operationId,digest,effectKey,completed}]=preferred;
    const result=completed?task.effects[effectKey].result as {review?:unknown;narrationSubject?:string;visualBinding?:{revision?:string;baselineDigest?:string;frames?:unknown[]}}:undefined;
    const binding=result?.visualBinding;
    const frames=binding?.revision===revision&&Array.isArray(binding.frames)&&digest===digestValue({
      baselineDigest:binding.baselineDigest,narrationSubject:result?.narrationSubject,visualBinding:binding
    })?binding.frames:undefined;
    return {operationId,digest,effectKey,judgment:result?.review,frames};
  }
}

export type GroupReviewDisposition={
 level:'red'|'yellow'|'green';
 message:string;
 takeaway?:string;
};

type GroupInput={
 unitId:string; lineIds:readonly string[]; review:unknown;
 pendingPicture?:boolean; frameEvidence?:readonly unknown[]; visualOnly?:boolean;
 selfCheckIssues?:unknown;
};

export function humanGroupReviewDisposition(input:GroupInput):GroupReviewDisposition {
 const red=(message:string):GroupReviewDisposition=>({level:'red',message});
 const review=object(input.review);
 const unit=array(review.units).map(object).find(item=>item.unit_id===input.unitId);
 const groups=array(object(review.creator_checks).groups).map(object);
 const group=groups.find(item=>item.unit_id===input.unitId);
 const purePicture=input.visualOnly&&!input.lineIds.length;
 if(!unit||!group||!input.lineIds.length&&!purePicture)return red('本版口播和画面还待核对。');
 const checks=array(group.checks).map(object);
 const picture=checks.find(check=>check.question==='picture_support');
 const teaching=checks.find(check=>check.question==='teaching_readback');
 const boundary=checks.find(check=>check.question==='evidence_boundary');
 const missing=(check:typeof picture)=>!check||check.status!=='ok';
 const pendingSelfCheck=array(input.selfCheckIssues).map(object).some(issue=>{
   if(issue.status==='ok')return false;
   const locations=array(issue.text_locations).map(object);
   return !locations.length||locations.some(location=>location.owner===input.unitId);
 });
 if(pendingSelfCheck)return red('本版有待修正的内容，核清对应位置后再确认。');
 const points=array(unit.point_checks).map(object);
 if(unit.status!=='ok'||points.some(check=>check.status!=='ok')||purePicture&&!points.length)
   return red('本组教法还需与当前口播对照。');
 if(input.pendingPicture||missing(picture))return red('请先核准讲到这一处时能看到的画面。');
 if(missing(boundary)||array(boundary?.pending_claims).length||
    array(boundary?.claim_checks).map(object).some(c=>c.status!=='ok'||c.verdictValidity!=='valid'))
   return red('有一句口播的原片依据仍待核对。');
 if(missing(teaching)||!string(teaching?.answer).trim())
   return red('本版还需讲清达人下一条能采用的具体做法。');
 const frame=Number.isSafeInteger(picture?.frame_index)?object(input.frameEvidence?.[Number(picture!.frame_index)-1]):undefined;
 if(!frame||frame.unit!==input.unitId||frame.contextOnly||!Number.isFinite(frame.seconds)||
    !purePicture&&(!input.lineIds.includes(string(picture?.line_id))||!array(frame.lineIds).includes(picture?.line_id)))
   return red('本句对应的画面待核对。');
 if(checks.some(check=>check.status!=='ok'||(check.line_id&&!input.lineIds.includes(string(check.line_id))))||
    array(review.narration_checks).map(object).some(check=>check.unit_id===input.unitId&&check.status!=='ok')||
    array(review.confirmed_teaching_checks).map(object).some(check=>check.unit_id===input.unitId&&check.status!=='covered')||
    (object(group.analogy).status&&object(group.analogy).status!=='ok'&&!object(group.analogy).reference_only))
   return red('请先核对本组仍需修改的口播或画面。');
 const edits=array(group.spoken_edits).map(object);
 if(edits.some(edit=>edit.kind==='repeat'))return red('请先调整重复说明画面的口播。');
 const takeaway=string(unit.takeaway).trim()||string(teaching!.answer).trim();
 const debate=edits.find(edit=>edit.kind==='listen'&&input.lineIds.includes(string(edit.line_id)));
 if(debate)return {level:'yellow',message:'“'+string(debate.quote)+'”帮助听者读懂了画面。可以保留，也可以改句后重听。',takeaway};
 return {level:'green',message:'可确认本组',takeaway};
}

export function currentGroupReviewDisposition(task:ProductionTask,revision:string,unitId:string,lineIds:readonly string[],
 receipt=candidateTeachingReview(task,revision),doc?:ProjectDoc):GroupReviewDisposition {
 const artifact=task.completed.blueprint?.artifact;
 const analysis=doc?.clipMentorAnalysis;
 const receiptBinding=analysis?.production_copy_review;
 if(analysis?.import_origin==='blueprint_v2'){
  const validation=receiptBinding?.blueprint_validation;
  const pending=task.editorDecisions?.staged;
  if(pending?.revision===revision&&pending.unitId===unitId)return {level:'red',message:blueprintNotices.editorPending};
  if(!validation||validation.light_review==='unavailable'||receiptBinding?.analysis_revision!==analysis.revision
   ||!receiptBinding.units.some(unit=>unit.unit_id===unitId&&unit.verdict==='pass'))
   return {level:'red',message:v2ReviewNotice(doc)??blueprintNotices.reviewMissing};
  return {level:'green',message:validation.editor_units?.includes(unitId)
   ?'本组由编辑改句，仅做文字和时长检查。请确认讲解与画面相符。':'原声、回放窗与口播已完成代码校验，待你确认。'};
 }
 const feedback=task.repairContext?.diagnostics?.revision===revision?task.repairContext?.diagnostics:undefined;
 return humanGroupReviewDisposition({unitId,lineIds,review:receipt?.judgment,frameEvidence:receipt?.frames,
   visualOnly:visualOnlyTeachingUnit(doc?.clipMentorAnalysis?.source_breakdown?.units.find(unit=>unit.unit_id===unitId)),
   pendingPicture:artifact?.revision===revision&&array(artifact.blueprint_picture_review_pending).includes(unitId),
   selfCheckIssues:task.status==='blocked'?feedback?.author_self_check:undefined});
}

// Only the modern editable human board has group decisions. Production children
// and older questionnaires keep the approval contract frozen when they started.
export function usesGroupReviewDisposition(task:ProductionTask){
 const {blueprintGeneration:generation,humanBlueprintReview,panelDelivery}=task.input;
 return !!(humanBlueprintReview&&panelDelivery&&!panelDelivery.audience
   &&generation?.visualReview==='candidate-frames-v1'&&generation.spokenReview==='three-layers-v5');
}

export function v2ReviewNotice(doc?:ProjectDoc){
 const analysis=doc?.clipMentorAnalysis;
 if(analysis?.import_origin!=='blueprint_v2')return;
 const validation=analysis.production_copy_review?.blueprint_validation;
 if(validation && validation.light_review!=='unavailable')return;
 if(validation?.issue==='revision_rejected')return blueprintNotices.reviewRejected;
 if(validation?.issue==='transport')return blueprintNotices.reviewTransport;
 return blueprintNotices.reviewMissing;
}

/** V2 uses the saved document identity, independently of legacy review generations. */
export function requiresPictureChecks(task:ProductionTask,doc:ProjectDoc){
 const {humanBlueprintReview,panelDelivery}=task.input;
 return usesGroupReviewDisposition(task)||!!(humanBlueprintReview&&panelDelivery&&!panelDelivery.audience
  &&doc.clipMentorAnalysis?.import_origin==='blueprint_v2');
}

export function groupProductionHold(groups:ReadonlyArray<{level:GroupReviewDisposition['level'];locked:boolean}>){
 if(!groups.length||groups.some(group=>group.level==='red'))return blueprintNotices.groupCorrection;
 if(groups.some(group=>group.level==='yellow'&&!group.locked))return blueprintNotices.groupChoice;
}
