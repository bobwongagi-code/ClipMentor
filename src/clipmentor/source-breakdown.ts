import {isCreatorFilmWorksheet, type CreatorFilmWorksheet} from './creator-teaching-quality';
import {deliverySectionsFromDoc,deliveryTimeline,deliveryAudio} from './delivery-sections';
import { isSourceReviewScope, type SourceReviewScope } from './source-alignment';
import {isSourceClosingStatus, type SourceClosingStatus} from '../../shared/clipmentor-handoff';
import type { AnalysisEvidence } from './analysis';
import type { ProjectDoc } from '../editor/types';
import { sourceWindowForTimelineRange } from '../editor/sourceLimit';
import {trackKind} from '../editor/timelineTypes';
import {invalidTeachingSelectionFields, isSourceInventory, isTeachingSelection, isUnselectedBuyerRoles, type BuyerRole, type SourceInventory, type TeachingSelection} from './teaching-selection';

export const teachingPrinciples=['buyer-first','complete-demo','same-frame','purchase-invitation'] as const;
export const sourceBreakdownUnitFields = ['unit_id', 'original_segment_ids', 'original_source_ranges',
  'explanation_segment_ids', 'coverage', 'revisits', 'revisit_purpose', 'placement', 'teaching_selection'] as const;
const sourceBreakdownUnitFieldSet = new Set<string>(sourceBreakdownUnitFields);

export const segmentEvidenceKinds={
 visible_evidence_ids:['visible_action','source_frame'],
 claim_evidence_ids:['original_claim'],
 interpretation_evidence_ids:['expression_analysis_not_verified_causal_effect','operator_supplied'],
} as const;

/** One source-bound ledger, shared by analysis, copy review and execution. Not a model verdict. */
export interface SourceBreakdown {
  version: 1;
  creator_quality?: CreatorFilmWorksheet;
  /** Frozen task scope, never inferred from the clips selected for playback. Missing on legacy drafts. */
  review_scope?: SourceReviewScope;
  source_closing?: {status:SourceClosingStatus;segment_id:string;note:string};
  unselected_buyer_roles?: Partial<Record<BuyerRole, string>>;
  segments: Array<{
    segment_id: string;
    source_range_seconds: [number, number];
    visible_evidence_ids: string[];
    claim_evidence_ids: string[];
    interpretation_evidence_ids: string[];
    unknowns: string[];
    inventory?: SourceInventory;
  }>;
  points: Array<{
    point_id: string;
    segment_ids: string[];
    buying_concern: string;
    teaching_question: string;
    filming_conditions: string[];
    role: 'primary' | 'supporting' | 'auxiliary';
    supports_point_id?: string;
    importance: 'must_explain' | 'should_explain' | 'optional';
    change_reason?: string;
    teaching_basis?:{
      selling_point:string; evidence_ids:string[]; method:string; connection:string;
      must_capture:string; claim_limit:string; category_comparison?:string;
      exemplar:typeof teachingPrinciples[number]; difference:string;
    };
  }>;
  units: Array<{
    unit_id: string;
    teaching_selection?: TeachingSelection;
    original_segment_ids: string[];
    /** Selected original playback; evidence indexes can be sparser than this continuous context. */
    original_source_ranges?: Array<[number, number]>;
    explanation_segment_ids: string[];
    coverage: Array<{
      point_id: string;
      treatment: 'explain' | 'merged' | 'visual_only' | 'omit';
      reason?: string;
      merged_into_point_id?: string;
    }>;
    revisits: Array<{ from_segment_id: string; to_segment_id: string; reason: string }>;
    /** Present on phase-planned units. Null is an explicit choice to use no backward cut. */
    revisit_purpose?: string | null;
    /** Output positions, not author-supplied clip IDs or actual source ranges. */
    placement?: { timeline_id: string; original_frames: [number, number]; explanation_frames: [number, number] };
  }>;
}

type Row = Record<string, unknown>;

export function visualOnlyTeachingUnit(unit:Pick<SourceBreakdown['units'][number],'coverage'>|undefined){
  const coverage=unit?.coverage.filter(point=>point.treatment!=='omit')??[];
  return coverage.length>0&&coverage.every(point=>point.treatment==='visual_only');
}

/** Author preparation can repair picture/copy issues; source/reference errors still block it. */
export function copyPreparationReady(doc: ProjectDoc): boolean {
  return checkSourceBreakdown(doc).issues.every((i) => [
    'copy_picture_outside_explanation', 'copy_point_not_registered', 'selected_point_missing_from_copy', 'picture_plan_copy_mismatch',
    'picture_plan_phase_mode_invalid', 'picture_plan_phase_range_invalid', 'picture_plan_phase_original_missing',
    'picture_plan_phase_line_invalid', 'picture_plan_group_explanation_missing', 'picture_plan_phases_required',
    'picture_plan_original_order_mismatch', 'picture_plan_revisits_mismatch', 'picture_plan_replay_outside_evidence', 'picture_plan_revisit_purpose_missing',
    'picture_plan_original_outside_evidence', 'picture_plan_original_selection_invalid', 'delivery_sections_invalid',
    'copy_candidate_pointer_invalid', 'picture_plan_pointer_invalid', 'picture_plan_candidate_mismatch', 'picture_plan_phase_invalid',
  ].includes(i.code));
}
const row = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(text);
const rows = (v: unknown, check: (r: Row) => boolean) => Array.isArray(v) && v.every((x) => row(x) && check(x));
const range = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2
  && v.every((n) => typeof n === 'number' && Number.isFinite(n)) && v[0] >= 0 && v[1] > v[0];
const unique = (ids: string[]) => new Set(ids).size === ids.length;

export const teachingBasisMaxTextLength = 500;
export const basisTextFields = ['selling_point', 'method', 'connection', 'must_capture', 'claim_limit', 'difference'];
const basisFields = [...basisTextFields, 'category_comparison', 'evidence_ids', 'exemplar'];

function teachingBasisIssues(basis: Row, add: (field: string, code: string) => void) {
  for (const field of basis.category_comparison===undefined?basisTextFields:[...basisTextFields,'category_comparison']) {
    const entry = basis[field];
    // JSON Schema maxLength counts Unicode code points, including supplementary characters as one.
    if (!text(entry) || [...entry].length > teachingBasisMaxTextLength) add(field, 'expected_nonempty_text_up_to_500_chars');
  }
  const ids = basis.evidence_ids;
  if (!strings(ids) || ids.length < 1 || ids.length > 8 || !unique(ids)) add('evidence_ids', 'expected_one_to_eight_unique_ids');
  if (!teachingPrinciples.some(id => id === basis.exemplar)) add('exemplar', 'expected_one_principle_id');
  for (const field of Object.keys(basis)) {
    if (!basisFields.includes(field)) add(field, field === 'buying_concern' ? 'conflicts_with_point_buying_concern' : 'unexpected_field');
  }
}

function teachingBasis(value: unknown): value is NonNullable<SourceBreakdown['points'][number]['teaching_basis']> {
  if (!row(value)) return false;
  let valid = true;
  teachingBasisIssues(value, () => { valid = false; });
  return valid;
}

function invalidSourceClosingFields(value: unknown) {
  if (!row(value)) return ['source_closing'];
  const fields: string[] = [];
  if (!isSourceClosingStatus(value.status)) fields.push('source_closing.status');
  if (!text(value.segment_id)) fields.push('source_closing.segment_id');
  if (!text(value.note) || value.note.length > 300) fields.push('source_closing.note');
  return fields;
}

/** The point owns buying_concern. Only discard a verbatim copy at the write boundary. */
export function prepareSourceBreakdownWrite(value: unknown, requireRevisitPurpose = false) {
  if (!row(value) || !Array.isArray(value.points)) return { record: value, issues: [] };
  const issues: Array<{ point_id: string; field: string; code: string }> = [];
  if (value.source_closing !== undefined) {
    for (const field of invalidSourceClosingFields(value.source_closing)) issues.push({ point_id: 'source_closing', field, code: 'invalid_source_closing' });
  }
  const points = value.points.map((point: unknown, index: number) => {
    if (!row(point)) return point;
    const point_id = text(point.point_id) ? point.point_id : String(index);
    if (!text(point.buying_concern)) issues.push({ point_id, field: 'buying_concern', code: 'expected_nonempty_text' });
    if (point.teaching_basis === undefined) return point;
    const basis = point.teaching_basis;
    if (!row(basis)) {
      issues.push({ point_id, field: 'teaching_basis', code: 'expected_record' });
      return point;
    }
    const { buying_concern: duplicate, ...rest } = basis;
    const hasDuplicate = Object.hasOwn(basis, 'buying_concern');
    const redundant = hasDuplicate && text(duplicate) && duplicate === point.buying_concern;
    let prepared = redundant ? rest : basis;
    // Older author tools emitted the ordered shot requirements as a list.
    if (strings(prepared.must_capture) && prepared.must_capture.length) {
      prepared = {...prepared, must_capture: prepared.must_capture.join('；')};
    }
    const add = (field: string, code: string) => issues.push({ point_id, field: 'teaching_basis.' + field, code });
    teachingBasisIssues(prepared, add);
    return prepared === basis ? point : { ...point, teaching_basis: prepared };
  });
  const units = Array.isArray(value.units) ? value.units.map((unit: unknown) => {
    if (!row(unit) || !text(unit.unit_id)) return unit;
    if (Object.hasOwn(unit, 'hook_curiosity')) {
      issues.push({ point_id: unit.unit_id, field: 'teaching_selection.hook_curiosity', code: 'hook_curiosity_wrong_location' });
    }
    if (unit.teaching_selection !== undefined) {
      for (const field of invalidTeachingSelectionFields(unit.teaching_selection)) issues.push({ point_id: unit.unit_id, field, code: field.endsWith('sequence_segment_ids')
        ? 'expected_at_least_two_distinct_segment_ids_or_omit' : 'invalid_teaching_selection_field' });
    }
    if (requireRevisitPurpose || unit.revisit_purpose !== undefined) {
      if (unit.revisit_purpose !== null && !text(unit.revisit_purpose)) {
        issues.push({ point_id: unit.unit_id, field: 'revisit_purpose', code: 'revisit_purpose_missing' });
      }
      return { ...unit, revisits: [] };
    }
    if (!Array.isArray(unit.revisits)) return unit;
    for (const [index, revisit] of unit.revisits.entries()) {
      if (!row(revisit) || !text(revisit.from_segment_id) || !text(revisit.to_segment_id) || !text(revisit.reason)) {
        issues.push({ point_id: unit.unit_id, field: 'revisits.' + index,
          code: 'expected_from_segment_id_to_segment_id_and_reason' });
      }
    }
    return unit;
  }) : value.units;
  return { record: { ...value, points, units }, issues };
}

export function isSourceBreakdown(v: unknown): v is SourceBreakdown {
  if (!row(v)) return false;
  if (v.version !== 1 || (v.creator_quality !== undefined && !isCreatorFilmWorksheet(v.creator_quality)) || (v.review_scope !== undefined && !isSourceReviewScope(v.review_scope))
    || v.unselected_buyer_roles !== undefined && !isUnselectedBuyerRoles(v.unselected_buyer_roles)
    || v.source_closing!==undefined&&invalidSourceClosingFields(v.source_closing).length > 0
    || !rows(v.segments, (s) => text(s.segment_id) && range(s.source_range_seconds)
      && strings(s.visible_evidence_ids) && strings(s.claim_evidence_ids) && strings(s.interpretation_evidence_ids) && strings(s.unknowns)
      && (s.inventory === undefined || isSourceInventory(s.inventory)))
    || !rows(v.points, (p) => text(p.point_id) && strings(p.segment_ids) && p.segment_ids.length > 0
      && text(p.buying_concern) && text(p.teaching_question) && strings(p.filming_conditions)
      && (typeof p.role === 'string' && ['primary', 'supporting', 'auxiliary'].includes(p.role))
      && (typeof p.importance === 'string' && ['must_explain', 'should_explain', 'optional'].includes(p.importance))
      && (p.supports_point_id === undefined || text(p.supports_point_id)) && (p.change_reason === undefined || text(p.change_reason))
      && (p.teaching_basis === undefined || teachingBasis(p.teaching_basis)))
    || !rows(v.units, (u) => text(u.unit_id) && strings(u.original_segment_ids) && strings(u.explanation_segment_ids)
      && (u.teaching_selection === undefined || isTeachingSelection(u.teaching_selection))
      && (u.original_source_ranges === undefined || (Array.isArray(u.original_source_ranges) && u.original_source_ranges.length > 0 && u.original_source_ranges.every(range)))
      && rows(u.coverage, (c) => text(c.point_id) && (typeof c.treatment === 'string' && ['explain', 'merged', 'visual_only', 'omit'].includes(c.treatment))
        && (c.reason === undefined || text(c.reason)) && (c.merged_into_point_id === undefined || text(c.merged_into_point_id)))
      && rows(u.revisits, (r) => text(r.from_segment_id) && text(r.to_segment_id) && text(r.reason))
      && (u.revisit_purpose === undefined || u.revisit_purpose === null || text(u.revisit_purpose))
      && (u.placement === undefined || (row(u.placement) && text(u.placement.timeline_id)
        && range(u.placement.original_frames) && (range(u.placement.explanation_frames)
          || (visualOnlyTeachingUnit(u as unknown as SourceBreakdown['units'][number])
            && Array.isArray(u.placement.explanation_frames) && u.placement.explanation_frames.length===2
            && u.placement.explanation_frames.every(value=>value===(u.placement as {original_frames:unknown[]}).original_frames[1])))
        && [...u.placement.original_frames, ...u.placement.explanation_frames].every(Number.isSafeInteger))))) return false;
  const b = v as unknown as SourceBreakdown;
  return b.segments.length > 0 && b.points.length > 0 && b.units.length > 0
    && unique(b.segments.map((s) => s.segment_id)) && unique(b.points.map((p) => p.point_id)) && unique(b.units.map((u) => u.unit_id))
    && b.units.every((u) => unique(u.coverage.map((c) => c.point_id)));
}

/** Keep the baseline across revisions. Corrections are explicit and invalidate the existing digest. */
export function breakdownRevisionError(previous: SourceBreakdown | undefined, next: SourceBreakdown, confirmed?: ReadonlySet<string>): string | null {
  if (!previous) return null;
  if (next.units.some(unit => unit.revisit_purpose === undefined
    && previous.units.some(old => old.unit_id === unit.unit_id && old.revisit_purpose !== undefined)))
    return 'Keep the existing revisit purpose field; use null when no backward cut is intended';
  const locked = (id:string) => confirmed?.has(id) ?? true;
  if (previous.points.some((p) => locked(p.point_id) && !next.points.some((n) => n.point_id === p.point_id))) return 'Selected points cannot disappear; record a treatment and reason';
  if (previous.segments.some((s) => !next.segments.some((n) => n.segment_id === s.segment_id))) return 'Source segments cannot disappear; preserve their IDs';
  for (const old of previous.points) {
    const current = next.points.find((p) => p.point_id === old.point_id);
    if (!current) continue;
    if (locked(old.point_id) && ((old.importance === 'must_explain' && current.importance !== old.importance)
      || (old.role === 'primary' && current.role !== old.role))) return 'The author cannot downgrade a required/primary task; keep it unresolved for independent scope review';
    const { change_reason: _oldReason, ...before } = old;
    const { change_reason: _newReason, ...after } = current;
    if (JSON.stringify(before) !== JSON.stringify(after) && (!current.change_reason || current.change_reason === old.change_reason)) return 'Changing a selected teaching task requires a new point change_reason';
  }
  return null;
}

/** Preserve a per-point before/after decision in the existing analysis audit, not a second ledger. */
export function selectedPointChanges(previous: SourceBreakdown | undefined, next: SourceBreakdown) {
  if (!previous) return [];
  const state = (b: SourceBreakdown, id: string) => ({
    definition: Object.fromEntries(['segment_ids', 'buying_concern', 'teaching_question', 'filming_conditions', 'role', 'supports_point_id', 'importance', 'change_reason', 'teaching_basis']
      .map(key => [key, (b.points.find(p => p.point_id === id) as unknown as Row)?.[key]])),
    coverage: b.units.flatMap(u => u.coverage.filter(c => c.point_id === id).map(c => ({ unit_id: u.unit_id,
      treatment: c.treatment, reason: c.reason, merged_into_point_id: c.merged_into_point_id }))).sort((a, b) => a.unit_id.localeCompare(b.unit_id)),
  });
  return previous.points.flatMap(p => {
    const before = state(previous, p.point_id), after = state(next, p.point_id);
    return JSON.stringify(before) === JSON.stringify(after) ? [] : [{ point_id: p.point_id, before, after }];
  });
}

export const copyLineKeys = ['id', 'point_ids', 'narration_ms', 'caption_lines', 'zh', 'source_seconds', 'labels', 'labels_zh'];

/** Redundant copy in a picture plan is a mirror, never a second current manuscript. */
export function picturePlanCopyError(plan: unknown, candidate: unknown): string | null {
  if (!row(plan) || !row(candidate) || !Array.isArray(candidate.lines)) return null;
  const lines = candidate.lines;
  const same = (value: unknown) => Array.isArray(value) && value.length === lines.length && value.every((line, i) =>
    row(line) && row(lines[i]) && copyLineKeys.every(key => JSON.stringify(line[key]) === JSON.stringify(lines[i][key])));
  if (plan.selected_narration !== undefined && !same(plan.selected_narration)) return 'picture_plan_copy_mismatch: use set_copy_candidate to change narration';
  if (Array.isArray(plan.lines) && plan.lines.some(line => row(line) && ('narration_ms' in line || 'caption_lines' in line))
    && !same(plan.lines)) return 'picture_plan_copy_mismatch: use set_copy_candidate to change narration';
  return null;
}

/** New copy and its active pointer must be committed together; historical records remain readable. */
export function blueprintRevisionError(previous: NonNullable<ProjectDoc['clipMentorAnalysis']>['blueprint'], next: NonNullable<ProjectDoc['clipMentorAnalysis']>['blueprint'], initialImport = false) {
  for (const unit of next) {
    const internal = (unit as unknown as Row).internal_review;
    const old = (previous.find(p => p.unit_id === unit.unit_id) as unknown as Row | undefined)?.internal_review;
    if (row(old) && ['current_script_candidate', 'current_picture_plan'].some(key =>
      text(old[key]) && (!row(internal) || !text(internal[key])))) return 'Existing active copy/picture state cannot disappear';
    if (!row(internal)) continue;
    if (internal.current_script_candidate !== undefined && (!text(internal.current_script_candidate)
      || !row(internal[internal.current_script_candidate]) || !Array.isArray((internal[internal.current_script_candidate] as Row).lines))) return 'Current copy pointer must resolve to a saved candidate';
    if (internal.current_picture_plan !== undefined && (!text(internal.current_picture_plan) || !row(internal[internal.current_picture_plan])
      || (internal[internal.current_picture_plan] as Row).script_candidate_id !== internal.current_script_candidate)) return 'Current picture plan must bind the current copy';
    const copyError = picturePlanCopyError(text(internal.current_picture_plan) ? internal[internal.current_picture_plan] : undefined,
      text(internal.current_script_candidate) ? internal[internal.current_script_candidate] : undefined);
    if (copyError) return copyError;
    if (!(initialImport && previous.length === 0) && Object.keys(internal).some(key => key !== internal.current_picture_plan && row(internal[key]) && Array.isArray(internal[key].lines)
      && JSON.stringify(internal[key]) !== JSON.stringify(row(old) ? old[key] : undefined) && internal.current_script_candidate !== key)) return 'Save new copy with its current pointer atomically; use set_copy_candidate';
  }
  return null;
}

export function breakdownPointEvidence(b: SourceBreakdown, pointId: string): string[] {
  const point = b.points.find((p) => p.point_id === pointId);
  return [...new Set(b.segments.filter((s) => point?.segment_ids.includes(s.segment_id))
    .flatMap((s) => [...s.visible_evidence_ids, ...s.claim_evidence_ids, ...s.interpretation_evidence_ids]))];
}

export function originalPlaybackRanges(b: SourceBreakdown, unit: SourceBreakdown['units'][number]): Array<[number, number]> {
  return unit.original_source_ranges ?? unit.original_segment_ids.flatMap((id) => {
    const s = b.segments.find((segment) => segment.segment_id === id);
    return s ? [s.source_range_seconds] : [];
  });
}

function selectedOriginalReplay(plan:unknown){
 const playback=row(plan)?plan.original_playback:undefined;
 return row(playback)&&playback.mode==='selected_cuts'?playback:undefined;
}

export class PicturePlanIssue extends Error {
  readonly code:string;
  readonly unitId:string;
  readonly targets:string[];
  constructor(code:string,unitId:string,targets:string[] = []) {
    super([code,unitId,...targets].join(':'));
    this.code=code;
    this.unitId=unitId;
    this.targets=targets;
  }
}

export function contiguousPlaybackRuns(windows: Array<[number,number]>, tolerance: number) {
  const runs: Array<[number,number]> = [];
  for (const [start,end] of windows) {
    const previous = runs.at(-1);
    if (previous && Math.abs(start-previous[1])<=tolerance && end>previous[1]) previous[1]=end;
    else runs.push([start,end]);
  }
  return runs;
}

/** Playback ranges are half-open. Only tolerate numeric noise at a shared cut. */
export function isBackwardPlaybackCut(previousEnd: number, nextStart: number) {
  return nextStart < previousEnd - 1e-6;
}

/** Derive grouped playback relations once for both project checks and review projection.
 * Legacy picture phases without playback modes keep their existing ledger semantics. */
export function groupedPlaybackRelations(phases: unknown, lineIds: string[], unitId: string) {
  if (!Array.isArray(phases) || !phases.some(p => row(p) && (p.mode === 'original' || p.mode === 'explanation'))) return null;
  const originals: Array<[number, number]> = [];
  const revisits: Array<{ from_source_range: [number, number]; to_source_range: [number, number] }> = [];
  const backwardCuts: Array<{ phase_index: number; line_id: string; from_source_range: [number, number]; to_source_range: [number, number] }> = [];
  const explanationLines: string[] = [];
  const groups: Array<{originals:Array<[number,number]>; explanations:Array<{lineId:string;source:[number,number]}>}> = [];
  let previous: [number, number] | undefined;
  for (const [i, phase] of phases.entries()) {
    if (!row(phase) || (phase.mode !== 'original' && phase.mode !== 'explanation')) throw new PicturePlanIssue('picture_plan_phase_mode_invalid',unitId,[`phase[${i}]`]);
    const value = phase.source_range_seconds ?? phase.source_seconds;
    if (!range(value)) throw new PicturePlanIssue('picture_plan_phase_range_invalid',unitId,[`phase[${i}]`]);
    const source = value as [number, number];
    if (phase.mode === 'original') {
      if (phase.detail_source_ranges !== undefined)
        throw new PicturePlanIssue('picture_plan_original_detail_invalid',unitId,[`phase[${i}]`]);
      originals.push(source);
      if (!groups.length || groups.at(-1)!.explanations.length) groups.push({originals:[],explanations:[]});
      groups.at(-1)!.originals.push(source);
    } else {
      const group = groups.at(-1);
      if (!group) throw new PicturePlanIssue('picture_plan_phase_original_missing',unitId,[`phase[${i}]`]);
      if (!text(phase.line_id) || !lineIds.includes(phase.line_id)) throw new PicturePlanIssue('picture_plan_phase_line_invalid',unitId,[`phase[${i}]`]);
      explanationLines.push(phase.line_id);
      group.explanations.push({lineId:phase.line_id,source});
      const revisit = { from_source_range: group.originals.at(-1)!, to_source_range: source };
      if (!revisits.some(r => JSON.stringify(r) === JSON.stringify(revisit))) revisits.push(revisit);
      if (previous && isBackwardPlaybackCut(previous[1],source[0]))
        backwardCuts.push({phase_index:i,line_id:phase.line_id,from_source_range:previous,to_source_range:source});
    }
    previous = source;
  }
  const missingLines = lineIds.filter(id => !explanationLines.includes(id)).sort();
  if (lineIds.length&&!explanationLines.length) missingLines.push('original_run_has_no_explanation');
  if (missingLines.length) throw new PicturePlanIssue('picture_plan_group_explanation_missing',unitId,missingLines);
  return { originals, revisits, backwardCuts, explanationLines, groups };
}

export type PlannedRevisits = {
  purpose: string | null;
  cuts: NonNullable<ReturnType<typeof groupedPlaybackRelations>>['backwardCuts'];
};

/** New plans describe actual adjacent cuts. Existing review packets retain their original projection. */
export function plannedRevisits(purpose: string | null | undefined, grouped: ReturnType<typeof groupedPlaybackRelations>): PlannedRevisits | undefined {
  return purpose === undefined || !grouped ? undefined : {purpose,cuts:grouped.backwardCuts};
}

export function currentRevisitPlan(unit: SourceBreakdown['units'][number], blueprint: unknown): PlannedRevisits | undefined {
  if (unit.revisit_purpose === undefined || !row(blueprint)) return;
  const review = blueprint.internal_review;
  if (!row(review) || !text(review.current_picture_plan)) return;
  const plan = review[review.current_picture_plan];
  const candidate = text(review.current_script_candidate) ? review[review.current_script_candidate] : undefined;
  const lines = row(candidate) && Array.isArray(candidate.lines) ? candidate.lines.filter(row).map(line => String(line.id)) : [];
  return plannedRevisits(unit.revisit_purpose, groupedPlaybackRelations(row(plan) ? plan.phases : undefined, lines, unit.unit_id));
}

/** A revisit records evidence segment IDs. Grouped phases supply the actual
 * playback endpoints, which can be wider at departure and tighter at arrival. */
export function registeredRevisitRanges(
  unit: SourceBreakdown['units'][number],
  segmentRange: (id: string) => [number, number] | undefined,
  grouped: ReturnType<typeof groupedPlaybackRelations>,
  mismatchSlots:string[] = [],
) {
  // The grouped save owns playback. An empty legacy ledger means there is
  // nothing to reconcile: the actual phases already describe each revisit.
  if (grouped && !unit.revisits.length) return grouped.revisits;
  const result: NonNullable<ReturnType<typeof groupedPlaybackRelations>>['revisits'] = [];
  const count = Math.max(unit.revisits.length,grouped?.revisits.length??0);
  const contains = (outer: [number, number], inner: [number, number]) => outer[0] <= inner[0] && outer[1] >= inner[1];
  for (let index=0;index<count;index++) {
    const entry=unit.revisits[index],phase=grouped?.revisits[index];
    const from=entry&&segmentRange(entry.from_segment_id),to=entry&&segmentRange(entry.to_segment_id);
    if(!from||!to||grouped&&!phase){mismatchSlots.push(`revisit[${index}]`);continue;}
    if (!phase) { result.push({ from_source_range: from, to_source_range: to }); continue; }
    if ((!unit.original_segment_ids.includes(entry.from_segment_id) && JSON.stringify(from) !== JSON.stringify(phase.from_source_range))
      || (!unit.explanation_segment_ids.includes(entry.to_segment_id) && JSON.stringify(to) !== JSON.stringify(phase.to_source_range))
      || !contains(phase.from_source_range, from) || !contains(to, phase.to_source_range)) mismatchSlots.push(`revisit[${index}]`);
    else result.push(phase);
  }
  return mismatchSlots.length?null:result;
}

/** Materialize playback indexes only when a new grouped plan is saved. Saved
 * legacy plans and exact receipts retain their original interpretation. */
export function registerGroupedPlayback(
  unit: SourceBreakdown['units'][number], plan: Row, candidate: Row,
) {
  const lines = Array.isArray(candidate.lines) ? candidate.lines.filter(row) : [];
  const grouped = groupedPlaybackRelations(plan.phases, lines.map(line => String(line.id)), unit.unit_id);
  if (!grouped || !grouped.originals.length) return;
  unit.original_source_ranges = grouped.originals;
  unit.revisits = [];
  delete plan.revisits;
  if (Object.hasOwn(plan,'original_source_ranges')) plan.original_source_ranges = grouped.originals;
}

/** Modern units come from the selected breakdown; legacy point reviews
 * continue to use their original analysis records and digests. */
export function currentUnitPointIds(
  breakdown: SourceBreakdown | undefined, unitId: string, legacyPointIds: string[],
) {
  return breakdown?.units.find(unit => unit.unit_id === unitId)?.coverage.map(entry => entry.point_id) ?? legacyPointIds;
}

export function rangesCover(ranges: Array<[number, number]>, target: [number, number], tolerance: number) {
  let end = target[0];
  for (const r of [...ranges].sort((x, y) => x[0] - y[0])) {
    if (r[1] <= end) continue;
    if (r[0] > end + tolerance) break;
    end = r[1];
  }
  return end + tolerance >= target[1];
}

export interface CopySourceBinding {
  evidence_source_ranges: Array<{ segment_id: string; source_range_seconds: [number, number] }>;
  context_source_ranges: Array<{ segment_id: string; source_range_seconds: [number, number]; purpose: string;
    short_label?: {ms: string; zh: string} | null }>;
}

/** Native clips can split a reviewed choice and use extra context. Each
 * point attached to a line still needs some of that line's direct evidence. */
function missingLinePointEvidence(b:SourceBreakdown,line:Row,bound:CopySourceBinding|null,used:Array<[number,number]>){
  const ids=strings(line.point_ids)?line.point_ids:text(line.point)?[line.point]:[];
  const present=new Set(bound?.evidence_source_ranges.filter(selected=>{
    const [start,end]=selected.source_range_seconds;
    return used.some(([from,to])=>from===to?from>=start&&from<end:from<end&&to>start);
  }).map(selected=>selected.segment_id));
  return ids.filter(id=>!b.points.find(point=>point.point_id===id)?.segment_ids.some(segment=>present.has(segment)));
}

/** source_seconds is an envelope. Only these bound ranges are evidence/context, never the gaps. */
export function copyLineSourceBinding(b: SourceBreakdown, unit: SourceBreakdown['units'][number], line: Row, plan: unknown): CopySourceBinding | null {
  if (!range(line.source_seconds)) return null;
  const window = line.source_seconds;
  const ids = strings(line.point_ids) ? line.point_ids : text(line.point) ? [line.point] : [];
  if (!ids.length) return null;
  const directIds = new Set(ids.flatMap((id) => b.points.find((p) => p.point_id === id)?.segment_ids ?? []));
  const direct = b.segments.filter((s) => unit.explanation_segment_ids.includes(s.segment_id) && directIds.has(s.segment_id));
  const planPhases = row(plan) && Array.isArray(plan.phases) ? plan.phases : [];
  const phases = planPhases.filter(row).filter(p => p.line_id === line.id);
  const split = phases.length > 1;
  if (split && planPhases.indexOf(phases.at(-1)) - planPhases.indexOf(phases[0]) + 1 !== phases.length) return null;
  const contexts: CopySourceBinding['context_source_ranges'] = [];
  const pointEvidence: CopySourceBinding['evidence_source_ranges'] = [];
  const details: CopySourceBinding['context_source_ranges'] = [];
  for (const phase of phases.length ? phases : [undefined]) {
    const phaseRange = split ? phase?.source_range_seconds ?? phase?.source_seconds : window;
    if ((split && phase?.mode !== 'explanation') || !range(phaseRange)
      || phaseRange[0] < window[0] || phaseRange[1] > window[1]) return null;
    const selectedIds = new Set<string>();
    const readRange = (c: unknown): CopySourceBinding['context_source_ranges'][number] | null => {
      if (!row(c) || Object.keys(c).some(key => !['segment_id', 'source_range_seconds', 'purpose', 'short_label'].includes(key))
        || !text(c.segment_id) || !text(c.purpose) || !Array.isArray(c.source_range_seconds) || c.source_range_seconds.length !== 2
        || !c.source_range_seconds.every(n => typeof n === 'number' && Number.isFinite(n))) return null;
      const label = row(c.short_label) && text(c.short_label.ms) && text(c.short_label.zh)
        ? {ms: c.short_label.ms, zh: c.short_label.zh} : null;
      if (c.short_label != null && !label) return null;
      const segment = b.segments.find(s => s.segment_id === c.segment_id);
      const [start, end] = c.source_range_seconds as [number, number];
      if (!segment || !unit.explanation_segment_ids.includes(segment.segment_id) || end < start
        || start < segment.source_range_seconds[0] || start >= segment.source_range_seconds[1] || end > segment.source_range_seconds[1]
        || start < phaseRange[0] || end > phaseRange[1]) return null;
      return {segment_id: segment.segment_id, source_range_seconds: [start, end], purpose: c.purpose,
        ...(c.short_label === undefined ? {} : {short_label: label})};
    };
    const declared = phase?.context_source_ranges;
    if (declared !== undefined && !Array.isArray(declared)) return null;
    const evidenceStart = pointEvidence.length, contextStart = contexts.length;
    for (const c of (declared ?? []) as unknown[]) {
      const selected = readRange(c);
      if (!selected) return null;
      const {segment_id, source_range_seconds: [start, end]} = selected;
      if (directIds.has(segment_id)) {
        if (end === start) return null;
        selectedIds.add(segment_id);
        pointEvidence.push({segment_id,source_range_seconds:selected.source_range_seconds});
      } else contexts.push(selected);
    }
    for (const segment of direct) {
      if (selectedIds.has(segment.segment_id)) continue;
      const start = Math.max(phaseRange[0], segment.source_range_seconds[0]);
      const end = Math.min(phaseRange[1], segment.source_range_seconds[1]);
      if (end > start) pointEvidence.push({segment_id:segment.segment_id,source_range_seconds:[start,end]});
    }
    // Detail is a focus inside already bound footage. Existing explicit
    // context slices still select which parts of a segment actually play.
    const focus = phase?.detail_source_ranges;
    if (focus !== undefined) {
      const main = phase?.source_range_seconds ?? phase?.source_seconds;
      if (phase?.mode !== 'explanation' || !range(main) || !Array.isArray(focus)) return null;
      const bound = [...pointEvidence.slice(evidenceStart), ...contexts.slice(contextStart)];
      for (const item of focus) {
        const detail = readRange(item);
        if (!detail) return null;
        const [start, end] = detail.source_range_seconds;
        const sameSegment = bound.filter(entry => entry.segment_id === detail.segment_id).map(entry => entry.source_range_seconds);
        const supported = start === end
          ? sameSegment.some(([from, to]) => from <= start && start < to)
          : rangesCover(sameSegment, [start, end], 0);
        if (start < main[0] || end > main[1] || !supported) return null;
        details.push(detail);
      }
    }
  }
  if(ids.some(id=>!b.points.find(point=>point.point_id===id)?.segment_ids.some(segment=>pointEvidence.some(item=>item.segment_id===segment))))return null;
  // Direct evidence and context are selected pictures, not a request to play
  // the envelope continuously. Both edges must still resolve to registered use.
  const used = [...pointEvidence, ...contexts].map((e) => e.source_range_seconds);
  if (Math.min(...used.map((r) => r[0])) !== window[0] || Math.max(...used.map((r) => r[1])) !== window[1]) return null;
  return { evidence_source_ranges: pointEvidence, context_source_ranges: [...contexts, ...details] };
}

/** Resolve executable rows from the CURRENT saved picture plan, never from
 * observed clips or an author's proposed replacement. The review digest binds
 * composition.detail already; no analysis rewrite or approval restamp is needed.
 */
function executableRows(plan: unknown): unknown {
  if (!row(plan) || !row(plan.composition) || typeof plan.composition.detail !== 'string') return undefined;
  let detail: unknown;
  try { detail = JSON.parse(plan.composition.detail); } catch { return undefined; }
  return row(detail) ? detail.production_rows : undefined;
}

function checkPlannedRows(
  doc: ProjectDoc, b: SourceBreakdown, u: SourceBreakdown['units'][number],
  candidate: unknown, plan: unknown, raw: unknown,
  issue: (code: string, id: string) => void,
  bindings: Array<{unit_id:string;phase:string;item_id:string;source_range_seconds:[number,number];segment_ids:string[]}>,
  outputOffset=0,
  collectOutputWindows=false,
) {
  const a = doc.clipMentorAnalysis!;
  const tl = doc.timelines.find(t => t.id === doc.activeTimelineId);
  if (!tl || tl.fps !== a.source.fps) { issue('source_frame_clock_unverified',u.unit_id); return; }
  if (!Array.isArray(raw) || !raw.length || !raw.every(row)) { issue('timeline_plan_rows_invalid',u.unit_id); return; }
  const selected = raw.filter(r => r.unit_id === u.unit_id);
  const validFrames = (v:unknown): v is [number,number] => range(v) && (v as number[]).every(Number.isSafeInteger);
  const lines = row(candidate) && Array.isArray(candidate.lines) ? candidate.lines.filter(row) : [];
  const accepted: Array<{row:Row;source:[number,number];output:[number,number]}> = [];
  for (const r of selected) {
    const id = typeof r.row_id === 'string' ? r.row_id : u.unit_id;
    if (!text(r.row_id) || r.source_asset_id !== a.source.asset_id || typeof r.kind !== 'string' || !['original','explanation'].includes(r.kind)
      || !validFrames(r.source_frames) || !validFrames(r.output_frames_reference)
      || r.source_frames[1] > a.source.duration_seconds * tl.fps + 1e-5
      || r.source_frames[1]-r.source_frames[0] !== r.output_frames_reference[1]-r.output_frames_reference[0]
      || !strings(r.line_ids) || !unique(r.line_ids)) { issue('timeline_plan_row_invalid',id); continue; }
    const source: [number,number] = [r.source_frames[0]/tl.fps,r.source_frames[1]/tl.fps];
    const ranges = r.kind === 'original' ? originalPlaybackRanges(b,u) : r.line_ids.flatMap(lineId => {
      const line = lines.find(l => l.id === lineId);
      const bound = line && copyLineSourceBinding(b,u,line,plan);
      if (!bound) {issue('timeline_plan_line_unbound',`${id}:${lineId}`);return [];}
      const selectedRanges = [...bound.evidence_source_ranges,...bound.context_source_ranges].map(v=>v.source_range_seconds);
      // A group row may carry several lines, but each needs its own selected
      // picture in that row. Another line's evidence cannot cover its absence.
      if (!selectedRanges.some(window => window[0] === window[1]
        ? window[0] >= source[0] && window[0] < source[1]
        : window[0] < source[1] && window[1] > source[0])) {
        issue('timeline_plan_line_picture_missing',`${id}:${lineId}`);
      }
      return selectedRanges;
    });
    if (r.kind === 'explanation' && !r.line_ids.length) issue('timeline_plan_line_unbound',id);
    if (!rangesCover(ranges,source,1/tl.fps+1e-6)) issue('timeline_plan_source_unbound',id);
    accepted.push({row:r,source,output:[r.output_frames_reference[0]+outputOffset,r.output_frames_reference[1]+outputOffset]});
  }
  if (!accepted.length || accepted.length !== selected.length || !unique(selected.map(r=>String(r.row_id)))) {
    issue('timeline_plan_rows_invalid',u.unit_id); return;
  }
  const originals = accepted.filter(r=>r.row.kind==='original'), explanations=accepted.filter(r=>r.row.kind==='explanation');
  if (!originals.length || (!visualOnlyTeachingUnit(u)&&!explanations.length) || lines.some(l=>!explanations.some(r=>(r.row.line_ids as string[]).includes(String(l.id))))) issue('timeline_plan_scope_incomplete',u.unit_id);
  const originalSources=originals.map(r=>r.source);
  if (originalPlaybackRanges(b,u).some(r=>!rangesCover(originalSources,r,1/tl.fps+1e-6))) issue('timeline_plan_original_incomplete',u.unit_id);
  const sorted=[...accepted].sort((x,y)=>x.output[0]-y.output[0]);
  for(let i=1;i<sorted.length;i++) if(sorted[i].output[0]!==sorted[i-1].output[1]) issue('timeline_plan_output_not_contiguous',String(sorted[i].row.row_id));
  // The saved phases own order; source segment lists only index material.
  // Validate each original/explanation group rather than requiring all source
  // playback before the first explanation. Legacy ungrouped plans keep that rule.
  let orderValid = true;
  try {
    const phases = row(plan) && Array.isArray(plan.phases) ? plan.phases : [];
    const grouped = groupedPlaybackRelations(phases, lines.map(l=>String(l.id)), u.unit_id);
    if (grouped) {
      const expected = grouped.groups.map(group => ({
        sources:group.originals,lines:[...new Set(group.explanations.map(part => part.lineId))],
      }));
      const actual: Array<{originals:typeof accepted;explanations:typeof accepted}> = [];
      for (const r of sorted) {
        if (r.row.kind === 'original') {
          if (!actual.length || actual.at(-1)!.explanations.length) actual.push({originals:[],explanations:[]});
          actual.at(-1)!.originals.push(r);
        } else if (!actual.length) orderValid = false;
        else actual.at(-1)!.explanations.push(r);
      }
      orderValid &&= actual.length === expected.length;
      const tolerance = 1/tl.fps + 1e-6;
      for (const [index, group] of actual.entries()) {
        const target = expected[index];
        if (!target || !group.originals.length) { orderValid=false; continue; }
        const sources = contiguousPlaybackRuns(group.originals.map(r=>r.source),tolerance);
        const expectedSources = contiguousPlaybackRuns(target.sources,tolerance);
        if (sources.length!==expectedSources.length || sources.some(([start,end],i) =>
          Math.abs(start-expectedSources[i][0])>tolerance || Math.abs(end-expectedSources[i][1])>tolerance)) orderValid=false;
        const positions = new Map<string,{first:number;last:number}>();
        for (const [position,r] of group.explanations.entries()) for (const id of r.row.line_ids as string[]) {
          const previous = positions.get(id);
          if (previous && position !== previous.last+1) orderValid=false;
          positions.set(id,{first:previous?.first??position,last:position});
        }
        // Shared clips may reference adjacent lines in either ID-list order.
        // Both ends of each line's continuous span must follow phase order;
        // checking first appearance alone misses an earlier line ending later.
        if (positions.size!==target.lines.length) orderValid=false;
        for (const [lineIndex,id] of target.lines.entries()) {
          const span=positions.get(id), previous=lineIndex ? positions.get(target.lines[lineIndex-1]) : undefined;
          if (!span || (previous && (span.first<previous.first || span.last<previous.last))) orderValid=false;
        }
      }
    } else orderValid = !originals.some(o=>explanations.some(e=>o.output[1]>e.output[0]));
  } catch { orderValid = false; }
  if (!orderValid) issue('unit_output_order_invalid',u.unit_id);
  const originalEnd=Math.max(...originals.map(r=>r.output[1]));
  const explanationFrames=explanations.length
    ?[Math.min(...explanations.map(r=>r.output[0])),Math.max(...explanations.map(r=>r.output[1]))]
    :[originalEnd,originalEnd];
  if(u.placement && (u.placement.timeline_id!==tl.id
    || u.placement.original_frames[0]!==Math.min(...originals.map(r=>r.output[0]))
    || u.placement.original_frames[1]!==originalEnd
    || u.placement.explanation_frames[0]!==explanationFrames[0]
    || u.placement.explanation_frames[1]!==explanationFrames[1])) issue('unit_placement_plan_mismatch',u.unit_id);
  const sourceAsset=doc.assets.find(v=>v.id===a.source.asset_id);
  const items=tl.items.filter(item=>item.kind==='video' && trackKind(tl,item.track)==='video' && !tl.tracks?.[item.track]?.hidden && item.transform?.opacity!==0
    && (item.sourceAssetId ? item.sourceAssetId===a.source.asset_id : item.src===sourceAsset?.src));
  for(const r of accepted) {
    const spans: Array<[number,number]> = [];
    for(const item of items) {
      const start=Math.max(item.startFrame,r.output[0]), end=Math.min(item.startFrame+item.durationInFrames,r.output[1]);
      if(end<=start)continue;
      spans.push([start,end]);
      if(item.sourceContentHash && item.sourceContentHash!==a.source.sourceContentHash) issue('item_source_hash_mismatch',item.id);
      if ((item.playbackRate??1)!==1 || !Number.isFinite(item.srcInFrame??0) || (item.srcInFrame??0)<0
        || item.deletedWordIdx?.length || item.transcriptPlayOrder?.length || item.silenceFrames!==undefined || Object.keys(item.gapCapsMs??{}).length) {issue('nonlinear_source_not_inspected',item.id);continue;}
      const source=sourceWindowForTimelineRange(item,start-item.startFrame,end-start);
      const expectedStart=r.source[0]*tl.fps+start-r.output[0];
      if(Math.abs(source.startFrame-expectedStart)>1 || Math.abs(source.endFrame-(expectedStart+end-start))>1) issue('timeline_plan_source_position_mismatch',`${String(r.row.row_id)}:${item.id}`);
      bindings.push({unit_id:u.unit_id,phase:String(r.row.kind),item_id:item.id,
        source_range_seconds:[source.startFrame/tl.fps,source.endFrame/tl.fps],
        segment_ids:b.segments.filter(s=>(r.row.kind==='original'?u.original_segment_ids:u.explanation_segment_ids).includes(s.segment_id)
          &&s.source_range_seconds[0]<source.endFrame/tl.fps&&s.source_range_seconds[1]>source.startFrame/tl.fps).map(s=>s.segment_id)});
    }
    if(!rangesCover(spans,r.output,0))issue('timeline_plan_picture_missing',String(r.row.row_id));
  }
  const bounds:[number,number]=[sorted[0].output[0],sorted.at(-1)!.output[1]];
  for(const item of tl.items) {
    if(item.startFrame>=bounds[1]||item.startFrame+item.durationInFrames<=bounds[0]||tl.tracks?.[item.track]?.hidden||item.transform?.opacity===0)continue;
    if(item.kind==='sequence')issue('nested_source_not_inspected',item.id);
  }
  if(collectOutputWindows)return sorted.map(({output})=>output);
}

/** Original playback is visual unless the confirmed teaching still needs spoken evidence. */
export function requiresOriginalPlaybackAudio(
  breakdown: SourceBreakdown, unit: SourceBreakdown['units'][number], evidence: ReadonlyMap<string,AnalysisEvidence>,
): boolean {
  const selected = unit.coverage.filter(item => item.treatment !== 'omit');
  return !selected.length || selected.some(item => {
    const basis = breakdown.points.find(point => point.point_id === item.point_id)?.teaching_basis;
    return !basis?.evidence_ids.length || basis.evidence_ids.some(id => {
      const kind = evidence.get(id)?.kind;
      return kind !== 'source_frame' && kind !== 'visible_action';
    });
  });
}

/** Read actual native placements against the frozen phase selections. Never
 * writes a blueprint, invents timing, or changes an independent receipt.
 * Legacy plans with reviewed production_rows continue through their old path. */
export function nativeExecutionMapping(doc:ProjectDoc){
  const issues:Array<{code:string;id:string}>=[],bindings:Array<{unit_id:string;phase:string;item_id:string;source_range_seconds:[number,number];segment_ids:string[]}>=[];
  const placements:Record<string,NonNullable<SourceBreakdown['units'][number]['placement']>>={};
  const teachingPhases:Record<string,{original:Array<[number,number]>;explanation:Array<[number,number]>}>={};
  const a=doc.clipMentorAnalysis,b=a?.source_breakdown,t=doc.timelines.find(t=>t.id===doc.activeTimelineId);
  const fail=(code:string,id:string)=>issues.push({code,id});
  if(!a||!b||!Array.isArray(a.blueprint)||!isSourceBreakdown(b)||!t||t.fps!==a.source.fps)return {issues,bindings,placements,teachingPhases};
  const visible=(i:typeof t.items[number])=>!t.tracks?.[i.track]?.hidden&&i.transform?.opacity!==0;
  const source=doc.assets.find(v=>v.id===a.source.asset_id);
  const voiceAssets=b.units.some(visualOnlyTeachingUnit)
    ?new Set(doc.assets.filter(asset=>asset.kind==='audio'&&row(asset.props?.generation)&&text(asset.props.generation.text))
      .map(asset=>asset.id))
    :undefined;
  let offset=0;
  try{const opening=deliverySectionsFromDoc(doc).find(s=>s.kind==='performance_opening');if(opening)offset=deliveryAudio(doc,opening).frames;}catch{fail('native_mapping_delivery_audio_invalid','delivery');}
  const unitLines=new Map<string,Array<{id:string;text:string;item:typeof t.items[number]}>>();
  const shortReplays=new Set<string>();
  for(const unit of a.blueprint){
    const registered=b.units.find(u=>u.unit_id===unit.unit_id);
    if(registered?.placement)continue;
    const ir=(unit as unknown as Row).internal_review;if(!row(ir))continue;
    const plan=ir[String(ir.current_picture_plan)],candidate=ir[String(ir.current_script_candidate)];
    if(executableRows(plan)!==undefined||!row(plan)||!Array.isArray(plan.phases)
      ||!visualOnlyTeachingUnit(registered)&&!plan.phases.some(p=>row(p)&&p.mode==='explanation'))continue;
    if(visualOnlyTeachingUnit(registered)||registered?.revisit_purpose!==undefined||selectedOriginalReplay(plan))shortReplays.add(unit.unit_id);
    const selected:Array<{id:string;text:string;item:typeof t.items[number]}>=[];
    for(const line of row(candidate)&&Array.isArray(candidate.lines)?candidate.lines.filter(row):[]){
      const assets=doc.assets.filter(v=>v.kind==='audio'&&row(v.props?.generation)&&v.props.generation.text===line.narration_ms);
      const matches=t.items.filter(i=>i.kind==='audio'&&visible(i)&&assets.some(v=>v.id===i.sourceAssetId&&v.src===i.src));
      if(matches.length!==1){fail('native_mapping_narration_missing_or_ambiguous',String(line.id));continue;}
      const item=matches[0],asset=assets.find(v=>v.id===item.sourceAssetId)!;
      if((item.srcInFrame??0)!==0||(item.playbackRate??1)!==1||item.durationInFrames!==asset.durationInFrames
        ||t.tracks?.[item.track]?.muted||(item.volume??1)<=0)fail('native_mapping_narration_modified',String(line.id));
      selected.push({id:String(line.id),text:String(line.narration_ms),item});
    }
    unitLines.set(unit.unit_id,selected);
  }
  const allVoices=[...unitLines.values()].flat().map(v=>[v.item.startFrame,v.item.startFrame+v.item.durationInFrames] as [number,number]);
  for(let i=1;i<allVoices.length;i++)if(allVoices[i][0]<allVoices[i-1][1])fail('native_mapping_narration_order_or_overlap','analysis');
  const overlaps=(x:[number,number],y:[number,number])=>x[0]<y[1]&&x[1]>y[0];
  const evidence = new Map(a.evidence.map(item => [item.evidence_id, item]));
  let nextV2ReplayStart=offset;
  for(const u of b.units){
    if(!unitLines.has(u.unit_id))continue;
    const unit=a.blueprint.find(v=>v.unit_id===u.unit_id)!;
    const ir=(unit as unknown as Row).internal_review as Row,plan=ir[String(ir.current_picture_plan)] as Row,candidate=ir[String(ir.current_script_candidate)] as Row;
    const lines=unitLines.get(u.unit_id)!,originals:Array<[number,number]>=[];
    // V2 places each original before its own narration. Adjacent groups may
    // reuse source frames, so a matching source window alone cannot identify the group.
    const v2Replay=a.import_origin==='blueprint_v2'&&lines.length
      ? [nextV2ReplayStart,lines[0].item.startFrame] : undefined;
    if(v2Replay){
      const last=lines.at(-1)!.item;
      nextV2ReplayStart=last.startFrame+last.durationInFrames;
    }
    const originalAudioRequired = requiresOriginalPlaybackAudio(b, u, evidence);
    for(const range of originalPlaybackRanges(b,u)){
      const wanted:[number,number]=[Math.round(range[0]*t.fps),Math.round(range[1]*t.fps)],found:Array<{source:[number,number];output:[number,number]}>=[];
      for(const item of t.items){
        if(item.kind!=='video'||trackKind(t,item.track)!=='video'||!visible(item)||item.sourceAssetId!==a.source.asset_id||item.src!==source?.src
          ||item.startFrame<offset||allVoices.some(v=>overlaps(v,[item.startFrame,item.startFrame+item.durationInFrames])))continue;
        if((item.playbackRate??1)!==1||item.deletedWordIdx?.length||item.transcriptPlayOrder?.length||item.silenceFrames!==undefined||Object.keys(item.gapCapsMs??{}).length){fail('nonlinear_source_not_inspected',item.id);continue;}
        const start=Math.max(wanted[0],item.srcInFrame??0),end=Math.min(wanted[1],(item.srcInFrame??0)+item.durationInFrames);
        if(end<=start)continue;
        const output:[number,number]=[item.startFrame+start-(item.srcInFrame??0),item.startFrame+end-(item.srcInFrame??0)];
        if(v2Replay&&(output[0]<v2Replay[0]||output[1]>v2Replay[1]))continue;
        if(originalAudioRequired && (t.tracks?.[item.track]?.muted || (item.volume ?? 1) <= 0))
          fail('native_mapping_original_audio_missing',item.id);
        if(item.sourceContentHash&&item.sourceContentHash!==a.source.sourceContentHash)fail('item_source_hash_mismatch',item.id);
        found.push({source:[start,end],output});
        bindings.push({unit_id:u.unit_id,phase:'original',item_id:item.id,source_range_seconds:[start/t.fps,end/t.fps],segment_ids:u.original_segment_ids});
      }
      found.sort((x,y)=>x.output[0]-y.output[0]);
      if(!found.length||found[0].source[0]!==wanted[0]||found.at(-1)!.source[1]!==wanted[1]
        ||found.some((v,i)=>i>0&&(v.source[0]!==found[i-1].source[1]||v.output[0]!==found[i-1].output[1])))fail('native_mapping_original_incomplete_or_repeated',u.unit_id);
      if(found.length)originals.push([found[0].output[0],found.at(-1)!.output[1]]);
    }
    for(const [index,line] of lines.entries()){
      const window:[number,number]=[line.item.startFrame,line.item.startFrame+line.item.durationInFrames];
      if(index&&lines[index-1].item.startFrame+lines[index-1].item.durationInFrames>window[0])fail('native_mapping_narration_order_or_overlap',line.id);
      const raw=(candidate.lines as Row[]).find(v=>v.id===line.id)!,bound=copyLineSourceBinding(b,u,raw,plan);
      const ranges=bound?[...bound.evidence_source_ranges,...bound.context_source_ranges].map(r=>r.source_range_seconds):[];
      const spans:Array<[number,number]>=[];
      const usedEvidence:Array<[number,number]>=[];
      for(const item of t.items){
        const output:[number,number]=[Math.max(window[0],item.startFrame),Math.min(window[1],item.startFrame+item.durationInFrames)];
        if(!visible(item)||output[1]<=output[0]||trackKind(t,item.track)!=='video')continue;
        const asset=doc.assets.find(v=>v.id===item.sourceAssetId);
        if(item.kind==='video'&&item.sourceAssetId===a.source.asset_id){
          if(item.src!==source?.src||(item.playbackRate??1)!==1||item.deletedWordIdx?.length||item.transcriptPlayOrder?.length||item.silenceFrames!==undefined||Object.keys(item.gapCapsMs??{}).length){fail('nonlinear_source_not_inspected',item.id);continue;}
          const used=sourceWindowForTimelineRange(item,output[0]-item.startFrame,output[1]-output[0]);
          const r:[number,number]=[used.startFrame/t.fps,used.endFrame/t.fps];
          if(!rangesCover(ranges.filter(r=>r[1]>r[0]),r,1/t.fps+1e-6))fail('native_mapping_picture_outside_frozen_selection',line.id+':'+item.id);
          else usedEvidence.push(r);
          if(item.sourceContentHash&&item.sourceContentHash!==a.source.sourceContentHash)fail('item_source_hash_mismatch',item.id);
          spans.push(output);bindings.push({unit_id:u.unit_id,phase:'explanation',item_id:item.id,source_range_seconds:r,segment_ids:u.explanation_segment_ids});
        }else if(item.kind==='image'&&asset?.props?.sourceAssetId===a.source.asset_id){
          const seconds=asset.props.sourceSeconds;
          if(item.src!==asset.src||!asset.sourceContentHash||asset.props.sourceHash!==a.source.sourceContentHash
            ||typeof seconds!=='number'||!ranges.some(r=>seconds>=r[0]&&seconds<r[1]+(r[0]===r[1]?1e-7:0))){fail('native_mapping_reference_unbound',line.id+':'+item.id);continue;}
          usedEvidence.push([seconds,seconds]);
          spans.push(output);bindings.push({unit_id:u.unit_id,phase:'explanation',item_id:item.id,source_range_seconds:[seconds,seconds],segment_ids:u.explanation_segment_ids});
        }
      }
      if(!rangesCover(spans,window,0))fail('native_mapping_picture_missing',line.id);
      else for(const pointId of missingLinePointEvidence(b,raw,bound,usedEvidence))
        fail('native_mapping_point_evidence_missing',line.id+':'+pointId);
    }
    const groupOrderValid=()=>{
      try{
        const grouped=groupedPlaybackRelations(plan.phases,(candidate.lines as Row[]).map(line=>String(line.id)),u.unit_id);
        if(!grouped||originals.length!==grouped.originals.length
          ||originals.some((window,index)=>index>0&&window[0]<originals[index-1][1]))return false;
        let offset=0;
        return grouped.groups.every(group=>{
          offset+=group.originals.length;
          let previousId:string|undefined;
          let end=originals[offset-1][1];
          for(const part of group.explanations){
            if(part.lineId===previousId)continue;
            const audio=lines.find(line=>line.id===part.lineId)?.item;
            if(!audio||audio.startFrame<end)return false;
            end=audio.startFrame+audio.durationInFrames;
            previousId=part.lineId;
          }
          return !originals[offset]||end<=originals[offset][0];
        });
      }catch{return false;}
    };
    if(!groupOrderValid())fail('unit_output_order_invalid',u.unit_id);
    if(visualOnlyTeachingUnit(u)&&t.items.some(item=>item.kind==='audio'&&voiceAssets?.has(item.sourceAssetId??'')&&visible(item)
      &&!t.tracks?.[item.track]?.muted&&(item.volume??1)>0
      &&originals.some(original=>overlaps(original,[item.startFrame,item.startFrame+item.durationInFrames]))))
      fail('native_mapping_unplanned_visual_narration',u.unit_id);
    if(originals.length&&(lines.length||visualOnlyTeachingUnit(u))){
      const end=originals.at(-1)![1];
      const explanation=contiguousPlaybackRuns(lines.map(({item})=>[item.startFrame,item.startFrame+item.durationInFrames]),0);
      placements[u.unit_id]={timeline_id:t.id,original_frames:[originals[0][0],end],
        explanation_frames:explanation.length?[explanation[0][0],explanation.at(-1)![1]]:[end,end]};
      teachingPhases[u.unit_id]={original:contiguousPlaybackRuns(originals,0),explanation};
    }
  }
  for(const [index,unit] of b.units.entries()){
    const prior=b.units[index-1];
    if(!prior||!visualOnlyTeachingUnit(unit)&&!visualOnlyTeachingUnit(prior))continue;
    const before=placements[prior.unit_id]??prior.placement,after=placements[unit.unit_id]??unit.placement;
    if(before?.timeline_id===t.id&&after?.timeline_id===t.id
      &&Math.max(...before.original_frames,...before.explanation_frames)>after.original_frames[0])
      fail('unit_output_order_invalid',unit.unit_id);
  }
  if(shortReplays.size){
    const originalItems=new Map<string,Array<[number,number]>>();
    const timelineItems=new Map(t.items.map(item=>[item.id,item]));
    for(const binding of bindings){
      if(binding.phase!=='original')continue;
      const item=timelineItems.get(binding.item_id)!;
      const base=item.startFrame-(item.srcInFrame??0);
      const [from,to]=binding.source_range_seconds;
      const assigned=originalItems.get(item.id)??[];
      assigned.push([base+Math.round(from*t.fps),base+Math.round(to*t.fps)]);
      originalItems.set(item.id,assigned);
    }
    const legacyWindows=b.units.flatMap(unit=>unit.placement?.timeline_id===t.id?[unit.placement.original_frames]:[]);
    for(const [index,unit] of b.units.entries()){
      const phases=teachingPhases[unit.unit_id];
      if(!shortReplays.has(unit.unit_id)||!phases?.original.length)continue;
      const prior=b.units[index-1];
      const previous=prior&&(placements[prior.unit_id]??prior.placement);
      if(prior&&(!previous||previous.timeline_id!==t.id))continue;
      const start=Math.min(previous?.explanation_frames[1]??offset,phases.original[0][0]);
      const end=(phases.explanation.at(-1)??phases.original.at(-1)!)[1];
      for(const item of t.items){
        if(item.kind!=='video'||item.src!==source?.src||!visible(item)
          ||t.tracks?.[item.track]?.muted||(item.volume??1)<=0)continue;
        const audible:[number,number]=[Math.max(start,item.startFrame),Math.min(end,item.startFrame+item.durationInFrames)];
        if(audible[0]<audible[1]&&!rangesCover([...(originalItems.get(item.id)??[]),...legacyWindows],audible,0))
          fail('native_mapping_original_outside_selected_replay',unit.unit_id);
      }
    }
  }
  return {issues,bindings,placements,teachingPhases};
}

export function checkSourceBreakdown(doc: ProjectDoc, checkTimeline = false, checkedOutputWindows?:Map<string,Array<[number,number]>>) {
  const issues: Array<{ code: string; id: string; targets?: string[] }> = [];
  let deliveryOffset=0;
  const native=checkTimeline?nativeExecutionMapping(doc):undefined;
  if(native)issues.push(...native.issues);
  try{const sections=deliverySectionsFromDoc(doc);if(checkTimeline){const delivery=deliveryTimeline(doc,sections,native?.placements);deliveryOffset=delivery.offset;for(const code of delivery.issues)issues.push({code,id:'delivery'});}}catch(e){issues.push({code:e instanceof Error?e.message:'delivery_sections_invalid',id:'delivery'});}
  const bindings: Array<{ unit_id: string; phase: string; item_id: string; source_range_seconds: [number, number]; segment_ids: string[] }> = [];
  const issue = (code: string, id: string, targets?:string[]) => issues.push({ code, id, ...(targets?.length?{targets}:{}) });
  const a = doc.clipMentorAnalysis;
  const b = a?.source_breakdown;
  const result = () => ({ status: issues.length ? 'review_required' as const : 'structurally_ready' as const,
    scope: checkTimeline ? 'registered_timeline_ranges_only' : 'registered_points_and_plan_only', issues, bindings,
    semantic_review_required: true as const, complete_film_accepted: false as const,
    ...(issues.some((i) => i.code === 'copy_picture_outside_explanation') ? {
      copy_source_binding_help: 'Each line needs its own registered point evidence. Explicit slices of a point segment and additional same-unit context go in current picture plan phases[].context_source_ranges: [{segment_id, source_range_seconds:[start,end], purpose}]. A still may use [t,t]. source_seconds encloses these selected ranges; it does not authorize playback of intervening gaps. Context does not prove the teaching claim.',
    } : {}) });
  if (!a || !b) { issue('source_breakdown_missing', 'analysis'); return result(); }
  if (!isSourceBreakdown(b)) { issue('source_breakdown_invalid', 'analysis'); return result(); }
  if (b.review_scope?.kind === 'local_ranges' && b.review_scope.source_ranges.some(r => r[1] > a.source.duration_seconds)) issue('review_scope_out_of_bounds', 'analysis');
  const asset = doc.assets.find((v) => v.id === a.source.asset_id);
  if (!a.source.sourceContentHash || asset?.sourceContentHash !== a.source.sourceContentHash) issue('source_hash_missing_or_changed', a.source.asset_id);
  const segments = new Map(b.segments.map((s) => [s.segment_id, s]));
  const evidence = new Map(a.evidence.map((e) => [e.evidence_id, e]));
  if(b.source_closing){
    const closing=segments.get(b.source_closing.segment_id);
    const tolerance=1/a.source.fps+1e-6;
    if(!closing||closing.source_range_seconds[1]<a.source.duration_seconds-tolerance
      ||b.source_closing.status==='confirmed'&&!closing.claim_evidence_ids.length)
      issue('source_closing_evidence_binding_invalid',b.source_closing.segment_id);
  }
  const selectedSegments = new Set([
    ...b.points.flatMap(point => point.segment_ids),
    ...b.units.flatMap(unit => [...unit.original_segment_ids, ...unit.explanation_segment_ids]),
    ...(b.source_closing ? [b.source_closing.segment_id] : []),
  ]);
  for (const s of b.segments) {
    if (s.source_range_seconds[1] > a.source.duration_seconds) issue('segment_time_out_of_bounds', s.segment_id);
    const groups=Object.entries(segmentEvidenceKinds).map(([field,kinds])=>
      [s[field as keyof typeof segmentEvidenceKinds],kinds] as const);
    if (!groups.some(([ids]) => ids.length) && (!s.inventory || selectedSegments.has(s.segment_id)))
      issue('segment_without_evidence', s.segment_id);
    for (const [ids, kinds] of groups) for (const id of ids) {
      const e = evidence.get(id);
      if (!e || !(kinds as readonly string[]).includes(e.kind)) { issue('segment_evidence_kind_or_reference', id); continue; }
      if (e.call_status === 'failed') issue('segment_observation_failed', id);
      const r = e.source_range_seconds ?? (e.time_seconds === undefined ? undefined : [e.time_seconds, e.time_seconds]);
      if (r && (r[1] < s.source_range_seconds[0] || r[0] > s.source_range_seconds[1])) issue('segment_evidence_outside_range', id);
    }
  }
  for (const p of b.points) {
    if (p.segment_ids.some((id) => !segments.has(id))) issue('point_segment_missing', p.point_id);
    if (!breakdownPointEvidence(b, p.point_id).length) issue('point_without_segment_evidence', p.point_id);
    if (p.role === 'supporting' && !b.points.some((target) => target.point_id === p.supports_point_id && target.role === 'primary')) issue('supporting_primary_missing', p.point_id);
    if (!b.units.some((u) => u.coverage.some((c) => c.point_id === p.point_id))) issue('selected_point_unaccounted', p.point_id);
  }
  for (const unit of a.blueprint) {
    const internal = (unit as unknown as Row).internal_review;
    if (row(internal) && text(internal.current_script_candidate) && !b.units.some((u) => u.unit_id === unit.unit_id)) issue('copy_unit_not_registered', unit.unit_id);
  }
  for (const u of b.units) {
    // Preserve older extra metadata on read, but never silently treat an unknown field as plan authority.
    for (const key of Object.keys(u)) if (!sourceBreakdownUnitFieldSet.has(key)) issue('unrecognized_unit_field', `${u.unit_id}:${key}`);
    const originalRanges = originalPlaybackRanges(b, u);
    const outsideSource = originalRanges.filter(r => r[1] > a.source.duration_seconds);
    if (outsideSource.length) issue('original_playback_out_of_bounds', u.unit_id,
      u.revisit_purpose === undefined ? undefined : outsideSource.map(r => `${r[0]}–${r[1]}s`));
    const blueprint = a.blueprint.find((v) => v.unit_id === u.unit_id);
    if (!blueprint) issue('breakdown_unit_missing', u.unit_id);
    for (const id of [...u.original_segment_ids, ...u.explanation_segment_ids]) if (!segments.has(id)) issue('unit_segment_missing', id);
    for (const c of u.coverage) {
      const p = b.points.find((v) => v.point_id === c.point_id);
      if (!p) { issue('coverage_point_missing', c.point_id); continue; }
      if (p.role === 'supporting' && !u.coverage.some((target) => target.point_id === p.supports_point_id)) issue('supporting_primary_not_in_unit', p.point_id);
      if (c.treatment !== 'explain' && !c.reason) issue('point_treatment_reason_missing', c.point_id);
      if (p.importance === 'must_explain' && (c.treatment === 'omit' || (c.treatment === 'visual_only' && !c.reason))) issue('required_point_not_explained', c.point_id);
      if (c.treatment === 'merged' && !u.coverage.some((target) => target.point_id === c.merged_into_point_id && target.point_id !== c.point_id && target.treatment === 'explain')) issue('merge_target_not_explained', c.point_id);
      if (!['omit'].includes(c.treatment) && !p.segment_ids.some((id) => [...u.original_segment_ids, ...u.explanation_segment_ids].includes(id))) issue('point_picture_not_planned', c.point_id);
    }
    const internal = (blueprint as unknown as Row | undefined)?.internal_review;
    const candidate = row(internal) && typeof internal.current_script_candidate === 'string' ? internal[internal.current_script_candidate] : null;
    const boundPlan = row(internal) && text(internal.current_picture_plan) ? internal[internal.current_picture_plan] : undefined;
    // A grouped plan owns playback order. The two segment lists index available
    // material; concatenating them would invent a full-original-first sequence.
    const order = [...u.original_segment_ids, ...u.explanation_segment_ids].filter((id) => segments.has(id));
    const phases = row(boundPlan) ? boundPlan.phases : undefined;
    const groupedPlan = Array.isArray(phases) && phases.some(p => row(p) && (p.mode === 'original' || p.mode === 'explanation'));
    const phaseOwned = u.revisit_purpose !== undefined;
    if (phaseOwned && row(boundPlan) && !groupedPlan) issue('picture_plan_phases_required',u.unit_id,['phases']);
    const playback = groupedPlan ? selectedOriginalReplay(boundPlan) : undefined;
    // A deliberate short replay can use a subset of the registered evidence.
    // Its ranges still have to match the current grouped phases and the actual edit.
    const originalSegments=u.original_segment_ids.flatMap(id=>{
      const segment=segments.get(id);
      return segment?[segment.source_range_seconds]:[];
    });
    if(playback||phaseOwned||visualOnlyTeachingUnit(u)){
      if(playback){
        if(!text(playback.purpose)||!Array.isArray(playback.ranges))
          issue('picture_plan_original_selection_invalid',u.unit_id,['original_playback']);
        else if(JSON.stringify(playback.ranges)!==JSON.stringify(originalRanges))
          issue('picture_plan_original_order_mismatch',u.unit_id,['original_playback.ranges']);
      }
      for(const [index,r] of originalRanges.entries()){
        if(!rangesCover(originalSegments,r,phaseOwned ? 1e-6 : 1 / a.source.fps + 1e-6))
          issue('picture_plan_original_outside_evidence',u.unit_id,phaseOwned
            ?[`original[${index}]:${r[0]}–${r[1]}s`]:[`original[${index}]`]);
      }
    }else for(const id of u.original_segment_ids){
      const r=segments.get(id)?.source_range_seconds;
      if(r&&!rangesCover(originalRanges,r,1 / a.source.fps + 1e-6))issue('original_segment_outside_playback',id);
    }
    let grouped: ReturnType<typeof groupedPlaybackRelations> = null;
    try {
      grouped = groupedPlaybackRelations(phases,
        row(candidate) && Array.isArray(candidate.lines) ? candidate.lines.filter(row).map(l => String(l.id)) : [], u.unit_id);
      if (grouped) {
        const {originals}=grouped;
        const playbackSlots=Array.from({length:Math.max(originals.length,originalRanges.length)},(_,index)=>index)
          .filter(index=>JSON.stringify(originals[index])!==JSON.stringify(originalRanges[index])).map(index=>`original[${index}]`);
        if(playbackSlots.length)issue('picture_plan_original_order_mismatch',u.unit_id,playbackSlots);
        const revisitSlots:string[]=[];
        if (!phaseOwned && !registeredRevisitRanges(u, id => segments.get(id)?.source_range_seconds, grouped,revisitSlots))
          issue('picture_plan_revisits_mismatch',u.unit_id,revisitSlots);
        if(phaseOwned && u.revisit_purpose===null && grouped.backwardCuts.length)
          issue('picture_plan_revisit_purpose_missing',u.unit_id,grouped.backwardCuts.map(cut=>`phase[${cut.phase_index}]:${cut.line_id}`));
      }
    } catch (error) {
      if(error instanceof PicturePlanIssue)issue(error.code,error.unitId,error.targets);
      else issue('picture_plan_phase_invalid',u.unit_id);
    }
    if (!groupedPlan && !phaseOwned) for (let i = 1; i < order.length; i++) {
        const from = segments.get(order[i - 1])!, to = segments.get(order[i])!;
        if (to.source_range_seconds[0] < from.source_range_seconds[1] - 1 / a.source.fps
          && !u.revisits.some((r) => r.from_segment_id === from.segment_id && r.to_segment_id === to.segment_id)) issue('revisit_not_registered', u.unit_id);
    }
    if (!phaseOwned) for (const r of u.revisits) if (!order.includes(r.from_segment_id) || !order.includes(r.to_segment_id)) issue('revisit_segment_missing', u.unit_id);
    if (row(internal) && internal.current_script_candidate !== undefined && (!text(internal.current_script_candidate)
      || !row(candidate) || !Array.isArray(candidate.lines))) issue('copy_candidate_pointer_invalid', u.unit_id);
    if (row(internal) && internal.current_picture_plan !== undefined) {
      const plan = text(internal.current_picture_plan) ? internal[internal.current_picture_plan] : null;
      if (!row(plan)) issue('picture_plan_pointer_invalid', u.unit_id);
      else if (plan.script_candidate_id !== internal.current_script_candidate) issue('picture_plan_candidate_mismatch', u.unit_id);
      else if (picturePlanCopyError(plan, candidate)) issue('picture_plan_copy_mismatch', u.unit_id);
    }
    if (row(candidate) && Array.isArray(candidate.lines)) {
      const linePoints = new Set<string>();
      for (const line of candidate.lines) {
        if (!row(line)) continue;
        const ids = strings(line.point_ids) ? line.point_ids : text(line.point) ? [line.point] : [];
        ids.forEach((id) => linePoints.add(id));
        if (!ids.length || ids.some((id) => !u.coverage.some((c) => c.point_id === id))) issue('copy_point_not_registered', u.unit_id, [String(line.id)]);
        const plan = row(internal) && text(internal.current_picture_plan) ? internal[internal.current_picture_plan] : undefined;
        const binding=copyLineSourceBinding(b,u,line,plan);
        if(!binding)issue('copy_picture_outside_explanation',u.unit_id,phaseOwned
          ?[String(line.id),JSON.stringify(line.source_seconds)]:[String(line.id)]);
        else if(grouped){
          const windows=[...binding.evidence_source_ranges,...binding.context_source_ranges].map(item=>item.source_range_seconds);
          const parts=grouped.groups.flatMap(group=>group.explanations).filter(part=>part.lineId===line.id);
          const outside=parts.filter(part=>{
            // The phase is an envelope over the selected slices. It cannot
            // authorize the gaps as footage or extend past either bound edge.
            const [start,end]=part.source;
            const startBound=windows.some(([a,b])=>a<=start+1e-6&&(start<b||a===b&&start===a));
            const endBound=windows.some(([a,b])=>end<=b+1e-6&&(end>a||a===b&&end===a));
            return !startBound||!endBound || phaseOwned&&!rangesCover(windows,part.source,1e-6);
          });
          if(outside.length||parts.length&&missingLinePointEvidence(b,line,binding,parts.map(part=>part.source)).length)
            issue('picture_plan_replay_outside_evidence',u.unit_id,phaseOwned
              ?[String(line.id),...(outside.length?outside:parts).map(part=>`${part.source[0]}–${part.source[1]}s`)]:[String(line.id)]);
        }
      }
      for (const c of u.coverage) if (['explain', 'merged'].includes(c.treatment) && !linePoints.has(c.point_id)) issue('selected_point_missing_from_copy', u.unit_id, [c.point_id]);
    }
    if (!checkTimeline) continue;
    const activePlan = row(internal) && text(internal.current_picture_plan) ? internal[internal.current_picture_plan] : undefined;
    const executable = executableRows(activePlan);
    if (executable !== undefined) {
      const before=issues.length;
      const windows=checkPlannedRows(doc,b,u,candidate,activePlan,executable,issue,bindings,deliveryOffset,!!checkedOutputWindows);
      if(windows&&issues.length===before)checkedOutputWindows?.set(u.unit_id,windows);
      continue;
    }
    if(native?.placements[u.unit_id]||native?.issues.some(i=>i.id===u.unit_id||row(candidate)&&Array.isArray(candidate.lines)&&candidate.lines.some(l=>row(l)&&String(i.id).startsWith(String(l.id))))){
      bindings.push(...native.bindings.filter(v=>v.unit_id===u.unit_id));continue;
    }
    const placement = u.placement;
    const tl = doc.timelines.find((t) => t.id === placement?.timeline_id);
    if (!placement || !tl) { issue('unit_placement_missing', u.unit_id); continue; }
    if (placement.timeline_id !== doc.activeTimelineId) issue('unit_placement_targets_other_timeline', u.unit_id);
    if (tl.fps !== a.source.fps) { issue('source_frame_clock_unverified', u.unit_id); continue; }
    if (placement.original_frames[1] > placement.explanation_frames[0]) issue('unit_output_order_invalid', u.unit_id);
    for (const [phase, window, planned] of [
      ['original', placement.original_frames, u.original_segment_ids], ['explanation', placement.explanation_frames, u.explanation_segment_ids],
    ] as const) {
      if(phase==='explanation'&&visualOnlyTeachingUnit(u))continue;
      const actual: Array<[number, number]> = [];
      const expected = phase === 'original' ? originalRanges : planned.flatMap((id) => segments.has(id) ? [segments.get(id)!.source_range_seconds] : []);
      for (const item of tl.items) {
        if (item.startFrame >= window[1] || item.startFrame + item.durationInFrames <= window[0]) continue;
        if (tl.tracks?.[item.track]?.hidden || item.transform?.opacity === 0) continue;
        if (item.kind === 'sequence') { issue('nested_source_not_inspected', item.id); continue; }
        if (item.kind !== 'video') continue;
        const sameSource = item.sourceAssetId ? item.sourceAssetId === a.source.asset_id : item.src === asset?.src;
        if (!sameSource) continue;
        if (item.sourceContentHash && item.sourceContentHash !== a.source.sourceContentHash) issue('item_source_hash_mismatch', item.id);
        if (!Number.isFinite(item.playbackRate ?? 1) || (item.playbackRate ?? 1) <= 0 || !Number.isFinite(item.srcInFrame ?? 0) || (item.srcInFrame ?? 0) < 0) { issue('item_source_timing_invalid', item.id); continue; }
        if (item.deletedWordIdx?.length || item.transcriptPlayOrder?.length || item.silenceFrames !== undefined || Object.keys(item.gapCapsMs??{}).length) { issue('nonlinear_source_not_inspected', item.id); continue; }
        const start = Math.max(window[0], item.startFrame), end = Math.min(window[1], item.startFrame + item.durationInFrames);
        const source = sourceWindowForTimelineRange(item, start - item.startFrame, end - start);
        // The editor's media source offsets use its frame clock; do not divide by the output-export FPS.
        const r: [number, number] = [source.startFrame / tl.fps, source.endFrame / tl.fps];
        actual.push(r);
        const matches = planned.filter((id) => { const s = segments.get(id)?.source_range_seconds; return s && s[0] < r[1] && s[1] > r[0]; });
        bindings.push({ unit_id: u.unit_id, phase, item_id: item.id, source_range_seconds: r, segment_ids: matches });
        if (!expected.some((plannedRange) => plannedRange[0] < r[1] && plannedRange[1] > r[0])) issue('timeline_source_unplanned', item.id);
      }
      const tolerance = 1 / tl.fps + 1e-6;
      if (!expected.length || expected.some((r) => !rangesCover(actual, r, tolerance)) || actual.some((r) => !rangesCover(expected, r, tolerance))) issue('timeline_source_range_mismatch', `${u.unit_id}:${phase}`);
    }
  }
  return result();
}
