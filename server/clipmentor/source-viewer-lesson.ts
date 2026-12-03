import {isDeepStrictEqual} from 'node:util';
import {sourceTeachingCriterion, type SourceTeachingCriterion, type SourceTeachingGuidance} from '../../shared/clipmentor-handoff';
import {primarySpokenPoints} from '../../src/clipmentor/teaching-selection';
import type {SourceBreakdown} from '../../src/clipmentor/source-breakdown';
import type {ProjectDoc} from '../../src/editor/types';
import type {ProductionTask} from './production-task';
import corrections from './source-lesson-corrections.json';

type Unit = SourceBreakdown['units'][number];
type Point = SourceBreakdown['points'][number];
export type ReviewTeachingGoal = {decision:string; takeaway:string};
export const pendingReviewTeachingGoal:ReviewTeachingGoal = {decision:'本组教学目标待核对', takeaway:''};
type Task = {input: Pick<ProductionTask['input'], 'sourceAssetId'|'doneCriteria'> & {
  blueprintGeneration?: Pick<NonNullable<ProductionTask['input']['blueprintGeneration']>,'spokenReview'>
}};

// An intake migration may update only the exact prior editor registration.
export function applyIntakeLessonCorrection(declaration: SourceTeachingCriterion): SourceTeachingCriterion {
  if (!('guidance' in declaration)) return declaration;
  const guidance = declaration.guidance.map(item => {
    const correction = corrections.find(entry =>
      entry.sourceHash === declaration.source.sha256 && isDeepStrictEqual(entry.previous, item));
    return correction ? {...item, ...correction.updated} : item;
  });
  return {...declaration, guidance};
}

function boundGuidance(doc: ProjectDoc, task?: Task) {
  const source = doc.clipMentorAnalysis?.source;
  if (!task || !source?.sourceContentHash || source.asset_id !== task.input.sourceAssetId) return;
  const declaration = sourceTeachingCriterion(task.input.doneCriteria ?? []);
  if (!declaration || !('guidance' in declaration) || declaration.source.assetId !== source.asset_id
    || declaration.source.sha256 !== source.sourceContentHash) return;
  if (doc.assets.some(asset => asset.kind === 'video' && asset.id === source.asset_id
    && asset.sourceContentHash === source.sourceContentHash)) return declaration;
}

export function replacesSpokenReference(doc: ProjectDoc, task: Task, revision: string, decisionId: string) {
  const declaration = boundGuidance(doc, task);
  if (!declaration) return false;
  const current = declaration.guidance.find(item => item.confirmedDecisionId === decisionId && item.category === 'teaching_decision');
  return !!current && corrections.some(entry => entry.sourceHash === declaration.source.sha256 && entry.previousVersion === revision
    && entry.previous.confirmedDecisionId === decisionId && current.text !== entry.previous.text);
}

/** A read view. A shared source point may have different teaching purposes in different groups. */
export function spokenTeachingView(original: ProjectDoc, task?: Task) {
  const analysis = original.clipMentorAnalysis;
  const baseline = analysis?.source_breakdown;
  const declaration = boundGuidance(original, task);
  const goals = new Map<string, {guidance: SourceTeachingGuidance; buyerQuestion?: string}>();
  const reviewGoals = new Map<string, ReviewTeachingGoal>();
  const units = baseline?.units.map(unit => {
    const selection = unit.teaching_selection, quality = selection?.creator_quality;
    if (!selection || !quality?.confirmed_decision_id || !declaration) return unit;
    const guidance = declaration.guidance.find(item => item.category === 'teaching_decision'
      && item.confirmedDecisionId === quality.confirmed_decision_id);
    if (!guidance) return unit;
    const edit = corrections.find(entry => entry.sourceHash === declaration.source.sha256
      && isDeepStrictEqual(guidance, {...entry.previous, ...entry.updated}));
    if (!edit && task?.input.blueprintGeneration?.spokenReview !== 'three-layers-v5') return unit;
    if (edit) reviewGoals.set(unit.unit_id, {decision:edit.decision, takeaway:edit.reviewTakeaway});
    else if (!corrections.some(entry=>entry.sourceHash===declaration.source.sha256 && isDeepStrictEqual(entry.previous,guidance))) {
      // Only reuse wording already presented to readers for this decision. Never expose the author's brief.
      const decision=selection.decision===guidance.text ? selection.decision : undefined;
      const takeaway=selection.first_glance===guidance.narrationRelationship ? selection.first_glance : undefined;
      reviewGoals.set(unit.unit_id,decision ? {decision,takeaway:takeaway ?? ''} : pendingReviewTeachingGoal);
    }
    goals.set(unit.unit_id, {guidance, buyerQuestion:edit?.buyerQuestion});
    const purpose = guidance.narrationRelationship ?? guidance.text;
    return {...unit, teaching_selection:{...selection, decision:edit?.decision ?? selection.decision, first_glance:purpose,
      omission_loss:edit?.omissionLoss ?? selection.omission_loss, creator_quality:{...quality,next_decision:guidance.text,narration_why:purpose}}};
  });
  const doc = goals.size && analysis && baseline && units
    ? {...original, clipMentorAnalysis:{...analysis,source_breakdown:{...baseline,units}}} : original;
  function pointFor(unit:Unit, point:Point):Point {
    const goal = goals.get(unit.unit_id);
    if (!goal || point.role !== 'primary' || !unit.coverage.some(c => c.point_id === point.point_id && c.treatment === 'explain')) return point;
    return {...point, buying_concern:goal.buyerQuestion ?? point.buying_concern, teaching_question:goal.guidance.text};
  }
  return {doc,pointFor,reviewGoals,decisionFor:(unitId:string) => goals.get(unitId)?.guidance.text,primaryPoints(unit:Unit) {
    return baseline ? primarySpokenPoints(baseline,unit).map(point => pointFor(unit,point)) : [];
  }};
}
