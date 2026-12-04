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

/** Both existing voice hosts persist the same response provenance; no timing is inferred here. */
export function voiceAssetProvenance(result:{sha256?:string;subtitlePath?:string;subtitleBinding?:MinimaxSubtitleBinding},subtitleType?:string){
 return{
  ...(result.sha256?{sourceContentHash:result.sha256}:{}),
  props:{...(result.subtitlePath?{minimaxSubtitlePath:result.subtitlePath,minimaxSubtitleType:subtitleType??'sentence'}:{}),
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
