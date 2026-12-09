import { h264EncoderProfile } from '../media-acceleration';
import { assertWhatsappDeliveryBytes, fitWhatsappMp4 } from './whatsapp-mp4';
import { randomUUID } from 'node:crypto';
import { readFile, rename, stat, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ViteDevServer } from 'vite';
import { resolveH264TargetBitrate } from '../media-acceleration.ts';
import { uploadDir } from '../media-dir.ts';
import {
  createExportFailure,
  exportFailureFrom,
  ExportFailureError,
  isExportFailure,
} from '../../src/export/exportFailure.ts';
import type { ExportPlan, ExportRequest } from './export-plan.ts';
import { acceptExportSubmission, type AcceptedExportSubmission } from './export-submission.ts';
import { runtimeProfile } from '../runtime-profile.ts';
import {
  acquireExportPermit,
  assertNonEmptyExportBytes,
  checkExportCancellations,
  exportJobFilename,
  readExportJobResultFile,
  exportOutputSize,
  forgetExportJobController,
  promoteExportResult,
  retimeFps,
  trackExportJobController,
  withExportPermit,
  withdrawCancelledExportOutput,
} from './export-runtime.ts';
import {
  createGenerationJob,
  deleteGenerationJob,
  getGenerationJobSnapshot,
  readGenerationJobSnapshot,
} from './generation-jobs.ts';
import { requestExportCancellation } from './generation-job-store.ts';
import { durableRename } from './project-store-durable.ts';
import {
  bindRequestAbort,
  contentDisposition,
  exportOperationId,
  readJsonBody,
  sendError,
  sendExportFailure,
  sendJson,
  sendSequenceGraphFailure,
} from './export-http.ts';
import {
  cleanupExportOutputs,
  exportCapabilities,
  h264RenderOptions,
  renderExportPlan,
  renderTimeline,
} from './export-rendering.ts';
import { captureTailReuseInput, captureTailReuseSource, reuseExportTail, type TailReuseSource } from './export-tail-reuse.ts';

function isExportCapabilitiesPath(url: string | undefined): boolean {
  const path = (url ?? '').split('?')[0].replace(/\/+$/, '');
  return path === '/capabilities' || path === '/export/capabilities';
}

export function registerExportJobRoute(server: ViteDevServer): void {
  const recentEndingExports = new Map<string, TailReuseSource>();
  server.middlewares.use('/export/job', async (req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    const segments = path.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    const id = segments[0] ?? '';
    const action = segments[1] ?? '';
    const binding = new URLSearchParams(req.url?.split('?', 2)[1]);
    const expectedAttempt = binding.get('attemptId');
    const withdrawCancelledOutput = (attemptId: unknown) => withdrawCancelledExportOutput(attemptId, runtimeProfile())
      .catch(() => server.config.logger.warn('[export] could not withdraw the cancelled attempt output'));
    const readJob = async (renderId: string) => {
      try {
        const snapshot = await readGenerationJobSnapshot(renderId);
        if (snapshot?.params.kind === 'export' && expectedAttempt !== null
          && snapshot.params.exportAttemptId !== (expectedAttempt || undefined)) {
          sendError(res, 409, 'render no longer matches the requested attempt');
          return null;
        }
        if (snapshot?.params.kind === 'export' && snapshot.status === 'failed' && snapshot.code === 'export_cancelled') {
          await withdrawCancelledOutput(snapshot.params.exportAttemptId);
        }
        return snapshot;
      }
      catch { sendError(res, 503, 'render status unavailable; query the same render ID'); return null; }
    };

    if (req.method === 'POST' && action === 'cancel' && segments.length === 2) {
      try {
        const outcome = await requestExportCancellation(id, expectedAttempt ?? undefined);
        if (outcome === 'missing') { sendError(res, 404, `render job ${id} not found`); return; }
        if (outcome === 'conflict' || outcome === 'settled') {
          sendError(res, 409, 'render already settled or no longer the same attempt; its result was retained');
          return;
        }
        if (outcome === 'pending') {
          void checkExportCancellations();
          sendJson(res, 202, { renderId: id, status: 'cancelling' });
          return;
        }
        await withdrawCancelledOutput(expectedAttempt);
        res.statusCode = 204;
        res.end();
      } catch {
        sendError(res, 503, 'render cancellation could not be confirmed; query the same render ID');
      }
      return;
    }

    if (req.method === 'POST' && action === 'promote' && segments.length === 2) {
      const expectedAsset = binding.get('assetId');
      const snapshot = await readJob(id);
      if (snapshot === null) return;
      if (snapshot?.params.kind !== 'export') { sendError(res, 404, `render job ${id} not found`); return; }
      if (snapshot.status !== 'succeeded' || !snapshot.result) {
        sendError(res, 409, `render job ${id} is not complete`); return;
      }
      if (expectedAsset !== null && snapshot.result.assetId !== expectedAsset) {
        sendError(res, 409, 'render no longer matches the requested output'); return;
      }
      try {
        sendJson(res, 200, await promoteExportResult(snapshot.result, uploadDir(), runtimeProfile()));
      } catch (error) {
        sendError(res, 500, error instanceof Error ? error.message : String(error));
      }
      return;
    }

    if (req.method === 'DELETE') {
      if (!id || segments.length !== 1) { sendError(res, 400, 'render id is required'); return; }
      const snapshot = await readJob(id);
      if (snapshot === null) return;
      if (snapshot?.params.kind !== 'export') { sendError(res, 404, `render job ${id} not found`); return; }
      try {
        if (snapshot.status === 'queued' || snapshot.status === 'running') {
          sendError(res, 409, 'render is active; use the cancellation endpoint'); return;
        } else if (!await deleteGenerationJob(id, (job) => job.params.kind === 'export'
          && job.params.exportAttemptId === snapshot.params.exportAttemptId)) {
          sendError(res, 409, 'render result is still retained'); return;
        }
      } catch {
        sendError(res, 503, 'render cancellation or cleanup could not be confirmed; query the same render ID'); return;
      }
      res.statusCode = 204;
      res.end();
      return;
    }
    if (req.method === 'GET') {
      if (!id || segments.length !== 1) { sendError(res, 400, 'render id is required'); return; }
      const snapshot = await readJob(id);
      if (snapshot === null) return;
      if (snapshot?.params.kind !== 'export') { sendError(res, 404, `render job ${id} not found`); return; }
      if (snapshot.status === 'succeeded') {
        if (!snapshot.result || !await readExportJobResultFile(snapshot.result, uploadDir()).catch(() => null)) {
          const failure = createExportFailure({stage:'destination',code:'export_output_unreadable',retryable:false,
            cleanupStatus:'not-required',targetPath:null,message:'Original render output is missing or incomplete'});
          // Keep the original receipt so the exact file can be recovered later.
          sendJson(res, 200, {...snapshot, status:'failed', phase:'failed', result:undefined, results:undefined,
            error:failure.message, retryable:false, failure});
          return;
        }
      }
      const failure = isExportFailure(snapshot.params.exportFailure)
        ? snapshot.params.exportFailure
        : undefined;
      sendJson(res, 200, failure ? { ...snapshot, failure } : snapshot);
      return;
    }
    if (req.method !== 'POST') { sendError(res, 405, 'method not allowed — POST to enqueue, GET to inspect, DELETE to clean up'); return; }
    if (id) { sendError(res, 404, 'unknown export job route'); return; }
    const requestAbort = bindRequestAbort(req, res);
    const controller = requestAbort.controller;

    let acceptedSubmission: AcceptedExportSubmission | undefined;
    let queued = false;
    try {
      const body = (await readJsonBody(req)) as ExportRequest | null;
      controller.signal.throwIfAborted();
      const operationId = exportOperationId(body);
      // The browser saves this ID before POST. The server still owns the output
      // attempt UUID, so reuse of an operation ID cannot alias its files.
      const submissionId = exportOperationId(body, 'submissionId');
      const previous=operationId?await readJob(operationId):undefined;
      if(previous===null)return;
      controller.signal.throwIfAborted();
      if(previous){
        if(previous.params.kind!=='export')throw new Error('Operation belongs to a different job kind');
        requestAbort.dispose();
        sendJson(res,200,{renderId:previous.id,attemptId:previous.params.exportAttemptId,
          submissionId:previous.params.exportSubmissionId,projectRevision:previous.params.projectRevision,timelineId:previous.params.timelineId});
        return;
      }
      acceptedSubmission = await acceptExportSubmission(body, { signal: controller.signal });
      const { plan, originalPlan } = acceptedSubmission;
      const cleanupRenderMedia = acceptedSubmission.cleanup;
      const uuid = randomUUID();
      const outDir = uploadDir();
      const filename = exportJobFilename(uuid, plan.media.ext);
      const filepath = join(outDir, filename);
      const stagedFilepath = join(outDir, '.' + filename);
      const publicPath = `/media/uploads/${filename}`;
      const reuseProject = body?.tailReuseProjectId;
      const reuseKey = typeof reuseProject === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(reuseProject)
        && plan.timelineId ? JSON.stringify([outDir, reuseProject, plan.timelineId]) : undefined;
      let reuseSource: TailReuseSource | undefined;
      controller.signal.throwIfAborted();
      // The request owns preflight. Once admission starts, only explicit
      // cancellation can stop the asynchronous job, even if its reply is lost.
      requestAbort.dispose();
      const jobParams: Record<string, unknown> = {
        kind: 'export',
        exportAttemptId: uuid,
        ...(submissionId ? {exportSubmissionId:submissionId} : {}),
        ...(plan.projectRevision ? {projectRevision:plan.projectRevision,timelineId:plan.timelineId} : {}),
        format: plan.format,
        codec: plan.media.codec,
        name: plan.filename,
        frameRange: plan.frameRange ?? null,
        totalFrames: plan.totalFrames,
      };
      const { jobId } = await createGenerationJob(
        jobParams,
        async (_jobId, update) => {
          try {
            if (outDir !== uploadDir()) throw new Error('media directory changed before rendering');
            const tailInput = reuseKey ? await captureTailReuseInput(originalPlan, outDir).catch(() => undefined) : undefined;
            const prior = reuseKey ? recentEndingExports.get(reuseKey) : undefined;
            let reused;
            if (tailInput && prior && getGenerationJobSnapshot(prior.jobId)?.status === 'succeeded') {
              reused = await reuseExportTail(prior, tailInput, stagedFilepath, controller.signal, async (cut, output) => {
                await update({ phase: 'rendering', progress: 8, processedFrames: 0, totalFrames: plan.totalFrames });
                return renderExportPlan({ ...plan, frameRange: [cut, plan.totalFrames - 1],
                  totalFrames: plan.totalFrames - cut }, output, async () => {}, controller.signal);
              }).catch(() => undefined);
              if (outDir !== uploadDir()) reused = undefined;
              if (!reused) await cleanupExportOutputs([stagedFilepath]);
            }
            controller.signal.throwIfAborted();
            const encoding = reused ? reused.encoding : await renderExportPlan(plan, stagedFilepath, update, controller.signal);
            if (reused) {
              await update({ phase: 'finalizing', progress: 99, processedFrames: plan.totalFrames, totalFrames: plan.totalFrames });
              server.config.logger.info(`[export] reused ${reused.cut} opening frames`);
            }
            const compressed = plan.deliveryProfile === 'whatsapp'
              && await fitWhatsappMp4(stagedFilepath, controller.signal);
            const { size } = await stat(stagedFilepath);
            assertNonEmptyExportBytes(size);
            if (plan.deliveryProfile === 'whatsapp') assertWhatsappDeliveryBytes(size);
            // A second render can reuse an original-quality body only.
            if (!compressed && tailInput && outDir === uploadDir()) {
              reuseSource = await captureTailReuseSource(tailInput, _jobId, stagedFilepath, controller.signal).catch(() => undefined);
            }
            controller.signal.throwIfAborted();
            const sourceFps = plan.state.fps;
            const outputSize = plan.format === 'video' ? exportOutputSize(plan.state, plan.scale) : undefined;
            return {
              assetId: uuid,
              kind: plan.format,
              name: plan.filename,
              path: publicPath,
              durationSeconds: plan.durationSeconds,
              sizeBytes: size,
              codec: plan.media.codec,
              ...(compressed ? { encoder: h264EncoderProfile('libx264') } : encoding),
              ...(outputSize ? { ...outputSize, fps: plan.retimeFps ?? sourceFps } : {}),
              sourceStartSeconds: (plan.frameRange?.[0] ?? 0) / sourceFps,
            };
          } catch (error) {
            const existing = exportFailureFrom(error);
            const failure = existing ?? createExportFailure({
              stage: 'encode',
              code: 'export_output_unreadable',
              retryable: true,
              cleanupStatus: await cleanupExportOutputs([stagedFilepath]),
              targetPath: filepath,
              message: error instanceof Error ? error.message : String(error),
            });
            jobParams.exportFailure = failure;
            throw new ExportFailureError(failure);
          } finally {
            await cleanupRenderMedia();
          }
        },
        {
          ...(operationId ? { operationId } : {}),
          acquire: async () => {
            try {
              return await acquireExportPermit(controller.signal);
            } catch (error) {
              await cleanupRenderMedia();
              const failure = createExportFailure({
                stage: controller.signal.aborted ? 'cancel' : 'queue',
                code: controller.signal.aborted ? 'export_cancelled' : 'export_queue_failed',
                retryable: !controller.signal.aborted,
                cleanupStatus: 'not-required',
                targetPath: filepath,
                message: error instanceof Error ? error.message : String(error),
              });
              jobParams.exportFailure = failure;
              throw new ExportFailureError(failure);
            }
          },
          cleanupPolicy: 'server-export',
          publishResult: async (result) => {
            try { await durableRename(stagedFilepath, filepath); }
            catch (error) {
              // A previous settlement may have published the exact owned attempt
              // before a failed ledger acknowledgement.
              const info = await stat(filepath).catch(() => null);
              if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || !info?.isFile() || info.size !== result.sizeBytes) throw error;
            }
            if (reuseKey && reuseSource && outDir === uploadDir()) {
              // Keep the verified staging stamp. If rename or download changes ctime,
              // the next reuse checks the saved digest against the published bytes.
              recentEndingExports.delete(reuseKey);
              recentEndingExports.set(reuseKey, { ...reuseSource, path: filepath });
              if (recentEndingExports.size > 4) recentEndingExports.delete(recentEndingExports.keys().next().value!);
            }
          },
          onCancelled: async () => { await cleanupExportOutputs([stagedFilepath, filepath]); },
          onSettled: (jobId) => {
            const status = getGenerationJobSnapshot(jobId)?.status;
            if (status !== 'queued' && status !== 'running') forgetExportJobController(jobId, controller);
            void cleanupRenderMedia().catch((error) => {
              server.config.logger.warn(
                `[export] failed to clean materialized media: ${error instanceof Error ? error.message : String(error)}`,
              );
            });
          },
        },
      );
      const snapshot=getGenerationJobSnapshot(jobId);
      if(snapshot?.params.kind!=='export')throw new Error('Operation belongs to a different job kind');
      // Concurrent duplicate requests can both pass the initial lookup. Only
      // the request that created the job may own its controller/media cleanup.
      if(snapshot?.params.exportAttemptId!==uuid){
        await cleanupRenderMedia();requestAbort.dispose();
        sendJson(res,200,{renderId:jobId,attemptId:snapshot.params.exportAttemptId,
          submissionId:snapshot.params.exportSubmissionId,projectRevision:snapshot.params.projectRevision,timelineId:snapshot.params.timelineId});
        return;
      }
      queued = true;
      trackExportJobController(jobId, controller, uuid);
      requestAbort.dispose();
      sendJson(res, 200, { renderId: jobId, attemptId: uuid, submissionId, projectRevision:snapshot.params.projectRevision,timelineId:snapshot.params.timelineId });
    } catch (error) {
      if (acceptedSubmission && !queued) await acceptedSubmission.cleanup().catch(() => undefined);
      if (controller.signal.aborted) return;
      if (sendSequenceGraphFailure(res, error)) return;
      const failure = exportFailureFrom(error);
      if (failure) sendExportFailure(res, failure.stage === 'preflight' ? 422 : 500, failure);
      else sendError(res, 400, error instanceof Error ? error.message : String(error));
    } finally {
      requestAbort.dispose();
    }
  });
}

export function registerExportRoute(server: ViteDevServer): void {
  server.middlewares.use('/export', async (req, res) => {
    if (req.method === 'GET' && isExportCapabilitiesPath(req.url)) {
      try {
        sendJson(res, 200, await exportCapabilities());
      } catch (error) {
        sendError(res, 500, error instanceof Error ? error.message : String(error));
      }
      return;
    }
    if (req.method !== 'POST') {
      sendError(res, 405, 'method not allowed — use POST');
      return;
    }
    const requestAbort = bindRequestAbort(req, res);

    let outputLocation: string | null = null;
    let retimedOutput: string | null = null;
    let acceptedSubmission: AcceptedExportSubmission | undefined;
    try {
      const body = await readJsonBody(req) as ExportRequest | null;
      requestAbort.controller.signal.throwIfAborted();
      let plan: ExportPlan;
      try {
        acceptedSubmission = await acceptExportSubmission(
          body,
          { signal: requestAbort.controller.signal },
        );
        plan = acceptedSubmission.plan;
      } catch (error) {
        if (requestAbort.controller.signal.aborted) throw error;
        if (sendSequenceGraphFailure(res, error)) return;
        const failure = exportFailureFrom(error);
        if (failure) sendExportFailure(res, failure.stage === 'preflight' ? 422 : 500, failure);
        else sendError(res, 400, error instanceof Error ? error.message : String(error));
        return;
      }
      const { state, format, media, frameRange, filename, scale } = plan;
      const finalOutput = join(tmpdir(), `openchatcut-export-${randomUUID()}.${media.ext}`);
      outputLocation = finalOutput;
      await withExportPermit(async () => {
        await renderTimeline({
          state,
          project: plan.project,
          timelineId: plan.timelineId,
          outputLocation: finalOutput,
          codec: media.codec,
          frameRange,
          scale,
          videoBitrate: plan.videoBitrate,
          ...await h264RenderOptions(media.codec),
          signal: requestAbort.controller.signal,
        });
        requestAbort.controller.signal.throwIfAborted();
        if (format === 'video' && plan.retimeFps !== undefined) {
          retimedOutput = `${finalOutput}.retimed.${media.ext}`;
          const outputSize = exportOutputSize(state, scale);
          await retimeFps(
            finalOutput,
            retimedOutput,
            plan.retimeFps,
            media.codec as 'h264' | 'vp8',
            plan.videoBitrate ?? resolveH264TargetBitrate({ ...outputSize, fps: plan.retimeFps }),
            requestAbort.controller.signal,
          );
          requestAbort.controller.signal.throwIfAborted();
          await unlink(finalOutput).catch(() => {});
          requestAbort.controller.signal.throwIfAborted();
          await rename(retimedOutput, finalOutput);
          requestAbort.controller.signal.throwIfAborted();
          retimedOutput = null;
        }
      }, requestAbort.controller.signal);
      requestAbort.controller.signal.throwIfAborted();

      const buffer = await readFile(finalOutput, { signal: requestAbort.controller.signal });
      requestAbort.controller.signal.throwIfAborted();
      res.statusCode = 200;
      res.setHeader('Content-Type', media.mime);
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('Content-Disposition', contentDisposition(filename));
      res.end(buffer);
    } catch (error) {
      const cleanupStatus = await cleanupExportOutputs([outputLocation, retimedOutput]);
      outputLocation = null;
      retimedOutput = null;
      if (requestAbort.controller.signal.aborted) return;
      const existing = exportFailureFrom(error);
      const failure = existing ?? createExportFailure({
        stage: 'render',
        code: 'export_render_failed',
        retryable: true,
        cleanupStatus,
        targetPath: null,
        message: error instanceof Error ? error.message : String(error),
      });
      if (!res.headersSent) sendExportFailure(res, error instanceof RangeError ? 400 : 500, failure);
      else res.end();
    } finally {
      if (outputLocation) await unlink(outputLocation).catch(() => {});
      if (retimedOutput) await unlink(retimedOutput).catch(() => {});
      await acceptedSubmission?.cleanup();
      requestAbort.dispose();
    }
  });
}
