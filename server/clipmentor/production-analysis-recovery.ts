import { revisionOf } from '../../src/agent/external-edit-session';
import { isPanelBlueprintDraft, type ProductionTask } from './production-task';
import { panelBlueprintRequirementsDigest } from './production-review-requirements';
import type { HandoffPolicy } from '../../shared/clipmentor-handoff';
import { productionWorkDeadline } from './production-shared-clock';
import { productionReferenceStop } from './production-references';
import type { ProjectDoc } from '../../src/editor/types';
import { isClipMentorAnalysis } from '../../src/clipmentor/analysis';
import { copyPreparationReady, prepareSourceBreakdownWrite } from '../../src/clipmentor/source-breakdown';
import {teachingPointGaps,type teachingBaselineSource} from './teaching-baseline-source';
import { digestValue } from '../agent-runs/store-values';
import { redactTextForAgentRuntime } from '../../src/agent/runtime-artifact';

type Event = { type: string; data: unknown };
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};

// Only the uncommitted, evidence-only supplement can be lost. A failed change to
// a selected point, an unknown tool outcome, or a concurrent write cannot be adopted.
export function recoveredAnalysisWrite(doc: ProjectDoc, events: readonly Event[], error: string,
  sourceFor: (doc: ProjectDoc) => ReturnType<typeof teachingBaselineSource>) {
  const analysis = doc.clipMentorAnalysis;
  if (!isClipMentorAnalysis(analysis) || !analysis.points.length || !analysis.blueprint.length ||
      analysis.source_breakdown?.review_scope?.kind !== 'full_source' || !copyPreparationReady(doc)) return;
  const revision = analysis.revision;
  const unresolved = new Set<string>();
  const pending = new Map<string, Record<string, unknown>>();
 const reportedError = redactTextForAgentRuntime(error);
  let registered: string | undefined;
  let rejected: string | undefined;
  for (const event of events) {
    if (event.type !== 'server-tool-request' && event.type !== 'server-tool-result') continue;
    const data = record(event.data);
    if (typeof data.toolCallId !== 'string' || typeof data.name !== 'string') return;
    if (event.type === 'server-tool-result') {
      const reference=typeof data.referenceOperation==='string'?data.name+'\0'+data.referenceOperation:undefined;
      if(reference&&data.referenceResolved===true)unresolved.delete(reference);
      const key=data.referenceResolved===true?data.name:reference??data.name;
      if (data.success === true) unresolved.delete(key);
      else unresolved.add(key);
    }
    if (['read_clipmentor_analysis', 'read_clipmentor_references', 'read_agent_artifact', 'read_project', 'load_skill'].includes(String(data.name))) continue;
    if (event.type === 'server-tool-request') {
      if (pending.size) return; // Overlapping writes have no unambiguous publication order.
      pending.set(data.toolCallId, data);
      continue;
    }
    const request = pending.get(data.toolCallId);
    if (!request || request.name !== data.name || !request.args || request.argsDigest !== data.argsDigest ||
        request.argsDigest !== digestValue(request.args)) return;
    pending.delete(data.toolCallId);
    const args = record(request.args), result = record(data.result);
    if (data.name === 'revise_clipmentor_analysis' && args.action === 'set_source_breakdown' &&
        (record(args.record).review_scope === undefined || record(record(args.record).review_scope).kind === 'full_source') &&
        data.success === true && result.ok === true && result.revision === revision && args.expectedRevision === revision - 1) {
      const prepared = prepareSourceBreakdownWrite(args.record);
      if (!prepared.issues.length &&
          digestValue({...record(prepared.record), review_scope:analysis.source_breakdown.review_scope}) === digestValue(analysis.source_breakdown)) {
        registered = data.toolCallId;
        rejected = undefined;
        continue;
      }
    }
    const fields = record(args.records);
    if (registered && data.name === 'revise_clipmentor_analysis' && args.action === 'append' &&
        args.expectedRevision === revision && Object.keys(fields).length === 1 && Array.isArray(fields.evidence) && fields.evidence.length &&
        fields.evidence.every(item => record(item).kind === 'operator_supplied') &&
        data.success === false && typeof result.error === 'string' && /nothing changed\.?$/i.test(result.error) &&
        reportedError.includes('revise_clipmentor_analysis: ' + redactTextForAgentRuntime(result.error))) {
      rejected = data.toolCallId;
      continue;
    }
    registered = rejected = undefined;
  }
  if (!registered || !rejected || pending.size || unresolved.size !== 1 || !unresolved.has('revise_clipmentor_analysis') ||
      teachingPointGaps(sourceFor(doc), doc).length) return;
  return { registeredWrite:registered, rejectedSupplement:rejected, analysisRevision:revision };
}

/** Ignore prose and point ordering when the validator identified the failed fields. */
export function sourceBreakdownFailures(stop: AbortController) {
  const seen = new Set<string>();
  return (name: string, args: Record<string, unknown>, result: unknown) => {
    if (name !== 'revise_clipmentor_analysis' || args.action !== 'set_source_breakdown') return;
    const failure = record(result);
    let failedFields: unknown;
    switch (failure.error) {
      case 'Invalid source breakdown; nothing changed':
        failedFields = Array.isArray(failure.issues) && failure.issues.length
          ? failure.issues.map(entry => {
            const { point_id, field, code } = record(entry);
            return JSON.stringify([point_id, field, code]);
          }) : 'invalid_structure_without_field';
        break;
      case 'breakdown_point_evidence_unbound':
        if (typeof failure.point_id !== 'string') return;
        failedFields = failure.point_id;
        break;
      case 'Resolve breakdown source/reference issues before saving': {
        const issues = failure.blocking_issues ?? record(failure.breakdown_check).issues;
        if (!Array.isArray(issues) || !issues.length) return;
        failedFields = issues.map(entry => {
          const { id, code } = record(entry);
          return JSON.stringify([id, code]);
        });
        break;
      }
      default:
        if (failure.code !== 'teaching_selection_scope_invalid') return;
        failedFields = failure.code;
    }
    const identities=(Array.isArray(failedFields)?failedFields:[failedFields])
      .map(field=>digestValue([args.expectedRevision,failure.error,field]));
    if(identities.some(identity=>seen.has(identity)))stop.abort(new Error(noBreakdownProgress));
    else identities.forEach(identity=>seen.add(identity));
  };
}

const noBreakdownProgress = 'production_source_breakdown_no_progress';

export function teachingAnalysisAuthority(task: ProductionTask, policy: HandoffPolicy | null) {
  return digestValue({brief: task.input.brief, feedback: task.blueprintFeedback,
    feedbackRevision: task.blueprintFeedbackRevision, policy: panelBlueprintRequirementsDigest(policy)});
}

export function restoreTeachingAnalysis(task: ProductionTask, stored: ProjectDoc, revision: string) {
  const publication = task.teachingAnalysisPublication;
  if (!publication || publication.repairEpoch !== task.repairs ||
      (task.projectRevision !== undefined && publication.baseRevision !== task.projectRevision) ||
      publication.artifact.revision !== publication.revision ||
      !isClipMentorAnalysis(publication.analysis) || publication.analysis.source.asset_id !== task.input.sourceAssetId ||
      (revision !== publication.baseRevision && revision !== publication.revision)) return;

  const source = publication.analysis.source;
  const restored = revision !== publication.baseRevision ? stored : {
    ...stored,
    assets: stored.assets.map(asset => asset.id === source.asset_id && source.sourceContentHash && !asset.sourceContentHash
      ? { ...asset, sourceContentHash: source.sourceContentHash } : asset),
    clipMentorAnalysis: publication.analysis,
  };
  if (revisionOf(restored) !== publication.revision || digestValue(restored) !== publication.outputDigest) return;
  return restored;
}

export function canContinueTeachingAnalysis(task: ProductionTask, saved: { doc: ProjectDoc; revision: string },
  policy: HandoffPolicy | null) {
  return task.status === 'blocked' && task.stage === 'analysis' && !task.completed.analysis && isPanelBlueprintDraft(task) &&
    Date.now() < productionWorkDeadline(task) &&
    ![noBreakdownProgress, productionReferenceStop, 'checkpoint_write_failed:'].some(code => task.error?.includes(code)) &&
    task.teachingAnalysisPublication?.inputDigest === teachingAnalysisAuthority(task, policy) &&
    !!restoreTeachingAnalysis(task, saved.doc, saved.revision);
}

/** One explicit recovery of the legacy format failure before any analysis was published. */
export function failedInitialBreakdownWrite(task: import('./production-task').ProductionTask) {
  return task.input.humanBlueprintReview === true && task.input.authorBackend === 'codex'
    && !!task.input.panelDelivery && task.stage === 'analysis' && task.status === 'blocked'
    && task.repairs === 0 && task.projectRevision === undefined && !task.teachingAnalysisPublication
    && !Object.keys(task.completed).length && task.attempts.model === 1
    && Object.entries(task.attempts).every(([kind, count]) => kind === 'model' || count === 0)
    && Object.keys(task.effects).length === 1 && task.effects['analysis:initial:0:author-0']?.status === 'completed'
    && !!task.error?.includes('revise_clipmentor_analysis: Invalid source breakdown; nothing changed');
}
