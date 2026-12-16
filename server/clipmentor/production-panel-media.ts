import { open, stat } from 'node:fs/promises';
import type { BigIntStats } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { sha256File } from '../../shared/node-content-hash';
import type { MediaAsset, ProjectDoc } from '../../src/editor/types';
import { ffmpegBin } from '../media-binaries';
import { isSafeUploadName, resolveUploadFile } from '../media-dir';
import { digestValue } from '../agent-runs/store-values';
import { verifyProductionOutput } from './production-format';
import { assertFinalPreviewEvidence } from './production-preview-facts';
import { openingMetricImageLimit, readOpeningMetrics, type OpeningMetricsRead } from './production-opening-metrics';
import type { ProductionTask } from './production-task';

export const fileStamp = (info: BigIntStats) => [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':');

export function previewFile(task: ProductionTask) {
  if (task.status !== 'awaiting_review' && task.status !== 'completed') return null;
  const src = task.completed.self_check?.artifact.preview;
  if (typeof src !== 'string' || !src.startsWith('/media/uploads/')) return null;
  const name = src.slice('/media/uploads/'.length);
  return isSafeUploadName(name) ? resolveUploadFile(name) : null;
}

export function createPanelMediaStore(readMetrics = readOpeningMetrics) {
  const verifiedPreviews = new Map<string, Promise<void>>();
  const posters = new Map<string, Promise<Buffer>>();
  let posterTail = Promise.resolve();
  const verifiedMaterials = new Map<string, Promise<boolean>>();
  const metricsCache = new Map<string, Promise<OpeningMetricsRead>>();

  async function openPanelMaterial(asset: MediaAsset) {
    const prefix = '/media/uploads/';
    const name = asset.src.startsWith(prefix) ? asset.src.slice(prefix.length) : '';
    const file = isSafeUploadName(name) ? resolveUploadFile(name) : undefined;
    if (!file || !asset.sourceContentHash) throw Error('随片资料暂不可用');
    const handle = await open(file, 'r');
    try {
      const before = await handle.stat({ bigint: true });
      if (!before.isFile() || !before.size) throw Error('随片资料暂不可用');
      const stamp = fileStamp(before);
      const unchanged = async () => fileStamp(await handle.stat({ bigint: true })) === stamp;
      const key = JSON.stringify([file, stamp, asset.sourceContentHash]);
      let verified = verifiedMaterials.get(key);
      if (!verified) {
        verified = sha256File(file, () => handle.createReadStream({ start: 0, autoClose: false }))
          .then(hash => hash === asset.sourceContentHash && unchanged());
        verifiedMaterials.set(key, verified);
        if (verifiedMaterials.size > 12) verifiedMaterials.delete(verifiedMaterials.keys().next().value!);
        void verified.catch(() => { if (verifiedMaterials.get(key) === verified) verifiedMaterials.delete(key); });
      }
      if (!await verified || !await unchanged()) throw Error('随片资料暂不可用');
      return { file, handle, unchanged };
    } catch (error) { await handle.close(); throw error; }
  }

  async function readableAnalysisSource(task: ProductionTask, doc: ProjectDoc) {
    const source = doc.assets.find(asset => asset.id === task.input.sourceAssetId);
    const sourceContentHash = task.teachingAnalysisPublication?.analysis.source.sourceContentHash;
    if (!source || !sourceContentHash) return false;
    try {
      const { handle } = await openPanelMaterial({ ...source, sourceContentHash });
      await handle.close();
      return true;
    } catch { return false; }
  }

  async function readPanelOpeningMetrics(projectId: string, revision: string, source: MediaAsset, sales: MediaAsset) {
    const hash = sales.sourceContentHash!;
    const opened = await openPanelMaterial(sales).catch(() => undefined);
    if (!opened) return { status: 'unreadable' as const };
    try {
      if ((await opened.handle.stat()).size > openingMetricImageLimit) return { status: 'unreadable' as const };
      let reading = metricsCache.get(hash);
      if (!reading) {
        const bytes = await opened.handle.readFile();
        if (!await opened.unchanged()) return { status: 'unreadable' as const };
        reading = metricsCache.get(hash);
        if (!reading) {
          reading = readMetrics(bytes);
          metricsCache.set(hash, reading);
          const forget = () => { if (metricsCache.get(hash) === reading) metricsCache.delete(hash); };
          void reading.then(result => { if (result.status === 'unavailable') forget(); }, forget);
          if (metricsCache.size > 8) metricsCache.delete(metricsCache.keys().next().value!);
        }
      }
      const read = await reading;
      if (!await opened.unchanged()) return { status: 'unreadable' as const };
      if (read.status !== 'ready') return read;
      const identity = digestValue([projectId, revision, source.sourceContentHash, hash, read.results]);
      return { ...read, identity };
    } finally { await opened.handle.close(); }
  }

  async function previewPoster(file: string, signature: string) {
    const key = JSON.stringify([file, signature]);
    let poster = posters.get(key);
    if (!poster) {
      poster = posterTail.then(async () => {
        if (fileStamp(await stat(file, { bigint: true })) !== signature) throw Error('预览已变化，请刷新');
        const result = await promisify(execFile)(ffmpegBin(), [
          '-nostdin', '-loglevel', 'error', '-threads', '1', '-i', file, '-an', '-frames:v', '1',
          '-vf', 'scale=144:-2', '-threads', '1', '-vcodec', 'mjpeg', '-f', 'image2pipe', 'pipe:1',
        ], { timeout: 5000, maxBuffer: 128 * 1024, encoding: 'buffer' });
        if (!result.stdout.length || fileStamp(await stat(file, { bigint: true })) !== signature) throw Error('成片缩略图暂不可用');
        return result.stdout;
      });
      posters.set(key, poster);
      if (posters.size > 12) posters.delete(posters.keys().next().value!);
      posterTail = poster.then(() => {}, () => { if (posters.get(key) === poster) posters.delete(key); });
    }
    return poster;
  }

  async function openVerifiedPreview(task: ProductionTask, file: string) {
    const receipt = task.completed.self_check?.artifact.receipt as { videoSha256?: string } | undefined;
    const legacyPreview = receipt === undefined && task.status === 'awaiting_review';
    const expected = receipt?.videoSha256 ?? '';
    if (!legacyPreview) assertFinalPreviewEvidence(task, task.projectRevision ?? '', expected);
    const handle = await open(file, 'r');
    try {
      const identity = (info: BigIntStats) => {
        if (!info.isFile() || !info.size) throw Error('final_output_file_unavailable');
        return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':');
      };
      const signature = identity(await handle.stat({ bigint: true })), key = JSON.stringify([file, signature, expected]);
      let verified = verifiedPreviews.get(key);
      if (!verified) {
        verified = (async () => {
          if (!legacyPreview) {
            const hash = createHash('sha256');
            for await (const chunk of handle.createReadStream({ start: 0, autoClose: false })) hash.update(chunk);
            if (hash.digest('hex') !== expected) throw Error('final_output_evidence_missing_or_stale');
          }
          await verifyProductionOutput(file);
          if (identity(await stat(file, { bigint: true })) !== signature) throw Error('final_output_file_changed');
        })();
        verifiedPreviews.set(key, verified);
        if (verifiedPreviews.size > 32) verifiedPreviews.delete(verifiedPreviews.keys().next().value!);
        void verified.catch(() => { if (verifiedPreviews.get(key) === verified) verifiedPreviews.delete(key); });
      }
      await verified;
      if (identity(await handle.stat({ bigint: true })) !== signature) throw Error('final_output_file_changed');
      return handle;
    } catch (error) { await handle.close(); throw error; }
  }

  return { openPanelMaterial, readableAnalysisSource, readPanelOpeningMetrics, previewPoster, openVerifiedPreview };
}

export type PanelMediaStore = ReturnType<typeof createPanelMediaStore>;
