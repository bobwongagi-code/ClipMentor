import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';

export type StoryboardFrameSample = {pts:number; seconds:number; sha256:string};
const exec=promisify(execFile);
export const storyboardSampleHash=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
export const storyboardSampleFile=(scratch:string,index:number)=>join(scratch,'frame-'+String(index+1).padStart(5,'0')+'.jpg');

export async function extractStoryboardSamples(file:string,scratch:string,selection:string,signal:AbortSignal){
  const {ffmpegBin}=await import('../media-binaries');
  const {stderr}=await exec(ffmpegBin(),['-hide_banner','-nostdin','-i',file,'-map','0:v:0','-an','-sn',
    '-vf',"select='"+selection+"',showinfo,scale=224:252:force_original_aspect_ratio=decrease",
    '-fps_mode','vfr','-threads','1','-q:v','4',join(scratch,'frame-%05d.jpg')],
  {signal,timeout:90000,maxBuffer:8*1024*1024});
  const timeBase=/config in time_base:\s*(\d+)\/(\d+)/u.exec(stderr);
  if(!timeBase)throw Error('storyboard_document_frame_clock_missing');
  return [...stderr.matchAll(/\bn:\s*\d+\s+pts:\s*(-?\d+)\s+pts_time:([\d.eE+-]+)/gu)].map(([,timestamp,displayTime])=>{
    const pts=Number(timestamp);
    return {pts,seconds:pts*Number(timeBase[1])/Number(timeBase[2]),displayTime:Number(displayTime)};
  });
}

export async function readBoundStoryboardSamples(
  file:string,scratch:string,samples:readonly StoryboardFrameSample[],signal:AbortSignal,
){
  const expected=[...new Map(samples.map(sample=>[sample.pts,sample])).values()].sort((a,b)=>a.pts-b.pts);
  const actual=await extractStoryboardSamples(file,scratch,expected.map(({pts})=>'eq(pts,'+pts+')').join('+'),signal);
  if(actual.length!==expected.length)throw Error('storyboard_document_frame_samples_missing');
  const images=await Promise.all(expected.map(async(sample,index)=>{
    const bytes=await readFile(storyboardSampleFile(scratch,index));
    if(sample.pts!==actual[index].pts||sample.seconds!==actual[index].seconds||sample.sha256!==storyboardSampleHash(bytes))
      throw Error('storyboard_document_frame_sample_changed');
    return [sample.pts,bytes] as const;
  }));
  return new Map(images);
}
