import {AsyncLocalStorage} from 'node:async_hooks';
import {randomUUID} from 'node:crypto';

const scope = new AsyncLocalStorage<{taskId:string; runId:string}>();

export function withViewingTrace<T>(taskId:string, run:()=>T):T {
  return scope.run({taskId,runId:randomUUID()},run);
}

type TraceEvent =
  | {stage:'prepare'; route:'none'|'r2'|'inline_video'|'inline_audio'; durationMs:number; videoBytes?:number;
      audioBytes?:number; r2Ms?:number; reused?:boolean; readbackBytes?:number; reason?:string}
  | {stage:'notes_result'; outcome:'accepted'|'no_media'|'validation_rejected'|'request_failed'; reason?:string}
  | {stage:'notes'|'draft'; requestId:string; attempt:number; route:'r2'|'inline_video'|'inline_audio'|'frames';
      listeningWindow?:readonly [number,number]; sentWindow?:{startOffset:string;endOffset:string}; jpegBytes:number; requestBytes:number; startedAt:string;
      headersMs?:number; elapsedMs:number; status?:number; responseIds?:ReturnType<typeof responseTraceIds>; outcome:string};

export function logViewing(event:TraceEvent) {
  console.info('[clipmentor-viewing]',JSON.stringify({...scope.getStore(),...event}));
}

export function responseTraceIds(headers:Headers, key:string) {
  const names = ['x-request-id','x-oneapi-request-id','cf-ray'] as const;
  const ids:Partial<Record<typeof names[number],string>> = {};
  for (const name of names) {
    const id = headers.get(name);
    if (id && /^[a-zA-Z0-9._:-]{1,160}$/.test(id) && !id.includes(key)
      && !/^(?:Bearer|Basic|sk-|__OPENCHATCUT_URI__)/i.test(id)) ids[name] = id;
  }
  return ids;
}
