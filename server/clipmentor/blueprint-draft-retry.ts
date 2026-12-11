import {remainingProductionEffect} from './production-budget';
import {productionWorkDeadline} from './production-shared-clock';
import type {ProductionTask} from './production-types';

type DraftOperation = NonNullable<ProductionTask['blueprintDraftRetry']>['originalName'];
export const retryDraftName = 'blueprint-v2-retry-1';

export function draftEffectKey(task: ProductionTask, name: string) {
  return `blueprint:${task.feedbackUsed ? 'feedback' : 'initial'}:${task.repairs}:${name}`;
}

export function currentDraftRetry(task: ProductionTask) {
  const grant = task.blueprintDraftRetry;
  if (grant && task.effects[draftEffectKey(task, grant.originalName)]?.operationId === grant.priorOperationId) return grant;
}

export function failedDraftOperation(task: ProductionTask, now = Date.now()) {
  if (task.stage !== 'blueprint' || task.status !== 'blocked' || !task.completed.analysis || task.completed.blueprint ||
      !task.input.panelDelivery || currentDraftRetry(task) || task.effects[draftEffectKey(task, retryDraftName)] ||
      now >= productionWorkDeadline(task) || remainingProductionEffect(task, 'model') < 1) return;
  const originalName: DraftOperation = task.effects[draftEffectKey(task, 'blueprint-v2-revise-copy')]
    ? 'blueprint-v2-revise-copy' : 'blueprint-v2';
  const prior = task.effects[draftEffectKey(task, originalName)];
  if (prior?.kind !== 'model' || prior.status !== 'failed' || !prior.error || prior.error !== task.error ||
      !/^Error: Blueprint (?:draft|review) (?:request timed out|HTTP 5\d\d)$/.test(prior.error)) return;
  return {originalName, priorOperationId: prior.operationId};
}
