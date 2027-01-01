import type {SourceTranscription, SourceWord} from '../../shared/clipmentor-asr';

export type V2Window = [number, number];
export type V2Sentence = {id: string; window: V2Window; text: string};
export const speechOverlaps = ([start,end]:V2Window,[left,right]:V2Window) => start<right&&end>left;

// Use raw display spacing only. Even a single punctuation or spelling difference invalidates the map.
function displaySpacing(asr: SourceTranscription) {
  const raw = asr.chunks.flatMap(chunk => chunk.display_sentences ?? []).map(s => s.text).join(' ');
  const compact = (text: string) => text.replace(/\s/gu, '');
  if (!raw || compact(raw) !== compact(asr.words.map(w => w.text).join(''))) return;
  const spaces = new Set<number>();
  let offset = 0;
  for (const token of raw.split(/\s+/u)) {
    offset += token.length;
    spaces.add(offset);
  }
  return (words: SourceWord[], sentences: V2Sentence[]) => {
    const first = asr.words.indexOf(words[0]);
    if (words.some((word, i) => word !== asr.words[first + i])) return sentences;
    let position = compact(asr.words.slice(0, first).map(w => w.text).join('')).length;
    return sentences.map(sentence => ({...sentence, text: sentence.text.replace(/\s+|\S+/gu, token => {
      if (/^\s/u.test(token)) return spaces.has(position) ? ' ' : '';
      position += token.length;
      return token;
    })}));
  };
}

/** V3 uses word timing. A fallback frame cut can bisect a word: assign it once
 * by midpoint and bind only the part of its time range inside that row. */
export function v3StoryboardSpeech(asr: SourceTranscription) {
  const unavailable = asr.conflicts.map(conflict => conflict.range_seconds);
  const sentences = v2SourceSentences(asr.words, asr.duration_seconds);
  const align = displaySpacing(asr);
  function inRow([start, end]: V2Window, index: number) {
    const words = asr.words.filter(word => {
      const middle = (word.start_seconds + Math.min(word.end_seconds, asr.duration_seconds)) / 2;
      return middle >= start && middle < end && !unavailable.some(range =>
        speechOverlaps(range, [word.start_seconds, word.end_seconds]));
    });
    if (!words.length) return [];
    const timed = words.map(word => ({...word, start_seconds: Math.max(start, word.start_seconds), end_seconds: Math.min(end, word.end_seconds)}));
    const parts = v2SourceSentences(timed, end);
    return (align?.(words, parts) ?? parts).map(sentence => ({...sentence, id: `S${index + 1}-${sentence.id}`}));
  }
  return {sentences, unavailable, inRow};
}

export function verifiedStoryboardSpeech(asr:SourceTranscription) {
  const candidates=storyboardSourceSentences(asr);
  const unavailable=asr.conflicts.map(conflict=>conflict.range_seconds);
  const sentences:V2Sentence[]=[];
  const disputed=new Set<string>();
  const repeated=new Set<string>();
  for(const [index,sentence] of candidates.entries()){
    if(unavailable.some(range=>speechOverlaps(sentence.window,range)))disputed.add(sentence.id);
    for(const prior of candidates.slice(0,index)){
      if(!speechOverlaps(sentence.window,prior.window))continue;
      if(prior.text===sentence.text){
        repeated.add(sentence.id);
        if(disputed.has(sentence.id)||disputed.has(prior.id)){
          disputed.add(sentence.id);
          disputed.add(prior.id);
        }
      }else{
        disputed.add(sentence.id);
        disputed.add(prior.id);
      }
    }
  }
  for(const sentence of candidates){
    if(disputed.has(sentence.id))unavailable.push(sentence.window);
    else if(!repeated.has(sentence.id))sentences.push(sentence);
  }
  return {sentences,unavailable};
}

export function storyboardSourceSentences(asr:SourceTranscription):V2Sentence[] {
  if(!asr.chunks.length||asr.chunks.some(chunk=>!chunk.display_sentences?.length))
    throw Error('storyboard_document_v2_surface_transcript_missing');
  const sentences=asr.chunks.flatMap((chunk,index)=>{
    const prior=asr.chunks[index-1], next=asr.chunks[index+1];
    const start=prior?(chunk.offset_seconds+prior.end_seconds)/2:0;
    const end=next?(next.offset_seconds+chunk.end_seconds)/2:asr.duration_seconds;
    return chunk.display_sentences!.map((sentence,i)=>{
      // A final ASR timestamp rounded to hundredths may exceed the media clock by half a tick.
      if (sentence.end_seconds<=asr.duration_seconds) return sentence;
      if (next || i!==chunk.display_sentences!.length-1 || sentence.start_seconds>=asr.duration_seconds
        || sentence.end_seconds>asr.duration_seconds+0.005) throw Error('storyboard_document_v2_sentence_binding_changed');
      return {...sentence,end_seconds:asr.duration_seconds};
    }).filter(sentence=>{
      const middle=(sentence.start_seconds+sentence.end_seconds)/2;
      return middle>=start&&middle<end;
    });
  });
  const spelling:Record<string,string>={dischase:'discharge',lembab:'lembap'};
  return sentences.map(({text,start_seconds,end_seconds},index)=>({
    id:'C'+(index+1),window:[start_seconds,end_seconds],
    text:text.replace(/\b(?:dischase|lembab)\b/giu,word=>{
      const normalized=spelling[word.toLowerCase()];
      return /^[A-Z]/u.test(word)?normalized[0].toUpperCase()+normalized.slice(1):normalized;
    }),
  }));
}

export function v2SourceSentences(words: SourceWord[], duration: number): V2Sentence[] {
  const result: V2Sentence[] = [];
  let part: SourceWord[] = [];
  function flush() {
    if (!part.length) return;
    const start = part[0].start_seconds;
    const end = Math.min(duration, Math.max(...part.map(word => word.end_seconds)));
    if (end > start) result.push({
      id: 'S' + String(result.length + 1).padStart(2, '0'), window: [start, end],
      text: part.map(word => word.text).join(' ').replace(/\s+([.,!?;:])/gu, '$1'),
    });
    part = [];
  }
  for (const word of words) {
    if (word.start_seconds >= duration) break;
    const last = part.at(-1);
    if (last && (word.start_seconds - last.end_seconds >= 0.75 || part.length >= 38)) flush();
    part.push(word);
    if (/[.!?。！？]$/u.test(word.text) && part.length >= 3) flush();
  }
  flush();
  if (!result.length) throw Error('blueprint_source_speech_missing');
  return result;
}
