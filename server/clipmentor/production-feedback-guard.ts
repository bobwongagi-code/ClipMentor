import {createHash} from 'node:crypto';
import {deliverySectionsFromDoc} from '../../src/clipmentor/delivery-bindings';
import type {ProjectDoc} from '../../src/editor/types';

type Row=Record<string,unknown>;
const row=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
type FrameRange=[number,number];
const contained=(ranges:FrameRange[],item:{startFrame:number;durationInFrames:number})=>
 ranges.some(([start,end])=>item.startFrame>=start&&item.startFrame+item.durationInFrames<=end);

function canonical(value:unknown):string {
 if(value===null||typeof value!=='object')return JSON.stringify(value)??'null';
 if(Array.isArray(value))return `[${value.map(canonical).join(',')}]`;
 return `{${Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}
export const previewFactsDigest=(value:unknown)=>createHash('sha256').update(canonical(value)).digest('hex');

function protectedV2Source(doc: ProjectDoc, groups: readonly string[]) {
 const analysis=doc.clipMentorAnalysis!;
 const ledger=analysis.source_breakdown!;
 const selected=new Set(groups);
 const keptUnits=ledger.units.filter(unit=>!selected.has(unit.unit_id));
 const editUnits=ledger.units.filter(unit=>selected.has(unit.unit_id));
 const pointIds=(units:typeof ledger.units)=>new Set(units.flatMap(unit=>unit.coverage.map(point=>point.point_id)));
 const keptPointIds=pointIds(keptUnits),editPointIds=pointIds(editUnits);
 const keptPoints=ledger.points.filter(point=>!editPointIds.has(point.point_id)||keptPointIds.has(point.point_id));
 const editPoints=ledger.points.filter(point=>!keptPoints.includes(point));
 const segmentIds=(units:typeof ledger.units,points:typeof ledger.points)=>new Set([
  ...units.flatMap(unit=>[...unit.original_segment_ids,...unit.explanation_segment_ids]),
  ...points.flatMap(point=>point.segment_ids),
 ]);
 const keptSegmentIds=segmentIds(keptUnits,keptPoints),editSegmentIds=segmentIds(editUnits,editPoints);
 const keptSegments=ledger.segments.filter(segment=>!editSegmentIds.has(segment.segment_id)||keptSegmentIds.has(segment.segment_id));
 const keptAnalysisPoints=analysis.points.filter(point=>!selected.has(point.unit_id)||keptPointIds.has(point.point_id));
 const evidenceIds=(segments:typeof ledger.segments,points:typeof analysis.points)=>new Set([
  ...segments.flatMap(segment=>[...segment.visible_evidence_ids,...segment.claim_evidence_ids,...segment.interpretation_evidence_ids]),
  ...points.flatMap(point=>point.evidence_ids),
 ]);
 const keptEvidence=evidenceIds(keptSegments,keptAnalysisPoints);
 for(const section of deliverySectionsFromDoc(doc))for(const id of section.evidence_ids)keptEvidence.add(id);
 const editEvidence=evidenceIds(ledger.segments.filter(segment=>!keptSegments.includes(segment)),
  analysis.points.filter(point=>!keptAnalysisPoints.includes(point)));
 return {source:analysis.source,transcription:analysis.source_transcription,
  ledger:{...ledger,units:keptUnits,points:keptPoints,segments:keptSegments},
  points:keptAnalysisPoints,evidence:analysis.evidence.filter(item=>!editEvidence.has(item.evidence_id)||keptEvidence.has(item.evidence_id))};
}

export function assertLocalFeedbackPreservation(before:ProjectDoc,after:ProjectDoc,feedback:Row|undefined){
 if(!feedback)return;
 const execution=feedback.kind==='execution',groups=Array.isArray(feedback.unit_ids)?feedback.unit_ids:[];
 if(!execution&&!groups.length)return;
 if(!Array.isArray(feedback.item_ids)||!row(feedback.preview)||feedback.preview.timelineId!==before.activeTimelineId
  ||(execution?!feedback.item_ids.length:!Array.isArray(feedback.output_frames)||!feedback.output_frames.length))throw new Error('feedback_scope_missing');
 const allowed=new Set(feedback.item_ids),ranges=(feedback.output_frames??[]) as FrameRange[];
 const envelope=(doc:ProjectDoc)=>{const {timelines:_timelines,assets:_assets,clipMentorAnalysis:_analysis,...rest}=doc;return rest;};
 const same=(a:unknown,b:unknown)=>previewFactsDigest(a)===previewFactsDigest(b);
 if(!same(envelope(before),envelope(after)))throw new Error('feedback_changed_project_context');
 if(execution){
  if(!same(before.clipMentorAnalysis,after.clipMentorAnalysis))throw new Error('feedback_execution_cannot_change_blueprint');
 }else{
  const prior=before.clipMentorAnalysis,current=after.clipMentorAnalysis;
  const protectedUnits=(analysis:typeof prior)=>analysis?.blueprint.filter(unit=>!groups.includes(unit.unit_id));
  const v2=prior?.import_origin==='blueprint_v2'&&current?.import_origin==='blueprint_v2'
   &&prior.source_breakdown&&current.source_breakdown;
  if(!same(prior?.blueprint.map(unit=>unit.unit_id),current?.blueprint.map(unit=>unit.unit_id))
   ||!same(protectedUnits(prior),protectedUnits(current))
   ||(v2?!same(protectedV2Source(before,groups),protectedV2Source(after,groups)):!same(prior?.source_breakdown,current?.source_breakdown))
   ||!same(deliverySectionsFromDoc(before),deliverySectionsFromDoc(after)))
   throw new Error('feedback_changed_unaffected_blueprint');
  if(!v2&&prior?.evidence.some(e=>!same(e,current?.evidence.find(other=>other.evidence_id===e.evidence_id))))
   throw new Error('feedback_changed_source_evidence');
 }
 const scoped=(i:ProjectDoc['timelines'][number]['items'][number])=>execution?allowed.has(i.id):contained(ranges,i);
 const strip=(doc:ProjectDoc)=>doc.timelines.map(t=>({...t,selectedId:null,selectedIds:[],items:t.items.filter(i=>!(t.id===before.activeTimelineId&&scoped(i)))}));
 if(!same(strip(before),strip(after)))throw new Error('feedback_changed_unaffected_timeline');
 const next=after.timelines.find(t=>t.id===before.activeTimelineId);
 if(execution&&(!next||[...allowed].some(id=>!next.items.some(i=>i.id===id))))throw new Error('feedback_local_item_removed');
 if(execution&&ranges.length&&next?.items.some(item=>allowed.has(item.id)&&!contained(ranges,item)))
  throw new Error('feedback_scope_item_moved_outside');
 const referenced=new Set(strip(after).flatMap(t=>t.items.map(i=>i.sourceAssetId)));
 for(const asset of before.assets)if((referenced.has(asset.id)||execution&&asset.kind!=='motion-graphic')
   &&!same(asset,after.assets.find(a=>a.id===asset.id)))throw new Error('feedback_changed_shared_asset:'+asset.id);
}
