import {productionRepairRecord} from './production-repair-state';
import {readFile} from 'node:fs/promises';
import {activateOfflineAgentRuntimeBackend} from '../external-agent/agent-runtime-persistence';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {candidateTeachingReview} from './blueprint-review-board-disposition';
import {offerSavedBlueprintDirections} from './production-blueprint-choices';
import {panelSelectionReviewScope,panelSelectionReviewSummary} from './production-panel-review';
import {panelBlueprintRequirementsDigest,productionReviewRequirements} from './production-review-requirements';
import {productionTaskStore} from './production-task-store';

const [action,projectId,taskId,file,...extra]=process.argv.slice(2);
if(!projectId||!taskId||extra.length||!['inspect','offer'].includes(action)||((action==='offer')!==!!file))
 throw Error('Usage: production-blueprint-review.mts inspect <project> <task> | offer <project> <task> <options.json>');

activateOfflineAgentRuntimeBackend();
if(action==='offer'){
 const options=JSON.parse(await readFile(file!,'utf8'));
 const requestId=await offerSavedBlueprintDirections(projectId,taskId,options);
 console.log(JSON.stringify({requestId}));
}else{
 const task=await productionTaskStore.load(projectId,taskId);
 const project=await loadOfflineStoredProject(projectId);
 const requirements=panelBlueprintRequirementsDigest(await productionReviewRequirements(projectId));
 const selection=panelSelectionReviewScope(task,requirements);
 const independent=task.projectRevision&&candidateTeachingReview(task,task.projectRevision);
 const summary=project&&selection?panelSelectionReviewSummary(selection,project):undefined;
 console.log(JSON.stringify({projectId,taskId,checkpoint:task.sequence,revision:project?.revision,stage:task.stage,
  status:task.status,error:task.error,passed:summary?.groups.filter(group=>group.passed),
  selection:selection&&{operationId:selection.operationId,review:selection.review,frames:selection.frames},
  independent,repair:task.repairContext&&productionRepairRecord(task.repairContext)},null,2));
}
