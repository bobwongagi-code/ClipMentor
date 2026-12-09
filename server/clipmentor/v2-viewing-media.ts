import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {ffmpegBin} from '../media-binaries';
import {prepareVideoMedia, VideoMediaError} from './video-media';

export interface ViewingMedia {
  video?: Buffer;
  audio?: Buffer;
  videoUrl?: string;
}

type AudioEncoder = (path:string, start:number, end:number, output:string) => Promise<Uint8Array>;
const maxBytes = 4_000_000;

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
  signal:AbortSignal):Promise<ViewingMedia | undefined> {
  if (duration > 180) return;
  const output = join(scratch,'viewing.mp4');
  const [movie,sound] = await Promise.allSettled([
    compactVideo(path,output,signal),
    encode(path,0,duration,join(scratch,'viewing.mp3')),
  ]);
  signal.throwIfAborted();
  const video = movie.status === 'fulfilled' ? movie.value : undefined;
  const audio = sound.status === 'fulfilled' && sound.value.byteLength && sound.value.byteLength <= maxBytes
    ? Buffer.from(sound.value) : undefined;
  if (!video && !audio) {
    console.warn('ClipMentor viewing media unavailable; using transcript and frames');
    return;
  }
  if (!video) return {audio};
  try {
    const hash = createHash('sha256').update(video).digest('hex');
    const prepared = await prepareVideoMedia(output,hash,AbortSignal.any([signal,AbortSignal.timeout(30_000)]));
    if ('fileData' in prepared.part) return {video,audio,videoUrl:prepared.part.fileData.fileUri};
  } catch (error) {
    signal.throwIfAborted();
    console.warn('ClipMentor viewing URL unavailable',error instanceof VideoMediaError ? error.code : 'transfer_failed');
  }
  return {video,audio};
}
