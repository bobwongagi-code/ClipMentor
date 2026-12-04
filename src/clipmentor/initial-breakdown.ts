import type {AnalysisPoint, AnalysisUnit, ClipMentorAnalysis} from './analysis';
import {breakdownPointEvidence, type SourceBreakdown} from './source-breakdown';

/** Refresh only the host's pre-copy indexes. An author's or reviewer's work owns its own history. */
export function ownsDraftBreakdownIndexes(analysis: ClipMentorAnalysis) {
  if (!analysis.source_breakdown) return !analysis.points.length && !analysis.blueprint.length;
  const ids = new Set([...analysis.points.map(point => point.point_id), ...analysis.blueprint.map(unit => unit.unit_id)]);
  const registeredUnits = new Set(analysis.source_breakdown.units.map(unit => unit.unit_id));
  return !analysis.production_copy_review && !analysis.reviews.length
    && !analysis.audit.some(entry => entry.action === 'revise' && ids.has(entry.target_id))
    && analysis.points.every(point => point.provenance === 'source_breakdown'
      && point.status === 'candidate' && point.review_status === 'pending')
    && analysis.blueprint.every(unit => (registeredUnits.has(unit.unit_id)
      || analysis.points.some(point => point.unit_id === unit.unit_id)) && unit.line_guidance === ''
      && Object.keys(unit).every(key => ['unit_id', 'point_ids', 'intent_zh', 'line_guidance'].includes(key)));
}

/** The first breakdown owns teaching choices. Older readers still need its point and unit indexes. */
export function registerInitialBreakdown(analysis: ClipMentorAnalysis, breakdown: SourceBreakdown) {
  const points: AnalysisPoint[] = [];
  const units: AnalysisUnit[] = [];
  const segments = new Map(breakdown.segments.map(segment => [segment.segment_id, segment]));
  const currentEvidence = new Set(analysis.evidence.filter(evidence => evidence.call_status !== 'failed').map(evidence => evidence.evidence_id));
  const owners = new Map<string, string>();
  for (const unit of breakdown.units) {
    for (const coverage of unit.coverage) {
      if (coverage.treatment !== 'omit' && !owners.has(coverage.point_id)) owners.set(coverage.point_id, unit.unit_id);
    }
  }
  for (const point of breakdown.points) {
    const unitId = owners.get(point.point_id);
    if (!unitId) continue;
    const linked = point.segment_ids.flatMap(id => segments.get(id) ?? []);
    const available = breakdownPointEvidence(breakdown, point.point_id);
    const evidenceIds = point.teaching_basis?.evidence_ids ?? available;
    if (linked.length !== point.segment_ids.length || !linked.length || !evidenceIds.length
      || evidenceIds.some(id => !available.includes(id) || !currentEvidence.has(id)))
      return {error: 'breakdown_point_evidence_unbound', point_id: point.point_id, segment_ids: point.segment_ids,
        next_step: '核对本点的 segment_ids。teaching_basis.evidence_ids 只选这些片段中已登记的有效证据。'};
    points.push({
      point_id: point.point_id, unit_id: unitId,
      source_range_seconds: [Math.min(...linked.map(segment => segment.source_range_seconds[0])),
        Math.max(...linked.map(segment => segment.source_range_seconds[1]))],
      buying_reason_or_function: point.buying_concern, filming_conditions: [...point.filming_conditions],
      evidence_ids: [...evidenceIds], uncertainties: [...new Set(linked.flatMap(segment => segment.unknowns))],
      required: point.importance === 'must_explain', explanation_priority: point.importance,
      status: 'candidate', review_status: 'pending', provenance: 'source_breakdown',
    });
  }
  for (const unit of breakdown.units) {
    const covered = unit.coverage.filter(coverage => coverage.treatment !== 'omit').map(coverage => coverage.point_id);
    const lead = breakdown.points.find(point => covered.includes(point.point_id) && point.role === 'primary')
      ?? breakdown.points.find(point => covered.includes(point.point_id));
    if (!lead) return {error: 'breakdown_unit_without_selected_point', unit_id: unit.unit_id};
    // An old point index has one owning unit. Modern readers use all coverage in the breakdown.
    units.push({unit_id: unit.unit_id, point_ids: covered.filter(id => owners.get(id) === unit.unit_id),
      intent_zh: unit.teaching_selection?.decision ?? lead.teaching_question, line_guidance: ''});
  }
  return {points, units};
}
