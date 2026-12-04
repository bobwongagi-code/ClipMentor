import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {ffmpegBin} from '../media-binaries';
import type {ProjectDoc} from '../../src/editor/types';
import {previewSpeechWindows,previewOnsetBindings,previewSourceEntries} from './preview-speech-windows';
import {validatePreviewReviewInput,type PreviewReviewInput} from './preview-review';

const root=await mkdtemp(join(tmpdir(),'clipmentor-speech-onset-'));
try{
  const wave=join(root,'voice.wav'),render=join(root,'render.mov'),cut=join(root,'cut.mov');
  const ff=(...args:string[])=>execFileSync(ffmpegBin(),['-hide_banner','-nostdin','-loglevel','error','-y',...args]);
  const start=31/30;
  ff('-f','lavfi','-i',`aevalsrc='0.45*sin(2*PI*184*t)*(between(t,0.060,0.40)+between(t,${start},1.65))':s=48000:d=2`,wave);
  ff('-f','lavfi','-i','color=black:size=160x120:rate=30:duration=2','-i',wave,'-vf',"drawbox=color=red:t=fill:enable='eq(n,31)'",
    '-c:v','libx264','-c:a','pcm_s16le',render);
  ff('-ss','0.2','-i',render,'-t','1.8','-c:v','libx264','-c:a','pcm_s16le',cut);
  const hash=createHash('sha256').update(await readFile(wave)).digest('hex'),words='Mula bunyi. Bunyi kemudian.';
  const asset={kind:'audio',id:'s',src:'/media/uploads/voice.wav',sourceContentHash:hash,props:{generation:{durationSeconds:2,text:words}}};
  const doc={timelines:[{id:'timeline',fps:30}],assets:[asset]} as unknown as ProjectDoc;
  const input:PreviewReviewInput={duration_seconds:2,claim_review:'source-claims-v1',points:[{point_id:'p',teaching_goal_zh:'识别指向位置',product_relevance:'观察'}],
    units:[{unit_id:'u',point_ids:['p'],output_range_seconds:[0,2],approved_claims:[{kind:'existence',quote:words}]}],
    reference_text:[{channel:'narration',start_seconds:0,end_seconds:2,text:words}]};
  const audio={kind:'audio',start:0,end:2,source_asset_id:'s',source_hash:hash,playback_rate:1,source_start_seconds:0};
  const layer={origin:'original_video',kind:'video',source_hash:hash,asset_id:'visual',item_start_frame:31,item_end_frame:60,source_start_seconds:7,playback_rate:1};
  const manifest={fps:30,total_frames:60,timeline_id:'timeline',scenes:[{kind:'composition',start_frame:31,end_frame:60,layers:[layer]}],audios:[audio]};
  const windows=await previewSpeechWindows(render,input,manifest,doc,()=>wave);
  assert.equal(windows.length,2,'an unrelated blueprint existence claim does not suppress a rendered timing check');
  assert(windows[0].onset_seconds>0&&windows[0].onset_seconds<.12,'immediate first speech after brief leading silence');
  const second=windows[1],strip=second.native_strip!;
  assert.equal(strip.onset_frame,31);
  const {data,info}=await sharp(Buffer.from(strip.base64,'base64')).raw().toBuffer({resolveWithObject:true});
  function color(frame:number){
    const cell=frame-strip.first_frame,x=cell%strip.columns*160+80,y=Math.floor(cell/strip.columns)*120+60;
    const offset=(y*info.width+x)*info.channels;
    return [...data.subarray(offset,offset+3)];
  }
  assert(color(31)[0]>200&&color(31)[1]<20&&color(30)[0]<20&&color(32)[0]<20,
    'the unsampled single native frame, and both adjacent frames, were delivered in display order');
  assert.deepEqual(await previewSpeechWindows(render,input,{...manifest,audios:[{...audio,source_hash:'0'.repeat(64)}]},doc,()=>wave),[]);
  const clipped={...input,duration_seconds:1.8,units:[{...input.units[0],output_range_seconds:[0,1.8] as [number,number]}],
    reference_text:[{...input.reference_text[0],end_seconds:1.8}]};
  const truncated=await previewSpeechWindows(cut,clipped,{...manifest,total_frames:54,audios:[{...audio,end:1.8,source_start_seconds:.2}]},doc,()=>wave);
  assert.equal(truncated.length,1,'starting in existing speech cannot invent an onset at the cut');
  assert(Math.abs(truncated[0].onset_seconds+.2-second.onset_seconds)<.001);
  assert.equal(truncated[0].voice_onset_seconds,second.voice_onset_seconds);
  const changed=await previewSpeechWindows(cut,clipped,{...manifest,total_frames:54,audios:[{...audio,end:1.8,source_start_seconds:0}]},doc,()=>wave);
  assert.deepEqual(changed,[],'the source placement alone cannot certify a replaced or slipped rendered audio track');
  // Retry across both immutable preparation files; a saved window must not depend on the current project.
  const {previewBridge}=await import('../plugins/clipmentor-preview-review');
  const bridgeDir=join(root,'operations'),operationId=randomUUID();
  const simpleManifest={...manifest,scenes:[{kind:'video',start_frame:0,end_frame:60,content:0}]};
  const body={action:'request',projectId:'sample',operationId,maxRequests:1,src:'/media/uploads/render.mp4',
    videoSha256:createHash('sha256').update(await readFile(render)).digest('hex'),input,executionManifest:simpleManifest};
  const bridge={directory:bridgeDir,resolve:(name:string)=>name==='render.mp4'?render:wave,readProject:async()=>doc,
    run:async(args:string[])=>{const frozen=JSON.parse(await readFile(args[args.indexOf('--input')+1],'utf8'));assert.equal(frozen.speech_windows.length,2);}};
  await previewBridge(body,bridge);
  const recovered={...bridge,readProject:async()=>{throw Error('Must reuse frozen windows');}};
  assert.equal((await previewBridge(body,recovered)).cached,true);
  await rm(join(bridgeDir,body.projectId,operationId,'launch.claim'));
  await previewBridge(body,recovered);
  const atCut={...second,start_seconds:start,onset_seconds:start,voice_onset_seconds:0};
  assert.doesNotThrow(()=>validatePreviewReviewInput({...input,reference_text:[{...input.reference_text[0],start_seconds:start}],speech_windows:[atCut]}));
  const bindings=previewOnsetBindings({continuity:[{unit_id:'u',claims:[{kind:'timing',anchor:'speech_onset',reference_index:0,onset_seconds:start}]}]},
    {...input,speech_windows:[atCut]},manifest);
  assert.equal(bindings[0].output_frame,31,'nondecimal frame boundaries retain the displayed frame index');
  const entry={kind:'timing' as const,anchor:'source_entry' as const,quote:words,line_narration:words,source_frame:{source_hash:hash,seconds:7}};
  const target={...input,units:[{...input.units[0],approved_claims:[entry]}]};
  const entries=await previewSourceEntries(render,target,manifest);
  assert.equal(entries[0].output_seconds,31/30,'the source window begins inside the unit, after unrelated footage');
  assert.equal(entries[0].native_strip.onset_frame,31);
  const adjacent={...target,reference_text:[{channel:'narration' as const,start_seconds:0,end_seconds:1,text:words},
    {channel:'narration' as const,start_seconds:1,end_seconds:2,text:'Lain.'}]};
  assert.deepEqual(await previewSourceEntries(render,adjacent,manifest),[],'the source shot in a neighboring spoken line cannot establish this entry');
  assert.deepEqual(await previewSourceEntries(render,{...target,units:[{...target.units[0],approved_claims:[{...entry,line_narration:undefined}]}]},manifest),[]);
  assert.equal((await previewSourceEntries(render,target,{...manifest,scenes:[...manifest.scenes,...manifest.scenes]})).length,0);
}finally{await rm(root,{recursive:true,force:true});}
