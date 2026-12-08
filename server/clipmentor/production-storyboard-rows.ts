import Ajv from 'ajv';
import type {AgentToolSchema} from '../../src/agent/tool-schema';
import type {ProjectDoc} from '../../src/editor/types';
import {creatorStoryboardFrameLimit,localStoryboardFrames,storyboardEvidenceInRow,validateCreatorDocument,type CreatorStoryboardDocument} from './creator-storyboard-document';
import {digestValue} from '../agent-runs/store-values';

type Row = CreatorStoryboardDocument['rows'][number];
type Copy = Pick<Row,'shot_ms'|'information_ms'>;
const draftKey = 'clipmentorCreatorStoryboardDraft';
const selection = {type:'integer',minimum:1};
const copy = {type:'string',pattern:'\\S',maxLength:1200};
export const storyboardRowFrameInstruction='frame_choices 只填当前行 frames 里的 choice，每行最多 '
 +creatorStoryboardFrameLimit+' 张。assetId 由宿主填写。';
const properties = {
 row:selection, shot_ms:copy, information_ms:copy,
 frame_choices:{type:'array',items:selection,minItems:1,maxItems:creatorStoryboardFrameLimit,uniqueItems:true,
  description:storyboardRowFrameInstruction},
 claim_choices:{type:'array',items:selection,uniqueItems:true},
};
const rowSchema = {type:'object',properties,required:['row'],additionalProperties:false,minProperties:2};
const schema = {type:'object' as const,properties:{action:{const:'update'},storyboard_row:rowSchema},
 required:['action','storyboard_row'],additionalProperties:false};
const validate = new Ajv({strict:false,allErrors:true}).compile(schema);
type Patch = Partial<Copy> & {row:number;frame_choices?:number[];claim_choices?:number[]};
type Draft = {source_sha256:string;rows:Record<string,Row>};

export function storyboardRowSchema(tool:AgentToolSchema):AgentToolSchema {
 const {props,referenceRetry}=tool.input_schema.properties??{};
 const documentFields={...schema.properties,props:props??{type:'object'},
  ...(referenceRetry?{referenceRetry}:{})};
 return {...tool,input_schema:{type:'object',properties:documentFields,required:['action'],additionalProperties:false,
  allOf:[{if:{required:['storyboard_row']},then:schema,else:{required:['props']}}]},
  description:'Save one original-video Storyboard row with action update and storyboard_row. '
   +'Read the available rows using read_clipmentor_analysis with view=storyboard and boardPart=draft_rows. '
   +storyboardRowFrameInstruction+' Set shot_ms and information_ms in Malay, or select claim_choices listed on that row. '
   +'The host keeps the source span, evidence IDs and other rows. '
   +'Only use props.clipmentorCreatorStoryboard instead of storyboard_row when the full document needs different row boundaries.'};
}

function currentRows(doc:ProjectDoc) {
 const analysis=doc.clipMentorAnalysis;
 const source=analysis?.source;
 const asset=doc.assets.find(item=>item.id===source?.asset_id);
 const segments=analysis?.source_breakdown?.segments;
 if(!analysis||!source?.sourceContentHash||asset?.sourceContentHash!==source.sourceContentHash||!segments?.length)return;
 const {fps,duration_seconds:duration,sourceContentHash:hash}=source;
 if(!Number.isFinite(fps)||fps<=0||!Number.isFinite(duration)||duration<=0)return;
 const evidence=new Map(analysis.evidence.map(item=>[item.evidence_id,item]));
 const sorted=[...segments].sort((a,b)=>a.source_range_seconds[0]-b.source_range_seconds[0]);
 let cursor=0;
 const spans:Array<{range:Row['source_range_seconds'];segment?:typeof sorted[number]}>=[];
 for(const segment of sorted){
  const [start,end]=segment.source_range_seconds;
  if(end<=cursor)continue;
  if(start>cursor+.01)spans.push({range:[cursor,start]});
  const right=Math.min(duration,end);
  const left=Math.max(cursor,start);
  if(right>left)spans.push({range:[left,right],segment});
  cursor=right;
  if(cursor>=duration)break;
 }
 if(cursor<duration-.01)spans.push({range:[cursor,duration]});
 if(!spans.length||spans.length>24)return;
 const draft=asset.props?.[draftKey] as Draft|undefined;
 return {asset,hash,rows:spans.map(({range,segment},index)=>{
  const frames=new Map<number,{frame:number;visible:string[]}>();
  const visual=segment
   ?segment.visible_evidence_ids?.map(id=>evidence.get(id)).filter(e=>e?.kind==='visible_action'&&e.call_status!=='failed')??[]
   :analysis.evidence.filter(item=>item.source_range_seconds&&storyboardEvidenceInRow(item.source_range_seconds,range)
    &&localStoryboardFrames(analysis,item)?.some(frame=>range[0]<=frame/fps&&frame/fps<range[1]));
  for(const item of visual){
   if(!item)continue;
   const observed=item.source_range_seconds;
   if(!observed||!storyboardEvidenceInRow(observed,range))continue;
   for(const id of item.supporting_evidence_ids){
    const frame=evidence.get(id);
    const number=frame?.source_frame;
    if(frame?.kind!=='source_frame'||frame.call_status!=='succeeded'||number===undefined||!Number.isSafeInteger(number)
      ||number/fps<range[0]||number/fps>=range[1])continue;
    const entry=frames.get(number)??{frame:number,visible:[]};
    if(!entry.visible.includes(item.evidence_id))entry.visible.push(item.evidence_id);
    frames.set(number,entry);
   }
  }
  const seen=[...frames.values()].sort((a,b)=>a.frame-b.frame);
  const claims=(segment?.claim_evidence_ids??[]).flatMap(id=>{
   const item=evidence.get(id);
   const r=item?.source_range_seconds;
   return item?.kind==='original_claim'&&item.call_status!=='failed'&&r&&storyboardEvidenceInRow(r,range)?[item]:[];
  });
  const binding=digestValue([hash,fps,range,segment?.segment_id??null,visual,seen,claims]);
  const saved=draft?.source_sha256===hash?draft.rows?.[binding]:undefined;
  return {row:index+1,range,seen,visual,claims,binding,value:saved,fps};
 })};
}

export function storyboardRowMenu(doc:ProjectDoc) {
 const rows=currentRows(doc)?.rows;
 if(!rows)return;
 const choices=rows.map(({row,range,seen,visual,claims,value,fps})=>({
  row,range, state:!seen.length?'needs_evidence':value?.shot_ms&&value.information_ms?'saved':'needs_copy',
  max_frame_choices:Math.min(creatorStoryboardFrameLimit,seen.length),
  frames:seen.map(({frame,visible},index)=>({choice:index+1,frame,seconds:frame/fps,
   evidence:visual.filter(e=>e&&visible.includes(e.evidence_id)).map(e=>e!.text)})),
  claims:claims.map(({text},index)=>({choice:index+1,text})),
  ...(value?{shot_ms:value.shot_ms,information_ms:value.information_ms,selected_frames:value.source_frames}:{}),
 }));
 return {choices,bindings:rows.map(row=>row.binding)};
}

export function replaceStoryboardDraft(doc:ProjectDoc,args:Record<string,unknown>){
 const asset=doc.assets.find(item=>item.id===args.assetId);
 return asset?.props?.[draftKey]?{...args,props:{...(args.props as Record<string,unknown>),[draftKey]:null}}:args;
}

export function storyboardRowInputFailure(args:Record<string,unknown>){
 if(validate(args))return;
 const fields=validate.errors?.flatMap(e=>e.keyword==='additionalProperties'?[e.params.additionalProperty as string]:[]);
 const patch=args.storyboard_row as Patch|undefined;
 const number=patch?.row;
 const tooManyFrames=validate.errors?.some(e=>e.keyword==='maxItems'&&e.instancePath==='/storyboard_row/frame_choices');
 const extra=fields?.length?' 额外字段 '+fields.join('、')+'。':'';
 const asset=fields?.includes('assetId')?' assetId 由宿主填写，请省略。':'';
 const count=tooManyFrames?'第 '+(typeof number==='number'?number:'?')+' 行最多选 '+creatorStoryboardFrameLimit
  +' 张帧，本次选了 '+patch?.frame_choices?.length+' 张。请从本行选项中保留至多 '+creatorStoryboardFrameLimit+' 张。':'';
 const code=tooManyFrames?'storyboard_row_frame_limit':fields?.length?'extra_fields':'storyboard_row_input';
 return {code,
  error:(count||'请按当前分镜行工具的字段提交。')+extra+asset,
  location:'原片分镜第 '+(typeof number==='number'?number:'?')+' 行',fields:tooManyFrames?['frame_choices']:fields,
  allowed_fields:Object.keys(properties)};
}

/** Resolve only inside the editor's serialized write, against the live saved analysis. */
export function storyboardRowWrite(doc:ProjectDoc,args:Record<string,unknown>,offeredBinding:unknown) {
 const submitted=args.storyboard_row as Patch|undefined;
 const location='原片分镜第 '+(submitted?.row??'?')+' 行';
 const fail=(code:string,error:string,fields?:string[])=>({failure:{code,error,location,fields,allowed_fields:Object.keys(properties)}});
 const shapeError=storyboardRowInputFailure(args);
 if(shapeError)return {failure:shapeError};
 const current=currentRows(doc);
 const patch=submitted!;
 const row=current?.rows[patch.row-1];
 if(!current||!row)return fail('storyboard_row_missing','请选择现行原片分镜的行号。');
 if(row.binding!==offeredBinding)return fail('storyboard_row_changed','这一行的原片或证据已变化，请先回读分镜再选择。');
 if(!row.seen.length)return fail('storyboard_row_evidence_missing','该原片窗缺已登记的可用画面证据。');
 const completeDocument=current.asset.props?.clipmentorCreatorStoryboard;
 if(completeDocument&&digestValue(completeDocument)!==digestValue({
  source_sha256:current.hash,rows:current.rows.map(entry=>entry.value),
 }))return fail('storyboard_document_replaced','整份分镜已重新保存，请沿用该版本的分段和证据。');
 const frames=patch.frame_choices?.map(choice=>row.seen[choice-1])
  ??row.value?.source_frames.map(frame=>row.seen.find(item=>item.frame===frame))
  ??[row.seen[0]];
 const claims=patch.claim_choices?.map(choice=>row.claims[choice-1]?.evidence_id)??row.value?.claim_evidence_ids??[];
 const invalidFrames=frames.some(frame=>!frame),invalidClaims=claims.some(claim=>!claim);
 if(invalidFrames||invalidClaims){
  const fields=[...(invalidFrames?['frame_choices']:[]),...(invalidClaims?['claim_choices']:[])];
  const lists=[...(invalidFrames?['frames']:[]),...(invalidClaims?['claims']:[])];
  const {failure}=fail('storyboard_row_choice','所选编号须来自第 '+row.row+' 行的 '+lists.join('、')+' 清单。',fields);
  return {failure:{...failure,choices:{frames:row.seen.map((_,index)=>index+1),claims:row.claims.map((_,index)=>index+1)}}};
 }
 const value:Row={source_range_seconds:row.range,source_frames:frames.map(e=>e!.frame),
  visible_evidence_ids:[...new Set(frames.flatMap(e=>e!.visible))],claim_evidence_ids:claims as string[],
  shot_ms:patch.shot_ms??row.value?.shot_ms??'',information_ms:patch.information_ms??row.value?.information_ms??''};
 const saved=Object.fromEntries(current.rows.flatMap(entry=>{
  const kept=entry===row?value:entry.value;
  return kept?[[entry.binding,kept]]:[];
 }));
 const rows=current.rows.map(entry=>saved[entry.binding]);
 const complete=rows.every(entry=>entry?.shot_ms.trim()&&entry.information_ms.trim());
 try{
  const finished=complete?validateCreatorDocument(doc,{source_sha256:current.hash,rows}):undefined;
  return {args:{action:'update',assetId:current.asset.id,props:{[draftKey]:{source_sha256:current.hash,rows:saved},
   ...(finished?{clipmentorCreatorStoryboard:finished}:{})}},complete,row:row.row};
 }catch(error){
  return fail('storyboard_row_evidence',error instanceof Error?error.message:String(error));
 }
}
