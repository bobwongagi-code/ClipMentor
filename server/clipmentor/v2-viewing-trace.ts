import type {GeminiChannelHealth, GeminiChannelSignal} from './v2-circuit-breaker';
import type {StageTrace} from './v2-model-request';
import type {StreamMetrics, V2PayloadError} from './v2-model-response';
import type {BlueprintRequest} from './production-types';
import type {ValueDecision, ValueRecord} from './v2-value-decisions';
import type {CandidateAnchors, valueCoverage} from './v2-viewing-evidence';
import {AsyncLocalStorage} from 'node:async_hooks';
import {randomUUID} from 'node:crypto';

const scope = new AsyncLocalStorage<{taskId:string; runId:string}>();

export function withViewingTrace<T>(taskId:string, run:()=>T):T {
  return scope.run({taskId,runId:randomUUID()},run);
}

type ReviewVerdict = 'retain' | 'revise' | 'unknown';
type ReviewReason = 'timeout' | 'http_5xx' | 'request_failed' | 'invalid_response' | 'storyboard_rejected' | 'validation_errors'
  | 'visual_plan_rejected' | 'visual_check_failed' | 'initial_invalid';
type ReviewObservation = {verdict:ReviewVerdict; reason:ReviewReason};

type TraceEvent =
  | {stage:'stage_trace';entry:StageTrace[number]}
  | {stage:'review_rejection';candidate:string[];draft:string[]}
  | {stage:'review_result'; verdict:ReviewVerdict; outcome:'retained'|'revised'|'kept_initial'|'failed'; reason?:ReviewReason}
  | {stage:'replay_start'; phase:'draft'|'review'; group:number; proposedStart:number; sentenceStart:number;
      outcome:'word_hit'|'word_miss'|'no_word_anchor'; deltaMs?:number}
  | {stage:'replay_end'; phase:'draft'|'review'; group:number; proposedEnd:number; sentenceEnd:number;
      outcome:'word_hit'|'word_miss'|'no_word_anchor'; deltaMs?:number}
  | {stage:'prepare'; route:'none'|'r2'|'inline_video'|'inline_audio'; durationMs:number; videoBytes?:number;
      audioBytes?:number; r2Ms?:number; reused?:boolean; readbackBytes?:number; reason?:string}
  | {stage:'value_coverage'; phase:'draft'|'final'; candidates:ReturnType<typeof valueCoverage>;
      decisions?:Array<Pick<ValueRecord,'candidate_id'|'priority'|'planned'|'result'> &
        Partial<Pick<ValueDecision,'decision'|'target_group'|'reason'>>>}
  | {stage:'notes_result'; outcome:'accepted'; candidates:CandidateAnchors[]; closingCta?:'none'|'plain'|'crafted'}
  | {stage:'notes_result'; outcome:'no_media'|'validation_rejected'|'request_failed'; reason?:string}
  | {stage:'polish_result'; outcome:'applied'|'kept_review'|'skipped'|'failed'; reason?:string;
      msEdits:number[]; zhEdits:number[]; diagnoses:string[]; angles?:string[]}
  | StreamMetrics & {stage:BlueprintRequest['phase']; phase:BlueprintRequest['phase']; modelVersion:string|null;
      channelHealth?:GeminiChannelHealth; channelSignal?:GeminiChannelSignal;
      requestId:string; attempt:number; route:BlueprintRequest['route'];
      jpegBytes:number; requestBytes:number; startedAt:string;
      payload?:V2PayloadError['diagnostic']; headersMs?:number; firstTextMs?:number; elapsedMs:number; status?:number; responseIds?:ReturnType<typeof responseTraceIds>; outcome:string};

export function logViewing(event:TraceEvent) {
  console.info('[clipmentor-viewing]',JSON.stringify({...scope.getStore(),...event}));
}

// Journal exactly the same provider, fallback reason and latency that appear in the backend log.
export function recordStageTrace(trace:StageTrace, entry:StageTrace[number]) {
  trace.push(entry);
  logViewing({stage:'stage_trace',entry});
}

export function logValueDecisions(values:ValueRecord[]) {
  const decisions = values.map(({candidate_id,priority,planned,choice,result}) => ({
    candidate_id,priority,planned,result,decision:choice?.decision,target_group:choice?.target_group,reason:choice?.reason,
  }));
  logViewing({stage:'value_coverage',phase:'final',candidates:values.map(item=>item.coverage),decisions});
}

export function safeResponseId(id:string, key:string) {
  return /^[a-zA-Z0-9._:-]{1,160}$/.test(id) && !id.includes(key)
    && !/^(?:Bearer|Basic|sk-|AIza|__OPENCHATCUT_URI__)/i.test(id);
}

export function responseTraceIds(headers:Headers, key:string) {
  const names = ['x-request-id','x-oneapi-request-id','cf-ray'] as const;
  const ids:Partial<Record<typeof names[number],string>> = {};
  for (const name of names) {
    const id = headers.get(name);
    if (id && safeResponseId(id,key)) ids[name] = id;
  }
  return ids;
}

// A storyboard-only recovery inherits a prior review. It has no new copy verdict to count.
export async function observeCopyReview<T extends {review:{status:'retained'|'revised'|'unavailable'}}>(
  storyboardOnly:boolean, run:(observation:ReviewObservation)=>Promise<T>,
):Promise<T> {
  const observation:ReviewObservation = {verdict:'unknown',reason:'request_failed'};
  let outcome:'retained'|'revised'|'kept_initial'|'failed' = 'failed';
  try {
    const result = await run(observation);
    outcome = result.review.status === 'unavailable' ? 'kept_initial' : result.review.status;
    return result;
  } finally {
    if (!storyboardOnly) logViewing({stage:'review_result',verdict:observation.verdict,outcome,
      reason:outcome === 'kept_initial' || outcome === 'failed' ? observation.reason : undefined});
  }
}
