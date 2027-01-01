import {execFile} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import sharp from 'sharp';
import {ffmpegBin} from '../media-binaries';
import {detectCuts,type Detection} from './v3-cut-sensor';
import {encodeRequest,type CutPlan,type Mentor,type Part} from './v3-protocol';
import type {V2DossierFacts} from './v2-source-dossier';
import type {V2Window,V2Sentence} from './v2-source-sentences';

const inline=(data:Buffer,mimeType='image/jpeg')=>({inlineData:{mimeType,data:data.toString('base64')}});
const video=(data:Buffer)=>inline(data,'video/mp4');
async function scratch<T>(work:(dir:string)=>Promise<T>) {
  const dir=await mkdtemp(join(tmpdir(),'clipmentor-v3-'));
  try {return await work(dir);} finally {await rm(dir,{recursive:true,force:true});}
}
async function ffmpeg(path:string,args:string[],signal:AbortSignal) {
  const result=await promisify(execFile)(ffmpegBin(),['-nostdin','-nostats','-i',path,...args],
    {signal,timeout:120000,killSignal:'SIGKILL',maxBuffer:16*1024*1024});
  const base=result.stderr.match(/config in time_base: (\d+)\/(\d+)/u);
  if(!base)throw Error('v3_timebase_missing');
  return Array.from(result.stderr.matchAll(/\bn:\s*\d+\s+pts:\s*(-?\d+)\s+pts_time:/gu),
    m=>Number(m[1])*Number(base[1])/Number(base[2]));
}
const scale=(w:number,h:number)=>`scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
export function encodeMovie(path:string,[a,b]:V2Window,fps:3|5,signal:AbortSignal) {
  return scratch(async dir=>{
    const output=join(dir,'clip.mp4');
    // Preserve the selected source PTS and shorten only the final packet to the cut boundary.
    const ticks=Math.round((b-a)*60000);
    const n=`selected_n/${fps}`;
    const cutoff=`if(gt(selected_n,0),min(${a}+${n},${b}-.045),${a})`;
    const filter=`select='gte(t,${a})*lt(t,${b})*lt(${n},${b-a}-.0000001)*gte(t,${cutoff}-.0000001)',showinfo`;
    const pts=await ffmpeg(path,['-map','0:v:0','-map','0:a:0','-vf',
      `${filter},settb=1/60000,setpts=N*60000/${fps},${fps===3?scale(202,360):scale(270,480)}`,
      '-af',`atrim=start=${a}:end=${b},asetpts=PTS-STARTPTS`,'-c:a','aac','-ar','24000','-ac','1','-b:a','48k',
      // Wait for both streams. Flushing queued audio during x264 lookahead changes MP4 chunk tables.
      '-max_interleave_delta','0','-map_metadata','-1','-threads','1','-flags','+bitexact','-fflags','+bitexact',
      '-c:v','libx264','-pix_fmt','yuv420p','-b:v',fps===3?'124k':'240k','-bf','0','-enc_time_base:v','1:60000',
      '-fps_mode','passthrough','-bsf:v',`setts=duration='min(${60000/fps},${ticks}-PTS)'`,'-movflags','+faststart','-t',String(b-a),output],signal);
    if(!pts.length||pts.some((t,i)=>t<a||t>=b||i>0&&t<=pts[i-1]))throw Error('v3_media_pts_invalid');
    return {pts,bytes:await readFile(output)};
  });
}
export function cutplanBody(bytes:Buffer,duration_seconds:number,transcript?:V2Sentence[]) {
  return encodeRequest(1,{transcript_mode:transcript?'sha256_matched':'audio_visual_only',duration_seconds,fps:3,transcript},[video(bytes)]);
}
// Decode all requested frames in one pass. PTS, not a similarly named dossier frame, owns the lookup.
async function extract(path:string,times:number[],signal:AbortSignal,exact=true) {
  return scratch(async dir=>{
    const condition=times.map((t,i)=>`eq(selected_n,${i})*gte(t,${t}-.0000001)`).join('+');
    const pts=await ffmpeg(path,['-an','-vf',`select='${condition}',showinfo,${scale(576,1024)}`,
      '-fps_mode','passthrough','-frames:v',String(times.length),join(dir,'%d.png')],signal);
    if(pts.length!==times.length||exact&&pts.some((t,i)=>Math.abs(t-times[i])>.000001))throw Error('v3_frame_pts_mismatch');
    return Promise.all(pts.map(async(t,i)=>({t,bytes:await readFile(join(dir,`${i+1}.png`))})));
  });
}
function canvas(width:number,height:number) {
  return sharp({create:{width,height,channels:3,background:'#151920'}});
}
function label(text:string,width:number) {
  return Buffer.from(`<svg width="${width}" height="22"><rect width="100%" height="100%"/><text x="4" y="16" font-size="14" fill="white">${text}</text></svg>`);
}
// Inspect the unlabelled thumbnails only. These flags never enter model evidence.
export async function unsuitableForDirector(input:string|Buffer) {
  const {data,info:{width,height}}=await sharp(input).resize(171,304,{fit:'fill'})
    .removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true});
  const size=width*height;
  let sum=0,squares=0,dark=0;
  for(let i=0;i<data.length;i+=3){
    const y=.299*data[i]+.587*data[i+1]+.114*data[i+2];
    sum+=y;
    squares+=y*y;
    if(y<16)dark++;
  }
  const mean=sum/size;
  if(mean<14||dark>.9*size||squares/size-mean*mean<64)return true;
  // Compare both neighbouring rows and the top of each column. Gradual shading on
  // packaging and curtains can look flat locally but varies over the full band.
  const top=Math.floor(height*.15),bottom=Math.floor(height*.5);
  let vertical=0,drift=0,columns=0,edges=0,strongest=0,lastEdge=-10;
  for(let x=Math.floor(width*.15);x<width*.85;x++){
    let across=0;
    for(let y=top;y<bottom;y++){
      const i=3*(y*width+x);
      for(let k=i;k<i+3;k++){
        vertical+=Math.abs(data[k]-data[k-3*width]);
        drift+=Math.abs(data[k]-data[k-3*width*(y-top)]);
        across+=Math.abs(data[k]-data[k-9]);
      }
    }
    columns++;
    across/=3*(bottom-top);
    strongest=Math.max(strongest,across);
    if(across>8&&x-lastEdge>=10){
      lastEdge=x;
      edges++;
    }
  }
  const channels=3*columns*(bottom-top);
  // A wide test card may expose just one strong RGB boundary in the central band.
  if(edges>=1&&strongest>30&&vertical<.5*channels&&drift<3*channels)return true;
  return edges>=4&&vertical<2*channels&&drift<8*channels;
}
export function sheet(bytes:Buffer,indices:number[],ids:string[],signal:AbortSignal) {
  return scratch(async dir=>{
    const file=join(dir,'slice.mp4');
    await writeFile(file,bytes);
    const filter=indices.map(i=>`eq(n,${i})`).join('+');
    const pts=await ffmpeg(file,['-an','-vf',`select='${filter}',showinfo,scale=171:304`,'-fps_mode','passthrough',join(dir,'%d.png')],signal);
    if(pts.length!==indices.length||pts.some((t,i)=>Math.abs(t-indices[i]/5)>.0001))throw Error('v3_sheet_pts_mismatch');
    const cols=Math.min(4,indices.length);
    const files=ids.map((_,i)=>join(dir,`${i+1}.png`));
    const excluded=await Promise.all(files.map(unsuitableForDirector));
    const cells=ids.flatMap((id,i)=>{
      const left=i%cols*171,top=Math.floor(i/cols)*326;
      return [{input:label(id,171),left,top},{input:files[i],left,top:top+22}];
    });
    const picture=await canvas(cols*171,326*Math.ceil(ids.length/cols)).composite(cells).jpeg({quality:88}).toBuffer();
    return {picture,directorExclude:ids.filter((_,i)=>excluded[i])};
  });
}
export async function strips(path:string,id:string,[a,b]:V2Window,signal:AbortSignal,detection:Detection) {
  const empty={detection,cuts:[],grids:[]};
  if(!detection.kept.length)return empty;
  const unavailable={...empty,detection:{...detection,kept:[],degraded:'cut_grid'}};
  const targets=detection.kept.filter(c=>c.original_s>a+.001&&c.original_s<b)
    .sort((x,y)=>x.original_s-y.original_s).map(c=>({cut:c,before:Math.max(a,c.original_s-.05),
      after:c.original_s+.05<=b-.05?c.original_s+.05:c.original_s}));
  if(!targets.length)return unavailable;
  const times=[...new Set(targets.flatMap(c=>[c.before,c.after]))].sort((x,y)=>x-y);
  let images;
  try {
    images=await extract(path,times,signal,false);
  } catch {
    signal.throwIfAborted();
    return unavailable;
  }
  const byTime=new Map(times.map((t,i)=>[t,images[i]]));
  const valid=targets.flatMap(({cut,before,after})=>{
    const left=byTime.get(before)!,right=byTime.get(after)!;
    return left.t>=a&&left.t<cut.original_s&&right.t>=cut.original_s&&right.t<b?[{cut,left,right}]:[];
  });
  if(!valid.length)return unavailable;
  const kept=valid.map(v=>v.cut);
  const cuts=kept.map(({original_s},i)=>({segment_id:id,cut_id:`${id}_C${i+1}`,original_s,clip_s:Number((original_s-a).toFixed(6))}));
  const tiles=await Promise.all(valid.flatMap(v=>[v.left,v.right]).map(async({bytes},i)=>({
    left:i%2*288,top:Math.floor(i/2)*512,input:await sharp(bytes).resize(288,512).png().toBuffer(),
  })));
  const grids=await Promise.all([2,3].map(step=>{
    const captions=cuts.map((c,i)=>{
      const times=step===3?` · 原片 ${c.original_s.toFixed(3)}s / 切片 ${c.clip_s.toFixed(3)}s`:'';
      return {left:0,top:i*512,input:label(`${c.cut_id}${times} · 前 | 后`,576)};
    });
    return canvas(576,512*cuts.length).composite([...tiles,...captions]).jpeg({quality:80}).toBuffer();
  }));
  return {detection:{...detection,kept},cuts,grids};
}
export function localSpeech(d:V2DossierFacts,[a,b]:V2Window) {
  const words=d.transcription.words.filter(w=>w.start_seconds>=a&&w.end_seconds<=b&&w.end_seconds>w.start_seconds);
  return d.sentences.flatMap(({id,window:[u,v]})=>{
    const text=words.filter(w=>w.start_seconds>=u&&w.end_seconds<=v).map(w=>w.text).join(' ').trim();
    return text?[{id,text}]:[];
  });
}
// Reserve the middle source frame of every nonempty shot before filling the grid.
export function sheetIndices(pts:number[],[a,b]:V2Window,cuts:readonly {original_s:number}[]) {
  const n=Math.min(pts.length,Math.max(4,Math.min(16,Math.ceil(b-a)+1)));
  const edges=[...new Set(cuts.map(c=>c.original_s).filter(t=>t>a&&t<b))].sort((x,y)=>x-y);
  const selected=new Set<number>();
  if(edges.length){
    let first=0;
    for(const edge of [...edges,b]){
      let next=first;
      while(next<pts.length&&pts[next]<edge)next++;
      if(next>first)selected.add(Math.floor((first+next)/2));
      first=next;
    }
  }
  // With dense cuts, coverage wins over the nominal count (sensor cap: eight cuts).
  const remaining=pts.map((_,i)=>i).filter(i=>!selected.has(i));
  const slots=n-selected.size;
  for(let i=0;i<slots;i++){
    const index=slots===1?Math.floor(remaining.length/2):Math.round(i*(remaining.length-1)/(slots-1));
    selected.add(remaining[index]);
  }
  return [...selected].sort((x,y)=>x-y);
}
export async function prepareClips(path:string,plan:CutPlan,d:V2DossierFacts,signal:AbortSignal) {
  const clips=[];
  let count=0;
  for(const {id,window} of plan.selected_clips) {
    const {pts,bytes}=await encodeMovie(path,window,5,signal);
    const hints=await strips(path,id,window,signal,await detectCuts(path,window,signal));
    const indices=sheetIndices(pts,window,hints.cuts);
    const coordinates=indices.map(k=>({id:`F${String(++count).padStart(3,'0')}`,seconds:pts[k],clip_s:k/5}));
    const {picture,directorExclude}=await sheet(bytes,indices,coordinates.map(f=>f.id),signal);
    clips.push({id,window,coordinates,sourcePTS:pts,bytes,picture,directorExclude,local_transcript:localSpeech(d,window).map(s=>s.text),
      ...hints});
  }
  return clips;
}
export type Prepared=Awaited<ReturnType<typeof prepareClips>>;
function localParts(clips:Prepared,step:2|3) {
  const media:Part[]=[];
  for(const c of clips) {
    media.push({text:c.id},video(c.bytes));
    if(step===2)media.push(inline(c.picture));
  }
  for(const c of clips)if(c.grids.length)media.push({text:c.id},inline(c.grids[step-2]));
  return media;
}
export function mentorBody(plan:CutPlan,clips:Prepared) {
  const {conventional_trap,core_move}=plan;
  const selected_clips=plan.selected_clips.map(({id,stage,cut_intent})=>({id,stage,cut_intent}));
  const evidence=clips.map(c=>({id:c.id,coordinates:c.coordinates.map(f=>f.id),local_transcript:c.local_transcript,
    detected_cut_hints:c.cuts.map(({segment_id,cut_id})=>({segment_id,cut_id}))}));
  return encodeRequest(2,{transcript_mode:'sha256_matched',conventional_trap,core_move,selected_clips,evidence},localParts(clips,2));
}
export async function finalBody(path:string,clips:Prepared,mentor:Mentor,signal:AbortSignal) {
  const media=localParts(clips,3);
  const refs=clips.flatMap((clip,i)=>{
    const s=mentor.segments[i];
    return [s.frame_id,s.secondary_frame_id].map((id,j)=>({segment:clip.id,role:j?'备帧':'主帧',
      frame:clip.coordinates.find(f=>f.id===id)!}));
  });
  const times=[...new Set(refs.map(r=>r.frame.seconds))].sort((x,y)=>x-y);
  const images=await extract(path,times,signal);
  const byTime=new Map(times.map((t,i)=>[t,images[i].bytes]));
  const hires=[];
  for(const {segment,role,frame:r} of refs) {
    const text=`${segment} · ${role} ${r.id} @ 原片 ${r.seconds.toFixed(6)}s / 切片 ${r.clip_s.toFixed(3)}s`;
    hires.push(text);
    media.push({text},inline(await sharp(byTime.get(r.seconds)!).jpeg({quality:80,chromaSubsampling:'4:4:4'}).toBuffer()));
  }
  const evidence=clips.map(c=>({id:c.id,detected_cut_hints:c.cuts.map(({cut_id,segment_id,original_s,clip_s})=>
    ({cut_id,segment_id,original_s,clip_s})),local_transcript:c.local_transcript}));
  return encodeRequest(3,{transcript_mode:'sha256_matched',mentor,evidence,hires},media);
}
