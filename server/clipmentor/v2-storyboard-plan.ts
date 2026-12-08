import type {StoryboardFrameSample} from './storyboard-frame-samples';
import type {V2DossierFacts, V2SourceFrame} from './v2-source-dossier';
import {speechOverlaps, verifiedStoryboardSpeech, type V2Sentence, type V2Window} from './v2-source-sentences';

type SampledFrame = V2SourceFrame & {sample:StoryboardFrameSample};
type StoryboardRow = {id:string; range:V2Window; frames:SampledFrame[]; sentences:V2Sentence[]; uncertain:boolean};
export type V2StoryboardPlan = readonly StoryboardRow[];
export type V2StoryboardShot = {id:string; frame_ids:string[]; shot_ms:string};
export type V2Storyboard = {rows:V2StoryboardPlan; shots:V2StoryboardShot[]};

export function sameStoryboardFrameIds(first: readonly string[], second: readonly string[]) {
  return first.length === second.length && first.every((id, index) => id === second[index]);
}

function representativeFrames(inside: SampledFrame[], [start, end]: V2Window, opening: boolean) {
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

export function planV2Storyboard(dossier: Pick<V2DossierFacts, 'transcription' | 'frames'>): V2StoryboardPlan {
  const {duration_seconds:duration}=dossier.transcription;
  const frames=dossier.frames.filter((frame):frame is SampledFrame=>!!frame.sample&&frame.sample.seconds>=0
    &&frame.sample.seconds<duration).sort((a,b)=>a.sample.pts-b.sample.pts);
  if (!frames.length) throw Error('storyboard_document_v2_frames_missing');
  const {sentences,unavailable}=verifiedStoryboardSpeech(dossier.transcription);
  const count = Math.min(24, frames.length, Math.ceil(duration / 8));
  const targets=Array.from({length:count-1},(_,i)=>(i+1)*duration/count);
  const safeCuts=[...sentences.map(sentence=>sentence.window[1]),...targets]
    .filter(cut=>cut>0&&cut<duration&&!sentences.some(({window:[start,end]})=>start<cut&&end>cut));
  const boundaries=[0];
  for(const target of targets){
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
    return {id:'R'+(index+1),range,frames:representativeFrames(inside,range,index===0),
      sentences:sentences.filter(({window})=>window[0]>=range[0]&&window[1]<=end),
      uncertain:unavailable.some(window=>speechOverlaps(window,range))};
  });
}
