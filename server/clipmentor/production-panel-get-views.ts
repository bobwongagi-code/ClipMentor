import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { ProjectDoc } from '../../src/editor/types';
import type { HandoffPolicy } from '../../shared/clipmentor-handoff';
import { reviewMessages } from '../../shared/clipmentor-review-feedback';
import { digestValue } from '../agent-runs/store-values';
import { loadOfflineStoredProject } from '../external-agent/offline-project-store';
import { serveDiskFile } from '../media-dir';
import { blueprintTimingFindings, withPictureTiming, type TimingFinding } from './blueprint-picture-timing';
import { exclusiveLineWindow } from './blueprint-line-audio';
import { loadReviewBoardInput, renderHumanReviewBoard } from './blueprint-review-board';
import { reviewBoardArtifactRoot } from './blueprint-review-board-artifacts';
import { currentGroupReviewDisposition, requiresPictureChecks } from './blueprint-review-board-disposition';
import { publicEndingSpeechFor } from './blueprint-review-board-ending';
import { representativeTeachingExcerpt, TEACHING_EXCERPT_MAX_BYTES, verifyTeachingExcerptAsset } from './blueprint-teaching-excerpt';
import { copyReviewDependencies } from './copy-review';
import { currentCreatorDocument } from './creator-storyboard-document';
import { attachmentDisposition, deliveryFileName } from './delivery-filename';
import { readBlueprintDirectionBoard } from './production-blueprint-choices';
import { productionAttachmentSlots, productionDeliverables, storyboardAttachmentRequired } from './production-deliverables';
import { blueprintEditorLines, retainedEditorDisposition } from './production-editor-groups';
import { matchesExportedPreviewProject } from './production-feedback';
import { publishedProductionParent } from './production-output-authority';
import { panelDeliveryFindings } from './production-panel-delivery';
import { blueprintReviewGroups, PanelReviewIssue } from './production-panel-review';
import { openPendingProductionPreview, type pendingProductionPreview } from './production-playable-preview';
import { panelBlueprintRequirementsDigest } from './production-review-requirements';
import { previewHasBoundContentIssue } from './production-shared-review';
import { isPanelBlueprintDraft, sharedPreviewDeliveryHeld, type ProductionTask } from './production-task';
import { productionTaskStore } from './production-task-store';
import { spokenTeachingView } from './source-viewer-lesson';
import { visualReferenceFrames, type BoundVisualCriteria } from './visual-done-criteria';
import { fileStamp } from './production-panel-media';
import {
  boardPresentation, boardPresentationVersion, combinePanelBlueprintEndings, currentPanelTask,
  type PanelRequestHelpers, type PanelRuntimeDeps,
} from './production-panel-shared';

export interface PanelGetViewContext {
  projectId: string;
  query: URLSearchParams;
  req: IncomingMessage;
  res: ServerResponse;
  task: ProductionTask | undefined;
  manifestTask: ProductionTask | undefined;
  policy: HandoffPolicy | null;
  helpers: PanelRequestHelpers;
  deps: PanelRuntimeDeps;
  criteria: BoundVisualCriteria | undefined;
  requirementsDigest: string | undefined;
  preview: string | null | undefined;
  pendingPreview: ReturnType<typeof pendingProductionPreview>;
  boundPreviewProject: () => ReturnType<PanelRequestHelpers['snapshot']>;
  currentPreviewTask: () => Promise<ProductionTask | undefined>;
  assertCurrentPendingPreview: (playbackOnly?: boolean) => Promise<ProductionTask>;
  verifyPreview: () => Promise<Awaited<ReturnType<PanelRequestHelpers['snapshot']>> | undefined>;
}

export async function handlePanelGetView(ctx: PanelGetViewContext): Promise<boolean> {
  const {
    projectId, query, req, res, task, manifestTask, policy, helpers, deps,
    criteria, requirementsDigest, preview, pendingPreview,
    boundPreviewProject, currentPreviewTask, assertCurrentPendingPreview, verifyPreview,
  } = ctx;
  const { snapshot, send, readRequirements, draftAccess, boardSubject } = helpers;
  const { active, renderExcerpt, boards, auditionLine, media, getExcerpt } = deps;
  const view = query.get('view');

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
      res.end(bytes); return true;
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
    res.setHeader('Cache-Control', 'no-store'); res.end(output.bytes); return true;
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
    res.end(bytes); return true;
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
      catch { res.statusCode = 503; send({ error: '这句暂时无法试听，请稍后再试。' }); return true; }
      await assertBoardCurrent();
      const seconds = exclusiveLineWindow(saved.doc, query.get('unitId')!, line.id);
      if (seconds !== undefined) res.setHeader('X-ClipMentor-Window-Seconds', String(seconds));
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': bytes.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-ClipMentor-Board-Identity': identity });
      res.end(bytes); return true;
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
      res.end(bytes); return true;
    }
    let board = boards.get(projectId);
    // A failed local audition or frame read is retryable when the editor reloads the board.
    if (board?.timingReady && (board.unreadableGroups.size || [...board.timing.values()].some(t => t.reason === 'unresolved'))) {
      board = undefined;
    }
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
        input.teachingGoals = spokenTeachingView(saved.doc, task).reviewGoals;
        const checkPictures = requiresPictureChecks(task, saved.doc);
        if (checkPictures) {
          for (const group of blueprintReviewGroups(saved.doc)) unreadableGroups.add(group.id);
          for (const [id, issue] of await blueprintTimingFindings(saved.doc, auditionLine, task.input.voice)) timing.set(id, issue);
          input.groupReview = (unitId, lines, picturesVisible) => {
            if (!picturesVisible) return { level: 'red', message: '本组的画面暂时无法完整显示。' };
            const teaching = retainedEditorDisposition(task, saved.doc, revision, unitId)
              ?? currentGroupReviewDisposition(task, revision, unitId, lines, subject.independentReview, saved.doc);
            return withPictureTiming(teaching, timing.get(unitId));
          };
        }
        if (isPanelBlueprintDraft(task)) input.teachingExcerptUnit = representativeTeachingExcerpt(saved.doc)?.unitId;
        const result = await renderHumanReviewBoard(input, join(reviewBoardArtifactRoot(projectId), boardPresentationVersion, artifactIdentity));
        if ((await snapshot()).revision !== revision || (await boardSubject(revision, task, await readRequirements(), access.notice)).identity !== identity || !result.artifacts[0]) throw new Error('审片板生成后蓝图已变化');
        if (checkPictures) {
          // Keep expected groups that never appeared blocked in the shared board cache.
          for (const id of result.shown) unreadableGroups.delete(id);
          for (const id of result.unreadableGroups) unreadableGroups.add(id);
        }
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
    await board.assertUnchanged?.();
    await assertBoardCurrent();
    board.timingReady = true;
    res.setHeader('X-ClipMentor-Board-Identity', identity);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src data:; media-src blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'");
    res.setHeader('Cache-Control', 'no-store');
    res.end(bytes); return true;
  }

  if (view === 'panel_reference') {
    if (!task || !preview || query.get('renderId') !== task.completed.export?.artifact.renderId
      || !criteria || criteria.digest !== task.completed.self_check?.artifact.visualCriteriaDigest) throw Error('此预览的参照已变化');
    await verifyPreview();
    const entry = criteria.entries.find(e => e.criterion.id === query.get('criterion'));
    if (!entry) throw Error('参照不存在');
    const [frame] = await visualReferenceFrames({ ...criteria, entries: [entry] }, copyReviewDependencies());
    res.setHeader('Content-Type', 'image/jpeg'); res.setHeader('Cache-Control', 'no-store');
    res.end(Buffer.from(frame.base64, 'base64')); return true;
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
      return true;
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
    return true;
  }

  return false;
}
