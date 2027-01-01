import {createHash} from 'node:crypto';
import {funAsrConfigurationError} from './funasr-config';
import type { OpeningPerformanceResults as V2Metrics } from '../../shared/clipmentor-opening-metrics';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {setImmediate as yieldTurn} from 'node:timers/promises';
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
  background?: {start():void; join():Promise<void>; close():Promise<void>};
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

async function captureFrames(path: string, scratch: string, fps: number, signal: AbortSignal, interval=2) {
  const metadata = await extractStoryboardSamples(path, scratch,
    `isnan(prev_selected_t)+gte(t-prev_selected_t,${interval})+gt(scene,0.35)`, signal);
  if (!metadata.length || metadata.some(({seconds}) => !Number.isFinite(seconds) || seconds < 0)) {
    throw Error('blueprint_source_frames_missing');
  }
  return drain(metadata.map((sample,index) =>
    readCapture(storyboardSampleFile(scratch,index),sample,fps,index)));
}

type Capture = {frame:V2SourceFrame; bytes:Buffer};
async function readCapture(file:string, {pts,seconds}:Pick<StoryboardFrameSample,'pts'|'seconds'>,
  fps:number, index:number):Promise<Capture> {
  const bytes = await readFile(file);
  const id = 'F' + String(index + 1).padStart(3, '0');
  const sample = {pts,seconds,sha256:storyboardSampleHash(bytes)};
  return {bytes,frame:{id,seconds,frame:Math.round(seconds*fps),sample}};
}

type Thumbnail = {seconds:number; grey:Buffer};

// A transient state must differ from both neighbours. Keep one peak per gap and at most two extra sheets.
export function motionPeaks<T extends Thumbnail>(base:Thumbnail[], candidates:T[]) {
  function distance(a:Thumbnail,b:Thumbnail) {
    let sum = 0;
    for (let i=0; i<a.grey.length; i++) sum += Math.abs(a.grey[i]-b.grey[i]);
    return sum/a.grey.length;
  }
  const peaks = base.slice(1).flatMap((right,i) => {
    const left = base[i];
    let peak: T | undefined;
    let score = 6; // Ignore small luminance changes from compression.
    for (const sample of candidates) {
      if (sample.seconds-left.seconds < 0.25 || right.seconds-sample.seconds < 0.25) continue;
      const change = Math.min(distance(sample,left),distance(sample,right));
      if (change > score) {
        peak = sample;
        score = change;
      }
    }
    return peak ? [{peak,score}] : [];
  });
  return peaks.sort((a,b)=>b.score-a.score).slice(0,24).map(p=>p.peak).sort((a,b)=>a.seconds-b.seconds);
}

async function actionFrames(path:string, scratch:string, fps:number, signal:AbortSignal, base:Capture[]) {
  const dir = await mkdtemp(join(scratch,'motion-'));
  const samples = await extractStoryboardSamples(path,dir,'isnan(prev_selected_t)+gte(t-prev_selected_t,0.199)',signal);
  const grey = (image:Buffer|string) => sharp(image).resize(32,32,{fit:'fill'}).greyscale().raw().toBuffer();
  const reference = await drain(base.map(async c=>({seconds:c.frame.seconds,grey:await grey(c.bytes)})));
  const candidates = await drain(samples.map(async (sample,i)=>{
    const file = storyboardSampleFile(dir,i);
    return {...sample,file,grey:await grey(file)};
  }));
  return drain(motionPeaks(reference,candidates).map((sample,i) =>
    readCapture(sample.file,sample,fps,base.length+i)));
}

// Wait for every native image job, including siblings of a failed operation, before cleanup.
async function drain<T>(jobs:Promise<T>[]) {
  const results=await Promise.allSettled(jobs);
  return results.map(result=>{
    if (result.status==='rejected') throw result.reason;
    return result.value;
  });
}

async function frameSheets(captures: Capture[], signal:AbortSignal, plan?: V2StoryboardPlan) {
  const columns = 4;
  const cellWidth = 168, imageHeight = 189, labelHeight = 18;
  const cellHeight = imageHeight + labelHeight;
  const perSheet = columns * 3;
  const rowLabels = new Map(plan?.flatMap(row => row.frames.map(frame => [frame.id, row.id] as const)));
  const sheets: Buffer[] = [];
  for (let start = 0; start < captures.length; start += perSheet) {
    signal.throwIfAborted();
    const group = captures.slice(start, start + perSheet);
    const cells = await drain(group.map(async ({frame, bytes}, index) => {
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
    signal.throwIfAborted();
    sheets.push(await sharp({create: {
      width: columns * cellWidth, height: Math.ceil(group.length / columns) * cellHeight,
      channels: 3, background: '#141414',
    }}).composite(cells.flat()).jpeg({quality: 70, mozjpeg: true}).toBuffer());
  }
  return sheets;
}

async function storyboardPlan(transcription:SourceTranscription,base:Capture[],singleTrack?:boolean) {
  const facts={transcription,frames:base.map(c=>c.frame)};
  if(!singleTrack)return planV2Storyboard(facts);
  const {unsuitableForDirector}=await import('./v3-media');
  const excluded=await drain(base.map(c=>unsuitableForDirector(c.bytes)));
  const unusableIds=new Set(facts.frames.filter((_,i)=>excluded[i]).map(f=>f.id));
  return planV2Storyboard(facts,5,unusableIds);
}

// The stage owns close() even if reservation fails before the generator can start.
function dossierBackground(scratch:string, external:AbortSignal, work:(signal:AbortSignal)=>Promise<void>) {
  const controller=new AbortController();
  const signal=AbortSignal.any([external,controller.signal]);
  let running:Promise<void>|undefined;
  let cleanup:Promise<void>|undefined;
  const remove=()=>cleanup??=rm(scratch,{recursive:true,force:true});
  const run=async()=>{
    try {
      // Allow the video request to enter its journal before synchronous storyboard planning.
      await yieldTurn();
      signal.throwIfAborted();
      await work(signal);
      signal.throwIfAborted();
    } finally {await remove();}
  };
  const join=()=>running??=run();
  return {
    // Observe rejection immediately. join() still propagates the original failure to either consumer.
    start(){void join().catch(()=>{});},
    join,
    async close(){
      controller.abort();
      if (running) await Promise.allSettled([running]);
      await remove();
    },
  };
}

export async function prepareV2SourceDossier(input: {
  source: MediaAsset; metrics: V2Metrics | null; signal: AbortSignal; previous?: SourceTranscription;
  taskId:string; projectId:string; needsStoryboard?:boolean;
  singleTrack?:boolean; deferBackground?:boolean; verifyAssets?:(signal:AbortSignal)=>Promise<void>;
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
  let handedOff=false;
  const scratch = await mkdtemp(join(tmpdir(), 'clipmentor-v2-'));
  try {
    const probe = await deps.probe(path);
    if (!(probe.duration > 0 && probe.fps > 0)) throw Error('blueprint_source_clock_invalid');
    const jobs = await Promise.allSettled([
      availableTranscript ??
        transcribeClipMentorSource({src: source.src, expectedSourceHash: hash, sourceSize: probe.bytes,
          language: 'auto', operationId: input.taskId, projectId: input.projectId, maxRequests: 12},
        deps, signal),
      // Short V3 sources also need distinct representatives on both sides of long ASR sentences.
      captureFrames(path, scratch, probe.fps, signal, input.singleTrack?Math.min(2,probe.duration/25):2),
      input.singleTrack?undefined:prepareViewingMedia(path, probe.duration, scratch, deps.encode, signal),
    ]);
    const [audio, picture, media] = jobs;
    if (audio.status === 'rejected') throw audio.reason;
    if (picture.status === 'rejected') throw picture.reason;
    if (media.status === 'rejected') throw media.reason;
    const transcription = audio.value;
    if (transcription.status !== 'completed') throw Error('blueprint_source_asr_incomplete:' + transcription.issues.join(','));
    const base = picture.value;
    const extra = input.singleTrack?[]:await actionFrames(path,scratch,probe.fps,signal,base);
    if (await deps.hash(path) !== hash) throw Error('blueprint_source_hash_changed');
    const captures = [...base,...extra].sort((a,b)=>a.frame.seconds-b.frame.seconds);
    const frames = captures.map(c=>c.frame);
    signal.throwIfAborted();
    const dossier:V2SourceDossier={transcription,sentences:v2SourceSentences(transcription.words,transcription.duration_seconds),
      frames,sheets:[],viewingMedia:media.value,metrics};
    const background=dossierBackground(scratch,signal,async active=>{
      const assemble=async()=>{
        const plan=input.needsStoryboard?await storyboardPlan(transcription,base,input.singleTrack):undefined;
        const sheets=input.singleTrack?[]:await frameSheets(captures,active,plan);
        active.throwIfAborted();
        dossier.storyboardPlan=plan;
        dossier.sheets=sheets;
      };
      await drain([assemble(),Promise.resolve().then(()=>input.verifyAssets?.(active))]);
    });
    handedOff=true;
    if (input.deferBackground) dossier.background=background;
    else await background.join();
    return dossier;
  } finally {
    if (!handedOff) await rm(scratch, {recursive: true, force: true});
  }
}
