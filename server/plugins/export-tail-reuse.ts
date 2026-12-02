import { execFile } from 'node:child_process';
import { lstat, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual, promisify } from 'node:util';
import type { TimelineItem } from '../../src/editor/types.ts';
import { sha256File } from '../../shared/node-content-hash.ts';
import { collectExportMediaPlan } from '../../src/export/exportMediaPlan.ts';
import { ffmpegBin, ffprobeBin } from '../media-binaries.ts';
import { isSafeUploadName, resolveUploadFile, resolveUploadReference } from '../media-dir.ts';
import type { H264EncoderOutcome } from '../media-acceleration.ts';
import type { ExportPlan } from './export-plan.ts';

const exec = promisify(execFile);
const uploadPrefix = '/media/uploads/';
const positionless = (item: TimelineItem) => {
  const { x: _x, y: _y, ...transform } = item.transform ?? {};
  return { ...item, transform };
};

export function changedEndingFrame(before: ExportPlan, next: ExportPlan): number | undefined {
  if (!before.project || !next.project || !next.timelineId || before.timelineId !== next.timelineId
    || before.totalFrames !== next.totalFrames || before.scale !== next.scale
    || before.videoBitrate !== next.videoBitrate || before.state.fps !== next.state.fps) return;
  const oldItems = before.state.items;
  const newItems = next.state.items;
  if (oldItems.length !== newItems.length) return;
  const index = newItems.findIndex((item, i) => !isDeepStrictEqual(oldItems[i], item));
  if (index < 0) return;
  const oldItem = oldItems[index]!, item = newItems[index]!;
  if (item.kind !== 'image' || item.startFrame <= 0
    || item.startFrame + item.durationInFrames !== next.totalFrames
    || !isDeepStrictEqual(positionless(oldItem), positionless(item))) return;
  // Full comparison includes audio, other tracks, transitions, assets and the
  // other audience's timeline. Only this item's X/Y position may differ.
  const restored = {
    ...next.project,
    timelines: next.project.timelines.map(timeline => timeline.id === next.timelineId
      ? { ...timeline, items: newItems.map((entry, i) => i === index ? oldItem : entry) }
      : timeline),
  };
  return isDeepStrictEqual(before.project, restored) ? item.startFrame : undefined;
}

async function fileStamp(path: string) {
  const info = await lstat(path, { bigint: true });
  if (!info.isFile() || info.size <= 0n) throw new Error('Unusable local export media');
  return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':');
}

export async function captureTailReuseInput(plan: ExportPlan) {
  if (!plan.project || !plan.timelineId || plan.format !== 'video' || plan.media.codec !== 'h264'
    || plan.frameRange || plan.retimeFps || !Number.isInteger(plan.state.fps)
    || plan.state.transitions?.length || plan.state.items.some(item => item.kind === 'sequence')
    || !plan.state.items.some(item => item.kind === 'image' && item.startFrame > 0
      && item.startFrame + item.durationInFrames === plan.totalFrames)) return;
  const media = collectExportMediaPlan(plan.project);
  if (media.issues.length) return;
  const paths = new Set<string>();
  for (const { source } of media.references) {
    const name = source.startsWith(uploadPrefix) ? source.slice(uploadPrefix.length) : '';
    // Linked or remote media is not immutable under this local file identity.
    if (!isSafeUploadName(name) || resolveUploadReference(name)) return;
    const path = resolveUploadFile(name);
    if (!path) return;
    paths.add(path);
  }
  const files = await Promise.all([...paths].sort().map(async path => ({ path, stamp: await fileStamp(path) })));
  return { plan, files };
}

type TailInput = NonNullable<Awaited<ReturnType<typeof captureTailReuseInput>>>;
export type TailReuseSource = { input: TailInput; jobId: string; path: string; stamp: string; sha256: string };
async function filesUnchanged(input: TailInput) {
  return (await Promise.all(input.files.map(async ({ path, stamp }) => await fileStamp(path) === stamp))).every(Boolean);
}
export async function publishTailReuseSource(input: TailInput, jobId: string, path: string): Promise<TailReuseSource | undefined> {
  if (!await filesUnchanged(input)) return;
  const stamp = await fileStamp(path);
  const sha256 = await sha256File(path);
  if (await fileStamp(path) === stamp) return { input, jobId, path, stamp, sha256 };
}

type VideoStream = {
  codec_name: string; profile: string; level: number; pix_fmt: string; width: number; height: number;
  avg_frame_rate: string; time_base: string; has_b_frames: number; start_pts: number; nb_frames: string;
  duration_ts: number; extradata_hash: string; sample_aspect_ratio?: string; field_order?: string;
  color_range?: string; color_space?: string; color_transfer?: string; color_primaries?: string;
};
async function video(path: string, signal: AbortSignal) {
  const { stdout } = await exec(ffprobeBin(), ['-v', 'error', '-select_streams', 'v:0', '-show_streams',
    '-show_data_hash', 'sha256', '-of', 'json', path], { signal, timeout: 30_000 });
  const result = JSON.parse(stdout).streams[0] as VideoStream | undefined;
  if (!result || result.codec_name !== 'h264' || result.has_b_frames !== 0 || result.start_pts !== 0
    || !result.extradata_hash) throw new Error('Export is not suitable for joining at a keyframe');
  const [num, den] = result.time_base.split('/').map(Number);
  if (!(num > 0 && den > 0)) throw new Error('Invalid export time base');
  return { stream: result, secondsPerTick: num / den };
}
function videoFormat(stream: VideoStream) {
  const { codec_name, profile, level, pix_fmt, width, height, avg_frame_rate, time_base, extradata_hash,
    sample_aspect_ratio, field_order, color_range, color_space, color_transfer, color_primaries } = stream;
  return { codec_name, profile, level, pix_fmt, width, height, avg_frame_rate, time_base, extradata_hash,
    sample_aspect_ratio, field_order, color_range, color_space, color_transfer, color_primaries };
}
async function ffmpeg(args: string[], signal: AbortSignal) {
  return exec(ffmpegBin(), ['-nostdin', '-loglevel', 'error', '-y', ...args], { signal, timeout: 30_000 });
}

export async function reuseExportTail(
  previous: TailReuseSource,
  next: TailInput,
  output: string,
  signal: AbortSignal,
  renderTail: (cut: number, output: string) => Promise<H264EncoderOutcome | undefined>,
) {
  const changed = changedEndingFrame(previous.input.plan, next.plan);
  if (!changed || !isDeepStrictEqual(previous.input.files, next.files)) return;
  const baseStamp = await fileStamp(previous.path);
  // Publishing the downloadable hardlink changes ctime without changing bytes.
  if (baseStamp !== previous.stamp && await sha256File(previous.path) !== previous.sha256) return;
  if (await fileStamp(previous.path) !== baseStamp || !await filesUnchanged(next)) return;
  const fps = next.plan.state.fps;
  const base = await video(previous.path, signal);
  if (Number(base.stream.nb_frames) !== next.plan.totalFrames || base.stream.avg_frame_rate !== `${fps}/1`) return;
  const { stdout } = await exec(ffprobeBin(), ['-v', 'error', '-select_streams', 'v:0', '-skip_frame', 'nokey',
    '-show_entries', 'frame=best_effort_timestamp', '-of', 'json', previous.path], { signal, timeout: 30_000 });
  let cut = 0;
  for (const frame of JSON.parse(stdout).frames as { best_effort_timestamp?: number }[]) {
    const position = Number(frame.best_effort_timestamp) * base.secondsPerTick * fps;
    const at = Math.round(position);
    if (Math.abs(at - position) < 0.0001 && at <= changed) cut = Math.max(cut, at);
  }
  if (!cut) return;

  const dir = await mkdtemp(join(tmpdir(), 'clipmentor-tail-export-'));
  try {
    const tail = join(dir, 'tail.mp4');
    const body = join(dir, 'body.mp4');
    const list = join(dir, 'parts.ffconcat');
    const encoding = await renderTail(cut, tail);
    const suffix = await video(tail, signal);
    if (Number(suffix.stream.nb_frames) !== next.plan.totalFrames - cut
      || !isDeepStrictEqual(videoFormat(base.stream), videoFormat(suffix.stream))) return;

    await ffmpeg(['-i', previous.path, '-map', '0:v:0', '-c', 'copy', '-t', String(cut / fps), body], signal);
    if (Number((await video(body, signal)).stream.nb_frames) !== cut) return;
    await writeFile(list, `ffconcat version 1.0\nfile body.mp4\nduration ${cut / fps}\nfile tail.mp4\n`);
    await ffmpeg(['-f', 'concat', '-safe', '1', '-protocol_whitelist', 'file', '-i', list,
      '-i', previous.path, '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-movflags', '+faststart', output], signal);
    const result = await video(output, signal);
    if (Number(result.stream.nb_frames) !== next.plan.totalFrames || result.stream.duration_ts !== base.stream.duration_ts
      || !isDeepStrictEqual(videoFormat(result.stream), videoFormat(base.stream))) return;
    const audioHash = async (file: string) => (await ffmpeg(['-i', file, '-map', '0:a:0', '-c', 'copy',
      '-f', 'streamhash', '-hash', 'sha256', '-'], signal)).stdout;
    const audioTiming = async (file: string) => (await exec(ffprobeBin(), ['-v', 'error', '-select_streams', 'a:0',
      '-show_entries', 'stream=time_base,start_pts,duration_ts,nb_frames,sample_rate,channels',
      '-of', 'json', file], { signal, timeout: 30_000 })).stdout;
    const [beforeAudio, afterAudio, beforeTiming, afterTiming] = await Promise.all([
      audioHash(previous.path), audioHash(output), audioTiming(previous.path), audioTiming(output),
    ]);
    if (!beforeAudio.trim() || beforeAudio !== afterAudio || beforeTiming !== afterTiming
      || await fileStamp(previous.path) !== baseStamp
      || !await filesUnchanged(next)) return;
    return { encoding, cut };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
