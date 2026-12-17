import {narrationWordsPerSecond as wordsPerSecond} from '../../shared/clipmentor-picture-capacity';
import type {ValueCandidate} from './v2-viewing-notes';
import type {V2Sentence} from './v2-source-sentences';

type Span = {ids:string[]; sentence_ids:string[]; start:number; end:number; uses_scene:boolean};
type Plan = {spans:Span[]; primary:number; details:number; seconds:number; overlap:number};

// Prefer coverage first. Where the same sentence would replay twice, use a single source window.
function compare(a:Plan,b:Plan) {
  return a.primary-b.primary || a.details-b.details
    || Math.min(2,a.spans.length)-Math.min(2,b.spans.length)
    || b.overlap-a.overlap || a.spans.length-b.spans.length || b.seconds-a.seconds;
}

// At most eight observations. Compare feasible consecutive passages, without scoring scene or camera style.
// Estimate 25 words for each main explanation and the ending, plus 10 per joined point.
const baseWords = 25;
const extensionSeconds = 15;
export function selectValues(turns:ValueCandidate[], sentences:V2Sentence[], fps:number, opening:string) {
  const through = (t:ValueCandidate) => t.window[1] + (t.payoff_anchor.startsWith('F') && !t.through_word ? 1/fps : 0);
  const ordered = turns.filter(t=>t.priority !== 'C').sort((a,b)=>a.window[0]-b.window[0]);
  const overhead = (opening.trim().split(/\s+/u).length+baseWords)/wordsPerSecond;
  const empty:Plan = {spans:[],primary:0,details:0,seconds:0,overlap:0};
  let best = empty;
  function search(at:number, plan:Plan) {
    if (compare(plan,best)>0) best = plan;
    if (at === ordered.length || plan.spans.length === 5) return;
    search(at+1,plan);
    for (let stop=at+1; stop<=ordered.length; stop++) {
      const words = baseWords + 10*(stop-at-1);
      if (words>45) break;
      const batch = ordered.slice(at,stop);
      const core = batch.filter(t=>t.priority==='A');
      if (!core.length) continue;
      const end = Math.max(...batch.map(through));
      const cited = sentences.filter(s=>s.window[1]>batch[0].window[0] && s.window[0]<end);
      if (!cited.length || cited.length>5) continue;
      const start = Math.min(batch[0].window[0],cited[0].window[0]);
      const length = end-start;
      const coreStart = sentences.find(s=>s.window[1]>core[0].window[0])?.window[0] ?? core[0].window[0];
      const extra = length-(Math.max(...core.map(through))-Math.min(coreStart,core[0].window[0]));
      // A supplement must fit an existing explanation. Never join across an unrelated sentence.
      if (batch.length>core.length && extra>extensionSeconds) continue;
      if (batch.length>1 && cited.some(s=>!batch.some(t=>s.window[0]<through(t) && s.window[1]>t.window[0]))) continue;
      const span = {ids:batch.map(t=>t.candidate_id),sentence_ids:cited.map(s=>s.id),start,end,uses_scene:batch.some(t=>t.uses_scene)};
      const seconds = plan.seconds+length+words/wordsPerSecond;
      if (seconds+overhead+(plan.spans.length ? 0 : baseWords/wordsPerSecond)>180) continue;
      const priorEnd = Math.max(0,...plan.spans.map(s=>s.end));
      const overlap = plan.overlap + Math.max(0, Math.min(priorEnd,end)-start);
      search(stop,{spans:[...plan.spans,span],primary:plan.primary+core.length,
        details:plan.details+batch.length-core.length,seconds,overlap});
    }
  }
  search(0,empty);
  return best.spans;
}
