import type {ProjectDoc} from '../../src/editor/types';
import {deliverySectionsFromDoc,type DeliverySection} from '../../src/clipmentor/delivery-bindings';
import type {EntryPreconditions,ProductionAudience,ProductionTask} from './production-types';
import {productionTaskStore,latestPanelProductionTask} from './production-task-store';
import {isStoredProjectDeleted,getStoredEntry} from '../plugins/project-store';
import {productionOutputsMatch} from './production-decisions';
import {runProjectMigrations} from '../../src/persist/migrations';
import {revisionOf} from '../../src/agent/external-edit-session';
import {copyReviewSubject} from '../../src/clipmentor/production-gate';
import {confirmedTeachingDigest} from './teaching-baseline-source';
import {sameBlueprintMode} from '../../shared/clipmentor-blueprint-mode';
import {confirmedOutputCopyLocks} from './production-blueprint-opinions';
import {digestValue} from '../agent-runs/store-values';
import {agentSessionGenerationKey} from '../../shared/agent-session-generation';
import {agentRuntimeKey} from '../../src/persist/agentRuntimeStore';
import {currentAgentSessionGeneration} from '../../src/persist/agentSessionGeneration';

/** Internal output scope only; the human confirms the complete two-ending blueprint once. */
export function selectProductionAudience(doc:ProjectDoc,audience:ProductionAudience){
 if(!['new_contact','existing_partner'].includes(audience))throw Error('Invalid production output');
 const sections=deliverySectionsFromDoc(doc);
 if(!sections.some(s=>s.kind==='performance_opening')||!sections.some(s=>s.kind==='creator_invitation'&&s.section_id===audience))
  throw Error('这个版本的片头或结尾尚未齐备');
 if(doc.timelines.some(t=>t.items.length))throw Error('工程已有剪辑，请从成片页修改');
 const selected=structuredClone(doc);
 for(const unit of selected.clipMentorAnalysis!.blueprint){
  const review=(unit as unknown as {internal_review?:Record<string,unknown>}).internal_review;
  const plan=review?.[String(review.current_picture_plan)] as {delivery_sections?:DeliverySection[]}|undefined;
  if(!Array.isArray(plan?.delivery_sections))continue;
  const retained=plan.delivery_sections.filter(section=>section.kind==='performance_opening'||section.section_id===audience);
  if(retained.length)plan.delivery_sections=retained;
  else delete plan.delivery_sections;
 }
 selected.clipMentorAnalysis!.revision++;
 return selected;
}

export async function readProductionOutputs(parent:ProductionTask):Promise<ProductionTask[]>{
 if(parent.productionChildren?.length){
  const entries=parent.productionChildren;
  const results=await Promise.all(entries.map(async entry=>{
   try{return await productionTaskStore.load(entry.projectId,entry.taskId);}
   catch(error){
    if(entry.audience==='new_contact'&&await isStoredProjectDeleted(entry.projectId))return null;
    throw error;
   }
  }));
  const children=results.filter(child=>child!==null);
  if(children.length===results.length){
   if(!productionOutputsMatch(parent,children))throw Error('production_outputs_binding_invalid');
  }else{
   const [producer]=children;
   const deleted=entries[results.indexOf(null)];
   if(entries.length!==2||children.length!==1||!retainedProducerMatches(parent,producer,deleted))
    throw Error('production_outputs_binding_invalid');
  }
  return children;
 }
 const entry=parent.productionChild;
 if(!entry)return [];
 return [await readProductionOutput(parent,entry)];
}

/** A status or media read for one version must not depend on its sibling's checkpoint. */
export async function readProductionOutput(parent:ProductionTask,entry:NonNullable<ProductionTask['productionChild']>){
 const child=await productionTaskStore.load(entry.projectId,entry.taskId);
 if(!sameBlueprintMode(parent.input,child.input)||child.projectId===parent.projectId||child.input.panelDelivery?.audience!==entry.audience
  ||child.blueprintApproval?.sourceProjectId!==parent.projectId||child.blueprintApproval.sourceTaskId!==parent.taskId
  ||child.input.sourceAssetId!==parent.input.sourceAssetId)throw Error('production_outputs_binding_invalid');
 return child;
}

/** The durable manifest still identifies both outputs after a follower is
 * purged. Only the live producer is independent of that removed project. */
export function retainedProducerMatches(parent:ProductionTask,producer:ProductionTask,deleted:NonNullable<ProductionTask['productionChild']>){
 const entry=parent.productionChildren?.find(item=>item.audience==='existing_partner');
 const approval=producer.blueprintApproval,shared=producer.sharedProduction;
 return sameBlueprintMode(parent.input,producer.input)&&entry?.taskId===producer.taskId&&entry.projectId===producer.projectId
  &&deleted.taskId!==producer.taskId&&deleted.projectId!==producer.projectId
  &&parent.projectId!==producer.projectId&&parent.projectId!==deleted.projectId
  &&producer.input.panelDelivery?.audience==='existing_partner'&&producer.input.sourceAssetId===parent.input.sourceAssetId
  &&approval?.sourceProjectId===parent.projectId&&approval.sourceTaskId===parent.taskId&&!!approval.sourceRevision
  &&(!shared||shared.prepared===true&&shared.projectId===deleted.projectId&&shared.taskId===deleted.taskId);
}

export async function publishedProductionParent(task:ProductionTask,options?:{playbackOnly:true}){
 const approval=task.blueprintApproval;
 if(!approval)return;
 const index=(await getStoredEntry('projects')).value;
 if(Array.isArray(index)&&index.some(row=>row?.deletedAt&&(row.id===task.projectId||row.id===approval.sourceProjectId)))
  throw Error('production_output_project_deleted');
 const parent=await latestPanelProductionTask(approval.sourceProjectId);
 if(parent?.taskId!==approval.sourceTaskId||!sameBlueprintMode(parent.input,task.input))throw Error('production_outputs_binding_invalid');
 if(options?.playbackOnly){
  const outputs=parent.productionChildren?.length?parent.productionChildren:parent.productionChild?[parent.productionChild]:[];
  if(task.input.sourceAssetId!==parent.input.sourceAssetId||!outputs.some(output=>output.taskId===task.taskId
   &&output.projectId===task.projectId&&output.audience===task.input.panelDelivery?.audience))throw Error('production_outputs_binding_invalid');
  return parent;
 }
 if(!(await readProductionOutputs(parent)).some(child=>child.taskId===task.taskId&&child.projectId===task.projectId))
  throw Error('production_outputs_binding_invalid');
 return parent;
}

/** A current independent pass may advance a refinement under the original
 * approval when its teaching and both variant-specific delivery choices stand. */
export async function confirmedProductionRefinement(task:ProductionTask,doc:ProjectDoc){
 const approval=task.blueprintApproval,audience=task.input.panelDelivery?.audience;
 if(!audience||!approval?.confirmedTeachingDigest||!approval.teachingBrief?.confirmedGroups?.length)return;
 const parent=await publishedProductionParent(task);
 const key='project:'+approval.sourceProjectId;
 const entry=await getStoredEntry(key);
 const source=entry.found?runProjectMigrations(entry.value):null;
 if(!parent||!source||revisionOf(source.doc)!==approval.sourceRevision)throw Error('production_confirmed_blueprint_source_stale');
 const baseline=selectProductionAudience(source.doc,audience);
 if((await copyReviewSubject(baseline)).digest!==approval.digest
  ||confirmedTeachingDigest(baseline)!==approval.confirmedTeachingDigest
  ||confirmedTeachingDigest(doc)!==approval.confirmedTeachingDigest
  ||!confirmedDeliveryMatches(baseline,doc,approval.openingPictureAdjustment))return;
 confirmedOutputCopyLocks(parent.blueprintOpinions,source.doc,baseline)?.(doc);
 return {key,digest:digestValue(entry.value)};
}

/** Explicitly approved opening timing changes keep the performance claim,
 * visual materials and each ending exactly as they were confirmed. */
function confirmedDeliveryMatches(before:ProjectDoc,after:ProjectDoc,
 adjustment:NonNullable<ProductionTask['blueprintApproval']>['openingPictureAdjustment']){
 const expected=deliverySectionsFromDoc(before),current=deliverySectionsFromDoc(after);
 if(digestValue(expected)===digestValue(current))return true;
 if(!adjustment)return false;
 const from=expected.find(section=>section.kind==='performance_opening');
 const to=current.find(section=>section.kind==='performance_opening');
 if(!from||!to||from.picture.layout?.kind!=='original_underlay'||to.picture.layout?.kind!=='original_underlay'
  ||digestValue(from.picture)!==adjustment.before||digestValue(to.picture)!==adjustment.after)return false;
 const timingOnly=({...to.picture,display:from.picture.display,layout:{...to.picture.layout,range:from.picture.layout.range}});
 return digestValue(timingOnly)===digestValue(from.picture)
  &&digestValue(current.map(section=>section===to?{...section,picture:from.picture}:section))===digestValue(expected);
}

/** Stage publication and shared preparation tolerate independent sibling progress. */
export function productionParentControlGuards(task:ProductionTask){
 return outputGuards(task,'stage');
}

/** A control must also detect a sibling detaching before commit. Its writer retries valid progress. */
export function productionIntentGuards(task:ProductionTask){
 return outputGuards(task,'control');
}

async function outputGuards(task:ProductionTask,scope:'stage'|'control'):Promise<NonNullable<EntryPreconditions>>{
 const approval=task.blueprintApproval;
 if(!approval)return [];
 const source=approval.sourceProjectId;
 const parent=await publishedProductionParent(task);
 const projects=new Set([source,...(parent?.productionChildren??(parent?.productionChild?[parent.productionChild]:[])).map(child=>child.projectId)]);
 const keys=['projects'];
 const controlOnly:string[]=[];
 for(const project of projects){
  keys.push(agentSessionGenerationKey(project));
  if(project===source||project===task.projectId)
   keys.push(agentRuntimeKey(project,await currentAgentSessionGeneration(project)));
  else if(scope==='control')controlOnly.push(agentRuntimeKey(project,await currentAgentSessionGeneration(project)));
 }
 const readGuard=async(key:string)=>{
  const entry=await getStoredEntry(key);
  return {key,digest:entry.found?digestValue(entry.value):null};
 };
 const guards=await Promise.all(keys.map(readGuard));
 // Check sibling runtime only at control commit, where a conflict can revalidate the binding and retry.
 const commitGuards=await Promise.all(controlOnly.map(readGuard));
 const verified=await publishedProductionParent(task);
 if(digestValue([parent?.taskId,parent?.productionChildren,parent?.productionChild])!==digestValue([verified?.taskId,verified?.productionChildren,verified?.productionChild]))throw Error('production_outputs_binding_invalid');
 for(const guard of guards){
  if((await readGuard(guard.key)).digest!==guard.digest)throw Error('production_outputs_binding_invalid');
 }
 return [...guards,...commitGuards];
}
