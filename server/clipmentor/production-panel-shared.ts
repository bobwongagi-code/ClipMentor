import type { ServerResponse } from 'node:http';
import type { ProjectDoc } from '../../src/editor/types';
import type { DeliverySection } from '../../src/clipmentor/delivery-sections';
import { deliverySectionsFromDoc } from '../../src/clipmentor/delivery-bindings';
import { sourcePerformanceCriterion, type HandoffPolicy } from '../../shared/clipmentor-handoff';
import { blueprintNotices } from '../../shared/clipmentor-review-feedback';
import { digestValue } from '../agent-runs/store-values';
import { loadOfflineStoredProject } from '../external-agent/offline-project-store';
import { candidateTeachingReview, usesGroupReviewDisposition, v2ReviewNotice } from './blueprint-review-board-disposition';
import type { TimingFinding } from './blueprint-picture-timing';
import type { createLineAudition } from './blueprint-line-audio';
import type { renderTeachingExcerpt } from './blueprint-teaching-excerpt';
import { readHandoffPolicy } from './handoff';
import { editedGroupAwaitingReview } from './production-editor-groups';
import { readableSourceObservationDraft } from './production-observation-continuation';
import { panelReviewIssue } from './production-panel-review';
import { panelBlueprintRequirementsDigest, productionReviewRequirements } from './production-review-requirements';
import { productionWorkDeadline } from './production-shared-clock';
import { isPanelBlueprintDraft, panelAuthorCheckMatches, type ProductionTask } from './production-task';
import { latestPanelProductionTask, productionTaskStore } from './production-task-store';
import { boundVisualCriteria } from './visual-done-criteria';
import type { PublishedNarrationDecision } from './teaching-baseline-validator';
import type { PanelMediaStore } from './production-panel-media';

export type PanelSettings = { unavailable: string } | { provider: 'openai'; model: string; apiMode: 'chat' | 'responses'; backend: 'api' | 'codex' };

export const panelServiceUnavailable = '制作服务暂时不可用。';
export const boardPresentationVersion = 'panel-opinions-v31';
export const panelMaterialsUnavailable = '所需素材不齐全或无法读取，请重新核对上传素材。';
export const missingPreviewReviewCredential = '服务端尚未配置成片复核凭据。';

export function needsSourceRequirementsMaintenance(task: ProductionTask) {
  return !!task.input.panelDelivery && !!task.input.openingComparison?.results
    && !sourcePerformanceCriterion(task.input.doneCriteria ?? []);
}

export function boardPresentation(doc: ProjectDoc) {
  return doc.clipMentorAnalysis?.source_breakdown?.units?.some(unit => unit.teaching_selection?.first_glance?.trim())
    ? boardPresentationVersion : undefined;
}

export function stoppedCandidateReadable(task: ProductionTask, revision: string) {
  return isPanelBlueprintDraft(task) && task.status === 'blocked' && task.stage === 'copy_review'
    && task.projectRevision === revision && task.completed.blueprint?.artifact.revision === revision
    && (task.input.blueprintGeneration?.visualReview === 'candidate-frames-v1' || !!candidateTeachingReview(task, revision));
}

export async function currentPanelTask(projectId: string) {
  return latestPanelProductionTask(projectId);
}

export function panelBlueprintProductionAvailable(task: ProductionTask, revision: string, requirementsDigest: string) {
  if (task.attempts.model >= task.input.budget.model) return false;
  const deadline = productionWorkDeadline(task);
  // Human review of a settled draft starts separate output tasks on confirmation.
  return Date.now() < deadline || (task.completed.blueprint?.at ?? Infinity) < deadline
    && panelAuthorCheckMatches(task, revision, requirementsDigest);
}

export function canResumeUndispatchedAnalysis(task: ProductionTask) {
  return task.input.humanBlueprintReview === true && task.input.authorBackend === 'codex'
    && task.stage === 'analysis' && task.status === 'blocked'
    && task.error === 'Error: Server production requires API backend; desktop fallback is forbidden'
    && !Object.keys(task.completed).length && !Object.keys(task.effects).length
    && Object.values(task.attempts).every(attempts => attempts === 0);
}

export function canResumeSavedAnalysis(task: ProductionTask) {
  return task.input.humanBlueprintReview === true && task.input.authorBackend === 'codex'
    && task.stage === 'analysis' && task.status === 'blocked' && task.repairs === 0
    && task.error?.includes('view_asset_frames: Exact video asset or item ID required')
    && task.error.includes('read_clipmentor_analysis: storyboard_current_plan_unavailable')
    && !Object.keys(task.completed).length && task.attempts.model === 1
    && Object.entries(task.attempts).every(([kind, count]) => kind === 'model' || count === 0)
    && Object.entries(task.effects).length === 1 && task.effects['analysis:initial:0:author-0']?.status === 'completed';
}

/** Presentation-only union: never import the sibling's stale common body. */
export function combinePanelBlueprintEndings(primary: ProjectDoc, sibling: ProjectDoc) {
  if (primary.clipMentorAnalysis?.source?.sourceContentHash !== sibling.clipMentorAnalysis?.source?.sourceContentHash) throw Error('片尾原片不一致');
  const ending = deliverySectionsFromDoc(sibling).find(section => section.kind === 'creator_invitation' && section.section_id === 'new_contact');
  if (!ending) throw Error('新建联片尾方案缺失');
  const result = structuredClone(primary);
  for (const asset of sibling.assets) {
    const prior = result.assets.find(a => a.id === asset.id);
    if (prior) { if (prior.src !== asset.src || prior.sourceContentHash !== asset.sourceContentHash) throw Error('片尾素材冲突'); }
    else result.assets.push(structuredClone(asset));
  }
  const plans = result.clipMentorAnalysis!.blueprint.map(unit => {
    const review = (unit as unknown as { internal_review: Record<string, unknown> }).internal_review;
    return review?.[String(review.current_picture_plan)] as { delivery_sections?: DeliverySection[] } | undefined;
  });
  const owner = plans.find(plan => plan?.delivery_sections?.some(section => section.kind === 'creator_invitation' && section.section_id === 'existing_partner'));
  if (!owner) throw Error('已合作片尾方案缺失');
  if (plans.some(plan => plan?.delivery_sections?.some(section => section.section_id === 'new_contact'))) throw Error('片尾方案重复');
  owner.delivery_sections!.push(ending);
  deliverySectionsFromDoc(result); // Validate real material bindings without approving them.
  return result;
}

export type PanelBoardEntry = {
  identity: string;
  artifactIdentity: string;
  revision: string;
  criteriaDigest?: string;
  requirementsDigest?: string;
  siblingRevision?: string;
  unreadableGroups: Set<string>;
  timing: Map<string, TimingFinding>;
  timingReady: boolean;
  assertUnchanged?: () => Promise<void>;
  file: Promise<string>;
};

export type PanelRuntimeDeps = {
  launch: (task: ProductionTask) => void;
  active: (id: string, projectId: string) => boolean;
  deferred: (taskId: string) => boolean;
  reserveSlot: (projectId: string) => () => void;
  renderExcerpt: typeof renderTeachingExcerpt;
  launchQueuedOutputs: (children: ProductionTask[], origin: string) => void;
  canContinueBlueprintRepair: (task: ProductionTask, saved: Awaited<ReturnType<typeof loadOfflineStoredProject>>, policy?: HandoffPolicy | null) => boolean;
  settings: (fresh?: boolean) => Promise<PanelSettings>;
  startSettings: (fresh?: boolean) => PanelSettings | Promise<PanelSettings>;
  boards: Map<string, PanelBoardEntry>;
  auditionLine: ReturnType<typeof createLineAudition>;
  media: PanelMediaStore;
  getExcerpt: (cacheKey: string, render: () => Promise<Buffer>) => Promise<Buffer>;
};

export function createPanelRequestHelpers(
  projectId: string,
  task: ProductionTask | undefined,
  manifestTask: ProductionTask | undefined,
  policy: HandoffPolicy | null,
  res: ServerResponse,
) {
  const snapshot = async () => {
    const saved = await loadOfflineStoredProject(projectId);
    if (!saved) throw new Error('制作工程不存在');
    return saved;
  };
  const send = (data: unknown) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(data));
  };
  const readRequirements = async () => manifestTask
    ? await readHandoffPolicy(projectId) ?? manifestTask.blueprintApproval?.requirements ?? null
    : productionReviewRequirements(projectId);
  const draftChecked = (current: ProductionTask, revision: string, currentPolicy: HandoffPolicy | null) =>
    !isPanelBlueprintDraft(current) || panelAuthorCheckMatches(current, revision, panelBlueprintRequirementsDigest(currentPolicy));
  const draftAccess = async (current: ProductionTask, saved: Awaited<ReturnType<typeof snapshot>>, currentPolicy: HandoffPolicy | null) => {
    if (editedGroupAwaitingReview(current, saved.doc, saved.revision)) return { notice: blueprintNotices.editorPending };
    if (draftChecked(current, saved.revision, currentPolicy) || stoppedCandidateReadable(current, saved.revision)) return {notice:v2ReviewNotice(saved.doc)};
    if (await readableSourceObservationDraft(current, saved)) return { notice: blueprintNotices.sourceObservationStopped };
  };
  // This identity belongs to the HTTP review surface, never to the authored blueprint.
  const boardSubject = async (revision: string, currentTask = task, currentPolicy = policy, draftNotice?: string) => {
    const parent = currentTask?.blueprintApproval ? await productionTaskStore.load(currentTask.blueprintApproval.sourceProjectId, currentTask.blueprintApproval.sourceTaskId) : undefined;
    const siblingEntry = currentTask?.input.panelDelivery?.audience === 'existing_partner'
      ? parent?.productionChildren?.find(entry => entry.audience === 'new_contact') : undefined;
    const sibling = siblingEntry ? await loadOfflineStoredProject(siblingEntry.projectId) : undefined;
    const artifact = currentTask?.completed.blueprint?.artifact;
    const review = artifact?.revision === revision && !artifact.teaching_edit ? artifact.lightReview : undefined;
    // Preserve the identity used by existing opinion drafts without sending review notes to the page.
    const valueQuestions = review && typeof review === 'object' && 'valueQuestions' in review
      && Array.isArray(review.valueQuestions) && review.valueQuestions.every(item => typeof item === 'string')
      ? review.valueQuestions as string[] : undefined;
    const narrationDecisions = artifact?.revision === revision && Array.isArray(artifact.independentNarrationAnswers)
      ? artifact.independentNarrationAnswers as PublishedNarrationDecision[] : undefined;
    const independentReview = currentTask && (currentTask.status === 'blocked'
      || currentTask.input.blueprintGeneration?.visualReview === 'candidate-frames-v1')
      ? candidateTeachingReview(currentTask, revision) : undefined;
    const notice = draftNotice ?? (currentTask?.status === 'blocked'
      ? panelReviewIssue(currentTask.error)?.message ?? blueprintNotices.checkStopped
      : Array.isArray(artifact?.blueprint_picture_review_pending) && artifact.blueprint_picture_review_pending.length
        ? blueprintNotices.picturesPending : undefined);
    const artifactIdentity = digestValue({
      version: 3, projectId, taskId: currentTask?.taskId, revision,
      criteriaDigest: boundVisualCriteria(currentPolicy)?.digest,
      requirementsDigest: currentPolicy ? panelBlueprintRequirementsDigest(currentPolicy) : undefined,
      sourceCriteriaDigest: currentTask?.input.doneCriteria?.length ? digestValue(currentTask.input.doneCriteria) : undefined,
      ...(valueQuestions?.length ? { valueQuestions } : {}),
      ...(narrationDecisions?.length ? { narrationReview: digestValue(narrationDecisions) } : {}),
      ...(artifact?.revision === revision && artifact.executionGeneration ? { executionGeneration: artifact.executionGeneration } : {}),
      ...(artifact?.revision === revision && artifact.creatorTeachingReviewDigest ? { creatorReview: artifact.creatorTeachingReviewDigest } : {}),
      ...(independentReview ? { independentReview: independentReview.operationId } : {}),
      groupReview: currentTask && usesGroupReviewDisposition(currentTask) || undefined,
      reviewReady: !!independentReview?.judgment, pendingPictures: artifact?.blueprint_picture_review_pending,
      selfCheckIssues: currentTask?.status === 'blocked' && currentTask.repairContext?.diagnostics?.revision === revision
        ? currentTask.repairContext.diagnostics?.author_self_check : undefined, notice,
      siblingProjectId: siblingEntry?.projectId, siblingRevision: sibling?.revision, siblingMissing: !!siblingEntry && !sibling,
    });
    // Saving review notes does not change what the reviewer saw.
    const identity = digestValue({
      artifactIdentity, feedback: currentTask?.blueprintFeedback, feedbackRepair: currentTask?.blueprintFeedbackRepair,
      feedbackUnits: currentTask?.blueprintFeedbackUnitIds, pending: currentTask?.repairContext?.activeRepair?.pending_blueprint_feedback,
      feedbackEpoch: currentTask?.blueprintFeedbackEpoch,
    });
    return { identity, artifactIdentity, siblingEntry, sibling, siblingRevision: sibling?.revision, narrationDecisions, independentReview, notice };
  };
  return { snapshot, send, readRequirements, draftChecked, draftAccess, boardSubject };
}

export type PanelRequestHelpers = ReturnType<typeof createPanelRequestHelpers>;
