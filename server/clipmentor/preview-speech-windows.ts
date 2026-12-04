import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { stat } from 'node:fs/promises';
import type { Scene } from '../../src/clipmentor/transition-check';
import type { ProjectDoc } from '../../src/editor/types';
import { sha256File } from '../../shared/node-content-hash';
import { ffmpegBin } from '../media-binaries';
import { isSafeUploadName } from '../media-dir';
import { createSpeechAnchorReader } from './word-anchors';
import type { PreviewReviewInput } from './preview-review';

const execute = promisify(execFile);
const RATE = 8_000;
export interface SpeechWindow {
  reference_index: number;
  voice_sha256: string;
  voice_onset_seconds: number;
  basis: 'reported_word' | 'sentence_candidate';
  start_seconds: number;
  onset_seconds: number;
  end_seconds: number;
  opening: string;
  word_index?: number;
  native_strip?: {fps:number;first_frame:number;onset_frame:number;last_frame:number;columns:number;base64:string};
}

async function pcm(file: string, start: number, duration: number, signal: AbortSignal) {
  const {stdout} = await execute(ffmpegBin(), ['-nostdin','-loglevel','error','-ss',String(start),'-i',file,'-t',String(duration),
    '-map','0:a:0','-vn','-ac','1','-ar',String(RATE),'-f','s16le','pipe:1'],
    {signal, maxBuffer: 2 * RATE * Math.ceil(duration + 1), encoding:'buffer'});
  return new Int16Array(stdout.buffer, stdout.byteOffset, Math.floor(stdout.length / 2));
}

function waveMatches(a:Int16Array, b:Int16Array, start:number, end:number) {
  let ab=0, aa=0, bb=0;
  for(let i=start;i<end;i++) {ab+=a[i]*b[i]; aa+=a[i]*a[i]; bb+=b[i]*b[i];}
  return aa>0 && bb>0 && ab/Math.sqrt(aa*bb) >= 0.95;
}

// A pause in a verified solo narration recording supplies a listening candidate, never a transcript.
function voicedRuns(samples:Int16Array) {
  const runs:Array<{before:number;onset:number;end:number}>=[];
  let lastVoiced=-1;
  for(let i=0;i<samples.length;i++) {
    if(Math.abs(samples[i])<328) continue;
    if(lastVoiced===-1 || i-lastVoiced > RATE*0.4) {
      if(runs.length) runs[runs.length-1].end=lastVoiced+1;
      runs.push({before:lastVoiced+1,onset:i,end:samples.length});
    }
    lastVoiced=i;
  }
  return runs;
}

// The full-film analysis samples at 5 fps. Send every displayed native frame in the unsampled
// interval straddling the measured onset. Verify decoded PTS before labelling a cell.
async function nativeOnsetStrip(file:string,seconds:number,fps:number,total:number,signal:AbortSignal):Promise<SpeechWindow['native_strip']> {
  if(!Number.isFinite(fps)||fps<=0||fps>120||!Number.isSafeInteger(total))return;
  const scaled=seconds*fps,nearest=Math.round(scaled);
  const frame=Math.abs(scaled-nearest)<=4*Number.EPSILON*Math.max(1,scaled)?nearest:Math.floor(scaled);
  const first=Math.max(0,Math.min(frame-1,Math.floor(Math.floor(seconds*5)/5*fps)));
  const last=Math.min(total-1,Math.max(frame+1,Math.ceil((Math.floor(seconds*5)+1)/5*fps)));
  if(frame<first||frame>last)return;
  const count=last-first+1,columns=Math.min(4,count);
  const filter=`trim=end_frame=${count},showinfo,scale='min(480,iw)':-2,tile=${columns}x${Math.ceil(count/columns)}`;
  const {stdout,stderr}=await execute(ffmpegBin(),['-nostdin','-hide_banner','-loglevel','info','-copyts',
    '-ss',String(Math.max(0,(first-.25)/fps)),'-i',file,'-an','-map','0:v:0','-vf',filter,
    '-frames:v','1','-q:v','3','-c:v','mjpeg','-f','image2pipe','pipe:1'],{signal,encoding:'buffer',maxBuffer:1_500_000});
  const times=[...stderr.toString().matchAll(/\bn:\s*\d+\s+pts:\s*-?\d+\s+pts_time:([.\d]+)/g)].map(match=>Number(match[1]));
  if(times.length!==count||times.some((t,i)=>Math.abs(t-(first+i)/fps)>.0006)||!stdout.length)return;
  return {fps,first_frame:first,onset_frame:frame,last_frame:last,columns,base64:stdout.toString('base64')};
}

const record=(v:unknown):v is Record<string,unknown>=>!!v && typeof v==='object' && !Array.isArray(v);

/** Both the approved speech file and its placement must match the actual rendered waveform. */
export async function previewSpeechWindows(file:string, input:PreviewReviewInput, manifest:unknown, doc:ProjectDoc|undefined,
  resolve:(name:string)=>string|null, outer?:AbortSignal):Promise<SpeechWindow[]> {
  if (!doc || !record(manifest) || !Array.isArray(manifest.audios)) return [];
  const timeline=doc.timelines.find(t=>t.id===manifest.timeline_id);
  if(!timeline) return [];
  const readAnchors=createSpeechAnchorReader();
  const signal=AbortSignal.any([AbortSignal.timeout(15_000),...(outer?[outer]:[])]);
  const windows:SpeechWindow[]=[];
  let imageBytes=0;
  const rows=manifest.audios.filter(record);
  for(const [reference_index,ref] of input.reference_text.entries()) {
    if(ref.channel!=='narration') continue;
    const overlapping=input.units.filter(u=>u.output_range_seconds&&u.output_range_seconds[0]<ref.end_seconds&&u.output_range_seconds[1]>ref.start_seconds);
    const timed=overlapping.flatMap(u=>u.approved_claims??[]).filter(c=>c.kind==='timing'&&c.anchor!=='source_entry');
    const matches=rows.filter(a=>a.kind==='audio'&&a.start===ref.start_seconds&&a.end===ref.end_seconds);
    if(matches.length!==1) continue;
    const audio=matches[0],asset=doc.assets.find(a=>a.id===audio.source_asset_id);
    const generation=asset?.props?.generation as {text?:string;durationSeconds?:number}|undefined;
    const offset=audio.source_start_seconds, duration=ref.end_seconds-ref.start_seconds;
    const voiceDuration=generation?.durationSeconds;
    if(typeof voiceDuration!=='number'||!Number.isFinite(voiceDuration)||voiceDuration<=0||voiceDuration>120||asset?.kind!=='audio'||asset.sourceContentHash!==audio.source_hash||!asset.sourceContentHash||!generation
      ||generation.text!==ref.text||typeof offset!=='number'||!Number.isFinite(offset)||offset<0||audio.playback_rate!==1
      ||duration>120||audio.volume===0||!asset.src.startsWith('/media/uploads/')) continue;
    const name=asset.src.slice('/media/uploads/'.length);
    const source=isSafeUploadName(name)?resolve(name):null;
    if(!source) continue;
    try {
      signal.throwIfAborted();
      if((await stat(source)).size>32_000_000||await sha256File(source)!==asset.sourceContentHash) continue;
      const [render,voice,anchors]=await Promise.all([pcm(file,ref.start_seconds,duration,signal),pcm(source,0,voiceDuration,signal),
        readAnchors(asset,ref.text,generation.durationSeconds??NaN,timeline,[])]);
      const sourceStart=Math.round(offset*RATE),segment=voice.subarray(sourceStart,sourceStart+render.length);
      const n=Math.min(render.length,segment.length);
      if(n < RATE*.12 || Math.abs(n/RATE-duration) > .05 || !waveMatches(render,segment,0,n) || anchors?.status==='conflict') continue;
      const runs=voicedRuns(voice);
      const sentences=Array.from(new Intl.Segmenter(undefined,{granularity:'sentence'}).segment(ref.text),s=>s.segment.trim());
      // A one-to-one ordered candidate is still subject to listening. Do not map ambiguous pauses to words.
      const tokens=(text:string):string[]=>Array.from(text.normalize('NFC').toLowerCase().matchAll(/[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu),m=>m[0]);
      const targets=[...sentences,...timed.map(c=>c.quote)].map(tokens);
      const words=anchors?.status==='ready'?anchors.words.map(w=>tokens(w.text)[0]):[];
      const candidates=anchors?.status==='ready'?anchors.words.flatMap((w,i)=>{
        if(!targets.some(target=>target.length&&target.every((token,j)=>words[i+j]===token)))return [];
        const onset=Math.round(w.start_seconds*RATE);
        const run=runs.find(r=>onset>=r.before && onset<r.end);
        return [{onset,before:Math.min(onset,Math.round((anchors.words[i-1]?.start_seconds??0)*RATE)),
          end:run?.end??Math.round(w.end_seconds*RATE),opening:w.text,word_index:i,basis:'reported_word' as const}];
      }):runs.length===sentences.length?runs.map((run,i)=>({...run,opening:sentences[i],basis:'sentence_candidate' as const})):[];
      for(const candidate of candidates) {
        const onset=candidate.onset-sourceStart,end=Math.min(n,candidate.end-sourceStart);
        if(onset<0||onset>=n || (candidate.basis==='sentence_candidate'&&candidate.onset===0))continue;
        // Local agreement prevents a matching long lead-in from concealing a replaced or muted phrase.
        const tail=Math.min(end,onset+RATE*.35);
        if(end<=onset||tail-onset<RATE*.04||!waveMatches(render,segment,onset,tail)) continue;
        const seconds=(sample:number)=>ref.start_seconds+sample/RATE;
        let strip:SpeechWindow['native_strip'];
        if(imageBytes<4_000_000){
          strip=await nativeOnsetStrip(file,seconds(onset),Number(manifest.fps),Number(manifest.total_frames),signal).catch(()=>undefined);
          if(strip&&imageBytes+strip.base64.length<=4_000_000)imageBytes+=strip.base64.length;else strip=undefined;
        }
        windows.push({reference_index,voice_sha256:asset.sourceContentHash,voice_onset_seconds:candidate.onset/RATE,
          start_seconds:seconds(Math.max(0,candidate.before-sourceStart)),
          onset_seconds:seconds(onset),end_seconds:Math.min(ref.end_seconds,seconds(end)),
          opening:candidate.opening,basis:candidate.basis,...('word_index' in candidate?{word_index:candidate.word_index}:{}),...(strip?{native_strip:strip}:{})});
      }
    } catch {
      outer?.throwIfAborted();
      if(signal.aborted) break;
    }
  }
  return windows;
}

export interface PreviewSourceEntry {
  unit_id:string;
  quote:string;
  output_seconds:number;
  native_strip:NonNullable<SpeechWindow['native_strip']>;
}

/** Source-entry timing can be answered only for an identified original at the approved unit entrance. */
export async function previewSourceEntries(file:string,input:PreviewReviewInput,manifest:unknown,outer?:AbortSignal) {
  const entries:PreviewSourceEntry[]=[];
  if(!record(manifest)||typeof manifest.fps!=='number'||!Array.isArray(manifest.scenes))return entries;
  const signal=AbortSignal.any([AbortSignal.timeout(5_000),...(outer?[outer]:[])]);
  let bytes=0;
  for(const unit of input.units){
    const window=unit.output_range_seconds,fps=manifest.fps;
    if(!window)continue;
    for(const claim of unit.approved_claims??[]){
      const source=claim.source_frame;
      if(claim.anchor!=='source_entry'||!source||!claim.line_narration)continue;
      const slots=input.reference_text.filter(r=>r.channel==='narration'&&r.text===claim.line_narration
        &&r.start_seconds>=window[0]&&r.end_seconds<=window[1]);
      if(slots.length!==1)continue;
      const slot=slots[0];
      const matching=(manifest.scenes as Scene[]).filter(scene=>scene.kind==='composition'&&scene.start_frame/fps>=slot.start_seconds&&scene.start_frame/fps<slot.end_seconds
        &&scene.layers.some(l=>l.item_start_frame===scene.start_frame&&(l.origin==='original_video'||l.origin==='source_frame')
          &&(l.parent_source_hash??(l.origin==='original_video'?l.source_hash:undefined))===source.source_hash
          &&l.source_start_seconds!==undefined&&Math.abs(l.source_start_seconds-source.seconds)<1e-6));
      if(matching.length!==1)continue;
      const start=matching[0].start_frame/fps;
      try{
        const strip=await nativeOnsetStrip(file,start,fps,Number(manifest.total_frames),signal);
        if(strip && bytes+strip.base64.length<=2_000_000){
          entries.push({unit_id:unit.unit_id,quote:claim.quote,output_seconds:start,native_strip:strip});bytes+=strip.base64.length;
        }
      }catch{outer?.throwIfAborted();if(signal.aborted)return entries;}
    }
  }
  return entries;
}

// Displayed frames use a half-open interval. Preserve each active visual source, including an inset.
// An image hash alone locates the derived file and cannot identify its parent footage or source time.
export function previewOnsetBindings(judgment:unknown,input:PreviewReviewInput,manifest:unknown) {
  if(!input.speech_windows || !record(judgment) || !Array.isArray(judgment.continuity)
    ||!record(manifest)||typeof manifest.fps!=='number'||!Array.isArray(manifest.scenes))return [];
  const fps=manifest.fps,scenes=manifest.scenes as Scene[];
  return judgment.continuity.flatMap(row=>!record(row)||!Array.isArray(row.claims)?[]:row.claims.flatMap(claim=>{
    if(!record(claim)||claim.kind!=='timing'||claim.anchor!=='speech_onset')return [];
    const w=input.speech_windows!.find(w=>w.reference_index===claim.reference_index&&w.onset_seconds===claim.onset_seconds);
    if(!w)return [];
    const frame=w.native_strip?.onset_frame??Math.floor(w.onset_seconds*fps);
    const scene=scenes.find(s=>s.start_frame<=frame&&frame<s.end_frame);
    const pictures=scene?.kind==='composition'?scene.layers.filter(l=>l.origin!=='authored').map(l=>({
      item_id:l.item_id,asset_id:l.asset_id,asset_sha256:l.source_hash,origin:l.origin,render_digest:l.render_digest,
      ...('parent_asset_id' in l?{parent_asset_id:l.parent_asset_id}:{}),...('parent_source_hash' in l?{parent_source_hash:l.parent_source_hash}:{}),
      ...('parent_fps' in l?{parent_fps:l.parent_fps}:{}),
      source_seconds:l.source_start_seconds===undefined?null:l.source_start_seconds+(l.kind==='video'?(frame-scene.start_frame)/fps*(l.playback_rate??1):0),
      source_time_status:l.source_start_seconds!==undefined&&(l.origin==='original_video'&&l.source_hash||l.origin==='source_frame'&&l.parent_source_hash)?'frozen_in_manifest':'unverified',
    })):[];
    const {native_strip,...binding}=w;
    return [{unit_id:row.unit_id,point_id:claim.point_id,heard_quote:claim.heard_quote,output_frame:frame,window:binding,pictures,
      picture_binding:pictures.length?'frozen_scheduled_layers':'unverified'}];
  }));
}
