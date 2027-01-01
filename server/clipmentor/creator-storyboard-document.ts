import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {AnalysisEvidence,ClipMentorAnalysis} from '../../src/clipmentor/analysis';
import type {ProjectDoc} from '../../src/editor/types';
import {runtimeProfile} from '../runtime-profile';
import {speechOverlaps,storyboardSourceSentences,v2SourceSentences,v3StoryboardSpeech,verifiedStoryboardSpeech} from './v2-source-sentences';
import type {StoryboardFrameSample} from './storyboard-frame-samples';

/** Content of the separate creator-facing document, never an editable timeline. */
export interface CreatorStoryboardDocument {
 source_sha256:string;
 title?:string;
 rows:Array<{source_range_seconds:[number,number];source_frames:number[];shot_ms:string;information_ms:string;
  visible_evidence_ids:string[];claim_evidence_ids:string[];source_samples?:StoryboardFrameSample[]}>;
}
export const creatorStoryboardFrameLimit=2;
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function orderedCreatorDocument({source_sha256,title,rows}:CreatorStoryboardDocument):CreatorStoryboardDocument{
 return {source_sha256,...(title===undefined?{}:{title}),rows:rows.map(({source_range_seconds,source_frames,shot_ms,information_ms,visible_evidence_ids,claim_evidence_ids,source_samples})=>
  ({source_range_seconds,source_frames,shot_ms,information_ms,visible_evidence_ids,claim_evidence_ids,
   ...(source_samples?{source_samples:source_samples.map(({pts,seconds,sha256})=>({pts,seconds,sha256}))}:{})}))};
}
export function storyboardEvidenceInRow(evidence:readonly number[],row:readonly number[]){
 const [start,end]=evidence;
 return start===end ? row[0]<=start&&start<row[1] : start<end&&start<row[1]&&end>row[0];
}
function isRoundedFrameBoundary(seconds:number,endpoint:number,fps:number,frame:number){
 if(Math.round(endpoint*fps)!==frame)return false;
 for(let places=3;places<=9;places++){
  if(Number(seconds.toFixed(places))===endpoint)return true;
 }
 return false;
}

/** Local frame evidence binds pictures to the source. Spoken claims require a continuous-audio receipt. */
export function localStoryboardFrames(analysis:ClipMentorAnalysis,evidence:AnalysisEvidence){
 if(evidence.kind!=='visible_action'||evidence.status!=='agent_observed_candidate'||evidence.call_status!=='unknown'
  ||evidence.observation_method!=='main_agent_direct_image_read_not_independently_verified'
  ||!evidence.supporting_evidence_ids.length||!evidence.source_range_seconds)return undefined;
 const observation=analysis.observations?.find(record=>record.observation_id===evidence.observation_id);
 if(observation?.status!=='images_returned'||observation.source_hash!==analysis.source.sourceContentHash)return undefined;
 const [start,end]=evidence.source_range_seconds;
 const fps=analysis.source.fps;
 // A saved decimal can differ from the exact time of the same bound frame.
 const boundaryRoundoff=1e-8;
 const frames=evidence.supporting_evidence_ids.map(id=>{
  const frame=analysis.evidence.find(entry=>entry.evidence_id===id);
  const n=frame?.source_frame;
  if(!frame||n===undefined||!Number.isSafeInteger(n)||n<0||frame.kind!=='source_frame'||frame.call_status!=='succeeded'
   ||frame.observation_method!=='local_frame_extraction_only'||frame.observation_id!==observation.observation_id
   ||!observation.frame_evidence_ids.includes(id)||id!==observation.observation_id+':f'+n)return;
  const seconds=n/fps;
  // A persisted endpoint can be a decimal rendering of this exact, receipt-bound frame.
  if((n<start*fps-boundaryRoundoff&&!isRoundedFrameBoundary(seconds,start,fps,n))
   ||(n>end*fps+boundaryRoundoff&&!isRoundedFrameBoundary(seconds,end,fps,n))
   ||seconds>=analysis.source.duration_seconds||frame.time_seconds!==seconds
   ||!observation.requested_times_seconds.includes(seconds))return;
  return n;
 });
 return frames.every(n=>n!==undefined)?frames:undefined;
}

export function creatorStoryboardTitle(product:string){
 const name=product.trim();
 return name&&name!=='当前商品'&&name!=='未命名商品'?name:'Produk Pilihan';
}

export function v2StoryboardSpeechText(sentences:readonly string[],uncertain=false){
 const quote=sentences.length?'Petikan suara asal: “'+sentences.join(' ')+'”':'';
 const notice='Sebahagian petikan suara asal tidak dapat disahkan.';
 return uncertain?[quote,notice].filter(Boolean).join('\n'):quote||'Tiada dialog dalam julat ini.';
}

/** Existing frozen cover/PDF hashes still verify against their original text. */
function frozenV2StoryboardSpeechText(text?:string){
 if(!text)return 'Tiada petikan dalam transkripsi suara asal untuk julat ini.';
 const limit=220;
 if(text.length<=limit)return 'Petikan suara asal (Fun-ASR): “'+text+'”';
 const prefix=text.slice(0,limit),lastSpace=prefix.lastIndexOf(' ');
 return 'Petikan suara asal (Fun-ASR): “'+(lastSpace>0?prefix.slice(0,lastSpace):prefix)+'…”';
}

export function verifyV2StoryboardRows(analysis:ClipMentorAnalysis,document:CreatorStoryboardDocument){
 const {source,source_transcription:asr}=analysis;
 if(asr?.status!=='completed'||asr.provider!=='fun-asr'||asr.source_hash!==source.sourceContentHash
  ||asr.fps!==source.fps||asr.duration_seconds!==source.duration_seconds||!asr.words.length)
  throw Error('storyboard_document_v2_transcript_binding_changed');
 const fullSentences=document.title!==undefined;
 const signedSamples=!!document.rows[0].source_samples;
 const singleTrack=analysis.blueprintMode==='v3'?v3StoryboardSpeech(asr):undefined;
 if(singleTrack&&(!fullSentences||!signedSamples))throw Error('storyboard_document_v2_sentence_binding_changed');
 const speech=singleTrack??(signedSamples?verifiedStoryboardSpeech(asr):undefined);
 const sentences=speech?.sentences??(fullSentences?storyboardSourceSentences(asr):v2SourceSentences(asr.words,asr.duration_seconds));
 const evidence=new Map(analysis.evidence.map(entry=>[entry.evidence_id,entry]));
 for(const [index,row] of document.rows.entries()){
  const rowSentences=singleTrack?.inRow(row.source_range_seconds,index);
  if(fullSentences){
   const [start,end]=row.source_range_seconds;
   const inRow=rowSentences??sentences.filter(sentence=>storyboardEvidenceInRow(sentence.window,row.source_range_seconds));
   if(inRow.some(({window})=>window[0]<start||window[1]>end)
    ||JSON.stringify(row.claim_evidence_ids)!==JSON.stringify(inRow.map(sentence=>'V2-storyboard-'+sentence.id)))
    throw Error('storyboard_document_v2_sentence_binding_changed');
  }
  const frames=new Map<number,string>();
  for(const [index,id] of row.visible_evidence_ids.entries()){
   const entry=evidence.get(id),frame=entry?.source_frame;
   const sample=row.source_samples?.[index];
   const seconds=sample?.seconds??(frame===undefined?undefined:frame/source.fps);
   if(!entry||frame===undefined||!row.source_frames.includes(frame)
    ||entry.status!=='structured_blueprint_observation'||entry.observation_method!=='source_frame_contact_sheet'
    ||entry.call_status!=='succeeded'||!entry.source_ids.includes(source.asset_id)
    ||entry.time_seconds!==seconds
    ||sample&&(frame!==row.source_frames[index]||id!=='V2-storyboard-frame-'+sample.pts+'-'+sample.sha256)
    ||!entry.source_range_seconds?.every(time=>time===entry.time_seconds))
    throw Error('storyboard_original_excerpt_changed:'+id);
   frames.set(sample?.pts??frame,entry.text);
  }
  const frameKeys=row.source_samples?.map(sample=>sample.pts)??row.source_frames;
  if(frameKeys.some(frame=>!frames.has(frame)))throw Error('storyboard_document_v2_frame_binding_changed');
  const claims=row.claim_evidence_ids.map(id=>{
   const entry=evidence.get(id);
   const sentence=(rowSentences??sentences).find(sentence=>(!singleTrack||id==='V2-storyboard-'+sentence.id)
    &&sentence.text===entry?.text&&sentence.window[0]===entry.source_range_seconds?.[0]
    &&sentence.window[1]===entry.source_range_seconds[1]);
   if(!entry||entry.status!=='source_asr_not_listening_verified'||!entry.source_ids.includes(source.asset_id)
    ||!sentence)throw Error('storyboard_original_excerpt_changed:'+id);
   return sentence.text;
  });
  const shot=[...new Set(frameKeys.map(frame=>frames.get(frame)!))].join(' ');
  const uncertain=speech?.unavailable.some(range=>speechOverlaps(range,row.source_range_seconds));
  const spoken=fullSentences?v2StoryboardSpeechText(claims,uncertain):frozenV2StoryboardSpeechText(claims[0]);
  if((!fullSentences&&claims.length>1)||row.shot_ms!==shot||row.information_ms!==spoken)
   throw Error('storyboard_document_v2_copy_changed');
 }
}

export function validateCreatorDocument(doc:ProjectDoc,value:unknown):CreatorStoryboardDocument{
 const a=doc.clipMentorAnalysis,v=value as CreatorStoryboardDocument;
 if(!a?.source.sourceContentHash||!v||v.source_sha256!==a.source.sourceContentHash||!Array.isArray(v.rows)||!v.rows.length||v.rows.length>24)
  throw Error('storyboard_document_missing_or_wrong_source');
 if(v.title!==undefined&&(typeof v.title!=='string'||!v.title.trim()||v.title.length>160
  ||v.title!==creatorStoryboardTitle(a.product.name)))
  throw Error('storyboard_document_title_binding_changed');
 let end=0;
 const signedSamples=v.rows[0].source_samples!==undefined;
 for(const row of v.rows){
  const range=row.source_range_seconds;
  if(!Array.isArray(range)||range.length!==2||range.some(n=>!Number.isFinite(n))||Math.abs(range[0]-end)>.01
   ||range[1]<=range[0]||range[1]>a.source.duration_seconds+.01||!Array.isArray(row.source_frames)||!row.source_frames.length||row.source_frames.length>creatorStoryboardFrameLimit
   ||row.source_frames.some(f=>!Number.isSafeInteger(f)||f<0))
   throw Error('storyboard_document_range_or_frame_invalid');
  if(signedSamples){
   const samples=row.source_samples;
   if(!v.title||!Array.isArray(samples)||samples.length!==row.source_frames.length
    ||samples.some((s,i)=>!s||!Number.isSafeInteger(s.pts)||!Number.isFinite(s.seconds)||s.seconds<range[0]||s.seconds>=range[1]
      ||typeof s.sha256!=='string'||!/^[a-f0-9]{64}$/u.test(s.sha256)||i>0&&samples[i-1].pts>=s.pts))
    throw Error('storyboard_document_frame_samples_invalid');
  }else if(row.source_samples!==undefined||new Set(row.source_frames).size!==row.source_frames.length
   ||row.source_frames.some(f=>f/a.source.fps<range[0]||f/a.source.fps>=range[1]))
   throw Error('storyboard_document_range_or_frame_invalid');
  for(const key of ['shot_ms','information_ms'] as const)if(typeof row[key]!=='string'||!row[key].trim()
   ||row[key].length>(signedSamples&&key==='information_ms'?5000:1200))
   throw Error('storyboard_document_copy_missing:'+key);
  for(const [key,kind]of [['visible_evidence_ids','visible_action'],['claim_evidence_ids','original_claim']] as const){
   if(!Array.isArray(row[key])||(kind==='visible_action'&&!row[key].length)||new Set(row[key]).size!==row[key].length)throw Error('storyboard_document_evidence_missing');
   for(const id of row[key]){
    const e=a.evidence.find(e=>e.evidence_id===id),r=e?.source_range_seconds;
    if(!e||e.kind!==kind||e.call_status==='failed'||!r||r.length!==2||!r.every(Number.isFinite)||!storyboardEvidenceInRow(r,range))throw Error('storyboard_document_evidence_invalid:'+id);
   }
  }
  end=range[1];
 }
 if(Math.abs(end-a.source.duration_seconds)>.01)throw Error('storyboard_document_coverage_incomplete');
 return structuredClone(orderedCreatorDocument(v));
}
function evidenceDigest(doc:ProjectDoc,content:CreatorStoryboardDocument){
 const ids=[...new Set(content.rows.flatMap(r=>[...r.visible_evidence_ids,...r.claim_evidence_ids]))].sort();
 return hash(ids.map(id=>{const e=doc.clipMentorAnalysis!.evidence.find(e=>e.evidence_id===id)!;
  return [id,e.kind,e.text,e.source_range_seconds,e.source_ids,e.call_status];}));
}
export const creatorDocumentHash=(content:CreatorStoryboardDocument)=>hash(orderedCreatorDocument(content));
function documentFromSourceAsset(doc:ProjectDoc){
 return doc.assets.find(a=>a.id===doc.clipMentorAnalysis?.source.asset_id)?.props?.clipmentorCreatorStoryboard;
}
export function creatorDocumentHashFromAssets(doc:ProjectDoc){
 const value=documentFromSourceAsset(doc);return value?creatorDocumentHash(validateCreatorDocument(doc,value)):undefined;
}
export function creatorDocumentFromSourceAsset(doc:ProjectDoc){
 const value=documentFromSourceAsset(doc);return value?validateCreatorDocument(doc,value):undefined;
}
export async function currentCreatorDocument(doc:ProjectDoc){
 try{return await loadCreatorStoryboardDocument(doc);}
 catch(error){if(isCreatorDocumentIssue(error))return null;throw error;}
}
export const isCreatorDocumentIssue=(error:unknown)=>error instanceof Error&&/^(?:storyboard_document_|storyboard_pdf_|storyboard_original_excerpt_changed)/.test(error.message);
function documentFile(sourceHash:string){
 if(!/^[a-f0-9]{64}$/.test(sourceHash))throw Error('storyboard_source_hash_invalid');
 return join(runtimeProfile().rootDir,'clipmentor-creator-storyboards',sourceHash+'.json');
}
/** Persist authored copy with the original evidence identity; never rewrites project/review state. */
export async function saveCreatorStoryboardDocument(doc:ProjectDoc,value:unknown){
 const content=validateCreatorDocument(doc,value),file=documentFile(content.source_sha256),temp=file+'.'+randomUUID()+'.tmp';
 await mkdir(join(runtimeProfile().rootDir,'clipmentor-creator-storyboards'),{recursive:true});
 try{await writeFile(temp,JSON.stringify({content,evidence_sha256:evidenceDigest(doc,content)}),{flag:'wx'});await rename(temp,file);}
 finally{await rm(temp,{force:true});}
 return creatorDocumentHash(content);
}
export async function loadCreatorStoryboardDocument(doc:ProjectDoc){
 // Existing asset props are the authoring surface. No new blueprint field or author tool.
 const supplied=creatorDocumentFromSourceAsset(doc);
 if(supplied)return supplied;
 let saved:{content:unknown;evidence_sha256:string};
 try{saved=JSON.parse(await readFile(documentFile(doc.clipMentorAnalysis!.source.sourceContentHash!),'utf8'));}
 catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')throw Error('storyboard_document_authoring_required');throw error;}
 const content=validateCreatorDocument(doc,saved.content);
 if(evidenceDigest(doc,content)!==saved.evidence_sha256)throw Error('storyboard_document_evidence_changed');
 return content;
}

/** Existing edit_asset is restricted to document copy during blueprint authoring. */
export function assertCreatorDocumentEdit(doc:ProjectDoc,args:Record<string,unknown>){
 const props=args.props as Record<string,unknown>|undefined;
 if(args.action!=='update'||args.assetId!==doc.clipMentorAnalysis?.source.asset_id
  ||Object.keys(args).some(k=>!['action','assetId','props'].includes(k))||!props
  ||Object.keys(props).length!==1||!('clipmentorCreatorStoryboard'in props))throw Error('blueprint_asset_edit_only_creator_document');
 return validateCreatorDocument(doc,props.clipmentorCreatorStoryboard);
}
