import {digestValue} from '../agent-runs/store-values';
import type {ProductionTask, StageContext} from './production-types';
import type {DraftCheckpoint, V2Blueprint, V2Generation} from './v2-blueprint-generator';
import type {StageTrace} from './v2-model-request';
import type {ViewingNotes} from './v2-viewing-notes';

// Bump when the observation schema or the interpretation of its anchors changes.
const schemaVersion = 1;
type Results = {
  notes?: ViewingNotes;
  draft?: DraftCheckpoint;
  polish?: {checkedBlueprint:V2Blueprint|null; unpolished:number[]};
  review?: V2Generation;
};
export type BlueprintCheckpoint = Results & {
  schemaVersion:number; source_sha256:string; scope:string; operationId:string; requestCount:number; trace:StageTrace;
};

export function blueprintRetries(input:ProductionTask['input']) {
  return input.gatewayRecovery === 'bounded' && !input.budget.firstPassOnly;
}

// Only a durable phase boundary can resume a reservation. Never replay an uncertain submission.
export function resumableBlueprint(task:ProductionTask, effect:ProductionTask['effects'][string]) {
  const saved = task.blueprintCheckpoint;
  return task.stage === 'blueprint' && effect.kind === 'model' && effect.status === 'reserved' &&
    saved?.schemaVersion === schemaVersion && saved.operationId === effect.operationId &&
    saved.source_sha256 === task.completed.analysis?.artifact.source_sha256 &&
    saved.requestCount === (effect.requests?.length ?? 0) && !effect.requests?.some(r=>r.outcome==='pending');
}

export function stageCheckpoints(task:ProductionTask, persist:StageContext['saveBlueprintCheckpoint'],
  operationId:string|undefined, source_sha256:string, binding:unknown) {
  if (!persist || !operationId) return;
  const prior = task.blueprintCheckpoint;
  const scope = digestValue({binding,repairs:task.repairs,feedback:task.feedbackUsed});
  const source = prior?.schemaVersion === schemaVersion && prior.source_sha256 === source_sha256 ? prior : undefined;
  const same = source?.scope === scope;
  if (prior?.operationId === operationId && !same) throw Error('blueprint_checkpoint_binding_changed');
  // Repairs invalidate all authored copy, but observations belong to the source itself.
  const saved:BlueprintCheckpoint = same ? structuredClone(source) : {
    schemaVersion, source_sha256, scope, operationId, requestCount:0, notes:structuredClone(source?.notes),
    trace:source?.trace.filter(entry=>entry.stage==='notes') ?? [],
  };
  return {
    saved,
    async save<K extends keyof Results>(phase:K, result:Required<Results>[K], trace?:StageTrace) {
      await persist({...saved,operationId,[phase]:result,trace:trace ?? saved.trace});
      Object.assign(saved,{[phase]:result,...(trace ? {trace} : {})});
    },
  };
}
export type StageCheckpoints = ReturnType<typeof stageCheckpoints>;
