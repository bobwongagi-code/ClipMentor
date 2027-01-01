import type {ProjectDoc} from '../../src/editor/types';
import {picturePhaseLineIds} from '../../src/clipmentor/blueprint-picture-notices';
import {digestValue} from '../agent-runs/store-values';
import {currentTeachingGroup} from './production-teaching-edits';
import {currentGroupMaterial} from './production-teaching-repair-scope';
import type {ProductionTask} from './production-types';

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
 const analysis=doc.clipMentorAnalysis;
 const v3=analysis.blueprintMode==='v3';
 const [material]=currentGroupMaterial(doc,undefined,unitId,v3);
 if(!material?.content)return;
 const parts=[material.selection,material.content,material.evidenceContent];
 if(v3){
  const unit=analysis.blueprint.find(u=>u.unit_id===unitId) as {v2?:unknown}|undefined;
  parts.push(digestValue({protocol:analysis.protocolHash,teaching:unit?.v2}));
 }
 return digestValue(parts);
}
export function assertEditorLocks(doc:ProjectDoc,task:ProductionTask){
 const submitted=task.editorDecisions?.staged;
 if(submitted?.reviewSubmitted&&blueprintEditorLines(doc,submitted.unitId).find(line=>line.id===submitted.lineId)?.text!==submitted.text)
  throw Error('送审时不可改动编辑采用的原句。');
 assertLockedGroupsUnchanged(doc,task);
}
export function assertLockedGroupsUnchanged(doc:ProjectDoc,task:ProductionTask){
 for(const [unitId,hash] of Object.entries(task.editorDecisions?.locks??{}))
  if(editorGroupFingerprint(doc,unitId)!==hash)throw Error('已锁定组的稿件或画面发生变化，请先解锁该组。');
}
