import {narrationWordsPerSecond, safeMaxNarrationWords} from '../../shared/clipmentor-picture-capacity';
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

export const replayFrameStart = (seconds:number, fps:number) => Math.floor(seconds * fps + 1e-7) / fps;

export function modelReplayStartCut(words:readonly V2Sentence[], sentence:readonly [number,number], start:number, fps:number) {
  let nearest:number | undefined;
  let match:number | undefined;
  for (const {window:[wordStart]} of words) {
    if (wordStart < sentence[0] || wordStart >= sentence[1]) continue;
    const distance = Math.abs(start - wordStart);
    if (nearest === undefined || distance < Math.abs(start - nearest)) nearest = wordStart;
    // Snapping moves the start earlier. Only decimal rounding can move it past the word.
    if (start <= wordStart + earlyRoundingSeconds && wordStart - start < 1 / fps + earlyRoundingSeconds) {
      if (replayFrameStart(wordStart, fps) === start) {
        match = wordStart;
        break;
      }
      if (match === undefined || distance < Math.abs(start - match)) match = wordStart;
    }
  }
  if (nearest === undefined) return {outcome:'no_word_anchor' as const, start:sentence[0]};
  const deltaMs = Math.round((start - (match ?? nearest)) * 1e6) / 1000;
  if (match === undefined) return {outcome:'word_miss' as const, start:sentence[0], deltaMs};
  return {outcome:'word_hit' as const, start:match, deltaMs};
}

export function modelReplayCut(words:readonly V2Sentence[], sentence:readonly [number,number], end:number, fps:number) {
  const inSentence = words.filter(({window:[,stop]}) => stop > sentence[0] && stop <= sentence[1])
    .sort((a,b) => a.window[0] - b.window[0]);
  if (!inSentence.length) return {outcome:'no_word_anchor' as const, stop:sentence[1]};
  const deltaMs = (tail:number) => Math.round((end - tail) * 1e6) / 1000;
  let nearest = inSentence[0].window[1];
  let match:number | undefined;
  let insideWord = false;
  for (const {window:[wordStart, wordEnd]} of inSentence) {
    if (wordStart < end && end < wordEnd - earlyRoundingSeconds) insideWord = true;
    const distance = Math.abs(end - wordEnd);
    if (distance < Math.abs(end - nearest)) nearest = wordEnd;
    if (end >= wordEnd - earlyRoundingSeconds && end < wordEnd + 1 / fps
      && (match === undefined || distance < Math.abs(end - match))) match = wordEnd;
  }
  // A reviewed cut may already be the frame immediately after a word ends.
  // Only extend that tolerance to longer gaps when no word contains the cut.
  if (!insideWord) {
    const next = inSentence.findIndex(({window:[start]},i) => i > 0 && inSentence[i-1].window[1] <= end && end <= start);
    if (next > 0) {
      const prevEnd = inSentence[next-1].window[1], nextStart = inSentence[next].window[0];
      const stop = Math.ceil(end * fps) / fps <= nextStart ? end : Math.max(prevEnd, Math.floor(nextStart * fps) / fps);
      return {outcome:'word_hit' as const, stop, deltaMs:deltaMs(prevEnd)};
    }
  }
  if (match === undefined) return {outcome:'word_miss' as const, stop:sentence[1], deltaMs:deltaMs(nearest)};
  return {outcome:'word_hit' as const, stop:Math.max(end, match), deltaMs:deltaMs(match)};
}

type ReplayGroup = {replay_window:[number,number]; narration_ms:string; sentence_ids:readonly string[]};
export const valueRelations = ['new','deepen','substantiate','repeat'] as const;
export type ValueRelation = typeof valueRelations[number];
export type CandidateAnchors = {
  setup_anchor:string; turn_anchor:string; payoff_anchor:string; uses_scene:boolean; value_relation:ValueRelation;
};
type ReviewTurn = CandidateAnchors & {through_word?:string; window:readonly [number,number]; quote_window?:[number,number]};
type Coverage = 'missing' | 'partial' | 'complete' | 'duplicate';

// Coverage measures what can be seen or heard. Whether the narration teaches that value is a review decision.
export function valueCoverage(groups:readonly ReplayGroup[], words:V2Sentence[], sentences:V2Sentence[],
  turns:readonly ReviewTurn[]) {
  const speech = new Map([...words,...sentences].map(item => [item.id,item.window]));
  const wordIds = new Set(words.map(word => word.id));
  function citation(id:string, quote?:[number,number]) {
    const range = quote ?? speech.get(id);
    const matches = range ? sentences.filter(s => speechOverlaps(s.window,range)) : [];
    const splitWord = !quote && /^W\d+$/u.test(id) && wordIds.has(id) && matches.length > 1;
    return ({sentence_ids,replay_window:[from,to]}:ReplayGroup) => {
      const cites = (s:V2Sentence) => sentence_ids.includes(s.id);
      if (splitWord && range && from <= range[0] && to >= range[1]) return matches.some(cites);
      return matches.every(cites);
    };
  }
  return turns.map(turn => {
    const {setup_anchor,turn_anchor,payoff_anchor,value_relation,uses_scene} = turn;
    const [start,end] = turn.window;
    const payoff = turn.quote_window ?? speech.get(payoff_anchor);
    const [first,last] = payoff ?? [end,end];
    const reply = citation(payoff_anchor,turn.quote_window);
    const cited = [citation(setup_anchor),citation(turn_anchor),reply];
    const complete_groups:number[] = [];
    const partial_groups:number[] = [];
    const missing_quote_groups:number[] = [];
    const reply_groups:number[] = [];
    for (const [i,group] of groups.entries()) {
      const [from,to] = group.replay_window;
      // A cut at a word end includes it. A frame exactly at the cut belongs to the next group.
      if (to <= start || (payoff ? from >= end : from > end)) continue;
      const hasReply = from <= first + earlyRoundingSeconds && to > first
        && to + (payoff ? earlyRoundingSeconds : 0) >= last;
      if (hasReply && reply(group)) reply_groups.push(i+1);
      if (from > start + earlyRoundingSeconds || !hasReply) partial_groups.push(i+1);
      else if (!cited.every(check => check(group))) missing_quote_groups.push(i+1);
      else complete_groups.push(i+1);
    }
    let coverage:Coverage = 'missing';
    if (complete_groups.length > 1) coverage = 'duplicate';
    else if (complete_groups.length) coverage = 'complete';
    else if (partial_groups.length || missing_quote_groups.length) coverage = 'partial';
    return {setup_anchor,turn_anchor,payoff_anchor,value_relation,uses_scene,coverage,
      complete_groups,partial_groups,reply_groups,missing_quote_groups};
  });
}

// A continuation may complete the previous group's point without costing another teaching slot.
// Offer it only when the existing single window can grow without borrowing another group's evidence.
function mergeOption(index:number, turn:ReviewTurn, coverage:ReturnType<typeof valueCoverage>,
  groups:readonly ReplayGroup[], sentences:V2Sentence[], locked:readonly number[]) {
  if (!index || coverage[index].reply_groups.length) return;
  const prior = coverage[index-1];
  if (prior.coverage !== 'complete' || prior.value_relation === 'repeat') return;
  const groupNumber = prior.complete_groups[0];
  const group = groups[groupNumber-1];
  const next = groups[groupNumber];
  const [start,end] = turn.window;
  if (locked.includes(groupNumber-1) || start < group.replay_window[0] || end <= group.replay_window[1]) return;
  const endsOnFrame = !turn.quote_window && turn.payoff_anchor.startsWith('F');
  if (next && (end > next.replay_window[0] || endsOnFrame && end === next.replay_window[0])) return;
  const first = sentences.findIndex(s => s.id === group.sentence_ids[0]);
  if (first < 0 || group.sentence_ids.some((id,i) => sentences[first+i]?.id !== id)) return;
  const extra = sentences.slice(first+group.sentence_ids.length).filter(s => s.window[0] < end);
  if (extra.some(s => s.window[1] <= start) || group.sentence_ids.length + extra.length > 5) return;
  return {group:groupNumber,include_through:turn.through_word ?? turn.payoff_anchor,
    sentence_ids:[...group.sentence_ids,...extra.map(s=>s.id)]};
}

// Present the actual passage next to each uncovered claim, not just a pointer into the full word list.
export function valueGaps(turns:readonly (ReviewTurn & {candidate_id:string})[],
  coverage:ReturnType<typeof valueCoverage>, words:V2Sentence[], sentences:V2Sentence[],
  groups:readonly ReplayGroup[], locked:readonly number[],
  video?:{frames:readonly {id:string;seconds:number}[]; fps:number}) {
  return turns.flatMap((turn,index) => {
    const {coverage:state,value_relation,reply_groups} = coverage[index];
    if (value_relation === 'repeat' || state === 'complete' || state === 'duplicate') return [];
    const [start,end] = turn.window;
    const passage = words.filter(w => w.window[0] >= start && w.window[1] <= end);
    const sentence_ids = sentences.filter(s => s.window[0] < end && s.window[1] > start).map(s => s.id);
    const merge = mergeOption(index,turn,coverage,groups,sentences,locked);
    // A frame anchor can precede the end of its enclosing word. Use the frame's own timestamp.
    const frame = video?.frames.find(f=>f.id===turn.payoff_anchor);
    const boundary = frame && video && !groups.some(({replay_window:[a,b]})=>a<=frame.seconds && frame.seconds<b)
      ? coverage[index].partial_groups.find(n=>{
        const stop = groups[n-1].replay_window[1];
        return !locked.includes(n-1) && stop<=frame.seconds && frame.seconds<=stop+1/video.fps;
      }) : undefined;
    const hint = boundary && frame && `未覆盖边界帧 ${frame.id} (${frame.seconds.toFixed(3)}s)，`
      + `G${boundary} 止于 ${groups[boundary-1].replay_window[1].toFixed(3)}s（右开不包含）。保留此卖点时终点须越过该帧，勿截断原话。`;
    return [{candidate_id:turn.candidate_id,value_relation,window:turn.window,reply_groups,
      ...(hint ? {boundary_frame:hint} : {}),
      ...(merge ? {merge_into_existing_group:merge} : {}),
      payoff_anchor:turn.payoff_anchor,sentence_ids,quote:passage.map(w=>w.text).join(' ')}];
  });
}

export const narrationWordLimit=60;
export function narrationWindow([start,end]:readonly [number,number]) {
  const window_seconds = end - start;
  const min_words = window_seconds < 3.5 ? Math.min(7,Math.max(4,Math.floor(window_seconds*1.8))) : 7;
  return {window_seconds,min_words};
}

export function windowBudget(window:readonly [number,number]) {
  const {window_seconds,min_words}=narrationWindow(window);
  const safe_max_words = Math.max(min_words,Math.min(narrationWordLimit,safeMaxNarrationWords(window_seconds)));
  return {window_seconds,min_words,safe_max_words};
}

export const narrationWords = (text:string) => text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;

export function estimateLongestCut(groups:readonly ReplayGroup[], opening:string, endings:string[]) {
  const replay = groups.reduce((n,g) => n + g.replay_window[1] - g.replay_window[0],0);
  const narration = narrationWords(opening) + groups.reduce((n,g) => n + narrationWords(g.narration_ms),0);
  return replay + (narration + Math.max(...endings.map(narrationWords))) / narrationWordsPerSecond;
}

export function reviewReplayContext(groups:readonly ReplayGroup[], words:V2Sentence[], sentences:V2Sentence[],
  opening:string, endings:string[], turns:readonly ReviewTurn[]) {
  return {
    longest_estimated_seconds: Math.ceil(estimateLongestCut(groups,opening,endings)),
    turn_coverage:valueCoverage(groups,words,sentences,turns),
    cuts:groups.map(({replay_window,sentence_ids,narration_ms},i) => {
      const [start,end] = replay_window;
      const narration_words = narrationWords(narration_ms);
      const nextSentence = sentences.find(s => s.window[0] >= end - 0.05);
      const through = nextSentence?.window[1] ?? sentences.at(-1)?.window[1] ?? end;
      const previousEnd = i ? groups[i-1].replay_window[1] : start;
      return {
        ...narrationWindow(replay_window), narration_words,
        shared_sentence_ids:i ? sentence_ids.filter(id => groups[i-1].sentence_ids.includes(id)) : [],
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

// A same-meaning aside cannot extend the preceding candidate. A merged next value keeps its own window.
export function exchangeBoundary(gap:NonNullable<ReturnType<typeof unreadExchange>>, words:V2Sentence[],
  turns:readonly Pick<ReviewTurn,'window'|'payoff_anchor'|'quote_window'>[], quote:string,
  source:{frames:readonly {id:string;seconds:number}[];transcription:Pick<SourceTranscription,'fps'|'words'|'conflicts'>}) {
  const [start,end]=gap.previous;
  const candidates=words.filter(w=>w.window[0]>=start && w.window[1]<=end);
  const last=candidates.at(-1);
  if (!last) return;
  const excerpt=locateExchangePayoff(candidates,quote);
  const stop=last.window[1];
  const next=Math.min(...turns.map(t=>t.window[0]).filter(from=>from>end));
  const closing_quote=excerpt?.window[1]===stop ? excerpt.text : last.text;
  // A visual payoff in the silence after the last word still belongs to the preceding turn.
  // Only its registered frame may move the exclusive cut, never into the aside or another turn.
  const {fps,words:tokens,conflicts}=source.transcription;
  const prior=turns.find(t=>t.window===gap.previous);
  const frame=prior && !prior.quote_window && source.frames.find(f=>f.id===prior.payoff_anchor && f.seconds===end);
  const exclusive=(Math.floor(end*fps+1e-7)+1)/fps;
  const frameEnd=frame && exclusive<=next && exclusive<=gap.range[1]
    && !tokens.some(w=>w.start_seconds<exclusive && w.end_seconds>stop)
    && !conflicts.some(c=>speechOverlaps([stop,exclusive],c.range_seconds)) ? exclusive : undefined;
  return {start,stop,frameEnd,next,closing_quote,candidates};
}

export function sameMeaningEnd(edge:ReturnType<typeof exchangeBoundary>, [from,to]:readonly [number,number],fps:number) {
  if (!edge || from>=edge.stop || to<=edge.start || to>edge.next+1/fps) return;
  // Honour an intentionally earlier cut, snapping a mid-word timestamp to that word's end.
  if (to>=edge.stop-earlyRoundingSeconds) return edge.frameEnd ?? edge.stop;
  const word=edge.candidates.find(w=>w.window[0]<to && w.window[1]>=to-earlyRoundingSeconds)
    ?? edge.candidates.findLast(w=>w.window[1]<=to);
  return word?.window[1];
}
