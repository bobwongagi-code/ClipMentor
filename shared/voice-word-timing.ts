/** Provenance for a provider subtitle sidecar, not a second timeline or an approval. */
export interface MinimaxSubtitleBinding {
 version:1;
 provider:'minimax';
 subtitleType:'word';
 subtitlePath:string;
 subtitleSha256:string;
 audioSha256:string;
 textSha256:string;
 durationSeconds:number;
}

export interface SpeechWordClock {
 text:string;
 audioSha256:string;
 durationSeconds:number;
 starts:number[];
}

/** Both existing voice hosts persist the same response provenance; no timing is inferred here. */
export function voiceAssetProvenance(result:{sha256?:string;subtitlePath?:string;subtitleBinding?:MinimaxSubtitleBinding;wordClock?:SpeechWordClock},subtitleType?:string){
 return{
  ...(result.sha256?{sourceContentHash:result.sha256}:{}),
  props:{...(result.wordClock?{speechWordClock:result.wordClock}:{}),...(result.subtitlePath?{minimaxSubtitlePath:result.subtitlePath,minimaxSubtitleType:subtitleType??'sentence'}:{}),
   ...(result.subtitleBinding?{minimaxSubtitleBinding:result.subtitleBinding}:{})},
 };
}

/** Word indices must agree in the subtitle, playback window and review receipt. */
const TOKEN=/[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*|[^\s\p{P}]/gu;
export function voiceWordMatches(text:string) { return text.matchAll(TOKEN); }
export function voiceWords(text:string):string[] { return Array.from(voiceWordMatches(text.normalize('NFC')), match=>match[0]); }
export function reviewWords(text:string):string[] { return voiceWords(text).map(word=>word.toLowerCase()); }

const sentenceSegmenter=new Intl.Segmenter('ms',{granularity:'sentence'});
export function narrationSentences(text:string):string[] {
 return Array.from(sentenceSegmenter.segment(text),part=>part.segment.trim());
}

export const phraseSwitchKey='clipMentorPhraseSwitch';

/** Ask for word alignment with a new non-streaming MiniMax read. Explicit subtitle choices win. */
export function withWordTiming<T extends {provider?:unknown;stream?:unknown;subtitleEnable?:unknown;subtitleType?:unknown}>(request:T){
 return request.provider==='minimax'&&!request.stream&&request.subtitleEnable===undefined&&request.subtitleType===undefined
  ?{...request,subtitleEnable:true,subtitleType:'word' as const}:request;
}
