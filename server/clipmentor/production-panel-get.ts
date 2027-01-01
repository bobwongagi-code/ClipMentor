import type {DirectorPlanSummary} from './director-plan-types';
import { checkCopyProduction } from '../../src/clipmentor/production-gate';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { deliverySectionsFromDoc } from '../../src/clipmentor/delivery-bindings';
import { handoffDigest, sourcePerformanceCriterion, type HandoffPolicy } from '../../shared/clipmentor-handoff';
import { blueprintNotices, reviewMessages, sourceAsrSetupNotice } from '../../shared/clipmentor-review-feedback';
import { digestValue } from '../agent-runs/store-values';
import { isProjectConnected } from '../external-agent/broker';
import { loadOfflineStoredProject } from '../external-agent/offline-project-store';
import { previewReviewCredential } from '../keystore';
import { getStoredEntry } from '../plugins/project-store';
import { currentDraftRetry, draftEffectKey } from './blueprint-draft-retry';
import { sourceBlueprintCheckpoint } from './v2-stage-checkpoints';
import { withPictureTiming } from './blueprint-picture-timing';
import { currentGroupReviewDisposition, groupProductionHold, requiresPictureChecks } from './blueprint-review-board-disposition';
import { deliveryFileName } from './delivery-filename';
import { handoffKey } from './handoff';
import { registeredAssets } from './material-intake';
import { canContinueTeachingAnalysis, failedInitialBreakdownWrite } from './production-analysis-recovery';
import { visibleBlueprintDirections } from './production-blueprint-choices';
import { canResumeFirstGlanceReview } from './production-blueprint-recovery';
import { productionAttachmentSlots, storyboardAttachmentRequired } from './production-deliverables';
import { blueprintEditorLines, editedGroupAwaitingReview, editorWriteUnpublished, retainedEditorDisposition } from './production-editor-groups';
import { matchesExportedPreviewProject } from './production-feedback';
import { publishedProductionParent } from './production-output-authority';
import { partnerStoryboardRequired } from './production-panel-delivery';
import { panelDraftRetry } from './production-panel-draft-retry';
import { blueprintReviewEndings, blueprintReviewGroups, panelReviewIssue, panelSelectionReviewScope, panelSelectionReviewSummary, PanelReviewIssue } from './production-panel-review';
import { panelBlueprintConfirmation, readPanelSourceIntake } from './production-panel-source-requirements';
import { openPendingProductionPreview, pendingProductionPreview } from './production-playable-preview';
import { productionPreviewChapters, productionPreviewCues } from './production-preview-chapters';
import { panelBlueprintRequirementsDigest, productionTeachingBrief } from './production-review-requirements';
import { productionWorkDeadline } from './production-shared-clock';
import { previewHasBoundContentIssue } from './production-shared-review';
import { operatorBlueprintPause } from './production-stage-policy';
import {
  blueprintFeedbackBudgetExhausted, isPanelBlueprintDraft, pendingBlueprintPause,
  pendingBlueprintRepairPublication, publishFinalBlueprintRequest, saveProductionControl,
  sharedPreviewDeliveryHeld, type ProductionTask,
} from './production-task';
import {chargedPreviewOffer} from './production-preview-retry';
import { productionTaskStore } from './production-task-store';
import { boundVisualCriteria, visualCriteriaPlanApproved } from './visual-done-criteria';
import { previewFile } from './production-panel-media';
import { handlePanelGetView } from './production-panel-get-views';
import {
  boardPresentation, canResumeSavedAnalysis, canResumeUndispatchedAnalysis,
  currentPanelTask, needsSourceRequirementsMaintenance,
  panelBlueprintProductionAvailable, panelServiceUnavailable,
  type PanelRequestHelpers, type PanelRuntimeDeps,
} from './production-panel-shared';

const blueprintPhases = ['notes', 'draft', 'polish', 'review'] as const;

export function panelDirectorSummary(task:ProductionTask):DirectorPlanSummary|undefined {
  const value=task.directorPlanSummary??task.completed.edit?.artifact.directorPlanSummary;
  if(!value||typeof value!=='object')return;
  const {degraded,degraded_reason,max_static_seconds,static_safe,label_alignment_pct,label_alignment_note}=value as DirectorPlanSummary;
  if(typeof degraded!=='boolean'||typeof static_safe!=='boolean'||!Number.isFinite(max_static_seconds)||max_static_seconds<0
    ||!Number.isFinite(label_alignment_pct)||label_alignment_pct<0||label_alignment_pct>100||typeof label_alignment_note!=='string'
    ||degraded_reason!==null&&typeof degraded_reason!=='string')return;
  return {degraded,degraded_reason,max_static_seconds,static_safe,label_alignment_pct,label_alignment_note};
}

export function blueprintProgress(task: ProductionTask, running: boolean) {
  const checkpoint = sourceBlueprintCheckpoint(task);
  const retry = currentDraftRetry(task);
  const v3=task.input.blueprintMode==='v3';
  const prefix = draftEffectKey(task, v3?'blueprint-v3-'+task.input.protocolHash:'blueprint-v2');
  // Effects are appended on reservation. A retry grant invalidates the old operation even before dispatch.
  const candidates = Object.entries(task.effects).filter(([key, effect]) =>
    effect.kind === 'model' && (key === prefix || key.startsWith(prefix + '-')));
  const latest = candidates.findLast(([, effect]) => effect.status === 'reserved') ?? candidates.at(-1);
  const key = retry ? draftEffectKey(task, retry.effectName) : latest?.[0];
  const effect = key ? task.effects[key] : undefined;
  if(v3) {
    const phases=['cutplan','mentor','final'] as const;
    const projection={cutplan:'notes',mentor:'draft',final:'review'} as const;
    const done=phases.filter(p=>checkpoint?.operationId===effect?.operationId&&checkpoint?.[p]);
    const completedPhases=done.map(p=>projection[p]);
    const phase=phases[done.length];
    if(!running||task.status!=='running'||!phase||effect&&effect.status!=='reserved')return {completedPhases};
    const row=effect?.requests?.find(r=>r.phase===phase);
    return {completedPhases,currentPhase:projection[phase],...(row?{phaseStartedAt:Date.parse(row.startedAt),serverNow:Date.now()}:{})};
  }
  const completedPhases = blueprintPhases.filter(phase => checkpoint?.[phase] &&
    (phase === 'notes' || checkpoint.operationId === effect?.operationId));
  if (!running || task.status !== 'running' || (effect && effect.status !== 'reserved')) return {completedPhases};

  // A durable boundary advances the phase before its first request. Copy-only work can skip notes.
  const requests = effect?.requests ?? [];
  const skipNotes = retry?.originalName === 'blueprint-v2-revise-copy' || key === prefix + '-revise-copy'
    || key === prefix + '-storyboard-recovery';
  const last = completedPhases.at(-1);
  const next = last ? blueprintPhases.indexOf(last) + 1 : Number(skipNotes);
  const index = requests.reduce((i, row) => Math.max(i, blueprintPhases.findIndex(p=>p===row.phase)), next);
  const currentPhase = blueprintPhases[index];
  if (!currentPhase) return {completedPhases};
  const starts = requests.filter(row => row.phase === currentPhase).map(row => Date.parse(row.startedAt)).filter(Number.isFinite);
  return {completedPhases, currentPhase, ...(starts.length ? {phaseStartedAt: Math.min(...starts), serverNow: Date.now()} : {})};
}

export async function handlePanelGet(
  projectId: string,
  query: URLSearchParams,
  req: IncomingMessage,
  res: ServerResponse,
  task: ProductionTask | undefined,
  manifestTask: ProductionTask | undefined,
  policy: HandoffPolicy | null,
  helpers: PanelRequestHelpers,
  deps: PanelRuntimeDeps,
): Promise<void> {
  const { snapshot, send, readRequirements, draftChecked, draftAccess, boardSubject } = helpers;
  const { active, deferred, canContinueBlueprintRepair, startSettings, boards, media } = deps;
  const criteria = boundVisualCriteria(policy);
  const requirementsDigest = policy ? digestValue(policy.brief.doneCriteria) : undefined;
  const preview = task && previewFile(task);
  const pendingPreview = task && pendingProductionPreview(task);

  const boundPreviewProject = async () => {
    const saved = await snapshot(), exported = task?.completed.export?.artifact;
    if (task?.status === 'awaiting_review' && task.completed.self_check?.artifact.receipt === undefined && exported?.revision === undefined)
      return saved; // A legacy portrait preview may still be watched, but cannot be accepted without the receipt.
    if (!matchesExportedPreviewProject(exported, saved))
      throw Error('预览已变化，请刷新');
    return saved;
  };
  const currentPreviewTask = async () => {
    if (!task) throw Error('预览已变化，请刷新');
    return manifestTask ? productionTaskStore.load(task.projectId, task.taskId) : currentPanelTask(projectId);
  };
  const assertCurrentPendingPreview = async (playbackOnly = true) => {
    const current = await currentPreviewTask();
    const currentBinding = current && pendingProductionPreview(current);
    if (!current || current.taskId !== task?.taskId || !currentBinding || !pendingPreview || digestValue(currentBinding) !== digestValue(pendingPreview))
      throw Error('预览已变化，请刷新');
    if (current.blueprintApproval) await publishedProductionParent(current, playbackOnly ? { playbackOnly: true } : undefined);
    return current;
  };
  const verifyPreview = async () => {
    if (!task || !preview) throw Error('这个预览已过期或文件缺失');
    if (!task.input.panelDelivery) return;
    const saved = await boundPreviewProject();
    await (await media.openVerifiedPreview(task, preview)).close();
    return saved;
  };

  if (await handlePanelGetView({
    projectId, query, req, res, task, manifestTask, policy, helpers, deps,
    criteria, requirementsDigest, preview, pendingPreview,
    boundPreviewProject, currentPreviewTask, assertCurrentPendingPreview, verifyPreview,
  })) return;

  const config = task ? null : await startSettings();
  const intakeSnapshot = task ? null : await loadOfflineStoredProject(projectId);
  const intakeMaterials = intakeSnapshot && registeredAssets(intakeSnapshot.doc.assets);
  const sourceIntake = intakeMaterials ? await readPanelSourceIntake(projectId, intakeMaterials[0], intakeMaterials[2]) : undefined;
  const openingMetrics = intakeSnapshot && intakeMaterials?.[2] && sourceIntake?.confirmation.status !== 'unavailable'
    && !sourcePerformanceCriterion(sourceIntake?.registration?.doneCriteria ?? [])
    ? await media.readPanelOpeningMetrics(projectId, intakeSnapshot.revision, intakeMaterials[0], intakeMaterials[2]) : undefined;
  const running = !!task && active(task.taskId, projectId);
  const queued = !!task && !running && deferred(task.taskId);
  const operatorPause = task && await pendingBlueprintPause(task);
  const upstream = task?.status==='queued' && !task.sharedProduction?.prepared ? task.sharedProduction : undefined;
  let producerIssue: string | undefined;
  if (upstream) {
    try {
      const producer=await productionTaskStore.load(upstream.projectId,upstream.taskId);
      if (producer.status==='blocked'||producer.status==='cancelled') producerIssue=reviewMessages.producerStopped;
    } catch (error) {
      console.error('ClipMentor shared producer unavailable',upstream.taskId,error);
      producerIssue=reviewMessages.producerUnavailable;
    }
  }
  const waiting = !!upstream && !producerIssue;
  const stopped = task && !running && !waiting && !queued && ['blocked', 'running', 'queued'].includes(task.status);
  const analysisSnapshot = task?.status === 'blocked' && !running && task.teachingAnalysisPublication
    ? await loadOfflineStoredProject(projectId) : undefined;
  const choicePending = task?.blueprintRequests?.direction && !task.blueprintRequests.direction.adopted;
  const choicesSnapshot = choicePending && !running && !queued && !operatorPause ? await loadOfflineStoredProject(projectId) : null;
  const blueprintChoice = task && choicesSnapshot ? await visibleBlueprintDirections(task, choicesSnapshot, panelBlueprintRequirementsDigest(policy)) : undefined;
  const canContinueAnalysis = !!task && !operatorPause && !choicePending && !running && task.status === 'blocked' && (task.teachingAnalysisPublication
    ? !!analysisSnapshot && canContinueTeachingAnalysis(task, analysisSnapshot, policy)
      && await media.readableAnalysisSource(task, analysisSnapshot.doc)
    : canResumeUndispatchedAnalysis(task) || canResumeSavedAnalysis(task) || failedInitialBreakdownWrite(task));
  const draft = task && !running && ['blocked', 'awaiting_blueprint'].includes(task.status) && ['blueprint', 'copy_review'].includes(task.stage)
    ? await loadOfflineStoredProject(projectId) : null;
  const draftRetry = task && draft && !queued && !operatorPause && !choicePending && await panelDraftRetry(task, draft);
  const repairSnapshot = task && pendingBlueprintRepairPublication(task) && !running && !queued
    ? draft ?? await loadOfflineStoredProject(projectId) : null;
  const repairReady = !!task && canContinueBlueprintRepair(task, repairSnapshot, policy);
  const selectionScope = task && panelSelectionReviewScope(task, panelBlueprintRequirementsDigest(policy));
  const selectionSnapshot = selectionScope && (draft ?? analysisSnapshot ?? await loadOfflineStoredProject(projectId));
  const selectionReview = selectionScope && selectionSnapshot ? panelSelectionReviewSummary(selectionScope, selectionSnapshot) : undefined;
  const draftRevision = draft?.doc.clipMentorAnalysis?.blueprint.length ? draft.revision : undefined;
  const access = task && draft && draftRevision ? await draftAccess(task, draft, policy) : undefined;
  const uncheckedDraft = !!draftRevision && !access;
  const blueprintRevision = uncheckedDraft || choicePending ? undefined : draftRevision;
  const checked = task?.completed.copy_review?.artifact;
  const teachingBrief = blueprintRevision ? productionTeachingBrief(task, policy, draft?.doc) : undefined;
  const teachingDigest = teachingBrief ? await handoffDigest(teachingBrief) : undefined;
  const previewReviewAvailable = !blueprintRevision || !!previewReviewCredential();
  const dualBlueprint = !!task?.input.panelDelivery && !task.input.panelDelivery.audience;
  const subject = blueprintRevision ? await boardSubject(blueprintRevision, task, policy, access?.notice) : undefined;
  const groups = draft ? blueprintReviewGroups(draft.doc) : [];
  const pendingEdit = task && draft && blueprintRevision ? editedGroupAwaitingReview(task, draft.doc, blueprintRevision) : undefined;
  const isV2 = draft?.doc.clipMentorAnalysis?.import_origin === 'blueprint_v2';
  const validCopy = !isV2 || !!draft && (await checkCopyProduction(draft.doc, 'clipmentor')).allowed;
  const editorGroups = draft && task && task.stage === 'copy_review' && blueprintRevision && !task.blueprintApproval && !task.productionChild && !task.productionChildren?.length && isPanelBlueprintDraft(task) ? groups.map(group => {
    const lines = blueprintEditorLines(draft.doc, group.id);
    const needsReview = pendingEdit?.unitId === group.id;
    const teaching = (retainedEditorDisposition(task, draft.doc, blueprintRevision, group.id)
      ?? currentGroupReviewDisposition(task, blueprintRevision, group.id, lines.map(line => line.id), subject?.independentReview, draft.doc));
    const cachedBoard = boards.get(projectId);
    const board = cachedBoard?.artifactIdentity === subject?.artifactIdentity ? cachedBoard : undefined;
    const timing = board?.timing.get(group.id);
    const unreadable = board?.unreadableGroups.has(group.id);
    const level = withPictureTiming(teaching, timing).level;
    const locked = !!task.editorDecisions?.locks[group.id];
    const blockedReason = unreadable ? 'picture' : timing?.reason === 'capacity' ? 'duration'
      : level === 'red' ? 'review' : undefined;
    return {
      id: group.id, lines, locked, needsReview, level, ...(needsReview ? { needsReviewLineId: pendingEdit.lineId } : {}),
      blockedReason: board?.timingReady && !needsReview ? blockedReason : undefined,
      canReplace: isV2 ? validCopy || !!pendingEdit : Date.now() < productionWorkDeadline(task),
      canUndo: isV2 && needsReview && !pendingEdit.reviewSubmitted && task.projectRevision===pendingEdit.baseRevision,
      canReview: needsReview && !pendingEdit.reviewSubmitted && (isV2
        ? !!board?.timingReady && !timing && !unreadable
        : Date.now() < productionWorkDeadline(task)),
      canLock: !needsReview && !!lines.length && level !== 'red' && !unreadable,
    };
  }) : undefined;
  let endings: ReturnType<typeof blueprintReviewEndings> = [];
  let missingPartnerStoryboard = false;
  let reviewIssue = !running && !queued && task?.status === 'blocked' ? panelReviewIssue(task.error) : undefined;
  if (dualBlueprint && draft && blueprintRevision) {
    try {
      endings = blueprintReviewEndings(draft.doc);
      missingPartnerStoryboard = partnerStoryboardRequired(draft.doc, task?.input.panelDelivery)
        && deliverySectionsFromDoc(draft.doc).find(section => section.section_id === 'existing_partner')?.picture.layout?.kind !== 'product_storyboard';
    } catch {
      reviewIssue = { kind: 'binding', message: reviewMessages.endingMissing };
    }
    if (endings.length !== 2 || missingPartnerStoryboard) reviewIssue ??= { kind: 'binding', message: reviewMessages.endingMissing };
  }
  const unfinishedWrite = !!task && !!blueprintRevision && editorWriteUnpublished(task, blueprintRevision);
  const canApproveBlueprint = validCopy && !unfinishedWrite && !pendingEdit && !!blueprintRevision && previewReviewAvailable
    && task?.status === 'awaiting_blueprint' && task.stage === 'copy_review' && blueprintRevision === task.projectRevision
    && checked?.revision === blueprintRevision && checked.authorSelfCheck === 'passed'
    && (checked.gate as { allowed?: boolean } | undefined)?.allowed === true
    && (!policy || checked.requirementsDigest === requirementsDigest)
    && (!teachingDigest || draft?.doc.clipMentorAnalysis?.production_copy_review?.teaching_brief_digest === teachingDigest)
    && (!criteria || visualCriteriaPlanApproved(criteria, draft?.doc.clipMentorAnalysis?.production_copy_review));
  const currentBoard = boards.get(projectId);
  const productionHold = task && dualBlueprint && draft && requiresPictureChecks(task, draft.doc) && blueprintRevision
    ? currentBoard?.artifactIdentity !== subject?.artifactIdentity || !currentBoard?.timingReady
      ? blueprintNotices.groupTimingPending
      : currentBoard?.unreadableGroups.size
        ? blueprintNotices.groupPicturesUnavailable : groupProductionHold(editorGroups ?? [])
    : undefined;
  const canConfirmBlueprint = validCopy && !unfinishedWrite && !operatorPause && !productionHold && !pendingEdit && !missingPartnerStoryboard
    && !!blueprintRevision && endings.length === 2 && previewReviewAvailable && task?.status === 'awaiting_blueprint' && task.stage === 'copy_review'
    && blueprintRevision === task.projectRevision && !!task.input.panelDelivery && !task.input.panelDelivery.audience
    && !task.blueprintApproval && !task.repairContext?.activeRepair?.pending_blueprint_feedback && !running
    && panelBlueprintProductionAvailable(task, blueprintRevision, panelBlueprintRequirementsDigest(policy))
    && !needsSourceRequirementsMaintenance(task);
  const opinionsExhausted = task && blueprintFeedbackBudgetExhausted(task);
  const finalReviewDue = task?.blueprintRequests?.direction?.adopted || opinionsExhausted;
  const hasProductionOutputs = !!(task?.productionChildren?.length || task?.productionChild);
  if (task && draft && finalReviewDue && !task.blueprintRequests?.final
    && (canConfirmBlueprint || opinionsExhausted && isPanelBlueprintDraft(task) && task.status === 'awaiting_blueprint'
      && task.stage === 'copy_review' && blueprintRevision && draftChecked(task, blueprintRevision, policy))) {
    const next = structuredClone(task);
    publishFinalBlueprintRequest(next, Date.now());
    if (next.blueprintRequests?.final) {
      const policyKey = handoffKey(projectId), policyEntry = await getStoredEntry(policyKey);
      if ((policyEntry.found && digestValue(policyEntry.value) !== digestValue(policy))
        || panelBlueprintRequirementsDigest(await readRequirements()) !== panelBlueprintRequirementsDigest(policy))
        throw new PanelReviewIssue('binding', reviewMessages.refreshBoard);
      try {
        await saveProductionControl(task, next, productionTaskStore, [{ key: policyKey, digest: policyEntry.found ? digestValue(policyEntry.value) : null }], draft.doc, task.sequence);
        Object.assign(task, next);
      } catch (error) {
        const current = await productionTaskStore.load(projectId, task.taskId);
        const same = structuredClone(current);
        same.blueprintRequests = next.blueprintRequests;
        if (current.blueprintRequests?.final && digestValue({ ...same, sequence: next.sequence, updatedAt: next.updatedAt })
          === digestValue(next)) Object.assign(task, current);
        else throw error;
      }
    }
  }
  const atLimit = !!task && (
    /^(?:Error: )?(?:Production deadline exceeded|(?:model|review|observation|tts|render|preview_review) budget exhausted)$/.test(task.error ?? '')
    || task.error?.startsWith('Error: 已用完自动返修额度')
      && (isPanelBlueprintDraft(task) || task.stage === 'copy_review' && task.attempts.review >= task.input.budget.review)
    || Date.now() >= productionWorkDeadline(task)
    || uncheckedDraft && task.attempts.model >= task.input.budget.model);
  const stopReason = stopped || uncheckedDraft
    ? /^(?:Error: )?(?:Original video asset missing|Original upload unavailable|Original source changed)$/.test(task?.error ?? '') ? 'materials'
      : atLimit ? 'limit' : 'maintenance'
    : undefined;
  const editorChecked = draft?.doc.clipMentorAnalysis?.production_copy_review?.blueprint_validation?.editor_units?.length;
  const blueprintMessage = operatorPause ? blueprintNotices.paused : subject?.notice ?? productionHold ?? (
    canConfirmBlueprint && editorChecked ? blueprintNotices.editorChecked
    : !blueprintRevision || canConfirmBlueprint || !dualBlueprint && canApproveBlueprint ? undefined
    : task?.repairContext?.activeRepair?.pending_blueprint_feedback ? (running || queued ? blueprintNotices.saved : blueprintNotices.paused)
    : atLimit ? blueprintNotices.checkStopped
    : dualBlueprint && !canConfirmBlueprint && !!task && task.attempts.model >= task.input.budget.model ? blueprintNotices.checkStopped
    : !previewReviewAvailable ? blueprintNotices.service
    : stopReason || task && needsSourceRequirementsMaintenance(task) ? blueprintNotices.checkStopped
    : blueprintNotices.checking);
  let attachments: Array<{ assetId: string; fileName: string }> = [], deliveryUnavailable = false, attachmentUnavailable = false;
  let playablePreview = preview;
  let verifiedProject: Awaited<ReturnType<typeof verifyPreview>>;
  const needPreview = !!task?.input.panelDelivery && ['awaiting_review', 'completed'].includes(task.status);
  if (needPreview) try { verifiedProject = await verifyPreview(); } catch { playablePreview = null; }
  let pendingPreviewRenderId: string | undefined;
  let pendingProject: Awaited<ReturnType<typeof boundPreviewProject>> | undefined;
  if (pendingPreview) try {
    await boundPreviewProject();
    const { handle } = await openPendingProductionPreview(pendingPreview);
    await handle.close();
    const saved = await boundPreviewProject();
    await assertCurrentPendingPreview();
    pendingProject = saved;
    pendingPreviewRenderId = pendingPreview.renderId;
    if (reviewIssue?.kind === 'binding' && !task?.error?.includes('preview_')) reviewIssue = undefined;
  } catch { /* Missing or stale media stays outside the playable preview. */ }
  let previewProject = verifiedProject;
  if (task && playablePreview) {
    try {
      const saved = previewProject ?? await snapshot();
      if ((!verifiedProject || !task.completed.self_check?.artifact.receipt)
        && (saved.revision !== task.projectRevision || saved.revision !== task.completed.export?.artifact.revision))
        throw Error('Preview changed');
      previewProject = saved;
    } catch { deliveryUnavailable = true; }
  }
  const attachmentProject = pendingProject ?? (!deliveryUnavailable && playablePreview ? previewProject : undefined);
  if (task && attachmentProject) {
    try {
      attachments = (await productionAttachmentSlots(attachmentProject.doc, undefined, task.completed.export!.at, task.input.panelDelivery))
        .map(({ assetId, fileName }) => ({ assetId, fileName }));
    } catch {
      attachmentUnavailable = true;
      if (storyboardAttachmentRequired(attachmentProject.doc, task.input.panelDelivery)) deliveryUnavailable = true;
    }
  }
  const outputUnavailable = needPreview && (!playablePreview || task?.status === 'completed' && deliveryUnavailable);
  let sharedDeliveryHeld = false;
  let previewFeedbackUnavailable = false;
  if ((pendingPreviewRenderId || needPreview && playablePreview && !outputUnavailable) && task) try {
    if (task.blueprintApproval) await publishedProductionParent(task);
    sharedDeliveryHeld = await sharedPreviewDeliveryHeld(task);
  } catch (error) {
    // The export is bound and playable. An unreadable sibling gives no
    // assurance that the shared body is cleared for either download.
    console.error('ClipMentor shared preview delivery status unavailable', error);
    deliveryUnavailable = true;
    previewFeedbackUnavailable = true;
    reviewIssue = { kind: 'binding', message: reviewMessages.deliveryCheckUnavailable };
  }
  const retryOffer=task && pendingPreviewRenderId && !deliveryUnavailable && !sharedDeliveryHeld && !running && !queued
    ? chargedPreviewOffer(task) : undefined;
  if (retryOffer && (!reviewIssue || reviewIssue.message===reviewMessages.preview_review_receipt_unavailable)) {
    reviewIssue={kind:'binding',message:reviewMessages.uploadUncertain};
  }
  if(producerIssue)reviewIssue={kind:'binding',message:producerIssue};
  if (sharedDeliveryHeld) reviewIssue = panelReviewIssue('preview_shared_body_requires_reconciliation');
  const canAcceptPreview = task?.status === 'awaiting_review' && !!playablePreview && !deliveryUnavailable && !sharedDeliveryHeld
    && (!task.input.panelDelivery || !!task.completed.self_check?.artifact.receipt);
  const currentPreviewProject = pendingProject ?? (!outputUnavailable && playablePreview ? previewProject : undefined);
  const exportedDuration = task?.completed.export?.artifact.durationSeconds;
  const previewDuration = typeof exportedDuration === 'number' && Number.isFinite(exportedDuration) && exportedDuration > 0 ? exportedDuration : undefined;
  let previewChapters: ReturnType<typeof productionPreviewChapters> = [];
  let previewCues: ReturnType<typeof productionPreviewCues>;
  // Navigation is optional. A maintenance problem in older placement
  // data need not hide otherwise verified playable media.
  if (currentPreviewProject && matchesExportedPreviewProject(task?.completed.export?.artifact, currentPreviewProject)) {
    try { previewChapters = productionPreviewChapters(currentPreviewProject.doc, previewDuration); } catch { }
    try { previewCues = productionPreviewCues(currentPreviewProject.doc, previewDuration); } catch { }
  }
  if (needPreview && task?.status === 'awaiting_review' && !canAcceptPreview)
    reviewIssue ??= { kind: 'binding', message: reviewMessages.previewUnavailable };
  const delivery = task?.input.panelDelivery;
  const status = task && (producerIssue || outputUnavailable || !running && !queued && uncheckedDraft ? 'blocked'
    : queued ? 'queued' : waiting ? 'waiting' : running && task.status === 'blocked' ? 'running' : stopped ? 'blocked' : task.status);
  send({
    task: task ? {
      taskId: task.taskId, ...(task.blueprintApproval ? { sourceTaskId: task.blueprintApproval.sourceTaskId } : {}),
      status,
      ...(task.stage === 'blueprint' ? {blueprintProgress: blueprintProgress(task, status === 'running')} : {}),
      retryOffer,editUsage:task.editUsage,directorSummary:panelDirectorSummary(task),
      viewingNotesDegraded:task.completed.blueprint?.artifact.viewingNotesDegraded===true,
      stage: task.stage, revision: task.projectRevision, sequence: task.sequence,
      active: running, stopReason: outputUnavailable ? 'service' : stopReason, feedbackUsed: task.feedbackUsed,
      ...(task.blueprintRequests?.final && (finalReviewDue || hasProductionOutputs) ? { finalBlueprintReview: true } : {}),
      ...(isPanelBlueprintDraft(task) && !task.productionChildren?.length && ['analysis', 'blueprint', 'copy_review'].includes(task.stage)
        && (running || queued) && !operatorPause ? { canPauseBlueprint: true } : {}),
      ...(operatorPause ? {
        blueprintPause: running || queued ? 'stopping' : 'saved',
        canResumeBlueprint: !running && !queued
          && (repairReady || task.status === 'awaiting_blueprint' || task.status === 'blocked' && task.error === `Error: ${operatorBlueprintPause}`)
          && (!pendingBlueprintRepairPublication(task) || repairReady)
          && operatorPause.requirements === panelBlueprintRequirementsDigest(policy) && Date.now() < productionWorkDeadline(task),
      } : {}),
      ...(draftRetry && draftRetry.kind === 'prepare' ? { canResumeSourcePreparation: true } : {}),
      ...(draftRetry && draftRetry.kind === 'retry' ? { canRetryBlueprintDraft: true } : {}),
      ...(canContinueAnalysis ? { canContinueAnalysis: true } : {}),
      ...(selectionReview ? {
        selectionReview: running || queued ? {
          wholeFilmPassed: selectionReview.wholeFilmPassed,
          groups: selectionReview.groups.map(group => group.passed ? group : { position: group.position, passed: false, decision: '', takeaway: '' }),
        } : selectionReview,
      } : {}),
      ...(blueprintChoice ? { blueprintChoice } : choicePending && !operatorPause ? { blueprintMessage: blueprintNotices.directionsUnavailable } : {}),
      ...(!operatorPause && !choicePending && !running && !queued && (repairReady || canResumeFirstGlanceReview(task)) ? { canContinueBlueprintReview: true } : {}),
      ...(task.input.blueprintMode==='v3'?{previewExecutionOnly:true}:{}),
      hasBlueprintFeedback: !!task.blueprintFeedback,
      ...(dualBlueprint && draft && draft.doc.clipMentorAnalysis?.import_origin !== 'blueprint_v2' && delivery?.creatorReference
        && draft.doc.clipMentorAnalysis?.source.sourceContentHash === delivery.creatorReference.originalSha256
        && delivery.salesAssetHash === delivery.creatorReference.salesSha256
        ? { inheritedBlueprint: panelBlueprintConfirmation(delivery.creatorReference, task.input.doneCriteria ?? [], draft.doc.clipMentorAnalysis.source.duration_seconds) } : {}),
      ...(task.blueprintOpinions?.differences ? { blueprintOpinionDifferences: task.blueprintOpinions.differences } : {}),
      ...(task.blueprintApproval && task.completed.copy_review?.artifact.productionDifferences
        ? { productionDifferences: task.completed.copy_review.artifact.productionDifferences } : {}),
      ...(task.blueprintApproval ? { blueprintConfirmed: true } : {}),
      ...(blueprintRevision ? {
        ...(task.input.blueprintMode==='v3'?{localBlueprintEditsOnly:true}:{}),
        blueprintRevision, boardIdentity: subject?.identity, boardPresentation: draft && boardPresentation(draft.doc), canApproveBlueprint, reviewGroups: groups,
        ...(editorGroups&&draft&&task.input.blueprintMode==='v3'&&task.status==='awaiting_blueprint'&&!task.editorDecisions?.staged?
          {editableEndings:deliverySectionsFromDoc(draft.doc).filter(s=>s.kind==='creator_invitation')
            .map(s=>({audience:s.section_id,ms:s.line.narration_ms,zh:s.line.meaning_zh}))}:{}),
        ...(editorGroups ? { editorGroups: editorGroups.map(({ level: _level, ...group }) => group) } : {}),
        canConfirmBlueprint, canSubmitBlueprintOpinions: task.input.blueprintMode!=='v3'&&!hasProductionOutputs && !finalReviewDue && draftChecked(task, blueprintRevision, policy),
        ...(blueprintMessage ? { blueprintMessage } : {}),
      } : {}),
      ...(task.input.panelDelivery ? {
        dualBlueprint,
        ...(task.input.panelDelivery.audience ? { audience: task.input.panelDelivery.audience } : {}),
      } : {}),
      ...(reviewIssue ? { reviewIssue } : {}),
      ...(previewFeedbackUnavailable ? { previewFeedbackUnavailable: true } : {}),
      ...(task.status === 'awaiting_review' ? { canAcceptPreview } : {}),
      ...(task.finalAcceptance && task.status === 'completed' ? { confirmedAt: task.finalAcceptance.confirmedAt } : {}),
      ...(currentPreviewProject ? {
        reviewGroups: blueprintReviewGroups(currentPreviewProject.doc), previewChapters, previewCues, previewDuration,
        previewReviewed: !!task.completed.self_check?.artifact.receipt && !!verifiedProject,
      } : {}),
      ...(task.status === 'awaiting_review' && criteria ? { visualCriteria: { digest: criteria.digest } } : {}),
      ...(playablePreview && !outputUnavailable ? {
        downloadName: deliveryFileName(task.input.product.name, task.input.panelDelivery?.audience, 'video', task.completed.export!.at),
        renderId: task.completed.export?.artifact.renderId,
      } : {}),
      ...(pendingPreviewRenderId ? {
        renderId: pendingPreviewRenderId, previewPending: true, canAcceptPreview: false,
        ...(previewHasBoundContentIssue(task) ? { previewNeedsChanges: true } : {}),
      } : {}),
      ...(sharedDeliveryHeld ? { deliveryHeld: true } : {}),
      ...(attachments.length ? { attachments } : {}), ...(attachmentUnavailable ? { attachmentUnavailable: true } : {}),
      ...(deliveryUnavailable ? { deliveryUnavailable: true } : {}),
    } : null,
    openingMetrics,
    confirmedBlueprint: sourceIntake?.confirmation,
    unavailable: config && 'unavailable' in config && config.unavailable === sourceAsrSetupNotice ? sourceAsrSetupNotice
      : (config && 'unavailable' in config) || (!task && isProjectConnected(projectId)) ? panelServiceUnavailable : undefined,
  });
}
