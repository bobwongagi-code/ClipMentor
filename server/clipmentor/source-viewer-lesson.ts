import {isDeepStrictEqual} from 'node:util';
import {sourceTeachingCriterion, type SourceTeachingCriterion} from '../../shared/clipmentor-handoff';
import type {ProjectDoc} from '../../src/editor/types';
import type {ProductionTask} from './production-task';
import corrections from './source-lesson-corrections.json';

// Only migrate the exact superseded registration. A later editor's changes take precedence.
export function applyIntakeLessonCorrection(declaration: SourceTeachingCriterion): SourceTeachingCriterion {
  if (!('guidance' in declaration)) return declaration;
  const guidance = declaration.guidance.map(item => {
    const correction = corrections.find(entry =>
      entry.sourceHash === declaration.source.sha256 && isDeepStrictEqual(entry.previous, item));
    return correction ? {...item, ...correction.updated} : item;
  });
  return {...declaration, guidance};
}

function registeredCorrections(doc: ProjectDoc, task: Pick<ProductionTask, 'input'>) {
  const source = doc.clipMentorAnalysis?.source;
  if (!source?.sourceContentHash || source.asset_id !== task.input.sourceAssetId) return [];
  const bound = doc.assets.some(asset => asset.kind === 'video' && asset.id === source.asset_id
    && asset.sourceContentHash === source.sourceContentHash);
  const declaration = sourceTeachingCriterion(task.input.doneCriteria ?? []);
  if (!bound || !declaration || !('guidance' in declaration) || declaration.source.assetId !== source.asset_id
    || declaration.source.sha256 !== source.sourceContentHash) return [];
  return corrections.filter(entry => entry.sourceHash === declaration.source.sha256
    && declaration.guidance.some(item => isDeepStrictEqual(item, {...entry.previous, ...entry.updated})));
}

export function replacesSpokenReference(doc: ProjectDoc, task: Pick<ProductionTask, 'input'>, revision: string, decisionId: string) {
  return registeredCorrections(doc, task).some(entry =>
    entry.previousVersion === revision && entry.previous.confirmedDecisionId === decisionId);
}

/** Read an older analysis under the decision frozen for the new intake.
 * Freshly authored points and the project on disk retain their own evidence and wording. */
export function currentSpokenTeaching(doc: ProjectDoc, task: Pick<ProductionTask, 'input'>): ProjectDoc {
  const analysis = doc.clipMentorAnalysis;
  const baseline = analysis?.source_breakdown;
  if (!analysis || !baseline) return doc;
  const active = registeredCorrections(doc, task);
  if (!active.length) return doc;

  const points = baseline.points.slice();
  const units = baseline.units.map(unit => {
    const selection = unit.teaching_selection;
    const quality = selection?.creator_quality;
    if (!selection || !quality) return unit;
    const correction = active.find(entry => entry.previous.confirmedDecisionId === quality.confirmed_decision_id
      && entry.supersededAnalysis.decision === selection.decision);
    if (!correction) return unit;
    const index = points.findIndex(point => point.role === 'primary'
      && point.teaching_question === correction.supersededAnalysis.question
      && unit.coverage.some(link => link.point_id === point.point_id && link.treatment === 'explain'));
    if (index < 0) return unit;
    const point = points[index];
    if (baseline.units.some(other => other !== unit && other.coverage.some(link => link.point_id === point.point_id))) return unit;

    const {updated, buyerQuestion, decision, omissionLoss} = correction;
    points[index] = {...point, buying_concern: buyerQuestion, teaching_question: updated.text};
    return {...unit, teaching_selection: {...selection, decision, first_glance: updated.narrationRelationship, omission_loss: omissionLoss,
      creator_quality: {...quality, next_decision: decision, narration_why: updated.narrationRelationship}}};
  });
  return {...doc, clipMentorAnalysis: {...analysis, source_breakdown: {...baseline, units, points}}};
}
