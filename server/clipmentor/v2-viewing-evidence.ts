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

// Model timestamps rounded to hundredths can precede the last audible word by half a hundredth.
const earlyRoundingSeconds = 0.005;

export function modelReplayCut(words:readonly V2Sentence[], sentence:readonly [number,number], end:number, fps:number) {
  let nearest:number | undefined;
  let match:number | undefined;
  for (const {window:[wordStart, wordEnd]} of words) {
    if (wordStart < sentence[0] || wordEnd > sentence[1]) continue;
    const distance = Math.abs(end - wordEnd);
    if (nearest === undefined || distance < Math.abs(end - nearest)) nearest = wordEnd;
    if (end >= wordEnd - earlyRoundingSeconds && end - wordEnd < 1 / fps
      && (match === undefined || distance < Math.abs(end - match))) match = wordEnd;
  }
  if (nearest === undefined) return {outcome:'no_word_anchor' as const, stop:sentence[1]};
  const deltaMs = Math.round((end - (match ?? nearest)) * 1e6) / 1000;
  if (match === undefined) return {outcome:'word_miss' as const, stop:sentence[1], deltaMs};
  return {outcome:'word_hit' as const, stop:Math.max(end, match), deltaMs};
}

type ReplayGroup = {replay_window:[number,number]; narration_ms:string; sentence_ids:readonly string[]};
type ReviewTurn = {
  turn_anchor:string; uses_scene:boolean; window:readonly [number,number];
  payoff_anchor:string; quote_window?:readonly [number,number];
};

export function reviewReplayContext(groups:readonly ReplayGroup[], words:V2Sentence[], sentences:V2Sentence[],
  opening:string, endings:string[], turns:readonly ReviewTurn[]) {
  const count = (text:string) => text.trim().split(/\s+/u).filter(Boolean).length;
  const replay = groups.reduce((n,g) => n + g.replay_window[1] - g.replay_window[0],0);
  const narration = count(opening) + groups.reduce((n,g) => n + count(g.narration_ms),0);
  return {
    // The longer cut includes one audience-specific ending. Measured audio remains authoritative downstream.
    longest_estimated_seconds: Math.ceil(replay + (narration + Math.max(...endings.map(count))) / 2.5),
    turn_coverage:turns.map(turn => {
      const anchor = turn.quote_window ?? words.find(w => w.id === turn.payoff_anchor)?.window
        ?? sentences.find(s => s.id === turn.payoff_anchor)?.window;
      const [first,last] = anchor ?? [turn.window[1],turn.window[1]];
      const cited = anchor && sentences.filter(s => speechOverlaps(s.window,[first,last]));
      const lead_in_groups:number[] = [];
      const reply_groups:number[] = [];
      const missing_quote_groups:number[] = [];
      for (const [i,group] of groups.entries()) {
        const [start,end] = group.replay_window;
        // Frames are instantaneous; a word or quote ending at the cut is fully audible.
        if (start <= first && end > first && end >= last) {
          if (cited?.some(s => !group.sentence_ids.includes(s.id))) missing_quote_groups.push(i+1);
          else reply_groups.push(i+1);
        } else if (start < first && end > turn.window[0] && end <= last) lead_in_groups.push(i+1);
      }
      return {turn_anchor:turn.turn_anchor,uses_scene:turn.uses_scene,payoff_anchor:turn.payoff_anchor,
        lead_in_groups,reply_groups,missing_quote_groups};
    }),
    cuts:groups.map(({replay_window:[start,end]},i) => {
      const nextSentence = sentences.find(s => s.window[0] >= end - 0.05);
      const through = nextSentence?.window[1] ?? sentences.at(-1)?.window[1] ?? end;
      const previousEnd = i ? groups[i-1].replay_window[1] : start;
      return {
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
        match={id:words[end].id,window:[words[start].window[0],words[end].window[1]],
          text:words.slice(start,end+1).map(w=>w.text).join(' ')};
        break;
      }
      if (!target.startsWith(excerpt+' ')) break;
    }
  }
  return match;
}
