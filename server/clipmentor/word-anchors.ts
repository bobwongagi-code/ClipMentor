import {createHash} from 'node:crypto';
import {open} from 'node:fs/promises';
import type {MediaAsset,Timeline} from '../../src/editor/types';
import {wordTimes} from '../../shared/voice-word-parser';
import {voiceWords as tokens, type MinimaxSubtitleBinding} from '../../shared/voice-word-timing';
import {resolveUploadFile} from '../media-dir';
import {voiceDigest} from '../plugins/voice-word-timing';

type Row=Record<string,unknown>;
const row=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const same=(a:string[],b:string[])=>a.length===b.length&&a.every((s,i)=>s===b[i]);
type Word={index:number;text:string;start_seconds:number;end_seconds:number;start_frame:number;end_frame:number};
type Unavailable={status:'unavailable'|'conflict';reason:string};
type Placement={item_id:string;status:'ready';words:Array<{index:number;start_frame:number;end_frame:number}>}
 |{item_id:string;status:'unavailable';reason:string};
export type SpeechAnchors=Unavailable|{
 status:'ready';basis:'minimax_reported_word_times';independently_listened:false;
 authority:'timing_only_not_picture_or_review_approval';binding:MinimaxSubtitleBinding;
 words:Word[];caption_anchors:Array<{text:string;status:'ready';start_word:number;end_word:number;start_seconds:number;end_seconds:number}
  |{text:string;status:'unavailable';reason:'phrase_missing_or_ambiguous'}>;
 placements:Placement[];
};
const fail=(reason:string):never=>{throw Error(reason);};
/** Cache only within one preparation; a new snapshot/read rechecks the actual files. No network hydration. */
export function createSpeechAnchorReader(){
 const cache=new Map<string,Promise<{sha256:string;bytes?:Buffer}>>();
 const local=(src:string,subtitle:boolean)=>{
  const key=`${subtitle}:${src}`;
  if(!cache.has(key))cache.set(key,(async()=>{
   if(!src.startsWith('/media/uploads/'))fail('timing_local_file_required');
   const file=resolveUploadFile(src.slice('/media/uploads/'.length))??fail('timing_file_missing');
   const handle=await open(file,'r');
   try{
    const info=await handle.stat(),limit=subtitle?5_000_000:256_000_000;
    if(!info.isFile()||!info.size||info.size>limit)fail('timing_file_size_invalid');
    if(subtitle){const bytes=await handle.readFile();if(!bytes.length||bytes.length>limit)fail('timing_file_size_invalid');return{sha256:voiceDigest(bytes),bytes};}
    const digest=createHash('sha256');let bytes=0;
    for await(const chunk of handle.createReadStream({autoClose:false})){
     bytes+=chunk.length;if(bytes>limit)fail('timing_file_size_invalid');digest.update(chunk);
    }
    if(bytes!==info.size)fail('timing_file_size_invalid');
    return{sha256:digest.digest('hex')};
   }finally{await handle.close();}
  })());
  return cache.get(key)!;
 };
 return async(asset:MediaAsset,text:string,duration:number,timeline:Timeline,captions:readonly string[]):Promise<SpeechAnchors|undefined>=>{
  const props=asset.props;
  // Keep legacy handoffs byte-compatible. Absent speech_anchors is explicitly unavailable, never measured.
  if(!props?.minimaxSubtitlePath&&!props?.minimaxSubtitleBinding)return undefined;
  if(!row(props.minimaxSubtitleBinding))return{status:'unavailable',reason:'word_subtitle_provenance_missing'};
  const b=props.minimaxSubtitleBinding,g=props.generation as Row|undefined;
  if(Object.keys(b).some(k=>!['version','provider','subtitleType','subtitlePath','subtitleSha256','audioSha256','textSha256','durationSeconds'].includes(k))
   ||asset.kind!=='audio'||b.version!==1||b.provider!=='minimax'||b.subtitleType!=='word'||props.minimaxSubtitleType!=='word'
   ||b.subtitlePath!==props.minimaxSubtitlePath||typeof b.subtitlePath!=='string'
   ||!hash(b.subtitleSha256)||!hash(b.audioSha256)||!hash(b.textSha256)
   ||b.textSha256!==voiceDigest(text)||b.durationSeconds!==duration||!Number.isFinite(duration)||duration<=0
   ||!Number.isFinite(timeline.fps)||timeline.fps<=0||g?.provider!=='minimax'||g.text!==text||g.speed!==1
   ||g.durationSeconds!==duration||asset.sourceContentHash!==b.audioSha256
   ||!Number.isSafeInteger(asset.durationInFrames)||Math.abs(asset.durationInFrames-duration*timeline.fps)>1)
   return{status:'conflict',reason:'word_subtitle_binding_conflict'};
  try{
   const [sound,subtitle]=await Promise.all([local(asset.src,false),local(b.subtitlePath,true)]);
   if(sound.sha256!==b.audioSha256||subtitle.sha256!==b.subtitleSha256)return{status:'conflict',reason:'word_subtitle_file_changed'};
   const words=wordTimes(JSON.parse(subtitle.bytes!.toString('utf8')),text,duration,timeline.fps);
   const lexical=words.map(w=>tokens(w.text)[0]!);
   const phrases=captions.map(tokens);
   // Only a complete partition gives repeated phrases an unambiguous position.
   const complete=same(phrases.flat(),lexical);
   let cursor=0;
   const caption_anchors:Extract<SpeechAnchors,{status:'ready'}>['caption_anchors']=captions.map((caption,index)=>{
    const phrase=phrases[index];
    const starts=complete?[cursor]:lexical.flatMap((_,i)=>same(lexical.slice(i,i+phrase.length),phrase)?[i]:[]);
    if(!phrase.length||starts.length!==1)return{text:caption,status:'unavailable',reason:'phrase_missing_or_ambiguous'};
    const start=starts[0],end=start+phrase.length-1;
    cursor=end+1;
    return{text:caption,status:'ready',start_word:start,end_word:end,start_seconds:words[start].start_seconds,end_seconds:words[end].end_seconds};
   });
   const placements:Placement[]=timeline.items.filter(i=>i.kind==='audio'&&i.sourceAssetId===asset.id).map(item=>{
    const track=timeline.tracks?.[item.track];
    if(item.src!==asset.src||(item.playbackRate??1)!==1||(item.srcInFrame??0)!==0
     ||item.sourceContentHash&&item.sourceContentHash!==b.audioSha256
     ||item.deletedWordIdx?.length||item.silenceFrames!==undefined||Object.keys(item.gapCapsMs??{}).length
     ||item.transcriptPlayOrder!==undefined||item.denoisedSrc&&item.denoisedSrc!==asset.src||item.keyframes?.volume?.length
     ||!Number.isSafeInteger(item.startFrame)||item.startFrame<0||!Number.isSafeInteger(item.durationInFrames)
     ||!Number.isSafeInteger(item.startFrame+words.at(-1)!.end_frame)
     ||item.durationInFrames<words.at(-1)!.end_frame||track?.muted||track?.hidden
     ||!Number.isFinite(item.volume??1)||(item.volume??1)<=0)return{item_id:item.id,status:'unavailable',reason:'audio_instance_trimmed_retimed_or_inaudible'};
    return{item_id:item.id,status:'ready',words:words.map(w=>({index:w.index,start_frame:item.startFrame+w.start_frame,end_frame:item.startFrame+w.end_frame}))};
   });
   return{status:'ready',basis:'minimax_reported_word_times',independently_listened:false,authority:'timing_only_not_picture_or_review_approval',
    binding:b as unknown as MinimaxSubtitleBinding,words,caption_anchors,placements};
  }catch(error){
   // Closed diagnostics only. Raw provider content and file paths are not executor instructions.
   const known=['timing_local_file_required','timing_file_missing','timing_file_size_invalid','word_subtitle_shape_unknown','word_time_outside_audio',
    'subtitle_segment_order_invalid','subtitle_character_offset_conflict','word_timestamps_missing','word_granularity_invalid',
    'word_order_or_window_invalid','word_frame_domain_invalid','subtitle_segment_text_conflict','subtitle_current_text_conflict'];
   return{status:'unavailable',reason:error instanceof Error&&known.includes(error.message)?error.message:'word_subtitle_unreadable'};
  }
 };
}
