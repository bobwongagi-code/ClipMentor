import {createHash,randomUUID} from 'node:crypto';
import {basename,join} from 'node:path';
import {readFile} from 'node:fs/promises';
import type {ProjectDoc} from '../../src/editor/types';
import {revisionOf} from '../../src/agent/external-edit-session';
import {loadAgentRuntimeSidecar,type AgentArtifactIndexEntry} from '../../src/persist/agentRuntimeStore';
import {digestValue} from '../agent-runs/store-values';
import {loadOfflineProjectVersion,loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {getStoredEntry} from '../plugins/project-store';
import {blueprintEditorLines,assertEditorLocks} from './production-editor-groups';
import {assertTeachingRepairScope,currentGroupMaterial} from './production-teaching-repair-scope';
import {candidateTeachingReview,currentGroupReviewDisposition,groupProductionHold} from './blueprint-review-board-disposition';
import {blueprintReviewEndings,panelSelectionReviewScope,panelSelectionReviewSummary} from './production-panel-review';
import {loadReviewBoardInput,renderReviewBoards} from './blueprint-review-board';
import {canServeHumanBoard,reviewBoardArtifactRoot} from './blueprint-review-board-artifacts';
import {blueprintTimingFindings,withPictureTiming} from './blueprint-picture-timing';
import {createLineAudition} from './blueprint-line-audio';
import {displayCopy} from './blueprint-review-board-controls';
import {selectProductionAudience,publishedProductionParent} from './production-output-authority';
import {publicEndingSpeechFor} from './blueprint-review-board-ending';
import {spokenTeachingView} from './source-viewer-lesson';
import {isSafeUploadName} from '../media-dir';
import {boundVisualCriteria} from './visual-done-criteria';
import {productionWorkDeadline} from './production-shared-clock';
import {handoffKey} from './handoff';
import {intactAsset} from './material-intake';
import {decodePublishedProductionCheckpoint,loadPublishedProductionCheckpoint} from './production-task-history';
import {openHeadlessEditor} from './headless-editor';
import {
 isPanelBlueprintDraft, panelAuthorCheckMatches, pendingBlueprintPause, productionOpeningComparison,
 saveProductionControl, type EntryPreconditions, type ProductionTask,
} from './production-task';
import {panelBlueprintRequirementsDigest, productionReviewRequirements} from './production-review-requirements';
import {productionTaskStore} from './production-task-store';

type EditorialDecision = {question:string;answer:string};
type Option = {id:string;label:string;changes:string[];decisions?:EditorialDecision[];revision:string;digest:string;checkpoint:AgentArtifactIndexEntry;board:{name:string;sha256:string}};
export type BlueprintDirectionRequest = {
 id:string;baseRevision:string;baseDigest:string;requirements:string;options:Option[];selected?:string;adopted?:true;
};
type Saved = {doc:ProjectDoc;revision:string};

const stale='这批蓝图方案已变化，请刷新后查看。';
const changed='蓝图方案改动了已经确认的内容。';
const scopeIdentity=(task:ProductionTask)=>digestValue([
 task.input.sourceAssetId,task.input.product,task.input.doneCriteria,task.input.openingComparison,
 task.input.panelDelivery,task.input.blueprintGeneration,task.input.voice,
]);

async function readOption(task:ProductionTask,index:AgentArtifactIndexEntry,base:Saved,requirements:string){
 if(index.projectId!==task.projectId||index.runId!==task.taskId||index.toolName!=='clipmentor-production-task')throw Error(stale);
 const checkpoint=decodePublishedProductionCheckpoint(await loadPublishedProductionCheckpoint(index),index,task.projectId,task.taskId);
 const revision=checkpoint.projectRevision;
 if(!revision||checkpoint.stage!=='copy_review'||checkpoint.status!=='awaiting_blueprint'||checkpoint.blueprintApproval
  ||checkpoint.productionChildren?.length||scopeIdentity(checkpoint)!==scopeIdentity(task)
  ||!panelAuthorCheckMatches(checkpoint,revision,requirements)||checkpoint.repairContext?.activeRepair?.pending_blueprint_feedback
  ||(checkpoint.completed.blueprint?.at??Infinity)>=productionWorkDeadline(task))
  throw Error('方案尚未通过整版审核。');
 const doc=base.revision===revision?base.doc:await loadOfflineProjectVersion(task.projectId,revision);
 const scope=task.input.panelDelivery;
 const receipt=candidateTeachingReview(checkpoint,revision);
 if(!doc||!scope||!receipt?.judgment||!receipt.frames?.length
  ||digestValue(task.effects[receipt.effectKey]??null)!==digestValue(checkpoint.effects[receipt.effectKey]??null)
  ||doc.clipMentorAnalysis?.source.asset_id!==task.input.sourceAssetId
  ||digestValue(doc.clipMentorAnalysis?.source??null)!==digestValue(base.doc.clipMentorAnalysis?.source??null)
  ||blueprintReviewEndings(doc).length!==2)throw Error('方案缺少可核对的原片或独立审核。');
 const review=receipt.judgment as NonNullable<ReturnType<typeof panelSelectionReviewScope>>['review'];
 if(review.whole_film?.status!=='ok'||review.creator_checks?.film.some(check=>check.status!=='ok')
  ||review.confirmed_teaching_checks?.some(check=>check.status==='missing'))
  throw Error('方案的整体讲解或前后承接尚未通过。');
 selectProductionAudience(doc,'existing_partner');
 selectProductionAudience(doc,'new_contact');
 return {checkpoint,doc,revision,receipt};
}

function assertProtected(task:ProductionTask,base:Saved,option:Awaited<ReturnType<typeof readOption>>,requirements:string) {
 assertEditorLocks(option.doc,task);
 const scope=task.repairContext?.activeRepair?.teaching_repair_scope;
 const restructure=scope?.mainArbitration||scope?.groupPlayback?scope:undefined;
 if(restructure)assertTeachingRepairScope(restructure,option.doc,true);
 const selection=panelSelectionReviewScope(task,requirements);
 const selectionSummary=selection&&panelSelectionReviewSummary(selection,base);
 const baseReview=candidateTeachingReview(task,base.revision)?.judgment as Parameters<typeof currentGroupMaterial>[1];
 const optionReview=option.receipt.judgment as Parameters<typeof currentGroupMaterial>[1];
 const before=currentGroupMaterial(base.doc,baseReview);
 const after=currentGroupMaterial(option.doc,optionReview);
 let previous=-1;
 for(const [position,group] of before.entries()){
  const oldVerdict=baseReview?.units.find(unit=>unit.unit_id===group.id);
  if(restructure?.mainArbitration&&restructure.editable.includes(group.id)&&!task.editorDecisions?.locks[group.id])continue;
  const frozen=!!task.editorDecisions?.locks[group.id]||oldVerdict?.status==='ok';
  const selectionPassed=selectionSummary?.groups[position]?.passed===true;
  if(!frozen&&!selectionPassed)continue;
  const index=after.findIndex(entry=>entry.id===group.id),current=after[index];
  if(!current||index<=previous||current.selection!==group.selection
   ||frozen&&(current.content!==group.content||current.evidenceContent!==group.evidenceContent||current.reviewEvidence!==group.reviewEvidence
    ||digestValue(oldVerdict??null)!==digestValue(optionReview?.units.find(unit=>unit.unit_id===group.id)??null)))throw Error(changed);
  previous=index;
 }
}

async function policyGuard(task:ProductionTask){
 const key=handoffKey(task.projectId),entry=await getStoredEntry(key);
 const policy=await productionReviewRequirements(task.projectId);
 if(entry.found&&digestValue(entry.value)!==digestValue(policy))throw Error(stale);
 return {policy,guards:[{key,digest:entry.found?digestValue(entry.value):null}]};
}

/** Called by the local maintenance host with completed, exact checkpoints. */
export async function offerSavedBlueprintDirections(projectId:string,taskId:string,specs:readonly {
 checkpointId:string;label:string;changes:readonly string[];decisions?:readonly EditorialDecision[];
}[]){
 const task=await productionTaskStore.load(projectId,taskId);
 const base=await loadOfflineStoredProject(projectId);
 if(!isPanelBlueprintDraft(task)||task.status!=='blocked'||task.blueprintRequests?.direction?.selected||task.blueprintRequests?.final
  ||!base?.doc.clipMentorAnalysis?.source_breakdown||task.projectRevision!==base.revision||await pendingBlueprintPause(task)
  ||specs.length<1||specs.length>8||new Set(specs.map(spec=>spec.checkpointId)).size!==specs.length)throw Error(stale);
 await publishedProductionParent(task);
 const {policy,guards}=await policyGuard(task);
 const requirements=panelBlueprintRequirementsDigest(policy);
 if(task.blueprintRequests?.direction&&await visibleBlueprintDirections(task,base,requirements))throw Error(stale);
 const options:Option[]=[];
 const {prepareProductionCopyReview}=await import('./stage-blueprint');
 const audition=createLineAudition();
 const history=await loadAgentRuntimeSidecar(projectId);
 for(const spec of specs){
  const label=displayCopy(spec.label),changes=spec.changes.map(change=>displayCopy(change));
  const decisions=spec.decisions?.map(({question,answer})=>({question:displayCopy(question),answer:displayCopy(answer)}));
  if(decisions&&(decisions.length>3||new Set(decisions.map(item=>item.question)).size!==decisions.length
   ||decisions.some(item=>!item.question||!item.answer||item.question.length>150||item.answer.length>200)))throw Error('请填写可供比较的编辑决定。');
  if(!label||label.length>100||!changes.length||changes.length>12||changes.some(change=>!change||change.length>400))throw Error('请给出方案讲法和实际变化。');
  const index=history.artifacts.find(entry=>entry.artifactId===spec.checkpointId);
  if(!index)throw Error(stale);
  const candidate=await readOption(task,index,base,requirements);
  assertProtected(task,base,candidate,requirements);
  const {checkpoint,doc,receipt,revision}=candidate;
  if(options.some(option=>option.revision===revision))throw Error(stale);
  const prepared=await prepareProductionCopyReview(checkpoint,doc,revision,boundVisualCriteria(policy),
   productionOpeningComparison(checkpoint,policy,doc),AbortSignal.timeout(60_000));
  if(!('prepared' in prepared)||prepared.prepared.reviewed.subject.digest!==checkpoint.completed.blueprint?.artifact.blueprint_digest)
   throw Error('方案尚未通过蓝图制作前的核对。');
  const units=doc.clipMentorAnalysis!.source_breakdown!.units;
  const timing=await blueprintTimingFindings(doc,audition,task.input.voice);
  const dispositions=units.map(unit=>{
   const lines=blueprintEditorLines(doc,unit.unit_id);
   const disposition=currentGroupReviewDisposition(checkpoint,revision,unit.unit_id,lines.map(line=>line.id),receipt,doc);
   return {level:withPictureTiming(disposition,timing.get(unit.unit_id)).level,locked:!!task.editorDecisions?.locks[unit.unit_id]};
  });
  if(groupProductionHold(dispositions))throw Error('蓝图片段尚不能确认。');
  const digest=digestValue(doc);
  const board=await loadReviewBoardInput(projectId);
  const shown=new Set<string>(),unreadable=new Set<string>();
  board.value=doc;board.sha256=digest;board.readOnly=true;
  board.publicEndingSpeech=publicEndingSpeechFor(doc,task.input);
  board.teachingGoals=spokenTeachingView(doc,checkpoint).reviewGoals;
  board.groupReview=(id,_lines,picturesVisible)=>{
   shown.add(id);if(!picturesVisible)unreadable.add(id);
   return {level:'green',message:'可确认本组'};
  };
  const rendered=await renderReviewBoards(board,join(reviewBoardArtifactRoot(projectId),'direction-check',digest),undefined,'human');
  const preview=rendered.artifacts[0];
  if(!preview||unreadable.size||units.some(unit=>!shown.has(unit.unit_id)))throw Error('方案有画面无法读取。');
  const bytes=await readFile(preview.path);
  if(!canServeHumanBoard(bytes))throw Error('方案预览无法打开。');
  options.push({id:String(options.length+1),label,changes,decisions,revision,digest,checkpoint:index,
   board:{name:basename(preview.path),sha256:createHash('sha256').update(bytes).digest('hex')}});
 }
 const request={id:randomUUID(),baseRevision:base.revision,baseDigest:digestValue(base.doc),requirements,options};
 const next=structuredClone(task);
 next.blueprintRequests={direction:request};
 await saveProductionControl(task,next,productionTaskStore,guards,base.doc,task.sequence);
 return request.id;
}

export async function visibleBlueprintDirections(task:ProductionTask,saved:Saved,requirements:string){
 const batch=task.blueprintRequests?.direction;
 if(!batch||batch.adopted||task.status!=='blocked'||task.blueprintRequests?.final||batch.requirements!==requirements)return;
 const options=batch.selected?batch.options.filter(option=>option.id===batch.selected):batch.options;
 if(!options.length||saved.revision!==batch.baseRevision&&!(batch.selected&&saved.revision===options[0].revision))return;
 if(saved.revision===batch.baseRevision&&digestValue(saved.doc)!==batch.baseDigest)return;
 // History is bounded. Never present an action after its exact revision has fallen out of storage.
 for(const option of options){
  const doc=option.revision===saved.revision?saved.doc:await loadOfflineProjectVersion(task.projectId,option.revision);
  if(!doc||digestValue(doc)!==option.digest||!await verifiedDirectionBoard(task,option).catch(()=>undefined))return;
 }
 return {id:batch.id,selected:batch.selected,questions:batch.selected?undefined:independentQuestions(options),
  options:options.map(({id,label,changes,decisions})=>({id,label,changes,answers:decisions?.map(item=>item.answer)}))};
}

function independentQuestions(options:readonly Option[]){
 const topics=options[0]?.decisions?.map(item=>item.question)??[];
 if(topics.length<2||options.some(option=>option.decisions?.length!==topics.length
  ||option.decisions.some((item,index)=>item.question!==topics[index])))return;
 const rows=options.map(option=>option.decisions!.map(item=>item.answer));
 const questions=topics.map((question,index)=>({question,answers:[...new Set(rows.map(row=>row[index]))]}));
 const complete=questions.every(item=>item.answers.length>1)&&questions.reduce((count,item)=>count*item.answers.length,1)===options.length;
 if(complete&&new Set(rows.map(row=>JSON.stringify(row))).size===options.length)return questions;
}

function optionBoardPath(task:ProductionTask,option:Option){
 if(!/^[a-f0-9]{64}$/.test(option.digest)||!isSafeUploadName(option.board?.name)||!option.board.name.endsWith('.html'))throw Error(stale);
 return join(reviewBoardArtifactRoot(task.projectId),'direction-check',option.digest,option.board.name);
}

async function verifiedDirectionBoard(task:ProductionTask,option:Option){
 const bytes=await readFile(optionBoardPath(task,option));
 if(createHash('sha256').update(bytes).digest('hex')!==option.board.sha256||!canServeHumanBoard(bytes))throw Error(stale);
 return bytes;
}

export async function readBlueprintDirectionBoard(task:ProductionTask,saved:Saved,requirements:string,requestId:string,optionId:string){
 const visible=await visibleBlueprintDirections(task,saved,requirements);
 if(visible?.id!==requestId||!visible.options.some(option=>option.id===optionId))throw Error(stale);
 const option=task.blueprintRequests!.direction!.options.find(option=>option.id===optionId)!;
 return verifiedDirectionBoard(task,option);
}

/** Persist one immutable intent before changing the project. A retry can finish that intent. */
export async function adoptBlueprintDirection(task:ProductionTask,saved:Saved,requestId:unknown,id:unknown,sequence:unknown,origin:string){
 const batch=task.blueprintRequests?.direction;
 const option=batch?.options.find(option=>option.id===id);
 if(!batch||batch.id!==requestId||!option||batch.selected&&batch.selected!==id)throw Error(stale);
 if(batch.adopted){
  if(task.projectRevision!==saved.revision||saved.revision!==option.revision||digestValue(saved.doc)!==option.digest)throw Error(stale);
  return saved.revision;
 }
 if(task.status!=='blocked'||task.blueprintRequests?.final||await pendingBlueprintPause(task)
  ||!batch.selected&&sequence!==task.sequence)throw Error(stale);
 const {policy,guards}=await policyGuard(task);
 const requirements=panelBlueprintRequirementsDigest(policy);
 if(requirements!==batch.requirements)throw Error(stale);
 const baseDoc=batch.baseRevision===saved.revision?saved.doc:await loadOfflineProjectVersion(task.projectId,batch.baseRevision);
 if(!baseDoc||digestValue(baseDoc)!==batch.baseDigest)throw Error(stale);
 const base={doc:baseDoc,revision:batch.baseRevision};
 if(!batch.selected)await readBlueprintDirectionBoard(task,saved,requirements,batch.id,option.id);
 const candidate=await readOption(task,option.checkpoint,base,requirements);
 if(candidate.revision!==option.revision||digestValue(candidate.doc)!==option.digest
  ||saved.revision!==base.revision&&!(batch.selected&&saved.revision===option.revision&&digestValue(saved.doc)===option.digest))throw Error(stale);
 assertProtected(task,base,candidate,requirements);
 const delivery=task.input.panelDelivery!;
 const required=[task.input.sourceAssetId,delivery.productAssetId,delivery.salesAssetId,delivery.ctaAssetId];
 const present=await Promise.all(required.map(async id=>{
  const asset=candidate.doc.assets.find(asset=>asset.id===id);
  return !!asset&&await intactAsset(asset);
 }));
 if(!present.every(Boolean))throw Error('原片暂时无法读取。');
 let intent=task;
 if(!batch.selected){
  intent=structuredClone(task);
  intent.blueprintRequests!.direction!.selected=option.id;
  await saveProductionControl(task,intent,productionTaskStore,guards,saved.doc,task.sequence);
 }
 if(saved.revision!==option.revision)await saveSelectedProject(intent,base,candidate.doc,guards,origin);
 const current=await loadOfflineStoredProject(task.projectId);
 if(!current||current.revision!==option.revision||digestValue(current.doc)!==option.digest)throw Error(stale);
 const next=structuredClone(intent);
 next.blueprintRequests!.direction!.adopted=true;
 next.projectRevision=option.revision;
 next.completed.blueprint=candidate.checkpoint.completed.blueprint;
 next.completed.copy_review=candidate.checkpoint.completed.copy_review;
 next.status='awaiting_blueprint';next.stage='copy_review';
 const arbitration=next.repairContext?.history?.teaching_main_arbitration;
 delete next.error;
 if(arbitration)next.repairContext={history:{teaching_main_arbitration:arbitration}};
 else delete next.repairContext;
 await saveProductionControl(intent,next,productionTaskStore,guards,current.doc,intent.sequence);
 return current.revision;
}

async function saveSelectedProject(task:ProductionTask,base:Saved,doc:ProjectDoc,guards:EntryPreconditions,origin:string){
 const editor=await openHeadlessEditor({projectId:task.projectId,runId:task.taskId,origin,review:task.input.reviewer,stageEditWrites:true,
  assertCurrent:async()=>{
   const current=await productionTaskStore.load(task.projectId,task.taskId);
   if(current.sequence!==task.sequence||await pendingBlueprintPause(current))throw Error(stale);
   for(const guard of guards??[]){
    const entry=await getStoredEntry(guard.key);
    if((entry.found?digestValue(entry.value):null)!==guard.digest)throw Error(stale);
   }
  },effect:async()=>{throw Error('采用保存的蓝图不能调用模型。');}});
 try{
  if(editor.revision!==base.revision||digestValue(editor.getDoc())!==digestValue(base.doc))throw Error(stale);
  editor.context.commands.applyDoc(doc);
  const result=await editor.commit();
  if(result.revision!==revisionOf(doc))throw Error(stale);
 }finally{await editor.close();}
}
