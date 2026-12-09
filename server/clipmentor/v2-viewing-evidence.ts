import type {SourceTranscription, SourceWord} from '../../shared/clipmentor-asr';
import {speechOverlaps, type V2Sentence} from './v2-source-sentences';

// Provider display text supplies spelling. Only complete words with matching timestamp tokens receive anchors.
function alignedWords(sentence:SourceWord, tokens:SourceWord[]):SourceWord[] {
  const letters = (value:string) => value.replace(/[^\p{L}\p{N}]/gu,'');
  const timed = tokens.filter(t => t.start_seconds >= sentence.start_seconds && t.end_seconds <= sentence.end_seconds
    && letters(t.text));
  const result:SourceWord[] = [];
  let index = 0;
  for (const text of sentence.text.split(/\s+/u)) {
    const word = letters(text);
    if (!word) continue;
    const first = timed[index];
    let joined = '';
    while (index < timed.length && joined.length < word.length) joined += letters(timed[index++].text);
    if (joined !== word) return [];
    result.push({text,start_seconds:first.start_seconds,end_seconds:timed[index-1].end_seconds});
  }
  return index === timed.length ? result : [];
}

export function viewingWords(asr:SourceTranscription):V2Sentence[] {
  const result:V2Sentence[] = [];
  for (const chunk of asr.chunks) {
    for (const sentence of chunk.display_sentences ?? []) {
      for (const word of alignedWords(sentence,asr.words)) {
        const window:[number,number] = [word.start_seconds,word.end_seconds];
        if (window[0] < (result.at(-1)?.window[1] ?? 0) ||
            asr.conflicts.some(conflict => speechOverlaps(window,conflict.range_seconds))) continue;
        result.push({id:'W'+(result.length+1),window,text:word.text});
      }
    }
  }
  return result;
}

export function reviewReplayContext(groups:readonly {replay_window:[number,number]; narration_ms:string}[],
  words:V2Sentence[], sentences:V2Sentence[], opening:string, endings:string[],
  turns:readonly {window:readonly [number,number]; payoff_anchor:string}[]) {
  const count = (text:string) => text.trim().split(/\s+/u).filter(Boolean).length;
  const replay = groups.reduce((n,g) => n + g.replay_window[1] - g.replay_window[0],0);
  const narration = count(opening) + groups.reduce((n,g) => n + count(g.narration_ms),0);
  return {
    // The longer cut includes one audience-specific ending. Measured audio remains authoritative downstream.
    longest_estimated_seconds: Math.ceil(replay + (narration + Math.max(...endings.map(count))) / 2.5),
    cuts:groups.map(({replay_window:[start,end]},i) => {
      const nextSentence = sentences.find(s => s.window[0] >= end - 0.05);
      const through = nextSentence?.window[1] ?? sentences.at(-1)?.window[1] ?? end;
      const previousEnd = i ? groups[i-1].replay_window[1] : start;
      return {
        cut_before_payoff:turns.filter(t => start <= t.window[0] && t.window[0] < end && end < t.window[1]).map(t=>t.payoff_anchor),
        previous_overlap_seconds:Math.max(0,Math.min(previousEnd,end)-start),
        last_words:words.filter(w => w.window[0] >= start && w.window[1] <= end).slice(-8),
        following_words:words.filter(w => w.window[1] > end && w.window[0] < through),
      };
    }),
  };
}

// Re-listen to a complete source utterance the notes skipped before starting the next teaching point.
export function unreadExchange(turns:readonly {window:readonly [number,number]}[], sentences:V2Sentence[], words:V2Sentence[]) {
  const ordered = [...turns].sort((a,b)=>a.window[0]-b.window[0]);
  let heardThrough = 0;
  for (const [index,turn] of ordered.entries()) {
    const skipped = sentences.find(s => s.window[0] >= heardThrough && s.window[1] <= turn.window[0]);
    if (index > 0 && skipped) {
      const range:[number,number] = [heardThrough,skipped.window[1]];
      return {range, sentence_id:skipped.id,
        speech:words.filter(w=>w.window[0]>=range[0] && w.window[1]<=range[1]).map(w=>w.text).join(' ') || skipped.text};
    }
    heardThrough = Math.max(heardThrough,turn.window[1]);
  }
}
