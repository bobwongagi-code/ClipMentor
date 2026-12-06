import {appendAgentRunEvent} from '../../src/persist/agentRuntimeStore';
import {productionDecisionEvent,type ProductionDecisionDetails} from './production-decisions';
import type {ProductionTask} from './production-types';

/** Observational context in the existing bounded run log, never a checkpoint or authority.
 * It intentionally has no serverEvent envelope: terminal transport replay stays closed. */
export async function recordProductionDecision(task:ProductionTask,decision:ProductionDecisionDetails){
 try{await appendAgentRunEvent(task.projectId,task.taskId,{type:'context_projected',
  summary:JSON.stringify({productionDecision:productionDecisionEvent(task,decision)})});}
 catch{ /* Diagnostic failure cannot authorize retry, reopen transport or discard saved production. */ }
}
