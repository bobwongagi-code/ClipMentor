import {invalidAsrEndpoint, missingAsrKey} from './funasr-config';
import {remainingProductionEffect} from './production-budget';
import {productionWorkDeadline} from './production-shared-clock';
import type {BlueprintRequest, ProductionTask} from './production-types';
import {sourceBlueprintCheckpoint} from './v2-stage-checkpoints';

type DraftOperation = NonNullable<ProductionTask['blueprintDraftRetry']>['originalName'];
export const retryDraftName = 'blueprint-v2-retry-1';

export function draftEffectKey(task: ProductionTask, name: string) {
  return `blueprint:${task.feedbackUsed ? 'feedback' : 'initial'}:${task.repairs}:${name}`;
}

export function currentDraftRetry(task: ProductionTask) {
  if(task.input.blueprintMode==='v3')return;
  const grant = task.blueprintDraftRetry;
  if (grant && task.effects[draftEffectKey(task, grant.originalName)]?.operationId === grant.priorOperationId) return grant;
}

function transientReviewFailure({phase, outcome, status}: BlueprintRequest) {
  if (phase !== 'review') return false;
  if (outcome === 'http_error') return status === 408 || status === 429 || (status !== undefined && status >= 500);
  return outcome === 'timeout' || outcome === 'request_failed' || outcome === 'invalid_payload';
}

export function blueprintRecovery(task: ProductionTask, now = Date.now()) {
  if (task.input.blueprintMode==='v3'||task.stage !== 'blueprint' || task.status !== 'blocked' || !task.completed.analysis || task.completed.blueprint ||
      !task.input.panelDelivery || task.effects[draftEffectKey(task, retryDraftName)] ||
      now >= productionWorkDeadline(task) || remainingProductionEffect(task, 'model') < 1) return;
  if (task.error === 'Error: ' + missingAsrKey || task.error === 'Error: ' + invalidAsrEndpoint) {
    const prefix = draftEffectKey(task, '');
    const grant = currentDraftRetry(task);
    const authorizedOriginal = grant && draftEffectKey(task, grant.originalName);
    const currentKeys = Object.keys(task.effects).filter(key => key.startsWith(prefix));
    if (currentKeys.every(key => key === authorizedOriginal && task.effects[key].status === 'failed')) {
      return {kind:'prepare' as const};
    }
    return;
  }
  if (currentDraftRetry(task)) return;
  const originalName: DraftOperation = task.effects[draftEffectKey(task, 'blueprint-v2-revise-copy')]
    ? 'blueprint-v2-revise-copy' : 'blueprint-v2';
  const prior = task.effects[draftEffectKey(task, originalName)];
  if (prior?.kind !== 'model' || prior.status !== 'failed' || !prior.error || prior.error !== task.error) return;
  if (prior.error.startsWith('Error: blueprint_v2_validation:')) {
    const saved = sourceBlueprintCheckpoint(task);
    if (saved?.operationId !== prior.operationId || !saved.notes || !saved.draft || !saved.polish || saved.review ||
        !prior.requests?.some(transientReviewFailure)) return;
  } else if (!/^Error: (?:Blueprint (?:notes|draft|review) (?:request timed out|HTTP (?:408|5\d\d))|Blueprint notes (?:HTTP 429|SSE (?:408|429|5\d\d))|blueprint_viewing_inputs_unavailable)$/.test(prior.error)) return;
  return {kind:'retry' as const, originalName, priorOperationId: prior.operationId};
}
