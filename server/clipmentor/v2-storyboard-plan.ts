import type {StoryboardFrameSample} from './storyboard-frame-samples';
import type {V2DossierFacts, V2SourceFrame} from './v2-source-dossier';
import {speechOverlaps, v3StoryboardSpeech, verifiedStoryboardSpeech, type V2Sentence, type V2Window} from './v2-source-sentences';

type SampledFrame = V2SourceFrame & {sample:StoryboardFrameSample};
type StoryboardRow = {id:string; range:V2Window; frames:SampledFrame[]; sentences:V2Sentence[]; uncertain:boolean};
export type V2StoryboardPlan = readonly StoryboardRow[];
export type V2StoryboardShot = {id:string; frame_ids:string[]; shot_ms:string};
export type V2Storyboard = {rows:V2StoryboardPlan; shots:V2StoryboardShot[]};

export function sameStoryboardFrameIds(first: readonly string[], second: readonly string[]) {
  return first.length === second.length && first.every((id, index) => id === second[index]);
}

function representativeFrames(row: SampledFrame[], [start, end]: V2Window, opening: boolean, unusableIds?:ReadonlySet<string>) {
  const clean=unusableIds?row.filter(f=>!unusableIds.has(f.id)):row;
  const inside=clean.length?clean:row;
  const cutoff = start + (end - start) / (opening ? 3 : 2);
  // The opening can start with a sub-quarter-second insert before its sustained visual hook.
  const sustained = opening ? inside.filter(({sample}, index) => {
    const nextTime = inside[index + 1]?.sample.seconds ?? end;
    return nextTime - sample.seconds >= 0.25;
  }) : inside;
  const early = sustained.filter(({sample}) => sample.seconds <= cutoff);
  if (early.length > 1) return [early[0], early.at(-1)!];
  return [sustained[0] ?? inside[0]];
}

export function planV2Storyboard(dossier: Pick<V2DossierFacts, 'transcription' | 'frames'>,
  targetRows?:5, unusableIds?:ReadonlySet<string>): V2StoryboardPlan {
  const {duration_seconds:duration}=dossier.transcription;
  const frames=dossier.frames.filter((frame):frame is SampledFrame=>!!frame.sample&&frame.sample.seconds>=0
    &&frame.sample.seconds<duration).sort((a,b)=>a.sample.pts-b.sample.pts);
  if (!frames.length) throw Error('storyboard_document_v2_frames_missing');
  const singleTrack=targetRows?v3StoryboardSpeech(dossier.transcription):undefined;
  const {sentences,unavailable}=singleTrack??verifiedStoryboardSpeech(dossier.transcription);
  const count = Math.min(24, frames.length, targetRows??Math.ceil(duration / 8));
  const targets=Array.from({length:count-1},(_,i)=>(i+1)*duration/count);
  const safeCuts=[...sentences.map(sentence=>sentence.window[1]),...targets]
    .filter(cut=>cut>0&&cut<duration&&!sentences.some(({window:[start,end]})=>start<cut&&end>cut));
  const boundaries=[0];
  // Preserve complete ASR sentences. Reserve distinct frames for all remaining rows when possible.
  if(targetRows) {
    const slots=new Map<number,number[]>();
    // A long sentence can cover every nominal target. Include other safe gaps between source frames.
    const gaps=frames.slice(1).map(({sample})=>sample.seconds)
      .filter(cut=>!sentences.some(({window:[a,b]})=>a<cut&&cut<b));
    for(const cut of [...safeCuts,...gaps]){
      const at=frames.findIndex(f=>f.sample.seconds>=cut);
      if(at>0)slots.set(at,[...slots.get(at)??[],cut]);
    }
    // If whole-sentence slots cannot cover all rows, use the nearest distinct frame boundaries.
    if(slots.size<targets.length){
      slots.clear();
      for(const [index,{sample}] of frames.entries()){
        if(index>0&&sample.seconds>frames[index-1].sample.seconds)slots.set(index,[sample.seconds]);
      }
    }
    let choices=[...slots.keys()].sort((a,b)=>a-b);
    for(const [index,target] of targets.entries()){
      if(!choices.length)break;
      const candidates=choices.slice(0,Math.max(1,choices.length-targets.length+index+1));
      const best=candidates.flatMap(key=>slots.get(key)!.map(cut=>({key,cut})))
        .sort((a,b)=>Math.abs(a.cut-target)-Math.abs(b.cut-target))[0];
      boundaries.push(best.cut);
      choices=choices.filter(k=>k>best.key);
    }
  }
  for(const target of targetRows?[]:targets){
    const start=boundaries.at(-1)!;
    const first=frames.find(({sample})=>sample.seconds>=start)!;
    const cut=safeCuts.filter(cut=>cut>first.sample.seconds&&cut<=frames.at(-1)!.sample.seconds)
      .sort((a,b)=>Math.abs(a-target)-Math.abs(b-target))[0];
    if(cut!==undefined)boundaries.push(cut);
  }
  boundaries.push(duration);
  return boundaries.slice(1).map((end,index)=>{
    const range:V2Window=[boundaries[index],end];
    const inside=frames.filter(({sample})=>sample.seconds>=range[0]&&sample.seconds<end);
    return {id:(targetRows?'S':'R')+(index+1),range,frames:representativeFrames(inside,range,index===0,unusableIds),
      sentences:singleTrack?.inRow(range,index)??sentences.filter(({window})=>window[0]>=range[0]&&window[1]<=end),
      uncertain:unavailable.some(window=>speechOverlaps(window,range))};
  });
}
