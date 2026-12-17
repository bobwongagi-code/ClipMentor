import type {SourceWord} from '../../shared/clipmentor-asr';
import type {V2Sentence} from './v2-source-sentences';

export interface ReviewedReplayEnd {group: number; seconds: number}

// Read delivery times only from a group's playback instruction. A later quote or
// example in the same opinion can name unrelated times.
export function reviewedReplayEnd(opinion: string): number | undefined {
  const time = String.raw`(?:\d+:)?\d+(?:\.\d+)?`;
  const separator = String.raw`\s*(?:秒|s)?\s*[-–—~～至到]\s*`;
  const unit = String.raw`\s*(?:秒|s\b|(?=\s*(?:$|[。，；;！!])))`;
  const target = '(?:延长至|延长到|延至|延到|缩短至|缩短到|截至|截到|收在|结束于|收尾于)';
  const setting = '(?:改为|改成|改到|调整为|设为|定为|为|[：:])';
  const end = String.raw`(?:终点|结束时间|结束点)\s*${setting}?`;
  const readEnd = new RegExp(String.raw`(?:${target}|${end})\s*(?:${time}${separator})?(${time})${unit}`, 'giu');
  const readWindow = new RegExp(String.raw`(?:(?:回放窗?|原片选段)\s*${setting}?|${setting})\s*${time}${separator}(${time})${unit}`, 'giu');
  const bareRange = new RegExp(String.raw`^\s*${time}${separator}(${time})\s*(?:秒|s)?\s*$`, 'iu');
  const seconds = (match: RegExpMatchArray) => match[1].split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
  const values = opinion.split(/[。；;\n]/u).flatMap(clause => {
    const explicit = [...clause.matchAll(readEnd)];
    if (explicit.length) return explicit.map(seconds);
    const bare = clause.match(bareRange);
    return bare ? [seconds(bare)] : [...clause.matchAll(readWindow)].map(seconds);
  });
  const unique = [...new Set(values)];
  if (unique.length > 1) throw Error('同组回放意见包含多个终点，请指定一个结束时间。');
  return unique[0];
}

export function sentenceThrough(sentence: V2Sentence, end: number, words: SourceWord[], start = 0): V2Sentence | undefined {
  const [first, last] = sentence.window;
  if (start <= first && end >= last) return sentence;
  const from = Math.max(first, start), to = Math.min(last, end);
  const included = words.filter(word => word.start_seconds >= from && word.end_seconds <= to);
  if (!included.length) return undefined;
  return {...sentence, window:[included[0].start_seconds, included[included.length - 1].end_seconds],
    text:included.map(word => word.text).join(' ').replace(/\s+([.,!?;:])/gu, '$1')};
}
