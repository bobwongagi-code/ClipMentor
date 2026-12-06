import type {ProductionTask} from './production-types';
import type {ProductionGeneration} from './production-generation';
import type {TeachingRepairScope} from './production-teaching-repair-scope';
import type {ProjectDoc} from '../../src/editor/types';

export const operatorBlueprintPause='production_operator_paused';

export function usesFirstCopyAuthor(task:ProductionTask,repairScope?:TeachingRepairScope,analysis?:ProjectDoc['clipMentorAnalysis']){
 if(!isPanelBlueprintDraft(task)||task.stage!=='blueprint'||task.input.blueprintGeneration?.revisitPolicy!=='picture-phases-v1'
  ||task.input.authorPicturePairing||task.feedbackUsed)return false;
 if(repairScope?.mainArbitration||repairScope?.groupPlayback)return true;
 if(repairScope?.stage==='blueprint')return repairScope.priorCopy
  ?!!task.repairContext?.activeRepair?.teaching_rebuild:repairScope.groups.every(group=>!group.draft);
 if(repairScope)return false;
 if(task.repairs===0)return true;
 // Correcting analysis before any group was written still leads to the first draft.
 if(!usesListenerBrief(task)||!task.repairContext?.diagnostics?.teaching_baseline_issue||!analysis?.blueprint.length)return false;
 return analysis.blueprint.every(unit=>{
  const review=(unit as {internal_review?:Record<string,unknown>}).internal_review;
  return !review?.current_script_candidate&&!review?.current_picture_plan;
 });
}

export function usesListenerBrief(task:ProductionTask){
 return task.stage==='blueprint'&&task.input.blueprintGeneration?.visualReview==='candidate-frames-v1'
  &&task.input.blueprintGeneration.spokenReview==='three-layers-v5'&&!!task.input.panelDelivery?.firstGlanceWriting;
}

export function isPanelBlueprintDraft(task:ProductionTask){
 return !!(task.input.humanBlueprintReview&&task.input.panelDelivery&&!task.input.panelDelivery.audience&&!task.blueprintApproval);
}

/** A paused task retains the contract frozen at admission. */
export function usesCreatorRubric(input: {blueprintGeneration?: ProductionGeneration; panelDelivery?: {creatorQuality?: 'v1'}}) {
 return input.panelDelivery?.creatorQuality === 'v1' && input.blueprintGeneration?.creatorRules === 'creator-teaching-v3';
}
