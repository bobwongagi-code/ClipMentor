import {existsSync} from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {ffmpegBin} from '../media-binaries';
import {selectOpeningPerformance} from '../../shared/clipmentor-opening-metrics';
import type {V2Metrics} from './v2-source-dossier';
import {v2ClaimErrors} from './v2-copy-claims';

type Bilingual = {ms: string; zh: string};

export const OPENING_UNDERLAY_MIN_SECONDS = 24;
export const OPENING_CLEAN_WINDOW_SECONDS = 12;
export const OPENING_SCAN_FPS = 4;
export const OPENING_FRAME_WIDTH = 64;
export const OPENING_FRAME_HEIGHT = 36;
export const OPENING_SCAN_MAX_SECONDS = 30;
export const OPENING_POST_ANOMALY_MARGIN_SECONDS = 0.5;
const execFileAsync = promisify(execFile);

export function isAnomalousOpeningFrame(
  rgb: Uint8Array, width = OPENING_FRAME_WIDTH, height = OPENING_FRAME_HEIGHT,
): boolean {
  const pixelCount = width * height;
  if (rgb.length < pixelCount * 3 || !pixelCount) return false;
  const luminance = new Float32Array(pixelCount);
  let sum = 0;
  let dark = 0;
  let bright = 0;
  for (let i = 0; i < pixelCount; i++) {
    const offset = i * 3;
    const y = 0.299 * rgb[offset]! + 0.587 * rgb[offset + 1]! + 0.114 * rgb[offset + 2]!;
    luminance[i] = y;
    sum += y;
    if (y < 18) dark++;
    if (y > 238) bright++;
  }
  const meanY = sum / pixelCount;
  let variance = 0;
  for (const y of luminance) variance += (y - meanY) ** 2;
  const stdY = Math.sqrt(variance / pixelCount);
  const darkShare = dark / pixelCount;
  const brightShare = bright / pixelCount;
  const isSolid = stdY < 8 || darkShare >= 0.85 || brightShare >= 0.85;
  let activeRows = 0;
  let activeFlat = 0;
  let highHVarFlat = 0;
  for (let y = 0; y < height - 1; y++) {
    let rowSum = 0;
    let rowSquareSum = 0;
    let rowVDiff = 0;
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const value = luminance[index]!;
      rowSum += value;
      rowSquareSum += value * value;
      const a = index * 3;
      const b = (index + width) * 3;
      rowVDiff += (Math.abs(rgb[a]! - rgb[b]!) + Math.abs(rgb[a + 1]! - rgb[b + 1]!)
        + Math.abs(rgb[a + 2]! - rgb[b + 2]!)) / 3;
    }
    const rowMean = rowSum / width;
    if (rowMean <= 18 || rowMean >= 245) continue;
    activeRows++;
    const rowStd = Math.sqrt(Math.max(0, rowSquareSum / width - rowMean ** 2));
    if (rowVDiff / width < 3) {
      activeFlat++;
      if (rowStd > 15) highHVarFlat++;
    }
  }
  const isVerticalBars = activeFlat >= 10 && highHVarFlat >= 8 && activeRows > 0
    && highHVarFlat / activeRows >= 0.45;
  return isSolid || isVerticalBars;
}

export function selectCleanOpeningStart(input: {
  baseStart: number;
  durationSeconds: number;
  fps: number;
  anomalousFlags: readonly boolean[];
  minUnderlaySeconds?: number;
  cleanWindowSeconds?: number;
  postAnomalyMarginSeconds?: number;
}): number {
  const minUnderlay = input.minUnderlaySeconds ?? OPENING_UNDERLAY_MIN_SECONDS;
  const cleanWindow = input.cleanWindowSeconds ?? OPENING_CLEAN_WINDOW_SECONDS;
  const margin = input.postAnomalyMarginSeconds ?? OPENING_POST_ANOMALY_MARGIN_SECONDS;
  const {baseStart, durationSeconds, fps, anomalousFlags} = input;
  if (!anomalousFlags.length || durationSeconds <= 0 || fps <= 0) return baseStart;
  const n = anomalousFlags.length;
  const requiredFrames = Math.max(1, Math.ceil(cleanWindow * fps));
  const initialEnd = Math.min(n, requiredFrames);
  if (anomalousFlags.slice(0, initialEnd).every(flag => !flag)) return baseStart;
  const maxStart = durationSeconds - minUnderlay;
  if (maxStart <= baseStart) return baseStart;
  const marginFrames = Math.ceil(margin * fps);
  let lastAnomalyIdx = -1;
  for (let idx = 0; idx < n; idx++) {
    if (anomalousFlags[idx]) {
      lastAnomalyIdx = idx;
      continue;
    }
    if (lastAnomalyIdx >= 0 && idx < lastAnomalyIdx + marginFrames) continue;
    const candidate = baseStart + idx / fps;
    if (candidate > maxStart) break;
    if (idx + requiredFrames > n) continue;
    if (anomalousFlags.slice(idx, idx + requiredFrames).some(Boolean)) continue;
    return Number(candidate.toFixed(2));
  }
  return baseStart;
}

export async function resolveCleanOpeningStart(input: {
  filePath: string;
  baseStart: number;
  durationSeconds: number;
  signal?: AbortSignal;
}): Promise<number> {
  const {filePath, baseStart, durationSeconds, signal} = input;
  if (durationSeconds - baseStart <= OPENING_UNDERLAY_MIN_SECONDS || !existsSync(filePath)) return baseStart;
  const maxShift = durationSeconds - OPENING_UNDERLAY_MIN_SECONDS - baseStart;
  const scanSeconds = Math.min(OPENING_SCAN_MAX_SECONDS, durationSeconds - baseStart,
    maxShift + OPENING_CLEAN_WINDOW_SECONDS + 1);
  if (scanSeconds <= 0.5) return baseStart;
  try {
    const {stdout} = await execFileAsync(ffmpegBin(), [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-ss', String(baseStart), '-t', String(scanSeconds),
      '-i', filePath, '-vf',
      `fps=${OPENING_SCAN_FPS},scale=${OPENING_FRAME_WIDTH}:${OPENING_FRAME_HEIGHT}:flags=area`,
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
    ], {encoding: 'buffer', maxBuffer: 16 * 1024 * 1024, timeout: 15_000, signal});
    if (!stdout.length) return baseStart;
    const frameBytes = OPENING_FRAME_WIDTH * OPENING_FRAME_HEIGHT * 3;
    const anomalousFlags: boolean[] = [];
    for (let offset = 0; offset + frameBytes <= stdout.length; offset += frameBytes) {
      anomalousFlags.push(isAnomalousOpeningFrame(stdout.subarray(offset, offset + frameBytes)));
    }
    return selectCleanOpeningStart({
      baseStart, durationSeconds, fps: OPENING_SCAN_FPS, anomalousFlags,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    return baseStart;
  }
}

const invalidSubject = /当前商品|待核|内部名称|[\r\n。！？!?；;\d]/u;
function usableSubject(subject: string) {
  const value = subject.trim();
  return !!value && value.length <= 28 && value.split(/\s+/u).length <= 5
    && !invalidSubject.test(value)
    && !v2ClaimErrors({ms: value, zh: value}).length;
}

export function matchesBoundOpening(hook: Bilingual, bound: Bilingual) {
  return hook.zh === bound.zh && hook.ms.toLowerCase() === bound.ms.toLowerCase();
}

function modelOpeningLead(hook: Bilingual, msTail: string, zhTail: string, hasMetrics: boolean) {
  const ms = hook.ms.trim();
  const zh = hook.zh.trim();
  if (v2ClaimErrors({ms, zh}).length) return;
  const msMatch = /^(Sama-sama rakam (?:video )?([^,，?\r\n]{1,28}))[,，]\s*(kenapa video (?:ni|ini))\s+.+\?$/iu.exec(ms);
  const zhMatch = /^(同样[^，,？?\r\n]{1,28})[，,]为什么(这[支条个]视频)?.+[？?]$/u.exec(zh);
  if (!msMatch || !zhMatch) return;
  const [, msPrefix, msSubject, msQuestion] = msMatch;
  const [, zhPrefix, zhVideo] = zhMatch;
  if (!usableSubject(msSubject) || /\p{Script=Han}/u.test(msSubject) || !usableSubject(zhPrefix)) return;
  const msLead = `${msPrefix}, ${msQuestion}`;
  const zhLead = `${zhPrefix}，为什么${zhVideo ?? '这支视频'}`;
  const noDigits = !/\d/u.test(ms + zh);
  if (!hasMetrics) return noDigits ? {ms, zh} : undefined;
  const bound = {ms: `${msLead}${msTail}`, zh: `${zhLead}${zhTail}`};
  return noDigits || matchesBoundOpening({ms, zh}, bound) ? bound : undefined;
}

export function v2OpeningQuestion(product: {name: string; category: string}, metrics?: V2Metrics | null, hook?: Bilingual | null) {
  const category = product.category.trim();
  const usable = usableSubject(category);
  const msSubject = usable && !/\p{Script=Han}/u.test(category) ? category : 'produk sejenis';
  const zhSubject = usable ? category : '同类商品';
  const msLead = `Sama-sama rakam video ${msSubject}, kenapa video ni`;
  const zhLead = `同样都是拍${zhSubject}，为什么这支视频`;
  const selected = selectOpeningPerformance(metrics);
  const elapsed = metrics?.elapsed;
  const timeMs = elapsed ? ` dalam masa ${elapsed.relation === 'less_than' ? 'kurang daripada ' : ''}${elapsed.days} hari` : '';
  const timeZh = elapsed ? `能在${elapsed.relation === 'less_than' ? '不到' : ''}${elapsed.days}天内` : '能';
  const msTail = selected.length
    ? ` boleh capai ${selected.map(item => item.ms).join(' dan ')}${timeMs}?`
    : ' lebih buat orang berhenti skrol dan rasa nak beli?';
  const zhTail = selected.length
    ? `${timeZh}${selected.map(item => item.zh).join('，')}？`
    : '更能让人停下来看，还愿意下单？';
  if (hook) {
    const preserved = modelOpeningLead(hook, msTail, zhTail, selected.length > 0);
    if (preserved) return preserved;
  }
  return {ms: `${msLead}${msTail}`, zh: `${zhLead}${zhTail}`};
}
