import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {ffmpegBin} from '../media-binaries';
import {logViewing} from './v2-viewing-trace';
import {prepareVideoMedia, VideoMediaError} from './video-media';

export interface ViewingMedia {
  video?: Buffer;
  audio?: Buffer;
  videoUrl?: string;
}

type AudioEncoder = (path:string, start:number, end:number, output:string) => Promise<Uint8Array>;
const maxBytes = 4_000_000;
export const maxViewingSeconds = 180;

async function compactVideo(path:string, output:string, signal:AbortSignal) {
  await promisify(execFile)(ffmpegBin(), ['-nostdin','-loglevel','error','-i',path,'-map','0:v:0','-map','0:a:0',
    '-map_metadata','-1','-vf','fps=3,scale=360:360:force_original_aspect_ratio=decrease:force_divisible_by=2',
    '-c:v','libx264','-pix_fmt','yuv420p','-preset','veryfast','-crf','30','-maxrate','124k','-bufsize','248k',
    '-c:a','aac','-b:a','40k','-ar','16000','-ac','1','-movflags','+faststart',output], {signal,timeout:60_000});
  const {size} = await stat(output);
  if (!size || size > maxBytes) return;
  return readFile(output);
}

// Both encodings cover the complete source. A failed optional encoding cannot discard a usable one.
export async function prepareViewingMedia(path:string, duration:number, scratch:string, encode:AudioEncoder,
  signal:AbortSignal):Promise<ViewingMedia> {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now()-started);
  if (duration > maxViewingSeconds) {
    logViewing({stage:'prepare',route:'none',reason:'duration_limit',durationMs:elapsed()});
    throw Error('blueprint_viewing_duration_limit');
  }
  const output = join(scratch,'viewing.mp4');
  const [movie,sound] = await Promise.allSettled([
    compactVideo(path,output,signal),
    encode(path,0,duration,join(scratch,'viewing.mp3')),
  ]);
  signal.throwIfAborted();
  const video = movie.status === 'fulfilled' ? movie.value : undefined;
  const audio = sound.status === 'fulfilled' && sound.value.byteLength && sound.value.byteLength <= maxBytes
    ? Buffer.from(sound.value) : undefined;
  const sizes = {videoBytes:video?.length,audioBytes:audio?.length};
  if (!video) {
    logViewing({stage:'prepare',route:audio?'inline_audio':'none',reason:'video_unavailable',...sizes,durationMs:elapsed()});
    if (!audio) throw Error('blueprint_viewing_no_media');
    return {audio};
  }
  const r2Start = performance.now();
  const r2Ms = () => Math.round(performance.now()-r2Start);
  let deadline:AbortSignal | undefined;
  try {
    const hash = createHash('sha256').update(video).digest('hex');
    deadline = AbortSignal.timeout(30_000);
    const prepared = await prepareVideoMedia(output,hash,AbortSignal.any([signal,deadline]));
    if ('fileData' in prepared.part) {
      logViewing({stage:'prepare',route:'r2',...sizes,durationMs:elapsed(),r2Ms:r2Ms(),
        reused:prepared.receipt.reused,readbackBytes:prepared.receipt.downloaded_bytes});
      return {video,audio,videoUrl:prepared.part.fileData.fileUri};
    }
    logViewing({stage:'prepare',route:'inline_video',...sizes,durationMs:elapsed(),reason:'inline_selected'});
  } catch (error) {
    signal.throwIfAborted();
    logViewing({stage:'prepare',route:'inline_video',...sizes,durationMs:elapsed(),r2Ms:r2Ms(),
      reason:deadline?.aborted ? 'timeout' : error instanceof VideoMediaError ? error.stage+'/'+error.code : 'transfer_failed'});
  }
  return {video,audio};
}
