import {pictureRepairCoverage,pictureRepairFindings} from './production-decisions';
import {previewAlignmentFindingKeys} from './preview-review';
import {productionRepairRecord,readProductionRepairContext,updateProductionRepair,
 type ProductionRepairContext} from './production-repair-state';

export function lastAttemptedPictureIssue(context:ProductionRepairContext|undefined){
 const history=context?.history;
 return history&&Object.hasOwn(history,'last_picture_repair_issue')
  ?history.last_picture_repair_issue:context?.diagnostics?.blueprint_structure_issue;
}

/** A new repair replaces its stage diagnostics and carries forward only live obligations and attempt history. */
export function productionRepairContext(previous:ProductionRepairContext|undefined,artifact:Record<string,unknown>){
 const current=readProductionRepairContext(artifact);
 const active=current.activeRepair, prior=previous?.activeRepair;
 const history=current.history, priorHistory=previous?.history;
 const pending=active?.repair??prior?.pending_review_repair??prior?.repair;
 const issue=current.diagnostics?.blueprint_structure_issue;
 const last=lastAttemptedPictureIssue(previous);
 const coverage=[...new Set([
  ...(priorHistory?.picture_repair_coverage??[]),...pictureRepairCoverage(last),...pictureRepairCoverage(issue),
 ])];
 const pictureIssue=pictureRepairFindings(issue).length?issue:last;
 const previewFindings=previewAlignmentFindingKeys(current.diagnostics?.receipt);
 const priorPreviewFindings=previewFindings.length?previewFindings:priorHistory?.preview_alignment_findings;
 const creatorSeen=history?.creator_quality_seen??priorHistory?.creator_quality_seen;
 const arbitration=history?.teaching_main_arbitration??priorHistory?.teaching_main_arbitration;
 const playback=history?.teaching_playback_replan??priorHistory?.teaching_playback_replan;
 const rebuild=active?.teaching_rebuild??prior?.teaching_rebuild;
 const scope=active?.teaching_repair_scope??prior?.teaching_repair_scope;
 const narrationDigest=active?.narration_repair_digest??prior?.narration_repair_digest;
 const finalFeedback=active?.final_feedback??prior?.final_feedback;
 const nextHistory={
  ...(creatorSeen?{creator_quality_seen:creatorSeen}:{}),
  ...(priorPreviewFindings?{preview_alignment_findings:priorPreviewFindings}:{}),
  ...(coverage.length?{picture_repair_coverage:coverage}:{}),
  ...(pictureIssue?{last_picture_repair_issue:pictureIssue}:{}),
  ...(arbitration?{teaching_main_arbitration:arbitration}:{}),
  ...(playback?{teaching_playback_replan:playback}:{}),
 };
 const nextActive={
  ...(prior?.audio_picture_repair?{audio_picture_repair:prior.audio_picture_repair}:{}),
  ...(pending?{pending_review_repair:pending}:{}),
  ...(rebuild?{teaching_rebuild:rebuild}:{}),
  ...(scope?{teaching_repair_scope:scope}:{}),
  ...(narrationDigest?{
   narration_repair_digest:narrationDigest,
   narration_repair_findings:active?.narration_repair_findings??prior?.narration_repair_findings,
   narration_repair_scope:active?.narration_repair_scope??prior?.narration_repair_scope,
  }:{}),
  ...(finalFeedback?{final_feedback:finalFeedback}:{}),
 };
 return updateProductionRepair(current,{
  ...(Object.keys(nextActive).length?{activeRepair:nextActive}:{}),
  ...(Object.keys(nextHistory).length?{history:nextHistory}:{}),
  ...(creatorSeen?{diagnostics:{
   creator_quality_findings:current.diagnostics?.creator_quality_findings??previous?.diagnostics?.creator_quality_findings,
  }}:{}),
 });
}

export function rejectedRepairContext(previous:ProductionRepairContext|undefined,artifact:Record<string,unknown>){
 // A rejected proposal can explain the stop. Its reserved repair choices did not run.
 const {teaching_repair_scope:_scope,teaching_main_arbitration:_main,teaching_playback_replan:_playback,
  creator_quality_seen:_seen,narration_repair_digest:_digest,narration_repair_scope:_narrationScope,...diagnostics}=artifact;
 return readProductionRepairContext({
  ...(previous&&productionRepairRecord(previous)),
  ...diagnostics,
  ...(pictureRepairFindings(artifact.blueprint_structure_issue).length
   ?{last_picture_repair_issue:lastAttemptedPictureIssue(previous)??null}:{}),
 });
}
