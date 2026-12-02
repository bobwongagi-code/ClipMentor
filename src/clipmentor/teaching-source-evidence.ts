import type {ClipMentorAnalysis} from './analysis';
import type {ProjectDoc} from '../editor/types';

export function hasCurrentTeachingSource(doc:ProjectDoc, assetId=doc.clipMentorAnalysis?.source.asset_id){
 const source=doc.clipMentorAnalysis?.source;
 return !!source?.sourceContentHash && source.asset_id===assetId && doc.assets.some(asset=>
  asset.id===assetId && asset.kind==='video' && asset.sourceContentHash===source.sourceContentHash);
}

export function teachingSourceEvidence(analysis:ClipMentorAnalysis){
 const observations=new Map(analysis.observations?.map(observation=>[observation.observation_id,observation]));
 const byId=new Map(analysis.evidence.map(entry=>[entry.evidence_id,entry]));
 const transcriptIds=new Set(analysis.transcripts.filter(entry=>entry.words.length).map(entry=>entry.source_id));
 const imported=new Set(analysis.audit.filter(entry=>entry.action==='import_source_video_evidence'&&entry.actor.executor==='production_host').map(entry=>entry.target_id));
 const evidence = analysis.evidence.flatMap(entry => {
  if (!['visible_action','original_claim'].includes(entry.kind)||entry.call_status==='failed'
   ||entry.supporting_evidence_ids.some(id=>!byId.has(id)||byId.get(id)?.call_status==='failed')) return [];
  if(entry.observation_id||entry.observation_method==='main_agent_direct_image_read_not_independently_verified'){
   const observation=entry.observation_id?observations.get(entry.observation_id):undefined;
   if(observation?.status!=='images_returned'||observation.source_hash!==analysis.source.sourceContentHash
    ||!entry.supporting_evidence_ids.length||!entry.supporting_evidence_ids.every(id=>observation.frame_evidence_ids.includes(id)
     &&byId.get(id)?.kind==='source_frame'&&byId.get(id)?.observation_id===observation.observation_id))return [];
  }
  if(entry.observation_method==='saved_source_video_model_receipt'&&!entry.source_ids.some(id=>imported.has(id)))return [];
  if(entry.kind==='original_claim'&&entry.status==='candidate_unverified_speech'
   &&!entry.source_ids.some(id=>transcriptIds.has(id)||imported.has(id)))return [];
  const range = entry.source_range_seconds ?? (entry.time_seconds === undefined ? undefined : [entry.time_seconds,entry.time_seconds] as const);
  if (!range || range[0] < 0 || range[1] > analysis.source.duration_seconds || range[0] > range[1]) return [];
  return [{ id:entry.evidence_id, kind:entry.kind, range, text:entry.text, status:entry.status }];
 }).sort((a,b)=>a.range[0]-b.range[0]);
 return evidence;
}

/** Locations suitable for showing a visual difference. Speech can still support a spoken claim. */
export function teachingVisualWindows(analysis:ClipMentorAnalysis, evidence=teachingSourceEvidence(analysis)) {
 const windows=new Map<string,readonly [number,number]>();
 for(const item of evidence){
  if(item.kind==='visible_action')windows.set(item.id,item.range);
 }
 const returned=new Map(analysis.observations?.filter(item=>item.status==='images_returned'&&item.source_hash===analysis.source.sourceContentHash)
  .map(item=>[item.observation_id,item]));
 for(const frame of analysis.evidence){
  if(frame.kind!=='source_frame'||frame.call_status!=='succeeded'||!frame.observation_id)continue;
  const receipt=returned.get(frame.observation_id);
  if(!receipt)continue;
  const time=receipt.requested_times_seconds[receipt.frame_evidence_ids.indexOf(frame.evidence_id)];
  if(time!==undefined&&time===frame.time_seconds&&time>=0&&time<analysis.source.duration_seconds)windows.set(frame.evidence_id,[time,time]);
 }
 return windows;
}
