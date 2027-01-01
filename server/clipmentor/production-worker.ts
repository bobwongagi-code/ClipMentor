import {runProductionOutputStage} from './stage-output-execution';
import {validBlueprintBinding} from '../../shared/clipmentor-blueprint-mode';
import {runSingleTrack} from './v3-blueprint';
import {blueprintStageWith,runV2BlueprintStage} from './stage-v2-blueprint';
import type {StageWorker} from './production-types';

export {productionPreviewFacts} from './production-preview-facts';
export {reconcileBlockedBlueprint} from './production-blueprint-recovery';
export {productionBoardPhaseIssues} from './production-readiness';

const singleTrack=blueprintStageWith(runSingleTrack);

/** One upstream generator. Approved outputs keep their existing execution stages. */
export const productionStageWorker: StageWorker = (task, stage) => {
  if(!validBlueprintBinding(task.input))throw Error('blueprint_mode_invalid');
  switch (task.stage) {
    case 'analysis':
    case 'blueprint':
    case 'copy_review': return (task.input.blueprintMode==='v3'?singleTrack:runV2BlueprintStage)(task, stage);
    case 'audio':
    case 'edit':
    case 'export':
    case 'self_check': return runProductionOutputStage(task, stage);
  }
};
