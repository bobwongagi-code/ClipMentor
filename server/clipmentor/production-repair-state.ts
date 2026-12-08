import type {SourceVideoTask} from '../../shared/clipmentor-source-video';
import type {currentReviewRepair} from './execution-view';
import type {bindProductionFeedback} from './production-feedback';
import type {BaselineReview} from './teaching-baseline-validator';
import type {TeachingRebuild} from './teaching-baseline-rebuild';
import type {TeachingRepairScope} from './production-teaching-repair-scope';

type BoundCopyReview = Extract<Awaited<ReturnType<typeof currentReviewRepair>>, {status:'bound'}>;
type ReviewRepair = Partial<Omit<BoundCopyReview,'status'>> & {
  status?: 'bound' | 'receipt_missing' | 'receipt_stale';
};

export interface ActiveProductionRepair {
  repair?: ReviewRepair;
  pending_review_repair?: ReviewRepair;
  teaching_rebuild?: TeachingRebuild;
  teaching_repair_scope?: TeachingRepairScope;
  pending_blueprint_feedback?: {text:string;revision:string;unitIds?:string[]};
  final_feedback?: Partial<Awaited<ReturnType<typeof bindProductionFeedback>>> & {
    authority?: string;
    preview_ending_findings?: string[];
  };
  audio_picture_repair?: {groups:Array<{unit_id:string}>;instruction?:string};
  narration_repair_digest?: string;
  narration_repair_findings?: BaselineReview['narration_checks'];
  narration_repair_scope?: string;
  review_contract_recheck?: boolean;
  source_observation_recovery?: SourceVideoTask;
  source_evidence_import?: string;
  canvas_reflow?: {project_revision:string;project_digest:string;target_width:number;target_height:number};
  evidence_recheck?: {previousReview:string;recheckItems:Array<{question:string;unit_id:string;line_id:string}>};
  creator_receipt_retry?: {effect:string;revision:string;epoch:number};
}

export interface ProductionRepairDiagnostics {
  revision?: string;
  blueprint_structure_issue?: string;
  teaching_baseline_issue?: string;
  blueprint_digest?: string;
  author_self_check_source_digest?: string;
  teaching_baseline_digest?: string;
  author_self_check?: Array<{id:string;status:string;reason?:string}>;
  creator_quality_findings?: Array<{key:string;reason:string}>;
  execution_validation_error?: string;
  receipt?: unknown;
  /** Stage evidence forwarded verbatim to the existing diagnostic consumers. */
  stageArtifact?: Record<string, unknown>;
}

/** Outcomes carried across repair attempts, including attempts made before a restart. */
export interface ProductionRepairHistory {
  creator_quality_seen?: Record<string, string[]>;
  preview_alignment_findings?: string[];
  picture_repair_coverage?: string[];
  last_picture_repair_issue?: string | null;
  teaching_main_arbitration?: {
    oldPointId: string;
    proposedPointId: string;
    revision?: string;
    sourceHash?: string;
    priorOperation?: string;
    reviewOperation?: string;
    reason?: string;
    evidenceId?: string;
    quote?: string;
  };
  teaching_playback_replan?: string[];
}

export interface ProductionRepairContext {
  activeRepair?: ActiveProductionRepair;
  diagnostics?: Readonly<ProductionRepairDiagnostics>;
  history?: ProductionRepairHistory;
}

const activeRepairFields = {
  repair: true,
  pending_review_repair: true,
  teaching_rebuild: true,
  teaching_repair_scope: true,
  pending_blueprint_feedback: true,
  final_feedback: true,
  audio_picture_repair: true,
  narration_repair_digest: true,
  narration_repair_findings: true,
  narration_repair_scope: true,
  review_contract_recheck: true,
  source_observation_recovery: true,
  source_evidence_import: true,
  canvas_reflow: true,
  evidence_recheck: true,
  creator_receipt_retry: true,
} satisfies Record<keyof ActiveProductionRepair, true>;

const diagnosticFields = {
  revision: true,
  blueprint_structure_issue: true,
  teaching_baseline_issue: true,
  blueprint_digest: true,
  author_self_check_source_digest: true,
  teaching_baseline_digest: true,
  author_self_check: true,
  creator_quality_findings: true,
  execution_validation_error: true,
  receipt: true,
} satisfies Record<Exclude<keyof ProductionRepairDiagnostics, 'stageArtifact'>, true>;

type FlatHistoryKey = keyof ProductionRepairHistory;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

const historyFields = {
  creator_quality_seen: (value: unknown) => isRecord(value) && Object.values(value).every(isStringList),
  preview_alignment_findings: isStringList,
  picture_repair_coverage: isStringList,
  last_picture_repair_issue: (value: unknown) => value === null || typeof value === 'string',
  teaching_main_arbitration: (value: unknown) => isRecord(value)
    && typeof value.oldPointId === 'string' && typeof value.proposedPointId === 'string',
  teaching_playback_replan: isStringList,
} satisfies Record<FlatHistoryKey, (value: unknown) => boolean>;

/** Checkpoint v1 and stage artifacts both carry flat repair records. */
export function readProductionRepairContext(fields: Record<string, unknown>): ProductionRepairContext {
  const activeRepair: Array<[string, unknown]> = [];
  const diagnostics: Array<[string, unknown]> = [];
  const history: Array<[string, unknown]> = [];
  const stageArtifact: Array<[string, unknown]> = [];
  for (const [key, value] of Object.entries(fields)) {
    if (Object.hasOwn(activeRepairFields, key)) {
      activeRepair.push([key, value]);
    } else if (Object.hasOwn(diagnosticFields, key)) {
      diagnostics.push([key, value]);
    } else if (Object.hasOwn(historyFields, key)) {
      if (value !== undefined && !historyFields[key as FlatHistoryKey](value)) {
        throw Error('production_repair_history_invalid: ' + key);
      }
      history.push([key, value]);
    } else {
      stageArtifact.push([key, value]);
    }
  }
  if (stageArtifact.length) diagnostics.push(['stageArtifact', Object.fromEntries(stageArtifact)]);
  return {
    ...(activeRepair.length ? {activeRepair: Object.fromEntries(activeRepair)} : {}),
    ...(diagnostics.length ? {diagnostics: Object.fromEntries(diagnostics)} : {}),
    ...(history.length ? {history: Object.fromEntries(history) as ProductionRepairHistory} : {}),
  };
}

export function productionRepairRecord({activeRepair, diagnostics, history}: ProductionRepairContext): Record<string, unknown> {
  const {stageArtifact, ...fields} = diagnostics ?? {};
  return {...stageArtifact, ...fields, ...activeRepair, ...history};
}

export function updateProductionRepair(
  context: ProductionRepairContext | undefined,
  update: ProductionRepairContext,
): ProductionRepairContext {
  return {
    ...context,
    ...(update.activeRepair ? {activeRepair: {...context?.activeRepair, ...update.activeRepair}} : {}),
    ...(update.diagnostics ? {diagnostics: {...context?.diagnostics, ...update.diagnostics}} : {}),
    ...(update.history ? {history: {...context?.history, ...update.history}} : {}),
  };
}

function clearActive(
  context: ProductionRepairContext | undefined,
  remove: (active: ActiveProductionRepair) => ActiveProductionRepair,
): ProductionRepairContext | undefined {
  if (!context?.activeRepair) return context;
  const {activeRepair, ...retained} = context;
  const active = remove(activeRepair);
  return Object.keys(active).length ? {...retained, activeRepair: active} : retained;
}

export const withoutNarrationRepair = (context: ProductionRepairContext | undefined) =>
  clearActive(context, ({
    narration_repair_digest: _digest,
    narration_repair_findings: _findings,
    narration_repair_scope: _scope,
    ...retained
  }) => retained);

export const withoutReviewRepair = (context: ProductionRepairContext | undefined) =>
  clearActive(context, ({repair: _review, pending_review_repair: _pending, ...retained}) => retained);

export const withoutPendingBlueprintFeedback = (context: ProductionRepairContext | undefined) =>
  clearActive(context, ({pending_blueprint_feedback: _pending, ...retained}) => retained);

export function resetBlueprintRepair(context: ProductionRepairContext) {
  const reset = clearActive(withoutNarrationRepair(context), ({
    teaching_rebuild: _rebuild, teaching_repair_scope: _scope, ...retained
  }) => retained)!;
  const {diagnostics, history, ...retained} = reset;
  const {teaching_baseline_issue: _baseline, blueprint_structure_issue: _structure, ...otherDiagnostics} = diagnostics ?? {};
  const {last_picture_repair_issue: _picture, picture_repair_coverage: _coverage, ...otherHistory} = history ?? {};
  return {
    ...retained,
    ...(Object.keys(otherDiagnostics).length ? {diagnostics: otherDiagnostics} : {}),
    ...(Object.keys(otherHistory).length ? {history: otherHistory} : {}),
  };
}
