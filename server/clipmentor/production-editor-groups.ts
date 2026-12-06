import type {ProjectDoc} from '../../src/editor/types';
import {revisionOf} from '../../src/agent/external-edit-session';
import {picturePhaseLineIds} from '../../src/clipmentor/blueprint-picture-notices';
import {digestValue} from '../agent-runs/store-values';
import {openHeadlessEditor} from './headless-editor';
import {currentTeachingGroup,prepareTeachingEdit} from './production-teaching-edits';
import {currentGroupMaterial,type TeachingRepairScope} from './production-teaching-repair-scope';
import {candidateTeachingReview,currentGroupReviewDisposition,type GroupReviewDisposition} from './blueprint-review-board-disposition';
import {saveProductionControl,type ProductionTask,type EntryPreconditions} from './production-task';
import {productionTaskStore} from './production-task-store';

type EditorChange={
 baseRevision:string;beforeRevision:string;revision:string;unitId:string;lineId:string;text:string;
 scope?:TeachingRepairScope;reviewSubmitted?:true;
 retained:Array<{id:string;fingerprint:string;disposition:GroupReviewDisposition}>;
};
export type EditorDecisions={locks:Record<string,string>;change?:EditorChange;staged?:EditorChange};

export function blueprintEditorLines(doc:ProjectDoc,unitId:string){
 const group=currentTeachingGroup(doc,unitId);
 if(!group)return [];
 const ids=new Set(group.phases.filter(phase=>phase.mode==='explanation'||phase.mode===undefined&&typeof phase.line_id==='string').flatMap(picturePhaseLineIds));
 return [...ids].flatMap(id=>{
  const line=group.lines.find(row=>row.id===id);
  return line&&typeof line.narration_ms==='string'?[{id,text:line.narration_ms}]:[];
 });
}
export function editorGroupFingerprint(doc:ProjectDoc,unitId:string){
 if(!doc.clipMentorAnalysis?.source_breakdown)return;
 const [material]=currentGroupMaterial(doc,undefined,unitId);
 if(!material?.content)return;
 return digestValue([material.selection,material.content,material.evidenceContent]);
}
export function assertEditorLocks(doc:ProjectDoc,task:ProductionTask){
 const submitted=task.editorDecisions?.staged;
 if(submitted?.reviewSubmitted&&blueprintEditorLines(doc,submitted.unitId).find(line=>line.id===submitted.lineId)?.text!==submitted.text)
  throw Error('送审时不可改动编辑采用的原句。');
 assertLockedGroupsUnchanged(doc,task);
}
function assertLockedGroupsUnchanged(doc:ProjectDoc,task:ProductionTask){
 for(const [unitId,hash] of Object.entries(task.editorDecisions?.locks??{}))
  if(editorGroupFingerprint(doc,unitId)!==hash)throw Error('已锁定组的稿件或画面发生变化，请先解锁该组。');
}
export function editedGroupAwaitingReview(task:ProductionTask,doc:ProjectDoc,revision:string){
 const change=[task.editorDecisions?.staged,task.editorDecisions?.change].find(edit=>edit?.revision===revision);
 if(!change?.reviewSubmitted||task.status!=='blocked')return change;
 const receipt=candidateTeachingReview(task,revision);
 const submittedEpoch=`copy_review:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:teaching-baseline:`;
 if(!receipt?.effectKey.startsWith(submittedEpoch))return change;
 const lines=blueprintEditorLines(doc,change.unitId);
 if(!lines.some(line=>line.id===change.lineId&&line.text===change.text))return change;
 const disposition=currentGroupReviewDisposition(task,revision,change.unitId,lines.map(line=>line.id),receipt,doc);
 return disposition.level==='red'?change:undefined;
}
export function editorWriteUnpublished(task:ProductionTask,revision:string){
 const prepared=task.editorDecisions?.staged;
 return prepared?.beforeRevision===revision;
}
export function retainedEditorDisposition(task:ProductionTask,doc:ProjectDoc,revision:string,unitId:string){
 const frozen=editedGroupAwaitingReview(task,doc,revision)?.retained?.find(item=>item.id===unitId);
 if(frozen&&frozen.fingerprint===editorGroupFingerprint(doc,unitId))return frozen.disposition;
}

/** Stage with the ordinary candidate writer. Save the expected revision before publishing its bytes.
 * If the process exits between writes the old project still reads with its old judgment;
 * once committed, only the exact new revision can use the pending re-review. */
export async function replaceEditorLine(task:ProductionTask,doc:ProjectDoc,unitId:string,lineId:unknown,text:unknown,
 origin:string,scope:TeachingRepairScope|undefined,guards:EntryPreconditions){
 if(typeof lineId!=='string'||typeof text!=='string'||!text.trim()||text!==text.trim()||text.length>4000)
  throw Error('请填写有效的马来语原句，首尾不要留空。');
 const line=blueprintEditorLines(doc,unitId).find(entry=>entry.id===lineId);
 if(!line||line.text===text)throw Error('请选择本组有修改的现行口播。');
 let preparedRevision:string|undefined;
 const editor=await openHeadlessEditor({projectId:task.projectId,runId:task.taskId,origin,review:task.input.reviewer,
  stageEditWrites:true,assertCurrent:async()=>{
   if(!preparedRevision)return;
   const current=await productionTaskStore.load(task.projectId,task.taskId);
   if(current.status!==task.status||current.editorDecisions?.staged?.revision!==preparedRevision)
    throw Error('任务或原句已变化，请重新打开蓝图。');
  },effect:async()=>{throw Error('原句修改不能调用模型。');}});
 try{
  const base=revisionOf(doc);
  if(editor.revision!==base)throw Error('蓝图已更新，请刷新。');
  assertEditorLocks(doc,task);
  // Never present a translation of the previous wording as the editor's meaning.
  const target={unitId,lineId,action:'set_copy_candidate' as const,location:'本组口播'};
  const args={id:unitId,action:target.action,record:{line_id:lineId,narration_ms:text,zh:'本句中文大意待核对。'},
   expectedRevision:doc.clipMentorAnalysis!.revision,reason:'采用编辑填写的马来语原句。',
   actor:{operator:'task_operator',executor:'production_host',instruction:'按编辑原句保存',identity:'local_declared_not_authenticated'}};
  const prepared=prepareTeachingEdit(doc,args,[target]);
  if('failure' in prepared)throw Error('这句无法在保留原画面时保存。');
  const result=await editor.execute('revise_clipmentor_analysis',prepared.write,'editor-literal-copy');
  if(!result||typeof result!=='object'||'error' in result)throw Error('原句与现行画面或证据不匹配，请核对。');
  const after=editor.getDoc();
  prepared.assertWrite(after);assertLockedGroupsUnchanged(after,task);
  if(blueprintEditorLines(after,unitId).find(entry=>entry.id===lineId)?.text!==text)throw Error('口播原句未完整保留。');
  const revision=revisionOf(after);
  const next=structuredClone(task);
  const previous=editedGroupAwaitingReview(task,doc,base);
  const receipt=candidateTeachingReview(task,base);
  const retained=previous?.retained??doc.clipMentorAnalysis!.source_breakdown!.units.flatMap(unit=>{
   if(unit.unit_id===unitId)return [];
   const fingerprint=editorGroupFingerprint(doc,unit.unit_id);
   if(!fingerprint)return [];
   const lineIds=blueprintEditorLines(doc,unit.unit_id).map(line=>line.id);
   return [{id:unit.unit_id,fingerprint,disposition:currentGroupReviewDisposition(task,base,unit.unit_id,lineIds,receipt,doc)}];
  });
  next.editorDecisions={locks:next.editorDecisions?.locks??{},change:previous,staged:{
   baseRevision:previous?.baseRevision??base,beforeRevision:base,revision,unitId,lineId,text,scope,retained}};
  await saveProductionControl(task,next,productionTaskStore,guards,doc,task.sequence);
  preparedRevision=revision;
  const resultRevision=await editor.commit();
  if(resultRevision.revision!==revision)throw Error('蓝图保存后版本不符，请刷新。');
  return revision;
 }finally{await editor.close();}
}
