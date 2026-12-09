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
        cut_before_payoff:turns.filter(t => t.window[0] < end && end < t.window[1]).map(t=>t.payoff_anchor),
        previous_overlap_seconds:Math.max(0,Math.min(previousEnd,end)-start),
        last_words:words.filter(w => w.window[0] >= start && w.window[1] <= end).slice(-8),
        following_words:words.filter(w => w.window[1] > end && w.window[0] < through),
      };
    }),
  };
}

// A response in the gap may start or finish inside a registered sentence. Only offer complete timed words.
export function unreadExchange(turns:readonly {window:readonly [number,number]}[], sentences:V2Sentence[], words:V2Sentence[]) {
  const ordered = [...turns].sort((a,b)=>a.window[0]-b.window[0]);
  let previous:readonly [number,number] | undefined;
  for (const {window} of ordered) {
    if (previous && previous[1] < window[0]) {
      const start = previous[1];
      const next = sentences.find(s => s.window[0] >= start);
      const range:[number,number] = [start,Math.min(window[0],next?.window[1] ?? window[0])];
      const anchors = words.filter(w => w.window[0] >= start && w.window[1] <= range[1]);
      if (anchors.length) return {range, words:anchors, previous};
    }
    if (!previous || window[1] > previous[1]) previous = window;
  }
}

// A quoted payoff must identify one occurrence in the gap. Ambiguous or invented quotes have no timestamp.
export function locateExchangePayoff(words:V2Sentence[], quote:string) {
  const tokens = (s:string) => s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const target = tokens(quote).join(' ');
  if (!target || quote === 'none') return;
  let match:V2Sentence | undefined;
  for (let start=0; start<words.length; start++) {
    let excerpt='';
    for (let end=start; end<words.length; end++) {
      excerpt = [excerpt,...tokens(words[end].text)].filter(Boolean).join(' ');
      if (excerpt === target) {
        if (match) return;
        match=words[end];
        break;
      }
      if (!target.startsWith(excerpt+' ')) break;
    }
  }
  return match;
}
