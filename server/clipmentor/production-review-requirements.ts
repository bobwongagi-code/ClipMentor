import {visualDoneCriteria,type HandoffPolicy} from '../../shared/clipmentor-handoff';
import type {ProjectDoc} from '../../src/editor/types';
import {digestValue} from '../agent-runs/store-values';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {productionOpeningComparison} from './production-opening-policy';
import {frozenTeachingTopics} from './production-source-policy';
import {latestPanelProductionTask} from './production-task-store';
import type {FrozenTeachingBrief,ProductionTask} from './production-types';

export function panelBlueprintRequirementsDigest(policy:HandoffPolicy|null|undefined){
 const doneCriteria=policy?.brief.doneCriteria??[];
 const references=visualDoneCriteria(doneCriteria).map(criterion=>
  policy?.assetBindings.find(asset=>asset.id===criterion.reference.assetId)??null);
 return digestValue({objective:policy?.brief.objective??null,doneCriteria,...(references.length?{references}:{})});
}

/** Host-owned requirements for a confirmed output variant, never an execution-role policy. */
export async function productionReviewRequirements(projectId:string){
 const {readHandoffPolicy}=await import('./handoff');
 return await readHandoffPolicy(projectId)??(await latestPanelProductionTask(projectId))?.blueprintApproval?.requirements??null;
}
export function confirmedGroupsFromBlueprint(doc:ProjectDoc):FrozenTeachingBrief['confirmedGroups']{
 const analysis=doc.clipMentorAnalysis,breakdown=analysis?.source_breakdown;
 if(!breakdown)return;
 const units=analysis.blueprint.map(entry=>breakdown.units.find(unit=>unit.unit_id===entry.unit_id));
 if(units.length!==breakdown.units.length||!units.every(unit=>unit!==undefined)||new Set(units).size!==units.length)return;
 return units.map(unit=>({id:unit.unit_id,
  ...(unit.teaching_selection?.decision?{decision:unit.teaching_selection.decision}:{}),
  ...(unit.teaching_selection?.first_glance?{firstGlance:unit.teaching_selection.first_glance}:{}),
  points:unit.coverage.flatMap(({point_id,treatment})=>{
   const point=breakdown.points.find(p=>p.point_id===point_id);
   return point?[{id:point_id,question:point.teaching_question,treatment,
    ...(point.teaching_basis?.claim_limit?{boundary:point.teaching_basis.claim_limit}:{})}]:[];
  })}));
}

/** A confirmed output cannot be reviewed against a fresh or partial selection. */
export function assertConfirmedReviewGroups(task:ProductionTask|undefined,approvedDoc?:ProjectDoc){
 if(!task?.blueprintApproval||!task.input.panelDelivery?.audience||
  task.input.panelDelivery.editorialPolicy!=='exemplar-v1')return;
 const groups=task.blueprintApproval.teachingBrief?.confirmedGroups;
 if(!Array.isArray(groups)||!groups.length)throw Error('production_confirmed_groups_missing');
 if(approvedDoc&&digestValue(groups)!==digestValue(confirmedGroupsFromBlueprint(approvedDoc)))
  throw Error('production_confirmed_groups_changed');
}

export async function productionCopyRequirements(projectId:string){
 const {readHandoffPolicy}=await import('./handoff');
 const saved=await readHandoffPolicy(projectId),task=await latestPanelProductionTask(projectId);
 assertConfirmedReviewGroups(task);
 if(task?.blueprintApproval?.teachingBrief?.confirmedGroups?.length){
  const original=await loadOfflineStoredProject(task.blueprintApproval.sourceProjectId);
  if(original?.revision!==task.blueprintApproval.sourceRevision)throw Error('production_confirmed_blueprint_source_stale');
  assertConfirmedReviewGroups(task,original.doc);
 }
 const policy=saved??task?.blueprintApproval?.requirements??null;
 const doc=task?.input.panelDelivery
  ?(await loadOfflineStoredProject(projectId))?.doc:undefined;
 if(task?.blueprintApproval?.teachingBrief?.confirmedGroups?.length&&!doc)
  throw Error('production_confirmed_groups_changed');
 assertConfirmedReviewGroups(task,doc);
 const opening=productionOpeningComparison(task,policy,doc);
 return {policy,opening,teachingBrief:productionTeachingBrief(task,policy,doc),
  endingPictures:task?.input.panelDelivery?.editorialPolicy==='exemplar-v1'};
}

export function productionTeachingBrief(task:ProductionTask|undefined,policy:HandoffPolicy|null,doc:ProjectDoc|undefined):FrozenTeachingBrief|undefined{
 const frozen=task?.blueprintApproval?.teachingBrief;
 if(!task||!frozen)return;
 const objective=policy?.brief.objective??frozen.objective;
 const criteria=policy?policy.brief.doneCriteria.filter((item):item is string=>typeof item==='string')
  :task.input.openingComparison?.results?[]:frozen.doneCriteria??[];
 // Preserve the identity of receipts from already approved outputs. New
 // approvals freeze the viewed teaching without importing advice as criteria.
 const historicalRequest=doc&&!frozen.sourceAdviceSeparated?frozenTeachingTopics(doc,task)?.quote:undefined;
 const doneCriteria=[...new Set(historicalRequest?[historicalRequest,...criteria]:criteria)];
 const confirmedGroups=frozen.confirmedGroups;
 return {instruction:frozen.instruction,...(objective!==undefined?{objective}:{}),
  ...(frozen.feedback!==undefined?{feedback:frozen.feedback}:{}),...(doneCriteria.length?{doneCriteria}:{}),
  ...(confirmedGroups?.length?{confirmedGroups}:{})};
}
