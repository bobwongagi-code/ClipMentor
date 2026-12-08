import {runProductionOutputStage} from './stage-output-execution';
import {runV2BlueprintStage} from './stage-v2-blueprint';
import type {StageWorker} from './production-types';

export {productionPreviewFacts} from './production-preview-facts';
export {reconcileBlockedBlueprint} from './production-blueprint-recovery';
export {productionBoardPhaseIssues} from './production-readiness';

/** One upstream generator. Approved outputs keep their existing execution stages. */
export const productionStageWorker: StageWorker = (task, stage) => {
  switch (task.stage) {
    case 'analysis':
    case 'blueprint':
    case 'copy_review': return runV2BlueprintStage(task, stage);
    case 'audio':
    case 'edit':
    case 'export':
    case 'self_check': return runProductionOutputStage(task, stage);
  }
};
