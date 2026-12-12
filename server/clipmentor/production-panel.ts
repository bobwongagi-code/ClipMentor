import type { IncomingMessage, ServerResponse } from 'node:http';
import type { HandoffPolicy } from '../../shared/clipmentor-handoff';
import { reviewMessages, sourceAsrSetupNotice } from '../../shared/clipmentor-review-feedback';
import type { loadOfflineStoredProject } from '../external-agent/offline-project-store';
import { getKey, previewReviewCredential } from '../keystore';
import { codexModels, codexStatus } from '../plugins/codex-agent';
import { createLineAudition } from './blueprint-line-audio';
import { renderTeachingExcerpt } from './blueprint-teaching-excerpt';
import { funAsrConfigurationError } from './funasr-config';
import { isProductionCapacityFull } from './production-capacity';
import { queueBlueprintContinuations } from './production-continuation';
import { readOpeningMetrics } from './production-opening-metrics';
import { readProductionOutput, readProductionOutputs } from './production-output-authority';
import { assertWholeBlueprintConfirmation, panelReviewIssue, PanelReviewIssue } from './production-panel-review';
import { panelBlueprintRequirementsDigest } from './production-review-requirements';
import { productionWorkDeadline } from './production-shared-clock';
import { isPanelBlueprintDraft, pendingBlueprintRepairPublication, type ProductionTask } from './production-task';
import { restoreBlueprintRepair } from './production-teaching-repair-scope';
import { createPanelMediaStore } from './production-panel-media';
import {
  combinePanelBlueprintEndings, createPanelRequestHelpers, currentPanelTask,
  missingPreviewReviewCredential, panelMaterialsUnavailable, panelServiceUnavailable,
  canResumeUndispatchedAnalysis, type PanelBoardEntry, type PanelRuntimeDeps, type PanelSettings,
} from './production-panel-shared';
import { handlePanelGet } from './production-panel-get';
import { handlePanelPost } from './production-panel-actions';

export {
  panelServiceUnavailable,
  panelMaterialsUnavailable,
  currentPanelTask,
  canResumeUndispatchedAnalysis,
  combinePanelBlueprintEndings,
};

async function readSettings(): Promise<PanelSettings> {
  if (!previewReviewCredential()) return { unavailable: missingPreviewReviewCredential };
  if (!getKey('MINIMAX_API_KEY')) return { unavailable: '服务端尚未配置 MiniMax 配音。' };
  const apiModel = getKey('LLM_OPENAI_MODEL').trim();
  const apiMode = getKey('LLM_OPENAI_API_MODE') === 'chat' ? 'chat' : 'responses';
  if (apiModel && getKey('LLM_OPENAI_API_KEY')) return { provider: 'openai', model: apiModel, apiMode, backend: 'api' };
  const status = await codexStatus();
  if (!status.account || status.loginPending) return { unavailable: '请先登录本机 Codex，或配置 OpenAI 制作模型。' };
  const { models } = await codexModels();
  const pinned = getKey('CODEX_MODEL').trim();
  const model = pinned ? models.find(row => row.id === pinned) : models.find(row => row.isDefault) ?? models[0];
  if (!model) return { unavailable: '未找到可用的本机 Codex 制作模型。' };
  return { provider: 'openai', model: model.id, apiMode, backend: 'codex' };
}

/** Fixed-project local frontend adapter, using the existing task ledger and worker. */
export function createProductionPanel(
  launch: (task: ProductionTask) => void,
  active: (id: string, projectId: string) => boolean,
  controls = new Set<string>(),
  renderExcerpt = renderTeachingExcerpt,
  reserveSlot: (projectId: string) => () => void = () => () => {},
  deferred: (taskId: string) => boolean = () => false,
  readMetrics = readOpeningMetrics,
) {
  const canContinueBlueprintRepair = (task: ProductionTask, saved: Awaited<ReturnType<typeof loadOfflineStoredProject>>, policy?: HandoffPolicy | null) => {
    const publication = pendingBlueprintRepairPublication(task);
    return !!publication && !!saved && isPanelBlueprintDraft(task) && ['blocked', 'running', 'queued'].includes(task.status)
      && Date.now() < productionWorkDeadline(task) && !!restoreBlueprintRepair(task, publication, saved.doc, saved.revision, panelBlueprintRequirementsDigest(policy));
  };
  const launchQueuedOutputs = (children: ProductionTask[], origin: string) => {
    for (const child of children) if (child.status === 'queued' && !active(child.taskId, child.projectId)) {
      child.input.author.origin = origin; child.input.reviewer.origin = origin;
      launch(child);
    }
  };
  let preflight: { until: number; result: Promise<PanelSettings> } | undefined;
  const settings = (fresh = false) => {
    if (fresh || !preflight || Date.now() >= preflight.until) {
      preflight = { until: Date.now() + 15_000, result: readSettings() };
    }
    return preflight.result;
  };
  const startSettings = (fresh = false) => funAsrConfigurationError()
    ? { unavailable: sourceAsrSetupNotice } : settings(fresh);

  const boards = new Map<string, PanelBoardEntry>();
  const pendingExcerpts = new Map<string, Promise<Buffer>>();
  let excerptTail = Promise.resolve();
  const cachedExcerpts = new Map<string, Buffer>();
  const getExcerpt = async (cacheKey: string, render: () => Promise<Buffer>) => {
    let bytes = cachedExcerpts.get(cacheKey);
    if (!bytes) {
      let pending = pendingExcerpts.get(cacheKey);
      if (!pending) {
        pending = excerptTail.then(async () => {
          const rendered = await render();
          cachedExcerpts.set(cacheKey, rendered);
          if (cachedExcerpts.size > 2) cachedExcerpts.delete(cachedExcerpts.keys().next().value!);
          return rendered;
        });
        pendingExcerpts.set(cacheKey, pending);
        const clear = () => { pendingExcerpts.delete(cacheKey); };
        excerptTail = pending.then(clear, clear);
      }
      bytes = await pending;
    }
    return bytes;
  };

  const auditionLine = createLineAudition();
  const media = createPanelMediaStore(readMetrics);
  const deps: PanelRuntimeDeps = {
    launch, active, deferred, reserveSlot, renderExcerpt, launchQueuedOutputs,
    canContinueBlueprintRepair, settings, startSettings, boards, auditionLine, media, getExcerpt,
  };

  const handler = async (
    projectId: string,
    origin: string,
    query: URLSearchParams,
    req: IncomingMessage,
    res: ServerResponse,
    readBody: () => Promise<Record<string, unknown>>,
    manifestTask?: ProductionTask,
  ): Promise<void> => {
    if (!/^[a-zA-Z0-9_-]{1,160}$/.test(projectId)) throw new Error('制作工程无效');
    const task = manifestTask ?? await currentPanelTask(projectId);
    const serveOutput = async (parent: ProductionTask, entry: NonNullable<ProductionTask['productionChild']>) => {
      let child: ProductionTask;
      try { child = await readProductionOutput(parent, entry); } catch (error) {
        if (req.method !== 'GET' || query.get('view') !== 'panel') throw error;
        console.error('ClipMentor selected output unavailable', error);
        res.writeHead(409, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
          .end(JSON.stringify({ reason: 'output_unavailable', error: reviewMessages.previewUnavailable }));
        return;
      }
      await handler(child.projectId, origin, query, req, res, readBody, child);
    };
    if (task?.productionChildren?.length) {
      const audience = query.get('audience');
      if (!audience && req.method === 'GET' && query.get('view') === 'panel') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({
          task: null, outputOwner: { taskId: task.taskId, sequence: task.sequence },
          outputs: task.productionChildren.map(child => ({ audience: child.audience })),
        })); return;
      }
      if (!audience && req.method === 'POST') {
        const body = await readBody();
        if (body.action !== 'produce_versions' || task.blueprintReview && task.blueprintReview.boardIdentity !== body.boardIdentity)
          throw Error('蓝图版本已变化，请刷新');
        assertWholeBlueprintConfirmation(body.blueprintReview);
        let children = await readProductionOutputs(task);
        if (children.some(child => child.blueprintApproval?.sourceRevision !== body.revision))
          throw Error('蓝图版本已变化，请刷新');
        if (!previewReviewCredential()) throw Error(missingPreviewReviewCredential);
        const release = reserveSlot(projectId);
        try {
          children = await queueBlueprintContinuations(task);
          launchQueuedOutputs(children, origin);
        } finally { release(); }
        res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ accepted: true })); return;
      }
      const entry = task.productionChildren.find(child => child.audience === audience);
      if (!entry) throw Error('制作输出不存在');
      return serveOutput(task, entry);
    }
    if (task?.productionChild) {
      const audience = query.get('audience');
      if (audience !== null && audience !== task.productionChild.audience) throw Error('制作输出不存在');
      return serveOutput(task, task.productionChild);
    }
    const helpers = createPanelRequestHelpers(projectId, task, manifestTask, null, res);
    const policy = task ? await helpers.readRequirements() : null;
    const boundHelpers = policy ? createPanelRequestHelpers(projectId, task, manifestTask, policy, res) : helpers;
    if (req.method === 'GET') {
      await handlePanelGet(projectId, query, req, res, task, manifestTask, policy, boundHelpers, deps);
      return;
    }
    if (req.method !== 'POST' || query.get('view') !== 'panel') throw new Error('不支持的制作操作');
    if (controls.has(projectId)) throw new Error('该工程正在处理上一次操作');
    controls.add(projectId);
    try {
      await handlePanelPost(projectId, origin, res, readBody, manifestTask, policy, boundHelpers, deps);
    } catch (error) {
      if (isProductionCapacityFull(error)) {
        res.statusCode = 409; boundHelpers.send({ reason: 'capacity', error: error.message }); return;
      }
      const issue = panelReviewIssue(error);
      if (!issue) throw error;
      if (!(error instanceof PanelReviewIssue)) console.error('ClipMentor panel action failed', projectId, error);
      res.statusCode = 409;
      boundHelpers.send({ error: issue.message, issue });
    } finally {
      controls.delete(projectId);
    }
  };
  return handler;
}
