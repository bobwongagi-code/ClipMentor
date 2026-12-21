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
  schemaVersion:number; source_sha256:string; scope?:string; operationId:string; requestCount:number; trace:StageTrace;
};

export function blueprintRetries(input:ProductionTask['input']) {
  return input.gatewayRecovery === 'bounded' && !input.budget.firstPassOnly;
}

export function sourceBlueprintCheckpoint(task:ProductionTask, sourceHash?:string) {
  const saved=task.blueprintCheckpoint;
  if (saved?.schemaVersion !== schemaVersion) return;
  const hash=sourceHash ?? task.completed.analysis?.artifact.source_sha256;
  if (hash && saved.source_sha256===hash) return saved;
}

// Only a durable phase boundary can resume a reservation. Never replay an uncertain submission.
export function resumableBlueprint(task:ProductionTask, effect:ProductionTask['effects'][string]) {
  const saved = sourceBlueprintCheckpoint(task);
  return task.stage === 'blueprint' && effect.kind === 'model' && effect.status === 'reserved' &&
    saved?.operationId === effect.operationId &&
    saved.requestCount === (effect.requests?.length ?? 0) && !effect.requests?.some(r=>r.outcome==='pending');
}

export function stageCheckpoints(task:ProductionTask, persist:StageContext['saveBlueprintCheckpoint'],
  operationId:string|undefined, source_sha256:string, binding:()=>unknown) {
  if (!persist || !operationId) return;
  const prior = task.blueprintCheckpoint;
  const source = sourceBlueprintCheckpoint(task,source_sha256);
  if (prior?.operationId===operationId && !source) throw Error('blueprint_checkpoint_binding_changed');
  // Observations are valid before the storyboard exists. No authored fields can leak into this snapshot.
  const saved:BlueprintCheckpoint = {
    schemaVersion, source_sha256, operationId, requestCount:0, notes:structuredClone(source?.notes),
    trace:source?.trace.filter(entry=>entry.stage==='notes') ?? [],
  };
  return {
    saved,
    bindCopy(){
      const scope=digestValue({binding:binding(),repairs:task.repairs,feedback:task.feedbackUsed});
      if (source?.scope===scope) Object.assign(saved,structuredClone(source),{operationId});
      else if (prior?.operationId===operationId && (prior.draft || prior.polish || prior.review)) {
        throw Error('blueprint_checkpoint_binding_changed');
      }
      saved.scope=scope;
    },
    async save<K extends keyof Results>(phase:K, result:Required<Results>[K], trace?:StageTrace) {
      if (phase!=='notes' && !saved.scope) throw Error('blueprint_checkpoint_scope_required');
      await persist({...saved,operationId,[phase]:result,trace:trace ?? saved.trace});
      Object.assign(saved,{[phase]:result,...(trace ? {trace} : {})});
    },
  };
}
export type StageCheckpoints = ReturnType<typeof stageCheckpoints>;
