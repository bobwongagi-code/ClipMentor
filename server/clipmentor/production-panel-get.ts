import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { ProjectDoc } from '../../src/editor/types';
import { deliverySectionsFromDoc } from '../../src/clipmentor/delivery-bindings';
import { handoffDigest, sourcePerformanceCriterion, type HandoffPolicy } from '../../shared/clipmentor-handoff';
import { blueprintNotices, reviewMessages, sourceAsrSetupNotice } from '../../shared/clipmentor-review-feedback';
import { digestValue } from '../agent-runs/store-values';
import { isProjectConnected } from '../external-agent/broker';
import { loadOfflineStoredProject } from '../external-agent/offline-project-store';
import { previewReviewCredential } from '../keystore';
import { serveDiskFile } from '../media-dir';
import { getStoredEntry } from '../plugins/project-store';
import { blueprintTimingFindings, withPictureTiming, type TimingFinding } from './blueprint-picture-timing';
import { exclusiveLineWindow } from './blueprint-line-audio';
import { loadReviewBoardInput, renderReviewBoards } from './blueprint-review-board';
import { reviewBoardArtifactRoot } from './blueprint-review-board-artifacts';
import { currentGroupReviewDisposition, groupProductionHold, usesGroupReviewDisposition } from './blueprint-review-board-disposition';
import { publicEndingSpeechFor } from './blueprint-review-board-ending';
import { representativeTeachingExcerpt, TEACHING_EXCERPT_MAX_BYTES, verifyTeachingExcerptAsset } from './blueprint-teaching-excerpt';
import { copyReviewDependencies } from './copy-review';
import { currentCreatorDocument } from './creator-storyboard-document';
import { attachmentDisposition, deliveryFileName } from './delivery-filename';
import { handoffKey } from './handoff';
import { registeredAssets } from './material-intake';
import { canContinueTeachingAnalysis, failedInitialBreakdownWrite } from './production-analysis-recovery';
import { readBlueprintDirectionBoard, visibleBlueprintDirections } from './production-blueprint-choices';
import { canResumeFirstGlanceReview } from './production-blueprint-recovery';
import { productionAttachmentSlots, productionDeliverables, storyboardAttachmentRequired } from './production-deliverables';
import { blueprintEditorLines, editedGroupAwaitingReview, editorWriteUnpublished, retainedEditorDisposition } from './production-editor-groups';
import { matchesExportedPreviewProject } from './production-feedback';
import { publishedProductionParent } from './production-output-authority';
import { panelDeliveryFindings, partnerStoryboardRequired } from './production-panel-delivery';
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
import { productionTaskStore } from './production-task-store';
import { spokenTeachingView } from './source-viewer-lesson';
import { boundVisualCriteria, visualCriteriaPlanApproved, visualReferenceFrames } from './visual-done-criteria';
import { fileStamp, previewFile } from './production-panel-media';
import {
  boardPresentation, boardPresentationVersion, canResumeSavedAnalysis, canResumeUndispatchedAnalysis,
  combinePanelBlueprintEndings, currentPanelTask, needsSourceRequirementsMaintenance,
  panelBlueprintProductionAvailable, panelServiceUnavailable,
  type PanelRequestHelpers, type PanelRuntimeDeps,
} from './production-panel-shared';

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
  const { active, deferred, renderExcerpt, canContinueBlueprintRepair, startSettings, boards, auditionLine, media, getExcerpt } = deps;
  const view = query.get('view');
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
  const deliveryOutputs = async (assetId: string) => {
    if (!task || !preview && !pendingPreview || query.get('renderId') !== task.completed.export?.artifact.renderId) throw Error('这个预览已过期或文件缺失');
    const saved = pendingPreview ? await boundPreviewProject() : (await verifyPreview()) ?? await snapshot();
    if (pendingPreview) {
      const { handle } = await openPendingProductionPreview(pendingPreview);
      await handle.close();
      await assertCurrentPendingPreview();
    }
    if (!matchesExportedPreviewProject(task.completed.export?.artifact, saved)) throw Error('预览已变化，请刷新');
    const outputs = await productionDeliverables(saved.doc, undefined, task.completed.export!.at, task.input.panelDelivery, assetId);
    if (pendingPreview) await assertCurrentPendingPreview();
    const current = await currentPreviewTask();
    if (!current || current.taskId !== task.taskId || current.sequence !== task.sequence || current.updatedAt !== task.updatedAt)
      throw Error('预览已变化，请刷新');
    if (!matchesExportedPreviewProject(task.completed.export?.artifact, await snapshot())) throw Error('预览已变化，请刷新');
    return outputs;
  };

  if (view === 'panel_poster') {
    if (!task || query.get('renderId') !== task.completed.export?.artifact.renderId) throw Error('预览已变化，请刷新');
    await boundPreviewProject();
    const item = pendingPreview ? await openPendingProductionPreview(pendingPreview)
      : preview ? { file: preview, handle: await media.openVerifiedPreview(task, preview) } : undefined;
    if (!item) throw Error('预览暂不可用');
    try {
      const stamp = fileStamp(await item.handle.stat({ bigint: true }));
      const bytes = await media.previewPoster(item.file, stamp);
      const current = await currentPreviewTask();
      if (!current || current.taskId !== task.taskId || current.sequence !== task.sequence || current.updatedAt !== task.updatedAt
        || fileStamp(await item.handle.stat({ bigint: true })) !== stamp) throw Error('预览已变化，请刷新');
      await boundPreviewProject();
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'no-store');
      res.end(bytes); return;
    } finally { await item.handle.close(); }
  }

  if (view === 'panel_attachment') {
    const assetId = query.get('assetId');
    if (!assetId) throw Error('随片资料不存在');
    const [output] = await deliveryOutputs(assetId);
    if (!output) throw Error('随片资料不存在');
    if (task?.blueprintApproval) await publishedProductionParent(task, { playbackOnly: true });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', attachmentDisposition(output.fileName));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store'); res.end(output.bytes); return;
  }

  if (view === 'panel_board' && task?.blueprintRequests?.direction && !task.blueprintRequests.direction.adopted
    && query.get('boardIdentity') === task.blueprintRequests.direction.id) {
    const saved = await snapshot();
    const bytes = await readBlueprintDirectionBoard(task, saved, panelBlueprintRequirementsDigest(policy),
      query.get('boardIdentity')!, query.get('revision') ?? '');
    const current = await currentPanelTask(projectId);
    if (current?.sequence !== task.sequence || (await snapshot()).revision !== saved.revision
      || (await readRequirements())?.digest !== policy?.digest) throw new PanelReviewIssue('binding', reviewMessages.refreshBoard);
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
    });
    res.end(bytes); return;
  }

  if (view === 'panel_board' || view === 'panel_line_audio') {
    if (!task || task.blueprintRequests?.direction && !task.blueprintRequests.direction.adopted
      || active(task.taskId, projectId) || !['awaiting_blueprint', 'blocked'].includes(task.status)
      || !['blueprint', 'copy_review'].includes(task.stage)) throw new Error('审片板尚未就绪');
    const revision = query.get('revision');
    const saved = await snapshot();
    if (!revision || saved.revision !== revision) throw new Error('蓝图版本已变化，请刷新');
    const access = await draftAccess(task, saved, policy);
    if (!access) throw Error('蓝图尚未完成教学自检');
    // A shared-body task owns the current teaching plan; its sibling owns only
    // the other ending. Join read-only presentation, never execution documents.
    const subject = await boardSubject(revision, task, policy, access.notice);
    const { identity, artifactIdentity, siblingEntry, sibling, siblingRevision } = subject;
    if (siblingEntry && !sibling) throw Error('新建联片尾工程缺失');
    if (query.has('boardIdentity') && query.get('boardIdentity') !== identity) throw Error('审片板已变化，请刷新');
    if (query.has('boardPresentation') && query.get('boardPresentation') !== boardPresentation(saved.doc))
      throw Error('审片板已变化，请刷新');
    const assertBoardCurrent = async () => {
      const currentTask = manifestTask ? await productionTaskStore.load(projectId, task.taskId) : await currentPanelTask(projectId);
      const currentPolicy = await readRequirements();
      const current = await snapshot();
      if (current.revision !== revision || !currentTask || currentTask.taskId !== task.taskId
        || currentTask.blueprintRequests?.direction && !currentTask.blueprintRequests.direction.adopted || active(currentTask.taskId, projectId)
        || !['awaiting_blueprint', 'blocked'].includes(currentTask.status) || !['blueprint', 'copy_review'].includes(currentTask.stage))
        throw Error('审片板已变化，请刷新');
      const currentAccess = await draftAccess(currentTask, current, currentPolicy);
      if (!currentAccess || (await boardSubject(revision, currentTask, currentPolicy, currentAccess.notice)).identity !== identity)
        throw Error('审片板已变化，请刷新');
    };
    if (view === 'panel_line_audio') {
      if (query.get('boardIdentity') !== identity) throw Error('审片板已变化，请刷新');
      const line = blueprintEditorLines(saved.doc, query.get('unitId') ?? '').find(item => item.id === query.get('lineId'));
      if (!line) throw Error('这句口播已变化，请重新打开。');
      let bytes: Buffer;
      try { bytes = await auditionLine(line.text); }
      catch { res.statusCode = 503; send({ error: '这句暂时无法试听，请稍后再试。' }); return; }
      await assertBoardCurrent();
      const seconds = exclusiveLineWindow(saved.doc, query.get('unitId')!, line.id);
      if (seconds !== undefined) res.setHeader('X-ClipMentor-Window-Seconds', String(seconds));
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': bytes.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-ClipMentor-Board-Identity': identity });
      res.end(bytes); return;
    }
    if (query.has('excerpt')) {
      if (query.get('excerpt') !== '1' || query.get('boardIdentity') !== identity || !isPanelBlueprintDraft(task))
        throw Error('当前蓝图不能播放代表预览');
      const excerpt = representativeTeachingExcerpt(saved.doc);
      if (!excerpt) throw Error('当前蓝图没有可播放的回看选段');
      await assertBoardCurrent();
      const cacheKey = JSON.stringify([projectId, identity]);
      const bytes = await getExcerpt(cacheKey, async () => {
        await assertBoardCurrent();
        const rendered = await renderExcerpt(excerpt, AbortSignal.timeout(45_000));
        if (!rendered.length || rendered.length > TEACHING_EXCERPT_MAX_BYTES) throw Error('代表预览文件无效');
        await verifyTeachingExcerptAsset(excerpt.asset);
        await assertBoardCurrent();
        return rendered;
      });
      await verifyTeachingExcerptAsset(excerpt.asset);
      await assertBoardCurrent();
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Length', bytes.length);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-ClipMentor-Board-Identity', identity);
      res.setHeader('Cache-Control', 'no-store');
      res.end(bytes); return;
    }
    let board = boards.get(projectId);
    if (board?.identity !== identity) {
      const reusable = board?.artifactIdentity === artifactIdentity ? board : undefined;
      const timing = reusable?.timing ?? new Map<string, TimingFinding>();
      const unreadableGroups = reusable?.unreadableGroups ?? new Set<string>();
      const file = reusable?.file ?? (async () => {
        const input = await loadReviewBoardInput(projectId);
        input.publicEndingSpeech = publicEndingSpeechFor(saved.doc, task.input);
        if (task.input.panelDelivery) {
          input.deliveryFindings = panelDeliveryFindings(saved.doc, task.input.panelDelivery, await currentCreatorDocument(saved.doc));
        }
        if (sibling && siblingEntry) {
          const siblingTask = await productionTaskStore.load(siblingEntry.projectId, siblingEntry.taskId).catch(() => undefined);
          if (siblingTask?.input.panelDelivery?.audience === 'new_contact') {
            input.publicEndingSpeech = [...input.publicEndingSpeech, ...publicEndingSpeechFor(sibling.doc, siblingTask.input)];
            const siblingFindings = panelDeliveryFindings(sibling.doc, siblingTask.input.panelDelivery, await currentCreatorDocument(sibling.doc));
            input.deliveryFindings = [...(input.deliveryFindings ?? []), ...siblingFindings.filter(item => item.location === 'delivery_sections.new_contact')];
          }
          const primary = input.value as ProjectDoc;
          input.value = combinePanelBlueprintEndings(primary, sibling.doc);
          input.sha256 = digestValue(input.value);
          const checkPrimary = input.assertUnchanged;
          input.assertUnchanged = async () => {
            await checkPrimary();
            const current = await loadOfflineStoredProject(siblingEntry!.projectId);
            if (current?.revision !== siblingRevision) throw Error('片尾方案已变化，请刷新蓝图');
          };
        }
        const cached = boards.get(projectId);
        if (cached?.identity === identity) cached.assertUnchanged = input.assertUnchanged;
        // Raw requirements and cross-project reference frames remain internal.
        // Human product review shows this project's storyboard and actual preview.
        if ((await snapshot()).revision !== revision) throw new Error('蓝图版本已变化，请刷新');
        input.embedded = true;
        input.valueQuestions = subject.valueQuestions;
        input.teachingGoals = spokenTeachingView(saved.doc, task).reviewGoals;
        if (usesGroupReviewDisposition(task)) {
          for (const [id, issue] of await blueprintTimingFindings(saved.doc, auditionLine, task.input.voice)) timing.set(id, issue);
        }
        if (usesGroupReviewDisposition(task)) input.groupReview = (unitId, lines, picturesVisible) => {
          if (!picturesVisible) {
            unreadableGroups.add(unitId);
            return { level: 'red', message: '本组的画面暂时无法完整显示。' };
          }
          const teaching = retainedEditorDisposition(task, saved.doc, revision, unitId)
            ?? currentGroupReviewDisposition(task, revision, unitId, lines, subject.independentReview, saved.doc);
          return withPictureTiming(teaching, timing.get(unitId));
        };
        input.qualityRules = task.input.panelDelivery?.blueprintQuality;
        if (isPanelBlueprintDraft(task)) input.teachingExcerptUnit = representativeTeachingExcerpt(saved.doc)?.unitId;
        const result = await renderReviewBoards(input, join(reviewBoardArtifactRoot(projectId), boardPresentationVersion, artifactIdentity), undefined, 'human');
        if ((await snapshot()).revision !== revision || (await boardSubject(revision, task, await readRequirements(), access.notice)).identity !== identity || !result.artifacts[0]) throw new Error('审片板生成后蓝图已变化');
        return result.artifacts[0].path;
      })();
      board = {
        identity, artifactIdentity, revision, criteriaDigest: criteria?.digest, requirementsDigest, siblingRevision,
        unreadableGroups, timing, timingReady: false, assertUnchanged: reusable?.assertUnchanged, file,
      };
      boards.set(projectId, board);
      void file.catch(() => { if (boards.get(projectId)?.file === file) boards.delete(projectId); });
    }
    const bytes = await readFile(await board.file);
    board.timingReady = true;
    await board.assertUnchanged?.();
    await assertBoardCurrent();
    res.setHeader('X-ClipMentor-Board-Identity', identity);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src data:; media-src blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'");
    res.setHeader('Cache-Control', 'no-store');
    res.end(bytes); return;
  }

  if (view === 'panel_reference') {
    if (!task || !preview || query.get('renderId') !== task.completed.export?.artifact.renderId
      || !criteria || criteria.digest !== task.completed.self_check?.artifact.visualCriteriaDigest) throw Error('此预览的参照已变化');
    await verifyPreview();
    const entry = criteria.entries.find(e => e.criterion.id === query.get('criterion'));
    if (!entry) throw Error('参照不存在');
    const [frame] = await visualReferenceFrames({ ...criteria, entries: [entry] }, copyReviewDependencies());
    res.setHeader('Content-Type', 'image/jpeg'); res.setHeader('Cache-Control', 'no-store');
    res.end(Buffer.from(frame.base64, 'base64')); return;
  }

  if (view === 'panel_video' || view === 'panel_download' || view === 'panel_draft_download') {
    if (view === 'panel_download' && task?.status !== 'completed') throw new Error('请先完成终审');
    if (view !== 'panel_download' && task && pendingPreview) {
      if (query.get('renderId') !== pendingPreview.renderId) throw Error('这个预览已过期或文件缺失');
      await boundPreviewProject();
      const { file, handle } = await openPendingProductionPreview(pendingPreview);
      try {
        await boundPreviewProject();
        const current = await assertCurrentPendingPreview(view === 'panel_video');
        if (view === 'panel_draft_download') {
          if (previewHasBoundContentIssue(current) || await sharedPreviewDeliveryHeld(current)) throw Error('当前预览暂不可下载');
          const latest = await assertCurrentPendingPreview(false);
          if (latest.sequence !== current.sequence || latest.updatedAt !== current.updatedAt) throw Error('预览已变化，请刷新');
          res.setHeader('Content-Disposition', attachmentDisposition('未复核_' + deliveryFileName(task.input.product.name,
            task.input.panelDelivery?.audience, 'video', task.completed.export!.at)));
        }
        await serveDiskFile(req, res, file, handle);
      } finally { await handle.close(); }
      return;
    }
    if (view === 'panel_draft_download') throw Error('当前预览暂不可下载');
    const file = preview;
    if (!file || query.get('renderId') !== task?.completed.export?.artifact.renderId) throw new Error('这个预览已过期或文件缺失');
    if (task.input.panelDelivery) {
      const saved = await boundPreviewProject();
      if (view === 'panel_download' && storyboardAttachmentRequired(saved.doc, task.input.panelDelivery))
        await productionAttachmentSlots(saved.doc, undefined, task.completed.export!.at, task.input.panelDelivery);
    }
    const handle = task.input.panelDelivery ? await media.openVerifiedPreview(task, file) : undefined;
    try {
      if (view === 'panel_download') {
        const current = await currentPreviewTask();
        if (!current || current.taskId !== task.taskId || current.status !== 'completed'
          || !current.completed.export || !current.completed.self_check
          || digestValue(current.completed.export) !== digestValue(task.completed.export)
          || digestValue(current.completed.self_check) !== digestValue(task.completed.self_check)) throw Error('预览已变化，请刷新');
        if (current.blueprintApproval) await publishedProductionParent(current);
        if (await sharedPreviewDeliveryHeld(current)) throw Error('preview_shared_body_requires_reconciliation');
        if (task.input.panelDelivery) await boundPreviewProject();
        res.setHeader('Content-Disposition', attachmentDisposition(deliveryFileName(task.input.product.name, task.input.panelDelivery?.audience, 'video', task.completed.export!.at)));
      }
      await serveDiskFile(req, res, file, handle);
    } finally { await handle?.close(); }
    return;
  }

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
  const waiting = !!task?.sharedProduction && !task.sharedProduction.prepared && task.status === 'queued';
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
  const editorGroups = draft && task && task.stage === 'copy_review' && blueprintRevision && !task.blueprintApproval && !task.productionChild && !task.productionChildren?.length && isPanelBlueprintDraft(task) ? groups.map(group => {
    const lines = blueprintEditorLines(draft.doc, group.id);
    const needsReview = pendingEdit?.unitId === group.id;
    const teaching = (retainedEditorDisposition(task, draft.doc, blueprintRevision, group.id)
      ?? currentGroupReviewDisposition(task, blueprintRevision, group.id, lines.map(line => line.id), subject?.independentReview, draft.doc));
    const cachedBoard = boards.get(projectId);
    const timing = cachedBoard?.artifactIdentity === subject?.artifactIdentity ? cachedBoard?.timing.get(group.id) : undefined;
    const level = withPictureTiming(teaching, timing).level;
    const locked = !!task.editorDecisions?.locks[group.id];
    return {
      id: group.id, lines, locked, needsReview, level, ...(needsReview ? { needsReviewLineId: pendingEdit.lineId } : {}),
      canReview: needsReview && !pendingEdit.reviewSubmitted && Date.now() < productionWorkDeadline(task),
      canLock: !needsReview && !!lines.length && level !== 'red' && !(boards.get(projectId)?.artifactIdentity === subject?.artifactIdentity
        && boards.get(projectId)?.unreadableGroups.has(group.id)),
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
  const canApproveBlueprint = !unfinishedWrite && !pendingEdit && !!blueprintRevision && previewReviewAvailable
    && task?.status === 'awaiting_blueprint' && task.stage === 'copy_review' && blueprintRevision === task.projectRevision
    && checked?.revision === blueprintRevision && checked.authorSelfCheck === 'passed'
    && (checked.gate as { allowed?: boolean } | undefined)?.allowed === true
    && (!policy || checked.requirementsDigest === requirementsDigest)
    && (!teachingDigest || draft?.doc.clipMentorAnalysis?.production_copy_review?.teaching_brief_digest === teachingDigest)
    && (!criteria || visualCriteriaPlanApproved(criteria, draft?.doc.clipMentorAnalysis?.production_copy_review));
  const currentBoard = boards.get(projectId);
  const productionHold = task && dualBlueprint && usesGroupReviewDisposition(task) && blueprintRevision
    ? currentBoard?.artifactIdentity !== subject?.artifactIdentity || !currentBoard?.timingReady
      ? blueprintNotices.groupTimingPending
      : currentBoard?.unreadableGroups.size
        ? blueprintNotices.groupPicturesUnavailable : groupProductionHold(editorGroups ?? [])
    : undefined;
  const canConfirmBlueprint = !operatorPause && !productionHold && !pendingEdit && !missingPartnerStoryboard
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
  const blueprintMessage = operatorPause ? blueprintNotices.paused : subject?.notice ?? productionHold ?? (!blueprintRevision || canConfirmBlueprint || !dualBlueprint && canApproveBlueprint ? undefined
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
    if (reviewIssue?.kind === 'binding') reviewIssue = undefined;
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
  send({
    task: task ? {
      taskId: task.taskId, ...(task.blueprintApproval ? { sourceTaskId: task.blueprintApproval.sourceTaskId } : {}),
      status: outputUnavailable || !running && !queued && uncheckedDraft ? 'blocked' : queued ? 'queued' : waiting ? 'waiting' : running && task.status === 'blocked' ? 'running' : stopped ? 'blocked' : task.status,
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
      hasBlueprintFeedback: !!task.blueprintFeedback,
      ...(dualBlueprint && draft && delivery?.creatorReference
        && draft.doc.clipMentorAnalysis?.source.sourceContentHash === delivery.creatorReference.originalSha256
        && delivery.salesAssetHash === delivery.creatorReference.salesSha256
        ? { inheritedBlueprint: panelBlueprintConfirmation(delivery.creatorReference, task.input.doneCriteria ?? [], draft.doc.clipMentorAnalysis.source.duration_seconds) } : {}),
      ...(task.blueprintOpinions?.differences ? { blueprintOpinionDifferences: task.blueprintOpinions.differences } : {}),
      ...(task.blueprintApproval && task.completed.copy_review?.artifact.productionDifferences
        ? { productionDifferences: task.completed.copy_review.artifact.productionDifferences } : {}),
      ...(task.blueprintApproval ? { blueprintConfirmed: true } : {}),
      ...(blueprintRevision ? {
        blueprintRevision, boardIdentity: subject?.identity, boardPresentation: draft && boardPresentation(draft.doc), canApproveBlueprint, reviewGroups: groups,
        ...(editorGroups ? { editorGroups: editorGroups.map(({ level: _level, ...group }) => group) } : {}),
        canConfirmBlueprint, canSubmitBlueprintOpinions: !hasProductionOutputs && !finalReviewDue && draftChecked(task, blueprintRevision, policy),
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
