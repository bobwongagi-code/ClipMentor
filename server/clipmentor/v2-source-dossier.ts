import {createHash} from 'node:crypto';
import {funAsrConfigurationError} from './funasr-config';
import type { OpeningPerformanceResults as V2Metrics } from '../../shared/clipmentor-opening-metrics';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import type {SourceTranscription} from '../../shared/clipmentor-asr';
import type {MediaAsset} from '../../src/editor/types';
import {isSafeUploadName, resolveUploadFile} from '../media-dir';
import {clipMentorAsrDependencies, readClipMentorSourceAsr, transcribeClipMentorSource} from '../plugins/clipmentor-funasr';
import {v2SourceSentences, type V2Sentence} from './v2-source-sentences';
import {extractStoryboardSamples,storyboardSampleFile,storyboardSampleHash,type StoryboardFrameSample} from './storyboard-frame-samples';

import {prepareViewingMedia, type ViewingMedia} from './v2-viewing-media';
import {planV2Storyboard, type V2StoryboardPlan} from './v2-storyboard-plan';

export type V2SourceFrame = {id: string; seconds: number; frame: number; sample?:StoryboardFrameSample};
export type { OpeningPerformanceResults as V2Metrics } from '../../shared/clipmentor-opening-metrics';
export interface V2DossierFacts {
  transcription: SourceTranscription;
  sentences: V2Sentence[];
  frames: V2SourceFrame[];
  metrics: V2Metrics | null;
}
export interface V2SourceDossier extends V2DossierFacts {
  sheets: Buffer[];
  viewingMedia?: ViewingMedia;
  productReference?: Buffer;
  storyboardPlan?: V2StoryboardPlan;
}

export function v2UploadPath(asset: MediaAsset): string {
  const prefix = '/media/uploads/';
  if (!asset.src.startsWith(prefix)) throw Error('blueprint_uploaded_master_required');
  const name = decodeURIComponent(asset.src.slice(prefix.length));
  const path = isSafeUploadName(name) && resolveUploadFile(name);
  if (!path) throw Error('blueprint_upload_missing:' + asset.id);
  return path;
}

export async function readV2ProductReference(assets: MediaAsset[], binding: {productAssetId:string;productAssetHash:string}) {
  const {productAssetId:id, productAssetHash:expected} = binding;
  const asset = assets.find(item => item.id === id && item.kind === 'image');
  if (!asset || asset.sourceContentHash !== expected) throw Error('blueprint_image_binding:' + id);
  const bytes = await readFile(v2UploadPath(asset));
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw Error('blueprint_image_hash_changed:' + id);
  return sharp(bytes).rotate().resize({width:768,height:768,fit:'inside',withoutEnlargement:true})
    .flatten({background:'white'}).jpeg({quality:78}).toBuffer();
}

async function captureFrames(path: string, scratch: string, fps: number, signal: AbortSignal) {
  const metadata = await extractStoryboardSamples(path, scratch,
    'isnan(prev_selected_t)+gte(t-prev_selected_t,2)+gt(scene,0.35)', signal);
  if (!metadata.length || metadata.some(({seconds}) => !Number.isFinite(seconds) || seconds < 0)) {
    throw Error('blueprint_source_frames_missing');
  }
  return Promise.all(metadata.map(async ({pts, seconds}, index) => {
    const bytes = await readFile(storyboardSampleFile(scratch, index));
    const frame: V2SourceFrame = {
      id: 'F' + String(index + 1).padStart(3, '0'), seconds, frame: Math.round(seconds * fps),
      sample: {pts, seconds, sha256: storyboardSampleHash(bytes)},
    };
    return {frame, bytes};
  }));
}

async function frameSheets(captures: Awaited<ReturnType<typeof captureFrames>>, plan?: V2StoryboardPlan) {
  const columns = 4;
  const cellWidth = 168, imageHeight = 189, labelHeight = 18;
  const cellHeight = imageHeight + labelHeight;
  const perSheet = columns * 3;
  const rowLabels = new Map(plan?.flatMap(row => row.frames.map(frame => [frame.id, row.id] as const)));
  const sheets: Buffer[] = [];
  for (let start = 0; start < captures.length; start += perSheet) {
    const group = captures.slice(start, start + perSheet);
    const cells = await Promise.all(group.map(async ({frame, bytes}, index) => {
      const rowId = rowLabels.get(frame.id);
      const caption = [frame.id, rowId, frame.seconds.toFixed(2) + ' s'].filter(Boolean).join(' · ');
      const label = Buffer.from(
        `<svg width="${cellWidth}" height="${labelHeight}"><text x="6" y="13" fill="white" font-size="13"`
          + ` font-family="sans-serif">${caption}</text></svg>`,
      );
      const left = (index % columns) * cellWidth;
      const top = Math.floor(index / columns) * cellHeight;
      const image = await sharp(bytes).resize(cellWidth, imageHeight, {fit: 'contain', background: '#141414'}).toBuffer();
      return [{input: label, left, top}, {input: image, left, top: top + labelHeight}];
    }));
    sheets.push(await sharp({create: {
      width: columns * cellWidth, height: Math.ceil(group.length / columns) * cellHeight,
      channels: 3, background: '#141414',
    }}).composite(cells.flat()).jpeg({quality: 70, mozjpeg: true}).toBuffer());
  }
  return sheets;
}

export async function prepareV2SourceDossier(input: {
  source: MediaAsset; metrics: V2Metrics | null; signal: AbortSignal; previous?: SourceTranscription;
  taskId:string; projectId:string; needsStoryboard?:boolean;
}): Promise<V2SourceDossier> {
  const {source, metrics, signal, previous} = input;
  const path = v2UploadPath(source);
  const deps = clipMentorAsrDependencies();
  const hash = await deps.hash(path);
  if (hash !== source.sourceContentHash) throw Error('blueprint_source_hash_changed');
  const projectTranscriptValid = previous?.status === 'completed' && previous.source_hash === hash
    && (!input.needsStoryboard || previous.chunks.length > 0 && previous.chunks.every(chunk => chunk.display_sentences?.length));
  let availableTranscript = projectTranscriptValid ? previous : undefined;
  if (!availableTranscript) {
    const saved = await readClipMentorSourceAsr({action:'read', operationId:input.taskId,
      projectId:input.projectId, src:source.src, expectedSourceHash:hash}, deps, signal);
    if (saved.state === 'completed') availableTranscript = saved.result;
    else if (saved.state !== 'missing' && saved.state !== 'pending_or_unknown') {
      throw Error('blueprint_source_asr_receipt_' + saved.state);
    }
  }
  if (!availableTranscript) {
    const reason = funAsrConfigurationError(deps.key(),deps.endpoint());
    if (reason) throw Error(reason);
  }
  const scratch = await mkdtemp(join(tmpdir(), 'clipmentor-v2-'));
  try {
    const probe = await deps.probe(path);
    if (!(probe.duration > 0 && probe.fps > 0)) throw Error('blueprint_source_clock_invalid');
    const jobs = await Promise.allSettled([
      availableTranscript ??
        transcribeClipMentorSource({src: source.src, expectedSourceHash: hash, sourceSize: probe.bytes,
          language: 'auto', operationId: input.taskId, projectId: input.projectId, maxRequests: 12},
        deps, signal),
      captureFrames(path, scratch, probe.fps, signal),
      prepareViewingMedia(path, probe.duration, scratch, deps.encode, signal),
    ]);
    const [audio, picture, media] = jobs;
    if (audio.status === 'rejected') throw audio.reason;
    if (picture.status === 'rejected') throw picture.reason;
    if (media.status === 'rejected') throw media.reason;
    const transcription = audio.value;
    if (transcription.status !== 'completed') throw Error('blueprint_source_asr_incomplete:' + transcription.issues.join(','));
    if (await deps.hash(path) !== hash) throw Error('blueprint_source_hash_changed');
    const frames = picture.value.map(({frame}) => frame);
    const storyboardPlan = input.needsStoryboard ? planV2Storyboard({transcription, frames}) : undefined;
    const sheets = await frameSheets(picture.value, storyboardPlan);
    return {transcription, sentences: v2SourceSentences(transcription.words, transcription.duration_seconds),
      frames, sheets, viewingMedia:media.value, metrics, storyboardPlan};
  } finally {
    await rm(scratch, {recursive: true, force: true});
  }
}
