import type {SourceWord} from '../../shared/clipmentor-asr';

export type V2Window = [number, number];
export type V2Sentence = {id: string; window: V2Window; text: string};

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
