import type {MediaAsset, ProjectDoc, TimelineItem, TimelineState} from './types';
import {readBlueprint} from '../clipmentor/blueprint-lint';
import {reviewWords, type SpeechWordClock} from '../../shared/voice-word-timing';

export type PhraseSwitch = {phrase:string; beforeId:string; voiceId:string; lineId?:string; savedClock?:SpeechWordClock};
import {phraseSwitchKey as switchKey} from '../../shared/voice-word-timing';
export {switchKey};
export function switchOf(item:TimelineItem) {
  return item.props?.[switchKey] as PhraseSwitch | undefined;
}
// Only retime stationary artwork. Extending a video or a nested animation changes what it shows.
export function isArtwork(item:TimelineItem) {
  return ['image','svg','solid','text'].includes(item.kind);
}
export function priorArtwork(state:TimelineState,item:TimelineItem) {
  return state.items.filter(other=>other.id!==item.id&&isArtwork(other)&&other.track===item.track&&
    other.startFrame+other.durationInFrames===item.startFrame);
}
export function narrationText(asset:MediaAsset|undefined){
  const text=(asset?.props?.generation as {text?:unknown}|undefined)?.text;
  return typeof text==='string'?text:undefined;
}
export function switchFrame(state:TimelineState,assets:MediaAsset[],binding:PhraseSwitch,lines?:Map<string,string>,span?:[number,number]) {
  const expected=binding.lineId?lines?.get(binding.lineId):undefined;
  let voice=state.items.find(item=>item.id===binding.voiceId&&item.kind==='audio');
  if(!voice&&expected&&span){
    const matches=state.items.filter(item=>item.kind==='audio'&&item.startFrame<span[1]&&
      item.startFrame+item.durationInFrames>span[0]&&narrationText(assets.find(a=>a.id===item.sourceAssetId))===expected);
    if(matches.length===1)voice=matches[0];
  }
  if(!voice)return;
  const asset=assets.find(a=>a.id===voice.sourceAssetId&&a.kind==='audio');
  const text=narrationText(asset);
  if(!asset||!text||asset.src!==voice.src||!asset.sourceContentHash||
    (binding.lineId&&lines?.get(binding.lineId)!==text)||
    (voice.sourceContentHash&&voice.sourceContentHash!==asset.sourceContentHash))return;
  const clock=(asset.props?.speechWordClock??binding.savedClock) as SpeechWordClock|undefined;
  if(!clock||clock.audioSha256!==asset.sourceContentHash||clock.text!==text||
    clock.durationSeconds!==(asset.props?.generation as {durationSeconds?:number})?.durationSeconds||
    !Number.isFinite(clock.durationSeconds)||clock.durationSeconds<=0||!Array.isArray(clock.starts))return;
  if((voice.playbackRate??1)!==1||voice.deletedWordIdx?.length||voice.silenceFrames!==undefined||
    Object.keys(voice.gapCapsMs??{}).length||voice.transcriptPlayOrder!==undefined||
    voice.denoisedSrc&&voice.denoisedSrc!==voice.src||voice.keyframes?.volume?.length||
    (voice.volume??1)<=0||state.tracks?.[voice.track]?.muted||state.tracks?.[voice.track]?.hidden)return;
  const words=reviewWords(text),phrase=reviewWords(binding.phrase);
  if(!phrase.length||clock.starts.length!==words.length||clock.starts.some((s,i)=>
    !Number.isFinite(s)||s<0||s>=clock.durationSeconds||i>0&&s<clock.starts[i-1]))return;
  const hits=words.flatMap((_,i)=>phrase.every((w,j)=>words[i+j]===w)?[i]:[]);
  if(hits.length!==1)return;
  const frame=Math.ceil(clock.starts[hits[0]]*state.fps-1e-8)-(voice.srcInFrame??0);
  if(frame<0||frame>=voice.durationInFrames)return;
  return voice.startFrame+frame;
}

export function resolvePhraseSwitches(state:TimelineState,project?:ProjectDoc){
  const pending=new Map<string,string>();
  const bound=state.items.filter(item=>switchOf(item));
  if(!bound.length)return {state,pending};
  const lines=project?.clipMentorAnalysis?new Map(readBlueprint(project).lines.map(line=>[line.id,line.text])):undefined;
  const patches=new Map<string,TimelineItem|null>();
  const successor=new Map<string,TimelineItem>();
  const childIds=new Set<string>();
  const hold=(item:TimelineItem)=>{
    pending.set(item.id,'这处标注待定位，请重选口播短语或核对配音。');
    patches.set(item.id,null);
  };
  for(const next of bound){
    const b=switchOf(next)!;
    const prev=priorArtwork(state,next).find(item=>item.id===b.beforeId);
    if(!prev||!isArtwork(next)||next.durationInFrames<=0||bound.some(other=>other!==next&&switchOf(other)?.beforeId===b.beforeId)){
      hold(next);
      continue;
    }
    successor.set(prev.id,next);
    childIds.add(next.id);
  }
  // Keep the last visible annotation until the next resolved cue, including across a deleted phrase.
  for(const first of state.items){
    if(!successor.has(first.id)||childIds.has(first.id))continue;
    let active=patches.get(first.id)===null?null:first;
    let start=first.startFrame;
    let tail=first;
    while(successor.has(tail.id)){
      const next=successor.get(tail.id)!;
      const binding=switchOf(next)!;
      const end=next.startFrame+next.durationInFrames;
      const at=typeof binding.phrase==='string'
        ?switchFrame(state,project?.assets??state.assets??[],binding,lines,[first.startFrame,end]):undefined;
      if(at===undefined||at<=start||at>=end)hold(next);
      else{
        if(active)patches.set(active.id,{...active,startFrame:start,durationInFrames:at-start});
        active=next;
        start=at;
      }
      tail=next;
    }
    if(active)patches.set(active.id,{...active,startFrame:start,durationInFrames:tail.startFrame+tail.durationInFrames-start});
  }
  return {state:{...state,items:state.items.flatMap(i=>patches.has(i.id)?patches.get(i.id)??[]:i)},pending};
}
