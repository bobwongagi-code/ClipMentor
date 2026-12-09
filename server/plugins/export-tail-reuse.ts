import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { lstat, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual, promisify } from 'node:util';
import type { TimelineItem } from '../../src/editor/types.ts';
import { sha256File } from '../../shared/node-content-hash.ts';
import { collectExportMediaPlan } from '../../src/export/exportMediaPlan.ts';
import { ffmpegBin, ffprobeBin } from '../media-binaries.ts';
import { isSafeUploadName } from '../media-dir.ts';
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
    || before.videoBitrate !== next.videoBitrate || before.deliveryProfile !== next.deliveryProfile
    || before.state.fps !== next.state.fps) return;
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

function mayReadUntrackedMedia(item: TimelineItem) {
  // A template can compute its image or audio URL at render time.
  if (item.kind === 'motion-graphic' || item.kind === 'sequence') return true;
  if (item.kind !== 'solid' || item.props?.color == null) return false;
  // The solid renderer accepts CSS background shorthand, including image URLs.
  const color = item.props.color;
  return typeof color !== 'string' || !/^(?:[a-z]+|#[\da-f]+|(?:rgba?|hsla?)\([\d.%+,/\s-]+\))$/i.test(color.trim());
}

export async function captureTailReuseInput(plan: ExportPlan, uploadDirectory: string) {
  if (!plan.project || !plan.timelineId || plan.format !== 'video' || plan.media.codec !== 'h264'
    || plan.frameRange || plan.retimeFps || !Number.isInteger(plan.state.fps)
    || plan.state.transitions?.length || plan.state.items.some(mayReadUntrackedMedia)
    || !plan.state.items.some(item => item.kind === 'image' && item.startFrame > 0
      && item.startFrame + item.durationInFrames === plan.totalFrames)) return;
  const media = collectExportMediaPlan({ ...plan.project, activeTimelineId: plan.timelineId });
  if (media.issues.length) return;
  const paths = new Set<string>();
  for (const { source } of media.references) {
    const name = source.startsWith(uploadPrefix) ? source.slice(uploadPrefix.length) : '';
    // Restrict reuse to plain local paths. Escaped URLs are normalized by the media server.
    if (!isSafeUploadName(name) || /[%?#]/.test(name)) return;
    // Remotion serves this writable root only. lstat rejects missing files and links.
    paths.add(join(uploadDirectory, name));
  }
  const files = await Promise.all([...paths].sort().map(async path => ({ path, stamp: await fileStamp(path) })));
  return { plan, files };
}

type TailInput = NonNullable<Awaited<ReturnType<typeof captureTailReuseInput>>>;
export type TailReuseSource = { input: TailInput; jobId: string; path: string; stamp: string; sha256: string };
async function filesUnchanged(input: TailInput) {
  return (await Promise.all(input.files.map(async ({ path, stamp }) => await fileStamp(path) === stamp))).every(Boolean);
}
export async function captureTailReuseSource(
  input: TailInput, jobId: string, path: string, signal: AbortSignal,
): Promise<TailReuseSource | undefined> {
  if (!await filesUnchanged(input)) return;
  const stamp = await fileStamp(path);
  const sha256 = await hashExport(path, signal);
  if (await fileStamp(path) === stamp) return { input, jobId, path, stamp, sha256 };
}

function hashExport(path: string, signal: AbortSignal) {
  return sha256File(path, file => createReadStream(file, { signal }));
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

const packetProbeOptions = (signal: AbortSignal) => ({
  signal, timeout: 30_000, maxBuffer: 8 * 1024 * 1024,
});

async function audioPacketProof(path: string, signal: AbortSignal) {
  const { stdout } = await exec(ffprobeBin(), ['-v', 'error', '-select_streams', 'a:0',
    '-show_packets', '-show_streams', '-show_data_hash', 'sha256', '-show_entries',
    'stream=codec_name,time_base,start_pts,duration_ts,nb_frames,sample_rate,channels,channel_layout,extradata_hash'
      + ':packet=pts,dts,duration,flags,data_hash',
    '-of', 'json', path], packetProbeOptions(signal));
  const proof = JSON.parse(stdout) as {
    packets?: { pts?: number; dts?: number; duration?: number; data_hash?: string }[];
    streams?: unknown[];
  };
  if (proof.streams?.length !== 1 || !proof.packets?.length || proof.packets.some(packet =>
    !Number.isSafeInteger(packet.pts) || !Number.isSafeInteger(packet.dts)
    || !Number.isSafeInteger(packet.duration) || !packet.data_hash)) return;
  return proof;
}

async function hasContinuousVideoPackets(path: string, stream: VideoStream, totalFrames: number, signal: AbortSignal) {
  const ticks = stream.duration_ts / totalFrames;
  if (!Number.isSafeInteger(ticks) || ticks <= 0) return false;
  const { stdout } = await exec(ffprobeBin(), ['-v', 'error', '-select_streams', 'v:0',
    '-show_packets', '-show_entries', 'packet=pts,dts,duration', '-of', 'json', path], packetProbeOptions(signal));
  const { packets } = JSON.parse(stdout) as { packets?: { pts: number; dts: number; duration: number }[] };
  return packets?.length === totalFrames
    && packets.every(({ pts, dts, duration }, i) => pts === i * ticks && dts === pts && duration === ticks);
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
  if (baseStamp !== previous.stamp && await hashExport(previous.path, signal) !== previous.sha256) return;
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
    const [beforeAudio, afterAudio, continuousVideo] = await Promise.all([
      audioPacketProof(previous.path, signal),
      audioPacketProof(output, signal),
      hasContinuousVideoPackets(output, result.stream, next.plan.totalFrames, signal),
    ]);
    if (!beforeAudio || !isDeepStrictEqual(beforeAudio, afterAudio) || !continuousVideo
      || await fileStamp(previous.path) !== baseStamp
      || !await filesUnchanged(next)) return;
    return { encoding, cut };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
