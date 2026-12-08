import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import sharp from 'sharp';
import type {SourceTranscription} from '../../shared/clipmentor-asr';
import type {MediaAsset} from '../../src/editor/types';
import {ffmpegBin} from '../media-binaries';
import {isSafeUploadName, resolveUploadFile} from '../media-dir';
import {clipMentorAsrDependencies, transcribeClipMentorSource} from '../plugins/clipmentor-funasr';
import {v2SourceSentences, type V2Sentence} from './v2-source-sentences';

const exec = promisify(execFile);
export type V2SourceFrame = {id: string; seconds: number; frame: number};
export type V2Metrics = {views: string; units: string; revenue: string};
export interface V2SourceDossier {
  transcription: SourceTranscription;
  sentences: V2Sentence[];
  frames: V2SourceFrame[];
  sheets: Buffer[];
  metrics: V2Metrics | null;
}

export function v2UploadPath(asset: MediaAsset): string {
  const prefix = '/media/uploads/';
  if (!asset.src.startsWith(prefix)) throw Error('blueprint_uploaded_master_required');
  const name = decodeURIComponent(asset.src.slice(prefix.length));
  const path = isSafeUploadName(name) && resolveUploadFile(name);
  if (!path) throw Error('blueprint_upload_missing:' + asset.id);
  return path;
}

async function frameSheets(path: string, scratch: string, fps: number, signal: AbortSignal) {
  const args = ['-hide_banner', '-nostdin', '-i', path, '-map', '0:v:0', '-an', '-sn',
    '-vf', "select='isnan(prev_selected_t)+gte(t-prev_selected_t,2)+gt(scene,0.35)',showinfo,scale=224:252:force_original_aspect_ratio=decrease",
    '-fps_mode', 'vfr', '-threads', '1', '-q:v', '4', join(scratch, 'frame-%05d.jpg')];
  const {stderr} = await exec(ffmpegBin(), args, {signal, timeout: 90000, maxBuffer: 8 * 1024 * 1024});
  const frames = [...stderr.matchAll(/\bn:\s*\d+\s+pts:\s*-?\d+\s+pts_time:([\d.eE+-]+)/gu)]
    .map((match, index) => {
      const seconds = Number(match[1]);
      return {id: 'F' + String(index + 1).padStart(3, '0'), seconds, frame: Math.round(seconds * fps)};
    });
  if (!frames.length || frames.some(frame => !Number.isFinite(frame.seconds) || frame.seconds < 0)) {
    throw Error('blueprint_source_frames_missing');
  }
  const sheets: Buffer[] = [];
  for (let start = 0; start < frames.length; start += 12) {
    const group = frames.slice(start, start + 12);
    const cells = await Promise.all(group.map(async (frame, index) => {
      const file = join(scratch, 'frame-' + String(start + index + 1).padStart(5, '0') + '.jpg');
      const image = await sharp(await readFile(file)).resize(224, 252, {fit: 'contain', background: '#141414'}).toBuffer();
      const label = Buffer.from(`<svg width="224" height="24"><text x="8" y="17" fill="white" font-size="15" font-family="sans-serif">${frame.id}  ${frame.seconds.toFixed(2)} s</text></svg>`);
      const left = (index % 4) * 224;
      const top = Math.floor(index / 4) * 276;
      return [{input: image, left, top}, {input: label, left, top: top + 252}];
    }));
    sheets.push(await sharp({create: {width: 896, height: Math.ceil(group.length / 4) * 276, channels: 3,
      background: '#141414'}}).composite(cells.flat()).jpeg({quality: 82}).toBuffer());
  }
  return {frames, sheets};
}

export async function prepareV2SourceDossier(input: {
  source: MediaAsset; metrics: V2Metrics | null; signal: AbortSignal; previous?: SourceTranscription;
  needsStoryboard?:boolean;
}): Promise<V2SourceDossier> {
  const {source, metrics, signal, previous} = input;
  const path = v2UploadPath(source);
  const deps = clipMentorAsrDependencies();
  const hash = await deps.hash(path);
  if (hash !== source.sourceContentHash) throw Error('blueprint_source_hash_changed');
  const scratch = await mkdtemp(join(tmpdir(), 'clipmentor-v2-'));
  try {
    const probe = await deps.probe(path);
    if (!(probe.duration > 0 && probe.fps > 0)) throw Error('blueprint_source_clock_invalid');
    const jobs = await Promise.allSettled([
      previous?.status === 'completed' && previous.source_hash === hash
        && (!input.needsStoryboard||previous.chunks.length>0&&previous.chunks.every(chunk=>chunk.display_sentences?.length)) ? previous :
        transcribeClipMentorSource({src: source.src, expectedSourceHash: hash, sourceSize: probe.bytes,
          language: 'auto', operationId: randomUUID(), maxRequests: 12},
        {...deps, directory: join(scratch, 'asr')}, signal),
      frameSheets(path, scratch, probe.fps, signal),
    ]);
    const [audio, picture] = jobs;
    if (audio.status === 'rejected') throw audio.reason;
    if (picture.status === 'rejected') throw picture.reason;
    const transcription = audio.value;
    if (transcription.status !== 'completed') throw Error('blueprint_source_asr_incomplete:' + transcription.issues.join(','));
    if (await deps.hash(path) !== hash) throw Error('blueprint_source_hash_changed');
    return {transcription, sentences: v2SourceSentences(transcription.words, transcription.duration_seconds),
      ...picture.value, metrics};
  } finally {
    await rm(scratch, {recursive: true, force: true});
  }
}
