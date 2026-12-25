import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {ffmpegBin} from '../media-binaries';
import {resolveUploadFile} from '../media-dir';

const execute=promisify(execFile);
const TARGET_MEAN_DB=-20;
const MAX_PEAK_DB=-1.5;
type Levels={meanDb:number; maxDb:number};
type Slice={start:number; duration:number};
export type MeasureLevels=(src:string,slice?:Slice)=>Promise<Levels|undefined>;

export function playbackGain({meanDb,maxDb}:Levels) {
  if(!Number.isFinite(meanDb) || !Number.isFinite(maxDb))return 1;
  const desired=10**((TARGET_MEAN_DB-meanDb)/20);
  const headroom=10**((MAX_PEAK_DB-maxDb)/20);
  return Math.round(1000*Math.max(0.15,Math.min(2,desired,headroom)))/1000;
}

const localLevels:MeasureLevels=async(src,slice)=>{
  const prefix='/media/uploads/';
  if(!src.startsWith(prefix))return;
  const file=resolveUploadFile(src.slice(prefix.length));
  if(!file)return;
  const {stderr}=await execute(ffmpegBin(),[
    '-nostdin','-hide_banner','-nostats','-protocol_whitelist','file',
    ...(slice?['-ss',String(slice.start)]:[]),'-i',file,
    ...(slice?['-t',String(slice.duration)]:[]),
    // Match the stereo PCM export, including its mono-to-stereo attenuation.
    '-map','0:a:0','-vn','-af','aformat=channel_layouts=stereo,volumedetect','-f','null','-',
  ],{timeout:30_000});
  const meanDb=Number(/mean_volume: (-?[\d.]+) dB/.exec(stderr)?.[1]);
  const maxDb=Number(/max_volume: (-?[\d.]+) dB/.exec(stderr)?.[1]);
  return {meanDb,maxDb};
};

/** Level matching is optional. Missing local audio must not change the original gain. */
export async function measuredGain(src:string|undefined,slice?:Slice,measure=localLevels) {
  if(!src)return 1;
  try {
    const levels=await measure(src,slice);
    return levels?playbackGain(levels):1;
  } catch {
    return 1;
  }
}
