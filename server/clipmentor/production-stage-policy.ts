import type {ProductionTask} from './production-types';
import type {ProductionGeneration} from './production-generation';

export const operatorBlueprintPause='production_operator_paused';

export function isPanelBlueprintDraft(task:ProductionTask){
 return !!(task.input.humanBlueprintReview&&task.input.panelDelivery&&!task.input.panelDelivery.audience&&!task.blueprintApproval);
}

/** A paused task retains the contract frozen at admission. */
export function usesCreatorRubric(input: {blueprintGeneration?: ProductionGeneration; panelDelivery?: {creatorQuality?: 'v1'}}) {
 return input.panelDelivery?.creatorQuality === 'v1' && input.blueprintGeneration?.creatorRules === 'creator-teaching-v3';
}
