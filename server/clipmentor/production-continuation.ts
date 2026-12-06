import type {BlueprintReviewRecord} from './production-panel-review';
import {outputProductionBudget} from './production-budget';
import {panelDeliveryIssues,partnerStoryboardRequired,panelPartnerCardIssue,assertPanelDeliveryReady} from './production-panel-delivery';
import {currentCreatorDocument} from './creator-storyboard-document';
import {productionOutputsMatch} from './production-decisions';
import {digestValue} from '../agent-runs/store-values';
import {withSerializedProjectStore,getStoredEntry,isStoredProjectDeleted} from '../plugins/project-store';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {copyReviewSubject,copyTeachingPacketFromDoc,checkCopyProduction,type CopyProductionReview,type TeachingPacket} from '../../src/clipmentor/production-gate';
import {storeAgentArtifact,agentRuntimeKey} from '../../src/persist/agentRuntimeStore';
import {currentAgentSessionGeneration} from '../../src/persist/agentSessionGeneration';
import {agentSessionGenerationKey} from '../../shared/agent-session-generation';
import {createHash,randomUUID} from 'node:crypto';
import {runProjectMigrations} from '../../src/persist/migrations';
import {deliverySectionsFromDoc,deliveryAudio,type DeliverySection} from '../../src/clipmentor/delivery-bindings';
import {productionFeedbackAnchor,matchesExportedPreviewProject} from './production-feedback';
import {pendingProductionPreview,openPendingProductionPreview} from './production-playable-preview';
import {canLaunchSharedFollower,unstartedSharedFollower} from './production-shared-clock';
import {confirmedTeachingDigest} from './production-teaching-baseline';
import {confirmedOutputCopyLocks} from './production-blueprint-opinions';
import {boundVisualCriteria,plannedVisualCriteria,visualCriteriaPlanApproved} from './visual-done-criteria';
import type {ProjectDoc} from '../../src/editor/types';
import {collectExportMediaPlan} from '../../src/export/exportMediaPlan';
import {resolveTimelineRenderPlan} from '../../src/editor/sequenceGraph';
import {revisionOf} from '../../src/agent/external-edit-session';
import {HANDOFF_TEMPLATE_VERSION,handoffDigest,type HandoffPolicy} from '../../shared/clipmentor-handoff';
import {createProductionTask,productionCopyRequirements,saveProductionControl,type EntryPreconditions,confirmedGroupsFromBlueprint,type ProductionTask} from './production-task';
import {latestPanelProductionTask,productionTaskStore,saveProductionCheckpoint,compactProductionCheckpoints} from './production-task-store';

export type ProductionAudience='new_contact'|'existing_partner';

/** The current production command is generated from the confirmed mode, never appended to a past repair command. */
export function continuationBrief(productName:string,audience:ProductionAudience){
 return `制作 ${productName} 的${audience==='new_contact'?'新建联':'已合作'}达人版。用户已确认含两种结尾的完整蓝图，本执行任务负责其中的 ${audience} 输出；两版共用片头、教学主体与同文配音，仅片尾不同。从当前保存蓝图的独立审核接续，不重新分析原片。原始业务要求和参照以本任务绑定的 doneCriteria 为准；历史修订任务不作为本轮执行指令。审核指出的问题由策划 Agent 按现有证据定向修订，其他已通过内容保留；不虚构补证，不自签审核。通过后在当前阶段及预算内准备配音、剪辑、导出和复核。片尾使用独立时间线实例，片头和教学主体的实例在片尾起点前闭合，便于直接复用实际剪辑。`;
}

/** Exact migration of the previous concatenating template, not a license to replace user-authored instructions. */
export async function upgradeContinuationBrief(task:ProductionTask){
 const approval=task.blueprintApproval,audience=task.input.panelDelivery?.audience;
 if(!approval||!audience||task.input.brief===continuationBrief(task.input.product.name,audience))return false;
 const source=await productionTaskStore.load(approval.sourceProjectId,approval.sourceTaskId);
 const legacy=source.input.brief+'\n用户已确认含两种结尾的完整蓝图。本执行任务负责其中的'+audience+'输出；两版共用片头、教学主体与同文配音，仅片尾不同。从独立审核接续，不重新分析原片。片尾使用独立时间线实例，片头和教学主体的实例在片尾起点前闭合，便于直接复用实际剪辑。';
 if(task.input.brief!==legacy)return false;
 task.input.brief=continuationBrief(task.input.product.name,audience);return true;
}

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

/** This is called only by a user's confirmation. Old effects and failed receipts remain on the source task. */
export async function createBlueprintContinuation(parent:ProductionTask,source:{doc:ProjectDoc;revision:string},audience:ProductionAudience,
 requirements:HandoffPolicy|null,origin:string){
 const projectId='cm-output-'+digestValue({project:parent.projectId,task:parent.taskId,revision:source.revision,audience,
  requirements:requirements?.digest??null}).slice(0,40);
 const existing=await latestPanelProductionTask(projectId);
 if(existing){
  if(existing.blueprintApproval?.sourceTaskId!==parent.taskId||existing.blueprintApproval.sourceRevision!==source.revision)
   throw Error('制作记录不匹配，请刷新');
  return existing;
 }
 const doc=selectProductionAudience(source.doc,audience);
 const confirmedGroups=parent.input.panelDelivery?.editorialPolicy==='exemplar-v1'?confirmedGroupsFromBlueprint(doc):undefined;
 if(parent.input.panelDelivery?.editorialPolicy==='exemplar-v1'&&!confirmedGroups?.length)throw Error('production_confirmed_groups_missing');
 const remainingModels=parent.input.budget.model-parent.attempts.model;
 if(remainingModels<1)throw Error('本次制作已达到处理上限');
 const selectedRequirements=requirements?structuredClone(requirements):undefined;
 if(selectedRequirements){
  const ids=new Set(deliverySectionsFromDoc(doc).map(s=>s.section_id));
  selectedRequirements.brief.projectId=projectId;
  selectedRequirements.brief.doneCriteria=selectedRequirements.brief.doneCriteria.filter(c=>typeof c==='string'||'kind' in c||c.layout==='native_composition'||ids.has(c.sectionId));
  selectedRequirements.digest=digestValue({templateVersion:HANDOFF_TEMPLATE_VERSION,brief:selectedRequirements.brief,assetBindings:selectedRequirements.assetBindings});
 }
 await withSerializedProjectStore(async store=>{
  const old=await store.readEntry('project:'+projectId);
  if(old.found&&digestValue(old.value)!==digestValue(doc))throw Error('制作副本已有变化，请刷新');
  if(!old.found)await store.writeEntry('project:'+projectId,doc);
  const index=await store.readEntry('projects');
  const rows=Array.isArray(index.value)?index.value:[];
  if(!rows.some(p=>p?.id===projectId))await store.writeEntry('projects',[...rows,{id:projectId,
   name:parent.input.product.name+' · '+(audience==='new_contact'?'新建联':'已合作'),updatedAt:Date.now()}]);
 });
 const saved=await loadOfflineStoredProject(projectId);
 if(!saved)throw Error('制作副本未保存');
 const teachingCriteria=selectedRequirements?.brief.doneCriteria.filter((criterion):criterion is string=>typeof criterion==='string')??[];
 const approval={sourceProjectId:parent.projectId,sourceTaskId:parent.taskId,sourceRevision:source.revision,
  digest:(await copyReviewSubject(saved.doc)).digest,requirementsDigest:digestValue(selectedRequirements?.brief.doneCriteria??[]),confirmedAt:Date.now(),
  ...(selectedRequirements?{requirements:selectedRequirements}:{}),
  ...(parent.input.panelDelivery?.editorialPolicy==='exemplar-v1'?{confirmedTeachingDigest:confirmedTeachingDigest(doc)}:{}),
  ...(confirmedGroups?.length||parent.completed.blueprint?.artifact.teaching_baseline_digest?{teachingBrief:{instruction:parent.input.brief,
   objective:selectedRequirements?.brief.objective,feedback:parent.blueprintFeedback,sourceAdviceSeparated:true as const,
   ...(confirmedGroups?.length?{confirmedGroups}:{}),
   ...(teachingCriteria.length?{doneCriteria:teachingCriteria}:{})}}:{})};
 const approvedClaims=parent.completed.blueprint?.artifact.approved_claims ?? parent.completed.copy_review?.artifact.approved_claims;
 const task=await createProductionTask({...parent.input,projectId,
  author:{...parent.input.author,origin},reviewer:{...parent.input.reviewer,origin},
  brief:continuationBrief(parent.input.product.name,audience),
  panelDelivery:{...parent.input.panelDelivery!,audience},
  budget:outputProductionBudget(parent.input.budget,remainingModels),
 },{...productionTaskStore,async save(task){
  // Publish a complete, non-runnable continuation in the first durable checkpoint.
  // Restart or duplicate confirmation can then reuse it before the parent links both outputs.
  task.stage='copy_review';task.status='awaiting_blueprint';task.projectRevision=saved.revision;
  task.completed.blueprint={at:Date.now(),artifact:{revision:saved.revision,sourceRevision:source.revision,
   ...(approvedClaims ? {approved_claims:structuredClone(approvedClaims)} : {})}};
  task.blueprintApproval=approval;
  await productionTaskStore.save(task);
 }});
 return task;
}

/** Persist both outputs before dispatch. A duplicate click or restart reuses the same children. */
export async function createBlueprintContinuations(parent:ProductionTask,source:{doc:ProjectDoc;revision:string},requirements:HandoffPolicy|null,origin:string,guards?:EntryPreconditions,review?:BlueprintReviewRecord){
 // Validate BOTH scopes before creating either output.
 const scope=parent.input.panelDelivery;
 if(scope&&partnerStoryboardRequired(scope)){
  const content=await currentCreatorDocument(source.doc);
  const issues=panelDeliveryIssues(source.doc,scope,content);
  assertPanelDeliveryReady(issues,issues.length?undefined:await panelPartnerCardIssue(source.doc,scope,content));
 }
 selectProductionAudience(source.doc,'existing_partner');selectProductionAudience(source.doc,'new_contact');
 const first=await createBlueprintContinuation(parent,source,'existing_partner',requirements,origin);
 const second=await createBlueprintContinuation(parent,source,'new_contact',requirements,origin);
 if(!second.sharedProduction){
  if(second.status!=='awaiting_blueprint'||second.completed.copy_review)throw Error('Output already started independently');
  second.sharedProduction={projectId:first.projectId,taskId:first.taskId};
  await productionTaskStore.save(second);
 }
 const next=structuredClone(parent);
 if(review)next.blueprintReview=review;
 next.productionChildren=[first,second].map(task=>({projectId:task.projectId,taskId:task.taskId,audience:task.input.panelDelivery!.audience!}));
 delete next.productionChild;
 if(guards)await saveProductionControl(parent,next,productionTaskStore,guards);
 else await productionTaskStore.save(next);
 delete parent.productionChild;
 Object.assign(parent,next);
 return queueBlueprintContinuations(parent);
}

const outputReleaseTurns=new Map<string,Promise<void>>();
/** One local host owns a batch release at a time, including the fresh read.
 * The next caller re-reads after this one finishes instead of saving old children
 * over a worker's newer checkpoint. Durable task state remains authoritative. */
export async function queueBlueprintContinuations(parent:ProductionTask){
 const key=`${parent.projectId}:${parent.taskId}`,previous=outputReleaseTurns.get(key);
 let release!:()=>void;const turn=new Promise<void>(resolve=>{release=resolve;});outputReleaseTurns.set(key,turn);
 await previous;
 try{
  const current=await latestPanelProductionTask(parent.projectId);
  if(current?.taskId!==parent.taskId||digestValue(current.productionChildren)!==digestValue(parent.productionChildren))
   throw Error('production_outputs_binding_invalid');
  return await queueConfirmedOutputs(current);
 }
 finally{release();if(outputReleaseTurns.get(key)===turn)outputReleaseTurns.delete(key);}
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
 if(child.projectId===parent.projectId||child.input.panelDelivery?.audience!==entry.audience
  ||child.blueprintApproval?.sourceProjectId!==parent.projectId||child.blueprintApproval.sourceTaskId!==parent.taskId
  ||child.input.sourceAssetId!==parent.input.sourceAssetId)throw Error('production_outputs_binding_invalid');
 return child;
}

/** The durable manifest still identifies both outputs after a follower is
 * purged. Only the live producer is independent of that removed project. */
function retainedProducerMatches(parent:ProductionTask,producer:ProductionTask,deleted:NonNullable<ProductionTask['productionChild']>){
 const entry=parent.productionChildren?.find(item=>item.audience==='existing_partner');
 const approval=producer.blueprintApproval,shared=producer.sharedProduction;
 return entry?.taskId===producer.taskId&&entry.projectId===producer.projectId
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
 if(parent?.taskId!==approval.sourceTaskId)throw Error('production_outputs_binding_invalid');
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
export function confirmedDeliveryMatches(before:ProjectDoc,after:ProjectDoc,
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

/** Carry forward the author attachment only for an authorized opening reflow.
 * The new picture still needs its own independent receipt. */
export async function priorAuthorCheckForOpeningAdjustment(task:ProductionTask,doc:ProjectDoc,packet:TeachingPacket,briefDigest:string|undefined){
 const adjustment=task.blueprintApproval?.openingPictureAdjustment;
 const opening=packet.delivery_sections?.find(section=>section.kind==='performance_opening');
 if(!briefDigest||!adjustment||!opening||digestValue(opening.picture)!==adjustment.after)return;
 const comparable=(value:TeachingPacket)=>({
  ...value,
  delivery_sections:value.delivery_sections?.map(section=>section.kind==='performance_opening'?{...section,picture:opening.picture}:section),
  units:value.units.map(unit=>{
   const plan=unit.picture_plan,execution=plan?.execution_plan;
   return execution?{...unit,picture_plan:{...plan,execution_plan:{...execution,plan_id:undefined}}}:unit;
  }),
 });
 const current=digestValue(comparable(packet));
 for(const effect of Object.values(task.effects).reverse()){
  if(effect.kind!=='review'||effect.status!=='completed')continue;
  const result=effect.result as {status?:number;body?:{operationId?:string;receipt?:CopyProductionReview}}|undefined;
  const receipt=result?.body?.receipt,prior=receipt?.teaching_review?.packet;
  if(result?.status!==200||result.body?.operationId!==effect.operationId||!prior||receipt.verdict!=='pass'
   ||receipt.reviewer_run_id!=='clipmentor-review:'+effect.operationId||receipt.teaching_brief_digest!==briefDigest)continue;
  const previous=prior.delivery_sections?.find(section=>section.kind==='performance_opening');
  if(previous&&digestValue(previous.picture)===adjustment.before&&digestValue(comparable(prior))===current
   &&await confirmedProductionRefinement(task,doc))return receipt.reviewer_run_id;
 }
}

/** Borrow only an independently accepted review from this batch's body producer. */
export async function loadSharedCopyReview(projectId:string){
 const follower=await latestPanelProductionTask(projectId);
 if(follower?.input.panelDelivery?.audience!=='new_contact'||!follower.sharedProduction?.prepared)return;
 const {projectId:producerId,taskId}=follower.sharedProduction;
 const parent=await publishedProductionParent(follower);
 if(!parent?.productionChildren?.some(child=>child.projectId===producerId&&child.taskId===taskId&&child.audience==='existing_partner'))
  throw Error('shared_copy_review_producer_invalid');
 const producer=await productionTaskStore.load(producerId,taskId);
 const checkpoint=producer.completed.copy_review?.artifact;
 const producerReview=checkpoint?.receipt as {operationId?:string}|undefined;
 if(!checkpoint||!producerReview?.operationId||producer.blueprintApproval?.sourceRevision!==follower.blueprintApproval?.sourceRevision)return;
 const saved=await loadOfflineStoredProject(producerId);
 const doc=saved?.doc,receipt=doc?.clipMentorAnalysis?.production_copy_review;
 if(!saved||!doc||!receipt||saved.revision!==producer.projectRevision
  ||receipt.content_digest!==checkpoint.blueprint_digest||receipt.reviewer_run_id!=='clipmentor-review:'+producerReview.operationId
  ||producer.sharedProduction?.digest!==follower.sharedProduction.digest)return;
 assertSharedProduction(producer,doc);
 const requirement=await productionCopyRequirements(producerId);
 const criteria=boundVisualCriteria(requirement.policy);
 if(criteria&&!visualCriteriaPlanApproved(criteria,receipt))return;
 const briefing=requirement.teachingBrief;
 if(!briefing?.confirmedGroups?.length)return;
 const gate=await checkCopyProduction(doc,'clipmentor',undefined,requirement.opening,!!requirement.endingPictures,await handoffDigest(briefing));
 if(!gate.allowed||!receipt.teaching_review)return;
 return {receipt,visual:plannedVisualCriteria(criteria),briefing,source:doc.clipMentorAnalysis!.source,
  sourceSrc:doc.assets.find(asset=>asset.id===doc.clipMentorAnalysis!.source.asset_id)?.src};
}

/** Bind a child control to the same parent publication and session at commit. */
export async function productionParentControlGuards(task:ProductionTask):Promise<NonNullable<EntryPreconditions>>{
 const approval=task.blueprintApproval;
 if(!approval)return [];
 const source=approval.sourceProjectId;
 const parent=await publishedProductionParent(task);
 const projects=new Set([source,...(parent?.productionChildren??(parent?.productionChild?[parent.productionChild]:[])).map(child=>child.projectId)]);
 const keys=['projects'];
 for(const project of projects)keys.push(agentSessionGenerationKey(project),agentRuntimeKey(project,await currentAgentSessionGeneration(project)));
 const guards=await Promise.all(keys.map(async key=>{const entry=await getStoredEntry(key);return {key,digest:entry.found?digestValue(entry.value):null};}));
 const verified=await publishedProductionParent(task);
 if(digestValue([parent?.taskId,parent?.productionChildren,parent?.productionChild])!==digestValue([verified?.taskId,verified?.productionChildren,verified?.productionChild]))throw Error('production_outputs_binding_invalid');
 for(const guard of guards){
  const entry=await getStoredEntry(guard.key);
  if((entry.found?digestValue(entry.value):null)!==guard.digest)throw Error('production_outputs_binding_invalid');
 }
 return guards;
}

/** Recover the narrow gap between persisting a confirmed batch and queueing its children. */
async function queueConfirmedOutputs(parent:ProductionTask){
 const children=await readProductionOutputs(parent);
 if(!parent.productionChildren?.length)throw Error('production_outputs_binding_invalid');
 const index=(await getStoredEntry('projects')).value;
 const deleted=new Set(Array.isArray(index)?index.filter(row=>row?.deletedAt).map(row=>row.id):[]);
 if(deleted.has(parent.projectId))throw Error('production_output_project_deleted');
 for(const [index,child] of children.entries())if(child.status==='awaiting_blueprint'&&child.stage==='copy_review'&&!child.completed.copy_review){
  if(deleted.has(child.projectId))continue;
  const queued={...structuredClone(child),status:'queued' as const};
  // The producer may have been created before a failed parent publication.
  if(child.input.panelDelivery?.audience==='existing_partner'&&child.productionQueuedAt===undefined
   &&Object.values(child.attempts).every(count=>count===0)&&!Object.keys(child.effects).length)
   queued.productionQueuedAt=Date.now();
  try{
   await saveProductionControl(child,queued,productionTaskStore);
   children[index]=queued;
  }catch(error){
   const current=await productionTaskStore.load(child.projectId,child.taskId);
   if(current.status!=='cancelled')throw error;
   children[index]=current;
  }
 }
 if(children.length===2?!productionOutputsMatch(parent,children)
  :!retainedProducerMatches(parent,children[0],parent.productionChildren.find(entry=>entry.audience==='new_contact')!))
  throw Error('production_outputs_binding_invalid');
 return children;
}

/** Select the common prefix and the timelines it will render. Flat snapshots retain their original digest. */
function commonProductionBody(doc:ProjectDoc,endFrame:number){
 const timeline=doc.timelines.find(t=>t.id===doc.activeTimelineId);
 if(!timeline||!Number.isSafeInteger(endFrame)||endFrame<=0)throw Error('shared_body_boundary_missing');
 const items=timeline.items.filter(i=>i.startFrame<endFrame);
 if(!items.length||items.some(i=>i.startFrame+i.durationInFrames>endFrame))throw Error('shared_body_item_crosses_ending');
 const refs=new Set(items.map(i=>i.sourceAssetId).filter(Boolean));
 const root={...timeline,selectedId:null,selectedIds:[],items};
 const byId=(a:{id:string},b:{id:string})=>a.id<b.id?-1:a.id>b.id?1:0;
 let nested:ProjectDoc['timelines']=[];
 if(items.some(item=>item.kind==='sequence')){
  const timelines=doc.timelines.map(t=>t===timeline?root:t);
  const plan=resolveTimelineRenderPlan({timelines,assets:doc.assets},root.id);
  const dependencies=new Set(plan.timelineIds);
  for(const id of plan.assetIds)refs.add(id);
  nested=timelines.filter(t=>t!==root&&dependencies.has(t.id))
   .map(t=>({...t,selectedId:null,selectedIds:[]})).sort(byId);
 }
 const media=collectExportMediaPlan({timelines:[root,...nested],activeTimelineId:root.id,assets:doc.assets});
 const mediaIds=new Set(media.references.map(ref=>ref.assetId));
 const assets=doc.assets.filter(a=>refs.has(a.id)||mediaIds.has(a.id));
 // Preserve the stored order of previously covered flat snapshots.
 if(nested.length||assets.some(a=>!refs.has(a.id)))assets.sort(byId);
 return {timeline:root,assets,...(nested.length?{nested}:{})};
}

export function commonProductionDigest(doc:ProjectDoc,endFrame:number){
 return digestValue(commonProductionBody(doc,endFrame));
}

export function assertSharedProduction(task:ProductionTask,doc:ProjectDoc){
 const shared=task.sharedProduction;
 if(shared?.prepared&&commonProductionDigest(doc,shared.endFrame!)!==shared.digest)throw Error('shared_body_changed');
}

/** Reuse actual saved common editing and audio, while the second ending keeps its own formal review. */
export async function sharedProductionDocument(first:ProjectDoc,next:ProjectDoc){
 const [a,b]=await Promise.all([copyTeachingPacketFromDoc(first),copyTeachingPacketFromDoc(next)]);
 if(digestValue({...a,delivery_sections:[]})!==digestValue({...b,delivery_sections:[]})
  ||digestValue(first.clipMentorAnalysis!.source)!==digestValue(next.clipMentorAnalysis!.source))throw Error('shared_body_blueprint_changed');
 const opening=(packet:typeof a)=>packet.delivery_sections?.find(s=>s.kind==='performance_opening');
 if(digestValue(opening(a))!==digestValue(opening(b)))throw Error('shared_opening_blueprint_changed');
 const ending=deliverySectionsFromDoc(first).find(s=>s.kind==='creator_invitation');
 if(!ending)throw Error('shared_ending_missing');
 const timeline=first.timelines.find(t=>t.id===first.activeTimelineId);
 const audio=deliveryAudio(first,ending).asset;
 const slots=timeline?.items.filter(i=>i.kind==='audio'&&i.sourceAssetId===audio.id)??[];
 if(!timeline||slots.length!==1||timeline.transitions?.length||timeline.captions)throw Error('shared_ending_boundary_ambiguous');
 const endFrame=slots[0].startFrame;
 const body=commonProductionBody(first,endFrame);
 const doc=structuredClone(next);
 for(const asset of first.assets){
  const old=doc.assets.find(a=>a.id===asset.id);
  if(old&&digestValue(old)!==digestValue(asset))throw Error('shared_asset_changed:'+asset.id);
  if(!old)doc.assets.push(structuredClone(asset));
 }
 if(doc.activeTimelineId!==first.activeTimelineId)throw Error('shared_timeline_mismatch');
 const index=doc.timelines.findIndex(t=>t.id===doc.activeTimelineId);
 doc.timelines[index]=structuredClone(body.timeline);
 for(const child of body.nested??[]){
  if(!doc.timelines.some(t=>t.id===child.id))doc.timelines.push(structuredClone(child));
 }
 const digest=digestValue(body);
 if(digest!==commonProductionDigest(doc,endFrame))throw Error('shared_body_copy_mismatch');
 return {doc,endFrame,digest};
}

/** A waiting, untouched variant follows the producer's current common plan;
 * its own previously chosen ending is retained byte-for-byte. This grants no
 * review permission. The caller archives the old waiting document before save. */
export async function alignUnstartedSharedBlueprint(first:ProjectDoc,next:ProjectDoc){
 if(next.timelines.some(t=>t.items.length)||digestValue(first.clipMentorAnalysis?.source)!==digestValue(next.clipMentorAnalysis?.source))
  throw Error('shared_rebase_requires_untouched_same_source');
 const own=deliverySectionsFromDoc(next).filter(s=>s.kind==='creator_invitation');
 if(own.length!==1||!first.clipMentorAnalysis)throw Error('shared_rebase_ending_missing');
 const doc=structuredClone(next),analysis=structuredClone(first.clipMentorAnalysis);
 delete analysis.production_copy_review;
 let replacements=0;
 for(const unit of analysis.blueprint){
  const ir=(unit as unknown as {internal_review?:Record<string,unknown>}).internal_review;
  const plan=ir?.[String(ir.current_picture_plan)] as {delivery_sections?:DeliverySection[]}|undefined;
  if(Array.isArray(plan?.delivery_sections))plan.delivery_sections=plan.delivery_sections.flatMap((s:DeliverySection)=>s.kind==='creator_invitation'
   ?(++replacements===1?[structuredClone(own[0])]:[]):[s]);
 }
 if(replacements!==1)throw Error('shared_rebase_ending_owner_ambiguous');
 for(const id of own[0].evidence_ids){
  const original=next.clipMentorAnalysis?.evidence.find(e=>e.evidence_id===id),current=analysis.evidence.find(e=>e.evidence_id===id);
  if(!original||current&&digestValue(current)!==digestValue(original))throw Error('shared_rebase_ending_fact_conflict');
  if(!current)analysis.evidence.push(structuredClone(original));
 }
 analysis.revision=Math.max(analysis.revision,next.clipMentorAnalysis?.revision??0)+1;doc.clipMentorAnalysis=analysis;
 for(const asset of first.assets){const old=doc.assets.find(a=>a.id===asset.id);
  if(old&&digestValue(old)!==digestValue(asset))throw Error('shared_asset_changed:'+asset.id);
  if(!old)doc.assets.push(structuredClone(asset));
 }
 const [a,b]=await Promise.all([copyTeachingPacketFromDoc(first),copyTeachingPacketFromDoc(doc)]);
 if(digestValue({...a,delivery_sections:[]})!==digestValue({...b,delivery_sections:[]})
  ||digestValue(a.delivery_sections?.find(s=>s.kind==='performance_opening'))!==digestValue(b.delivery_sections?.find(s=>s.kind==='performance_opening'))
  ||digestValue(deliverySectionsFromDoc(doc).filter(s=>s.kind==='creator_invitation'))!==digestValue(own))throw Error('shared_rebase_not_exact');
 return doc;
}

interface SharedPreparation {
 version:1;producer_project:string;producer_task:string;producer_revision:string;producer_digest:string;
 previous_revision:string;previous_digest:string;approval_digest:string;prepared_digest:string;
 common_digest:string;end_frame:number;rebased:boolean;
}

export function canSeedSharedProduction(task:ProductionTask,pausedProducer?:ProductionTask){
 const resumeBarrier=pausedProducer?.projectId===task.projectId&&pausedProducer.taskId===task.taskId
  &&pausedProducer.sequence===task.sequence&&pausedProducer.updatedAt===task.updatedAt;
 return !!(['awaiting_review','completed'].includes(task.status)&&task.completed.self_check
  ||(task.status!=='running'||task.stage==='export'||resumeBarrier)&&pendingProductionPreview(task));
}
function savedSharedPreparation(task:ProductionTask):SharedPreparation|undefined{
 const value=task.completed.blueprint?.artifact.shared_preparation as SharedPreparation|undefined;
 if(value===undefined)return;
 if(!value||value.version!==1||!Number.isSafeInteger(value.end_frame)||value.end_frame<=0
  ||typeof value.rebased!=='boolean'
  ||[value.producer_project,value.producer_task,value.producer_revision,value.previous_revision,value.approval_digest].some(v=>typeof v!=='string'||!v)
  ||[value.producer_digest,value.previous_digest,value.prepared_digest,value.common_digest].some(v=>typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v)))throw Error('shared_preparation_invalid');
 return value;
}
/** Merge only the shared marker into a current producer checkpoint. An acceptance
 * arriving during preparation must not be overwritten by an older task clone. */
async function markSharedProducer(first:ProductionTask,source:{doc:ProjectDoc;revision:string},target:ProductionTask,endFrame:number,digest:string,check:()=>void,authority:()=>Promise<NonNullable<EntryPreconditions>>,pausedProducer?:ProductionTask){
 for(let attempt=0;attempt<3;attempt++){
  check();
  await compactProductionCheckpoints(first);check();
   const generation=await currentAgentSessionGeneration(first.projectId),key=agentRuntimeKey(first.projectId,generation);
  const runtime=await getStoredEntry(key),project=await getStoredEntry('project:'+first.projectId);
  const current=await productionTaskStore.load(first.projectId,first.taskId);check();
  const doc=project.found?runProjectMigrations(project.value)?.doc:null;
  if(!runtime.found||!doc||digestValue(doc)!==digestValue(source.doc)||current.projectRevision!==source.revision
   ||!current.completed.export||!canSeedSharedProduction(current,pausedProducer)
   ||digestValue(current.completed.export)!==digestValue(first.completed.export))throw Error('shared_producer_changed_during_preparation');
  if(current.sharedProduction){
   if(current.sharedProduction.prepared&&current.sharedProduction.projectId===target.projectId&&current.sharedProduction.taskId===target.taskId
    &&current.sharedProduction.endFrame===endFrame&&current.sharedProduction.digest===digest)return current;
   throw Error('shared_producer_binding_changed');
  }
  current.sharedProduction={projectId:target.projectId,taskId:target.taskId,prepared:true,endFrame,digest};
  const guards=await authority();check();
   try{await saveProductionCheckpoint(productionTaskStore,current,[...guards,{key,digest:digestValue(runtime.value)},{key:'project:'+first.projectId,digest:digestValue(project.value)}]);check();return current;}
  catch(error){if(!(error instanceof Error)||!error.message.includes('agent_runtime_precondition_changed'))throw error;}
 }
 throw Error('shared_producer_checkpoint_contended');
}

/** Read the verified first export and bind its common body without a provider request. */
export async function prepareSharedProduction(task:ProductionTask,signal?:AbortSignal,pausedProducer?:ProductionTask){
 const check=()=>signal?.throwIfAborted();check();
 const initialGuards=await productionParentControlGuards(task);check();
 const sessions=initialGuards.filter(guard=>guard.key.startsWith('agent-session-generation:'));
 const authority=async()=>{
  const guards=await productionParentControlGuards(task);check();
  if(sessions.some(session=>guards.find(guard=>guard.key===session.key)?.digest!==session.digest))throw Error('shared_preparation_session_changed');
  return guards;
 };
 const save=async()=>{await compactProductionCheckpoints(task);const guards=await authority();check();await saveProductionCheckpoint(productionTaskStore,task,guards);check();};
 const upgraded=await upgradeContinuationBrief(task);check();
 if(upgraded)await save();check();
 const shared=task.sharedProduction;if(!shared)return true;
 if(shared.prepared){const saved=await loadOfflineStoredProject(task.projectId);if(!saved)throw Error('shared_output_missing');assertSharedProduction(task,saved.doc);return true;}
 const first=await productionTaskStore.load(shared.projectId,shared.taskId);check();
 if(!canSeedSharedProduction(first,pausedProducer))return false;
 if(task.stage!=='copy_review'||task.completed.copy_review)throw Error('shared_output_already_started');
 const [source,next]=await Promise.all([loadOfflineStoredProject(first.projectId),loadOfflineStoredProject(task.projectId)]);check();
 if(!source||!next)throw Error('shared_output_missing');
 const playable=pendingProductionPreview(first);
 if(playable){
  if(!matchesExportedPreviewProject(first.completed.export?.artifact,source))throw Error('shared_producer_changed_during_preparation');
  const {handle}=await openPendingProductionPreview(playable);
  await handle.close();
  check();
 }
 await productionFeedbackAnchor(first,source.doc);check();
 let prepared:Awaited<ReturnType<typeof sharedProductionDocument>>,rebased=false;
 const prior=savedSharedPreparation(task);
 if(prior&&(prior.producer_project!==first.projectId||prior.producer_task!==first.taskId||prior.producer_revision!==source.revision
  ||prior.producer_digest!==digestValue(source.doc)||prior.previous_revision!==task.projectRevision
  ||prior.approval_digest!==task.blueprintApproval?.digest))throw Error('shared_preparation_stale');
 const committed=!!prior&&digestValue(next.doc)===prior.prepared_digest;
 if(prior&&!committed&&digestValue(next.doc)!==prior.previous_digest)throw Error('shared_output_changed_during_preparation');
 if(committed){
  prepared=await sharedProductionDocument(source.doc,next.doc);rebased=prior!.rebased;
  if(digestValue(prepared.doc)!==prior!.prepared_digest||prepared.digest!==prior!.common_digest||prepared.endFrame!==prior!.end_frame)throw Error('shared_preparation_result_mismatch');
 }else{
  try{prepared=await sharedProductionDocument(source.doc,next.doc);}catch(error){
   check();
   if(!(error instanceof Error)||!['shared_body_blueprint_changed','shared_opening_blueprint_changed'].includes(error.message))throw error;
   if(!task.input.humanBlueprintReview||!first.input.humanBlueprintReview||(!canLaunchSharedFollower(task)&&!(prior&&task.status==='blocked'))||Object.values(task.attempts).some(n=>n!==0)||Object.keys(task.effects).length
    ||next.revision!==task.projectRevision||!(await checkCopyProduction(source.doc,'clipmentor')).allowed)throw Error('shared_rebase_not_authorized_for_started_or_unreviewed_output');
   const current=await copyReviewSubject(source.doc);
   if((first.completed.edit?.artifact.executionReport as {blueprint?:{digest?:string}}|undefined)?.blueprint?.digest!==current.digest)throw Error('shared_rebase_producer_execution_not_bound');
   const aligned=await alignUnstartedSharedBlueprint(source.doc,next.doc);check();prepared=await sharedProductionDocument(source.doc,aligned);
   const body=JSON.stringify({type:'clipmentor-shared-blueprint-rebase/v1',sourceProjectId:first.projectId,sourceTaskId:first.taskId,
    sourceRevision:source.revision,sourceSubject:current,previousRevision:next.revision,previousProject:next.doc});
   const archiveGuards=await authority();check();if(!await storeAgentArtifact({version:1,artifactId:'p_'+randomUUID().replaceAll('-','').slice(0,18),projectId:task.projectId,runId:task.taskId,
    kind:'checkpoint-source',toolName:'clipmentor-shared-blueprint-rebase',body,bodySha256:createHash('sha256').update(body).digest('hex'),
    originalBytes:Buffer.byteLength(body),originalChars:body.length,createdAt:Date.now(),redacted:false,binaryOmitted:false},archiveGuards))throw Error('shared_rebase_archive_failed');
   rebased=true;
  }
 }
 const approval=task.blueprintApproval;
 let confirmationGuard:Awaited<ReturnType<typeof confirmedProductionRefinement>>;
 if(!rebased&&(await copyReviewSubject(prepared.doc)).digest!==approval?.digest){
  const opening=deliverySectionsFromDoc(prepared.doc).find(section=>section.kind==='performance_opening');
  if(opening&&approval?.openingPictureAdjustment?.after===digestValue(opening.picture))
   confirmationGuard=await confirmedProductionRefinement(task,prepared.doc);
  if(!confirmationGuard)throw Error('shared_confirmed_blueprint_changed');
 }
 check();
 const proposal:SharedPreparation=prior??{version:1,producer_project:first.projectId,producer_task:first.taskId,producer_revision:source.revision,
  producer_digest:digestValue(source.doc),previous_revision:task.projectRevision!,previous_digest:digestValue(next.doc),approval_digest:task.blueprintApproval!.digest,
  prepared_digest:digestValue(prepared.doc),common_digest:prepared.digest,end_frame:prepared.endFrame,rebased};
 if(proposal.prepared_digest!==digestValue(prepared.doc)||proposal.common_digest!==prepared.digest||proposal.end_frame!==prepared.endFrame)throw Error('shared_preparation_stale');
 if(!prior){
  if(!task.completed.blueprint)throw Error('shared_preparation_blueprint_missing');
  task.completed.blueprint.artifact.shared_preparation=proposal;
  // Save the exact intended bytes before the project commit. This is a local
  // continuation permit, never an independent review or a second timeline.
  check();await save();check();
 }
 const commitGuards=await authority();check();
 if(confirmationGuard)commitGuards.push(confirmationGuard);
  if(!committed)await withSerializedProjectStore(async store=>{
  check();const current=await store.readEntry('project:'+task.projectId),producer=await store.readEntry('project:'+first.projectId);check();
  const producerDoc=producer.found?runProjectMigrations(producer.value)?.doc:null,currentDoc=current.found?runProjectMigrations(current.value)?.doc:null;
  if(!producerDoc||digestValue(producerDoc)!==digestValue(source.doc))throw Error('shared_producer_changed_during_preparation');
  if(!currentDoc||digestValue(currentDoc)!==digestValue(next.doc))throw Error('shared_output_changed_during_preparation');
  for(const guard of commitGuards){
    const entry=await store.readEntry(guard.key);
    if((entry.found?digestValue(entry.value):null)!==guard.digest)throw Error('shared_preparation_authority_changed');
   }
   check();await store.writeEntry('project:'+task.projectId,prepared.doc);
 });
 check();
 const saved=await loadOfflineStoredProject(task.projectId);if(!saved||digestValue(saved.doc)!==proposal.prepared_digest)throw Error('shared_preparation_result_mismatch');check();
 const currentProducer=await markSharedProducer(first,source,task,prepared.endFrame,prepared.digest,check,authority,pausedProducer);check();
 const workStartedAt=unstartedSharedFollower(task)?Date.now():undefined;
 const resumeUnstarted=task.status==='blocked'&&canLaunchSharedFollower(task);
 task.projectRevision=saved.revision;task.sharedProduction={...shared,prepared:true,endFrame:prepared.endFrame,digest:prepared.digest,
  ...(workStartedAt===undefined?{}:{workStartedAt})};
 if(workStartedAt!==undefined&&resumeUnstarted){
  task.status='queued';delete task.error;
 }
 if(rebased)task.completed.blueprint={at:Date.now(),artifact:{revision:saved.revision,sharedFromProject:first.projectId,
  ...(task.completed.blueprint?.artifact.approved_claims ? {approved_claims:task.completed.blueprint.artifact.approved_claims} : {}),
  sharedFromTask:first.taskId,sharedSourceRevision:source.revision,ownEndingPreserved:true,formalReviewRequired:true,shared_preparation:proposal}};
 task.input.budget.model=Math.min(task.input.budget.model,Math.max(0,currentProducer.input.budget.model-currentProducer.attempts.model));
 task.input.budget.tts=Math.min(task.input.budget.tts,Math.max(0,currentProducer.input.budget.tts-currentProducer.attempts.tts));
 if(task.input.budget.routine){task.input.budget.routine.model=Math.min(task.input.budget.routine.model,task.input.budget.model);task.input.budget.routine.tts=Math.min(task.input.budget.routine.tts,task.input.budget.tts);}
 await save();return true;
}
