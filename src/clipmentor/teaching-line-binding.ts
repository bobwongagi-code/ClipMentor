import type {ProjectDoc} from '../editor/types';
import {picturePlanCopyError,type SourceBreakdown} from './source-breakdown';

const row=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);

// A saved narration line can contain several spoken sentences. Selection is by
// the current line's ordinal; its ID and teaching-point eligibility are host-owned.
export function creatorTeachingLines(baseline:SourceBreakdown,unit:SourceBreakdown['units'][number],raw:readonly unknown[]) {
  const explained=new Set(unit.coverage.filter(c=>c.treatment==='explain').map(c=>c.point_id));
  const primary=baseline.points.filter(p=>p.role==='primary' && explained.has(p.point_id)).map(p=>p.point_id);
  const anchors=primary.length?new Set(primary):explained;
  return raw.flatMap((line,i)=>{
    if (!row(line)||typeof line.id!=='string'||!line.id.trim()||typeof line.narration_ms!=='string'||!line.narration_ms.trim()) return [];
    const points=Array.isArray(line.point_ids)?line.point_ids:[line.point];
    return [{number:i+1,id:line.id,narration:line.narration_ms,primary:points.some(id=>typeof id==='string'&&anchors.has(id))}];
  });
}

export function teachingLineMirrorMatches(lines:readonly unknown[],mirror:unknown) {
  return mirror===undefined||JSON.stringify(lines)===JSON.stringify(mirror);
}

function eligibleTeachingLines(baseline:SourceBreakdown,unit:SourceBreakdown['units'][number],lines:readonly unknown[]) {
  const counts=new Map<string,number>();
  for (const line of lines) {
    if (row(line)&&typeof line.id==='string') counts.set(line.id,(counts.get(line.id)??0)+1);
  }
  return creatorTeachingLines(baseline,unit,lines).filter(line=>line.primary&&counts.get(line.id)===1);
}

// Only an intact, pending draft with a missing pointer can use a metadata-only correction.
export function pendingTeachingLine(doc:ProjectDoc,unitId:unknown) {
  const analysis=doc.clipMentorAnalysis, baseline=analysis?.source_breakdown;
  const registered=baseline?.units.find(u=>u.unit_id===unitId);
  const unit=analysis?.blueprint.find(u=>u.unit_id===unitId);
  if (!analysis||!baseline||!registered||!unit||!('internal_review' in unit)||!row(unit.internal_review)) return;
  const internal=unit.internal_review;
  const scriptId=internal.current_script_candidate,planId=internal.current_picture_plan;
  if (typeof scriptId!=='string'||typeof planId!=='string') return;
  const candidate=internal[scriptId],plan=internal[planId];
  if (!row(candidate)||!Array.isArray(candidate.lines)||!row(plan)||plan.script_candidate_id!==scriptId
    ||plan.review_status!=='pending'||plan.production_allowed!==false||plan.creator_conclusion_line_id!==undefined
    ||!teachingLineMirrorMatches(candidate.lines,plan.selected_narration)||picturePlanCopyError(plan,candidate)) return;
  const source=analysis.source;
  if (!source.sourceContentHash||doc.assets.find(a=>a.id===source.asset_id)?.sourceContentHash!==source.sourceContentHash) return;
  if (plan.source_binding!==undefined && (!row(plan.source_binding)||plan.source_binding.asset_id!==source.asset_id
    ||plan.source_binding.sourceContentHash!==source.sourceContentHash)) return;
  const options=eligibleTeachingLines(baseline,registered,candidate.lines);
  if (options.length) return {unit,plan,options};
}

type Selection={number:unknown}|{id:unknown};

export function bindTeachingLine(baseline:SourceBreakdown,unit:SourceBreakdown['units'][number],raw:readonly unknown[],
  selection:Selection) {
  const eligible=eligibleTeachingLines(baseline,unit,raw);
  return selectTeachingLine(unit.unit_id,eligible,selection);
}

export function selectTeachingLine(unitId:string,eligible:ReturnType<typeof eligibleTeachingLines>,selection:Selection): {id:string}|{error:string;code:'first_copy_conclusion';location:string} {
  let chosen;
  if ('number' in selection) chosen=eligible.find(line=>line.number===selection.number);
  else if (selection.id!==undefined) chosen=eligible.find(line=>line.id===selection.id);
  else if (eligible.length===1) chosen=eligible[0];
  if (chosen) return {id:chosen.id};
  const options=eligible.map(line=>line.number+'「'+line.narration+'」').join('、');
  return {code:'first_copy_conclusion',location:'组 '+unitId,error:options
    ? '请选择真正承载本组教学决定的现行口播行。可选：'+options
    : '本组没有带有效主讲点且编号唯一的现行马来语口播行，请核对口播与教学点绑定。'};
}
