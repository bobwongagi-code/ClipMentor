import {loadPublicEndingSpeech} from './blueprint-review-board-ending';
import {maintenanceReviewBoardPage} from './blueprint-review-board-maintenance';
/** Internal, read-only review artifact. Phases remain the saved plan, never a timeline. */
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {readFile,mkdir,mkdtemp,rm,writeFile,rename} from 'node:fs/promises';
import {availableParallelism,tmpdir} from 'node:os';
import {TaskLimiter} from '../task-limiter';
import {join,resolve} from 'node:path';
import {readBlueprint,lintBlueprint} from '../../src/clipmentor/blueprint-lint';
import {currentPicturePhases,blueprintPictureNotices,pictureNoticeRows,stageCueColors,picturePhaseLineIds} from '../../src/clipmentor/blueprint-picture-notices';
import {deliverySectionsFromDoc,deliveryPictureBindings,type DeliverySection} from '../../src/clipmentor/delivery-sections';
import {labelTranslationsConflict} from '../../src/clipmentor/author-translations';
import {copyLineSourceBinding,visualOnlyTeachingUnit} from '../../src/clipmentor/source-breakdown';
import type {ProjectDoc,MediaAsset} from '../../src/editor/types';
import {isSafeUploadName,resolveUploadFile} from '../media-dir';
import {sha256File} from '../../shared/node-content-hash';
import {extractOneFrame} from '../plugins/extract-frames';
import {sourceFrameSeekMs} from '../../shared/source-frame-seek';
import {tileContactSheet,formatFrameLabel} from '../frame-grid';
import {loadOfflineStoredProject} from '../external-agent/offline-project-store';
import {revisionOf} from '../../src/agent/external-edit-session';
import {blueprintReviewBoardPage} from './blueprint-review-board-page';
import {humanBoardGroupVisibility,humanReviewBoardPage,type HumanReviewBoardOptions} from './blueprint-review-board-human';
import {contextReviewFrame,frameFloor,matchingContextLabel,inspectReviewReplay,matchesRequiredReviewView,
 movingWindowFrameBounds,translatedLabels,v2TeachingFrame,v3ReviewFrames} from './blueprint-review-board-human-context';
import {deliveryLayoutStages,renderDeliveryLayoutFrames} from './delivery-layout-frames';
import type {VisualReferenceFrame} from './visual-done-criteria';
import type {PublishedNarrationDecision} from './teaching-baseline-validator';
import type {SourceReviewView} from '../../shared/clipmentor-handoff';
import {COPY_REVIEW_IMAGE_LIMIT} from '../../shared/clipmentor-copy-review';
export type ReviewBoardView='human'|'planner'|'maintenance';

type Row=Record<string,unknown>;
const obj=(v:unknown):Row=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Row:{};
const arr=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
const txt=(v:unknown)=>typeof v==='string'?v:'';
const hash=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
function fail(message:string):never{throw Error('INPUT: '+message);}
export class BlueprintReviewSourceError extends Error {
 constructor(message:string){super(message);this.name='BlueprintReviewSourceError';}
}
const window=(v:unknown):[number,number]|null=>Array.isArray(v)&&v.length===2&&v.every(n=>typeof n==='number'&&Number.isFinite(n))&&v[0]>=0&&v[1]>=v[0]?[v[0],v[1]]:null;
export const REVIEW_BOARD_FRAME_LIMIT=96;
const recentSourceFrames=new Map<string,Buffer>();
const SOURCE_FRAME_CACHE_BYTES=24*1024*1024;
let recentSourceFrameBytes=0;

const frameParallelism=Math.min(3,availableParallelism());
const sourceFrameLimiter=new TaskLimiter(frameParallelism);
type FrameBatch=Map<string,Promise<Buffer>>;

/** Keep selection order and settle any running extractions before their caller removes the scratch files. */
async function* orderedFrameBatches<T,R>(items:readonly T[],read:(item:T)=>Promise<R>){
 for(let i=0;i<items.length;i+=frameParallelism){
  const slice=items.slice(i,i+frameParallelism);
  const results=await Promise.allSettled(slice.map(read));
  for(const [index,result] of results.entries())yield {item:slice[index],result};
 }
}
async function sourceFrameBytes(batch:FrameBatch,key:string,file:string,seconds:number,temp:string,crop?:ReviewBoardRow['crop'],signal?:AbortSignal,onReuse?:()=>void){
 signal?.throwIfAborted();
 const cacheKey=JSON.stringify([key,seconds,crop]);
 const pending=batch.get(cacheKey);
 if(pending){onReuse?.();return pending;}
 const cached=recentSourceFrames.get(cacheKey);
 if(cached){
  recentSourceFrames.delete(cacheKey);
  recentSourceFrames.set(cacheKey,cached);
  onReuse?.();
  return cached;
 }
 const extraction=sourceFrameLimiter.run(async()=>{
  signal?.throwIfAborted();
  const path=join(temp,hash(cacheKey)+'.jpg');
  await extractOneFrame(file,sourceFrameSeekMs(seconds*1000),path,false,crop,signal);
  return readFile(path);
 });
 batch.set(cacheKey,extraction);
 try{return await extraction;}
 catch(error){batch.delete(cacheKey);throw error;}
}

/** Publish reusable pixels only after verifying every input in the batch. */
async function publishSourceFrames(batch:FrameBatch){
 for(const [cacheKey,result] of batch){
  const frame=await result;
  if(frame.length>SOURCE_FRAME_CACHE_BYTES||recentSourceFrames.has(cacheKey))continue;
  while(recentSourceFrameBytes+frame.length>SOURCE_FRAME_CACHE_BYTES){
   const oldest=recentSourceFrames.entries().next().value!;
   recentSourceFrames.delete(oldest[0]);
   recentSourceFrameBytes-=oldest[1].length;
  }
  recentSourceFrames.set(cacheKey,frame);
  recentSourceFrameBytes+=frame.length;
 }
}

/** Same source and frame keys as the saved blueprint review. */
export async function blueprintSourceSample(doc:ProjectDoc,frames:readonly number[],signal:AbortSignal){
 const source=doc.clipMentorAnalysis?.source;
 const asset=doc.assets.find(entry=>entry.id===source?.asset_id);
 const name=asset?.src.startsWith('/media/uploads/')?asset.src.slice('/media/uploads/'.length):'';
 const file=isSafeUploadName(name)?resolveUploadFile(name):null;
 const started=performance.now();
 const pictures=new Map<number,{bytes:Buffer;sha256:string}>();
 let cacheHits=0,encodedBytes=0;
 if(!file||!source?.sourceContentHash||asset?.sourceContentHash!==source.sourceContentHash
  ||await sha256File(file).catch(()=>undefined)!==source.sourceContentHash)return;
 const temp=await mkdtemp(join(tmpdir(),'blueprint-author-pictures-'));
 const batch:FrameBatch=new Map();
 try{
  const requests=orderedFrameBatches(frames,frame=>
   sourceFrameBytes(batch,hash(source.sourceContentHash+':'+frame),file,frame/source.fps,temp,undefined,signal,()=>cacheHits++));
  for await(const {item:frame,result} of requests){
   if(result.status==='rejected')throw result.reason;
   const bytes=result.value;
   encodedBytes+=4*Math.ceil(bytes.length/3);
   if(encodedBytes>8*1024*1024)return;
   pictures.set(frame,{bytes,sha256:hash(bytes)});
  }
  if(await sha256File(file).catch(()=>undefined)!==source.sourceContentHash)return;
  await publishSourceFrames(batch);
  return {pictures,cacheHits,encodedBytes,elapsedMs:Math.round(performance.now()-started)};
 }finally{await rm(temp,{recursive:true,force:true});}
}

export interface ReviewBoardRow {
 key:string;unit_id:string;stage:'opening'|'original'|'explanation'|'closing';line_ids:string[];
 lines:Array<{id:string;ms:string;zh:string;cards:string[][];labels:string[]}>;
 range:[number,number]|null;claimEntry?:[number,number];asset_id:string;asset_hash:string;picture:string;
 stage_text:string;colors:string[];notices:string[];lint:ReturnType<typeof lintBlueprint>['findings'];
 crop?:{left:number;top:number;right:number;bottom:number};tool_crop_px?:unknown;
 frames:Array<{key:string;frame:number;seconds:number;seekSeconds?:number;label:string;jpeg?:string;
  selection?:{segmentId:string;start:number;end?:number;shortLabel?:{zh:string;ms:string}}}>;sheet?:string;reuse:string[];ending_variant?:string;
 replayFrames?:ReviewBoardRow['frames'];
 replayIncomplete?:true;
 full_picture?:{key:string;jpeg?:string};
 deliveryLayout?:DeliverySection['picture'];
}
export interface ReviewBoardPlan {
 candidate_id:string;candidate_revision?:string;candidate_sha256:string;hash_mode:'file'|'project';variant:string;
 source:{asset_id:string;sourceContentHash:string;fps:number;duration_seconds:number};rows:ReviewBoardRow[];
 reuse:Array<{id:string;range:[number,number];row_keys:string[]}>;generated_at:string;
 frame_count:number;unique_frame_count:number;elapsed_ms:number;binding_sha256:string|null;
}
export interface BoardInput extends HumanReviewBoardOptions {
 value:unknown;sha256:string;hashMode:'file'|'project';assertUnchanged:()=>Promise<void>;
 projectId?:string; projectRevision?:string;
 bindings?:ProjectDoc[];bindingSha256?:string;mediaDir?:string;
 visualReferences?:VisualReferenceFrame[];
 deliveryFindings?:ReturnType<typeof lintBlueprint>['findings'];
 claimReview?:'source-claims-v1';
 narrationDecisions?:readonly PublishedNarrationDecision[];
 qualityRules?:'v1';
 independentReview?:{notice?:string;judgment?:unknown;frames?:readonly unknown[];pendingPictures?:readonly unknown[];firstReadings?:ReadonlyMap<string,string>};
}
export async function loadReviewBoardInput(input:string,options:{bindings?:string[];mediaDir?:string}={}):Promise<BoardInput>{
 let value:unknown,sha256:string,hashMode:'file'|'project',assertUnchanged:()=>Promise<void>,projectRevision:string|undefined;
 if(input.toLowerCase().endsWith('.json')){
  const file=resolve(input);let raw:Buffer;try{raw=await readFile(file);value=JSON.parse(raw.toString('utf8'));}catch{fail('候选JSON无法读取');}
  sha256=hash(raw!);hashMode='file';assertUnchanged=async()=>{if(await sha256File(file)!==sha256)fail('生成中候选已变化');};
 }else{
  const snapshot=await loadOfflineStoredProject(input);if(!snapshot)fail('工程不存在');value=snapshot.doc;projectRevision=snapshot.revision;sha256=hash(JSON.stringify(value));hashMode='project';
  assertUnchanged=async()=>{const current=await loadOfflineStoredProject(input);if(!current||hash(JSON.stringify(current.doc))!==sha256)fail('生成中工程已变化');};
 }
 let bindings:ProjectDoc[]|undefined,bindingSha256:string|undefined;
 if(options.bindings?.length){bindings=[];const frozen:Array<{path:string;hash:string}>=[];for(const file of options.bindings){const path=resolve(file);try{const bytes=await readFile(path);bindings.push(JSON.parse(bytes.toString('utf8')) as ProjectDoc);frozen.push({path,hash:hash(bytes)});}catch{fail('正式素材绑定JSON无法读取');}}bindingSha256=hash(JSON.stringify(frozen.map(f=>f.hash)));const prior=assertUnchanged!;assertUnchanged=async()=>{await prior();for(const f of frozen)if(await sha256File(f.path)!==f.hash)fail('生成中素材绑定已变化');};}
 return{value,sha256:sha256!,hashMode:hashMode!,assertUnchanged:assertUnchanged!,projectId:hashMode==='project'?input:undefined,projectRevision,bindings,bindingSha256,mediaDir:options.mediaDir};
}
function lineView(line:ReturnType<typeof readBlueprint>['lines'][number]){
 if(!line.text.trim()||!line.zh.trim())fail('口播或中文意思缺失: '+line.id);
 const raw=line.raw,cards=arr(raw.caption_cards).map(v=>arr(obj(v).lines).map(txt));
 if(cards.some(c=>!c.length||c.some(s=>!s.trim())))fail('字幕分卡不可读: '+line.id);
 const caption=arr(raw.caption_lines).map(txt);if(!caption.length||caption.some(s=>!s.trim()))fail('字幕缺失: '+line.id);
 if((cards.length?cards.flat():caption).join(' ').replace(/\s+/g,' ').trim()!==line.text.replace(/\s+/g,' ').trim())fail('字幕与口播不一致: '+line.id);
 return{id:line.id,ms:line.text,zh:line.zh,cards:cards.length?cards:[caption],labels:arr(raw.labels).map(v=>typeof v==='string'?v:txt(obj(v).text)).filter(Boolean)};
}
export function planReviewBoards(input:BoardInput,variant?:string):{plans:ReviewBoardPlan[];doc:ProjectDoc;assets:Map<string,MediaAsset>;data:ReturnType<typeof readBlueprint>;lint:ReturnType<typeof lintBlueprint>}{
 const data=readBlueprint(input.value),lint=lintBlueprint(input.value,{deliveryFindings:input.deliveryFindings});
 if(data.issues.length||lint.findings.some(f=>f.rule_id==='INPUT'))fail('候选读取/副本冲突: '+[...data.issues.map(i=>i.message),...lint.findings.filter(f=>f.rule_id==='INPUT').map(f=>f.message)].join('; '));
 const source=obj(data.analysis.source),fps=Number(source.fps),duration=Number(source.duration_seconds),sourceHash=txt(source.sourceContentHash);
 if(!txt(source.asset_id)||!/^[a-f0-9]{64}$/.test(sourceHash)||!Number.isFinite(fps)||fps<=0||!Number.isFinite(duration)||duration<=0)fail('原片身份或时钟无效');
 const rootDoc=input.value as ProjectDoc,docs=input.bindings??[rootDoc],doc=docs[0];
 if(!doc||!Array.isArray(doc.assets)||!Array.isArray(doc.timelines))fail('候选没有正式素材绑定，请提供 --bindings 工程JSON');
 const candidateRevision=input.projectRevision??(Number.isInteger(rootDoc.version)&&Array.isArray(rootDoc.timelines)
  &&Array.isArray(rootDoc.assets)&&rootDoc.clipMentorAnalysis?revisionOf(rootDoc):undefined);
 const bindingSource=doc.clipMentorAnalysis?.source;if(!bindingSource||bindingSource.sourceContentHash!==sourceHash)fail('候选和正式素材原片不一致');
 const sourceAsset=doc.assets.find(a=>a.id===bindingSource.asset_id);if(!sourceAsset||sourceAsset.kind!=='video'||sourceAsset.sourceContentHash!==sourceHash)fail('缺少原片素材');
 const assets=new Map(doc.assets.map(a=>[a.id,a]));assets.set(txt(source.asset_id),sourceAsset);
 const deliveries=new Map<string,{section:DeliverySection;binding:ReturnType<typeof deliveryPictureBindings>[number]}>();
 const sameDelivery=(a:DeliverySection,b:DeliverySection)=>{
  const {labels_zh:aZh,...aLine}=a.line,{labels_zh:bZh,...bLine}=b.line;
  return !labelTranslationsConflict(aZh,bZh)&&isDeepStrictEqual(aLine,bLine)&&a.kind===b.kind
   &&isDeepStrictEqual(a.picture,b.picture)&&isDeepStrictEqual(a.evidence,b.evidence);
 };
 for(const material of docs){
  if(!material||!Array.isArray(material.assets)||!Array.isArray(material.timelines))fail('正式素材绑定结构不可读');
  if(material.clipMentorAnalysis?.source?.sourceContentHash!==sourceHash)fail('素材包原片不同');
  for(const asset of material.assets){const prior=assets.get(asset.id);if(prior&&JSON.stringify([prior.src,prior.sourceContentHash,prior.width,prior.height])!==JSON.stringify([asset.src,asset.sourceContentHash,asset.width,asset.height]))fail('同ID素材绑定冲突');assets.set(asset.id,asset);}
  for(const section of deliverySectionsFromDoc(material)){
   const prior=deliveries.get(section.line.line_id);
   if(prior){
    if(!sameDelivery(prior.section,section))fail('交付图片绑定副本冲突');
    // Remember the first supplied translation even when the first material was
    // legacy: missing -> A -> B must not compare both A and B only to missing.
    if(prior.section.line.labels_zh===undefined&&section.line.labels_zh!==undefined)prior.section.line.labels_zh=section.line.labels_zh;
    continue;
   }
   // Geometry stays attached to the material that supplied this exact section.
   deliveries.set(section.line.line_id,{section,binding:deliveryPictureBindings(material,[section])[0]});
  }
 }
 // An unbound planning candidate can borrow materials. A registered plan cannot
 // silently replace its current picture or evidence with an older material copy.
 const currentDoc=Array.isArray(rootDoc.assets)&&Array.isArray(rootDoc.timelines)?rootDoc:{...doc,assets:[...assets.values()],clipMentorAnalysis:data.analysis as unknown as ProjectDoc['clipMentorAnalysis']};
 for(const section of deliverySectionsFromDoc(currentDoc)){
  const material=deliveries.get(section.line.line_id);
  if(!material||!sameDelivery(section,material.section))fail('当前候选交付画面或证据与素材绑定不一致: '+section.line.line_id);
 }
 const lineById=new Map(data.lines.map(l=>[l.id,l])),ends=Object.entries(data.ends),variants=ends.length?ends.map(([id])=>id):['current'];
 if(variant&&variant!=='all'&&!variants.includes(variant))fail('达人版本不存在: '+variant);
 const chosen=variant&&variant!=='all'?[variant]:variants;
 const makeDelivery=(lineId:string,stage:'opening'|'closing',key:string):ReviewBoardRow=>{
  const line=lineById.get(lineId),delivery=deliveries.get(lineId);if(!line||!delivery)fail('缺少交付段正式图片绑定: '+lineId);
  const {section,binding}=delivery;
  if(line.text!==section.line.narration_ms||line.zh!==section.line.meaning_zh||JSON.stringify(arr(line.raw.labels))!==JSON.stringify(section.line.labels)
   ||labelTranslationsConflict(line.raw.labels_zh,section.line.labels_zh))fail('交付段绑定文稿不是本候选: '+lineId);
  if(section.picture.crop&&(!binding||binding.status!=='ready'||!('source_rect'in binding)))fail('交付图片裁切不可用: '+lineId);
  let crop:ReviewBoardRow['crop'];if(binding&&binding.status==='ready'&&'source_rect'in binding&&binding.source_rect&&binding.source_dimensions){const r=binding.source_rect,s=binding.source_dimensions;crop={left:r.x/s.width,top:r.y/s.height,right:(s.width-r.x-r.width)/s.width,bottom:(s.height-r.y-r.height)/s.height};}
  const layout=section.picture.layout?section.picture:undefined;
  const frames=layout?deliveryLayoutStages(layout).map((label,frame)=>({key:hash(JSON.stringify([layout,frame])),frame,seconds:0,label}))
   :[{key:hash(JSON.stringify({asset:section.picture.sha256,crop})),frame:0,seconds:0,label:'提供图片'+(crop?' · 已绑定裁切':'')}];
  return{key,unit_id:section.section_id,stage,line_ids:[lineId],lines:[lineView(line)],range:null,asset_id:section.picture.asset_id,asset_hash:section.picture.sha256,picture:section.picture.description,stage_text:stage==='opening'?'成绩开场':'达人结尾',colors:[],notices:[],lint:lint.findings.filter(f=>['B04','B05','B07'].includes(f.rule_id)&&f.location.includes(lineId)),crop,...(layout?{deliveryLayout:layout}:{}),...(binding&&'tool_crop_px'in binding?{tool_crop_px:binding.tool_crop_px}:{}),frames,reuse:[]};
 };
 const pictureNotices=blueprintPictureNotices(pictureNoticeRows(data));
 const body:ReviewBoardRow[]=[];
 for(const selected of data.selectedPlans){
  const plan=selected.plan,{operational,phases,legacyMissing}=selected.resolved??currentPicturePhases(plan,data.root.estimated_picture_timeline,selected.unit.unit_id,fps);
  if(legacyMissing)fail('旧方案未登记可读的阶段顺序');
  if(!phases.length||!selected.candidate_id||!selected.plan_id||txt(plan.script_candidate_id)!==selected.candidate_id)fail('现行画面方案/候选指针缺失或不一致');
  for(const [index,p]of phases.entries()){
   const phase=obj(p),stage=phase.mode===undefined&&txt(phase.line_id)?'explanation':phase.mode;
   if(stage!=='original'&&stage!=='explanation')fail('未知阶段，不猜播放顺序');
   if(phase.source_asset_id!==undefined&&phase.source_asset_id!==source.asset_id)fail('阶段引用的素材不是当前原片');
   const range=window(phase.source_range_seconds??phase.source_seconds);if(!range||range[0]>=duration||range[1]>duration)fail('阶段源窗无效');
   const ids=picturePhaseLineIds(phase);if(stage==='explanation'&&!ids.length)fail('讲解阶段没有现行句ID');
   const lines=ids.map(id=>{const l=lineById.get(id);if(!l)fail('阶段引用不存在的句子: '+id);return lineView(l);});
   const cue=obj(operational.viewer_stage_cues),cueRows=stage==='original'?[obj(cue.original)]:arr(cue.revisit).map(obj).filter(r=>arr(r.line_ids).some(id=>ids.includes(txt(id))));
   const colors=stageCueColors(obj(cue.layout)[stage==='original'?'original':'revisit'],stage==='original'?'original':'explanation');
   const picture=txt(phase.picture)||txt(obj(operational.composition).detail),notices:string[]=[];
   for(const finding of pictureNotices.filter(f=>f.row_keys.includes(`${txt(selected.unit.unit_id)}/${index}`)))notices.push(finding.message);
   if(!colors.length)notices.push('未声明可显示的阶段标识色值');
   for(const group of lint.groups.filter(g=>ids.some(id=>g.line_ids.includes(id))))notices.push(`B05 整组参考（估算）：${group.group_id}，${group.estimated_seconds===null?'声长未知':group.estimated_seconds.toFixed(2)+'秒声音'} / ${group.picture_seconds===null?'画面时长未知':group.picture_seconds.toFixed(2)+'秒计划画面'}；不能当实测或承载通过。`);
   const unitId=txt(selected.unit.unit_id);
   const review=v3ReviewFrames(currentDoc.clipMentorAnalysis,unitId,range,fps,duration);
   const usePool=!!review?.length;
   const evidenceFrame=!usePool&&stage==='explanation'?v2TeachingFrame(currentDoc.clipMentorAnalysis,unitId,range):undefined;
   const last=Math.max(0,frameFloor(duration*fps-1));
   const at=(seconds:number)=>Math.min(last,frameFloor(seconds*fps));
   const frames=usePool?[]:[...new Set(range[0]===range[1]?[at(range[0])]:[
    at(range[0]),evidenceFrame?.frame??at((range[0]+range[1])/2),at(Math.max(range[0],range[1]-1/fps)),
   ])];
   const sample=(frame:number,seconds:number)=>{
    const key=hash(seconds===frame/fps?`${sourceHash}:${frame}`:`${sourceHash}:${frame}:${seconds}`);
    return {key,frame,seconds,label:formatFrameLabel(frame,fps)};
   };
   const samples=(indices:number[])=>indices.map(frame=>sample(frame,frame===evidenceFrame?.frame?evidenceFrame.seconds:frame/fps));
   const rowFrames=usePool?review.map(f=>sample(f.frame,f.seconds)):samples(frames);
   const breakdown=rootDoc.clipMentorAnalysis?.source_breakdown;
   const explicitRanges=arr(phase.context_source_ranges);
   const detailRanges=arr(phase.detail_source_ranges);
   const unit=stage==='explanation'&&ids.length===1
    ?breakdown?.units.find(unit=>unit.unit_id===selected.unit.unit_id):undefined;
   const binding=unit&&breakdown&&copyLineSourceBinding(breakdown,unit,lineById.get(ids[0])!.raw,operational);
   const labels=binding?translatedLabels(data,ids[0]).pairs:[];
   const boundRanges=binding?.evidence_source_ranges.flatMap(({segment_id,source_range_seconds:[start,end]})=>{
    const from=Math.max(start,range[0]),to=Math.min(end,range[1]);
    return from<to?[{segment_id,source_range_seconds:[from,to]}]:[];
   })??[];
   const specifiedRanges=[...explicitRanges,...detailRanges];
   const implicitRanges=boundRanges.filter(bound=>!specifiedRanges.some(value=>{
    const entry=obj(value),slice=window(entry.source_range_seconds);
    return entry.segment_id===bound.segment_id&&slice?.[0]===bound.source_range_seconds[0]
     &&slice[1]===bound.source_range_seconds[1];
   }));
   // Derived evidence follows the source, regardless of segment registration order.
   if(!explicitRanges.length)implicitRanges.sort((a,b)=>a.source_range_seconds[0]-b.source_range_seconds[0]);
   const selectedRanges=[...specifiedRanges,...implicitRanges];
   const useScopedRanges=!!(explicitRanges.length||detailRanges.length)||selectedRanges.some(value=>{
    const slice=window(obj(value).source_range_seconds);
    return slice?.[0]!==range[0]||slice?.[1]!==range[1];
   });
   const picks=!usePool&&binding&&useScopedRanges?selectedRanges.flatMap(value=>{
    const entry=obj(value),slice=window(entry.source_range_seconds);
    if(!slice||slice[1]>duration)return [];
    // Historical windows predate explicit label bindings. New unlabeled windows store null.
    const selectedLabel=obj(entry.short_label);
    const shortLabel=Object.hasOwn(entry,'short_label')
     ?labels.find(label=>label.zh&&label.ms===selectedLabel.ms&&label.zh===selectedLabel.zh)
     :matchingContextLabel(labels,entry.purpose);
    const frame=contextReviewFrame(slice,fps,duration,!!shortLabel);
    if(frame===undefined)return [];
    const sample={...samples([frame])[0],...(slice[0]===slice[1]?{seekSeconds:slice[0]}:{})};
    return [{...sample,selection:{segmentId:txt(entry.segment_id),start:slice[0],end:slice[1],shortLabel}}];
   }):[];
   // Read separately registered excerpts from their own frames, never from the gap in the phase envelope.
   let replayFrames:ReviewBoardRow['frames']|undefined;
   let replayIncomplete:true|undefined;
   if(!usePool&&binding&&useScopedRanges){
    replayFrames=picks;
    if(picks.length!==selectedRanges.length)replayIncomplete=true;
   }else if(!usePool&&stage==='explanation'){
    if(range[0]===range[1]){
     const frame=contextReviewFrame(range,fps,duration,false);
     replayFrames=frame===undefined?[]:[{...samples([frame])[0],seekSeconds:range[0]}];
    }else{
     const {first,last}=movingWindowFrameBounds(range,fps);
     const allowed=[...new Set(frames.map(frame=>frame===evidenceFrame?.frame?frame:Math.min(last,Math.max(frame,first))))]
      .filter(frame=>frame===evidenceFrame?.frame||frame/fps<range[1]);
     if(!isDeepStrictEqual(allowed,frames))replayFrames=samples(allowed);
    }
    if(replayFrames?.length===0)replayIncomplete=true;
   }
   // Detail inserts can sort before the main evidence in the review gallery. They do not move the cut.
   const explicitEntry=window(obj(explicitRanges[0]).source_range_seconds);
   const firstBound=boundRanges.reduce<typeof boundRanges[number]|undefined>((first,item)=>
    !first||item.source_range_seconds[0]<first.source_range_seconds[0]?item:first,undefined);
   const claimEntry=input.claimReview&&stage==='explanation'
    ?(binding?(explicitEntry??window(firstBound?.source_range_seconds)??range):range):undefined;
   body.push({...(claimEntry?{claimEntry}:{}),key:`${txt(selected.unit.unit_id)}/${index}`,unit_id:txt(selected.unit.unit_id),stage,line_ids:ids,lines,range,asset_id:txt(source.asset_id),asset_hash:sourceHash,picture,stage_text:cueRows.map(r=>txt(r.text)).filter(Boolean).join(' / ')||'未登记阶段标识',colors,notices,lint:lint.findings.filter(f=>['B04','B05','B07'].includes(f.rule_id)&&(ids.some(id=>f.location.includes(id))||f.location.includes(selected.path)||f.location.includes(txt(selected.unit.unit_id)))),frames:rowFrames,...(replayFrames?{replayFrames,replayIncomplete}:{}),reuse:[]});
  }
 }
 if(!body.length)fail('没有可读的阶段');
 const bodyLineIds=new Set(body.flatMap(r=>r.line_ids));for(const line of data.lines)if(!data.deliveryIds.has(line.id)&&!bodyLineIds.has(line.id))fail('现行句没有阶段: '+line.id);
 const plans=chosen.map(v=>{
  const rows:ReviewBoardRow[]=[];const openingId=txt(data.opening.id)||txt(data.opening.line_id);if(openingId)rows.push(makeDelivery(openingId,'opening','opening'));
  rows.push(...structuredClone(body));const end=ends.find(([id])=>id===v);if(end){const ending=obj(end[1]);rows.push(makeDelivery(txt(ending.id)||txt(ending.line_id),'closing','closing'));}
  if(new Set(rows.map(r=>r.key)).size!==rows.length)fail('阶段ID重复');
  const points=[...new Set(rows.flatMap(r=>r.range??[]))].sort((a,b)=>a-b),reuse:ReviewBoardPlan['reuse']=[];
  for(let i=1;i<points.length;i++){const active=rows.filter(r=>r.range&&r.range[0]<=points[i-1]&&r.range[1]>=points[i]);if(active.length<2)continue;const keys=active.map(r=>r.key),prior=reuse.at(-1);if(prior&&prior.range[1]===points[i-1]&&JSON.stringify(prior.row_keys)===JSON.stringify(keys))prior.range[1]=points[i];else reuse.push({id:'R'+(reuse.length+1),range:[points[i-1],points[i]],row_keys:keys});}
  for(const point of points){if(!rows.some(r=>r.range?.[0]===point&&r.range[1]===point))continue;const active=rows.filter(r=>r.range&&r.range[0]<=point&&(r.range[1]>point||r.range[0]===point&&r.range[1]===point));if(active.length>=2)reuse.push({id:'R'+(reuse.length+1),range:[point,point],row_keys:active.map(r=>r.key)});}
  for(const reused of reuse)for(const row of rows)if(reused.row_keys.includes(row.key))row.reuse.push(reused.id);
  const frame_count=rows.reduce((n,r)=>n+r.frames.length,0);if(frame_count>REVIEW_BOARD_FRAME_LIMIT)fail('帧数超限: '+frame_count+' > '+REVIEW_BOARD_FRAME_LIMIT);
  return{candidate_id:txt(data.root.candidate_id)||txt(data.analysis.analysis_id)||'saved-blueprint',candidate_revision:candidateRevision,candidate_sha256:input.sha256,hash_mode:input.hashMode,variant:v,source:{asset_id:txt(source.asset_id),sourceContentHash:sourceHash,fps,duration_seconds:duration},rows,reuse,generated_at:new Date().toISOString(),frame_count,unique_frame_count:new Set(rows.flatMap(r=>r.frames.map(f=>f.key))).size,elapsed_ms:0,binding_sha256:input.bindingSha256??null};
 });return{plans,doc,assets,data,lint};
}
function humanBoardRows(plans:ReviewBoardPlan[]){
 const common=plans[0].rows.filter(row=>row.stage!=='closing');
 for(const plan of plans.slice(1))if(JSON.stringify(plan.rows.filter(row=>row.stage!=='closing'))!==JSON.stringify(common))
  fail('不同版本主体不一致，不能合并');
 const endings=plans.flatMap(plan=>plan.rows.filter(row=>row.stage==='closing').map((row):ReviewBoardRow=>({
  ...row,key:row.key+'/'+plan.variant,ending_variant:plan.variant,
  full_picture:row.crop&&Object.values(row.crop).some(edge=>edge>0)?{key:hash(JSON.stringify({asset:row.asset_hash}))}:undefined,
 })));
 const rows=[...common,...endings];
 let available=REVIEW_BOARD_FRAME_LIMIT-rows.reduce((sum,row)=>sum+row.frames.length+(row.full_picture?1:0),0);
 return rows.map(row=>{
  if(!row.replayFrames)return row;
  const frames=row.replayFrames.slice(0,row.frames.length+Math.max(0,available));
  available+=row.frames.length-frames.length;
  return {...row,frames};
 });
}

export function requiredReviewViewIssues(plans:ReviewBoardPlan[],views:SourceReviewView[]){
 const runs:ReviewBoardRow[][]=[];
 for(const row of humanBoardRows(plans)){
  const run=runs.at(-1);
  if(run?.[0].stage===row.stage&&run[0].unit_id===row.unit_id)run.push(row);
  else runs.push([row]);
 }
 const candidates=runs.filter(run=>run[0].stage==='explanation')
  .map(run=>({unitId:run[0].unit_id,frames:inspectReviewReplay(run,false).views.map(view=>view.frame)}));
 const fps=plans[0].source.fps;
 const shows=(frames:ReviewBoardRow['frames'],view:SourceReviewView)=>frames.some(frame=>matchesRequiredReviewView(frame,view,fps));
 const unitIds=candidates.filter(({frames})=>views.every(view=>shows(frames,view))).map(candidate=>candidate.unitId);
 if(unitIds.length)return {unitIds,missing:[]};
 const missing=views.filter(view=>!candidates.some(({frames})=>shows(frames,view))).map(view=>view.labelZh);
 return {unitIds,missing:missing.length?missing:['同一组展示全部已确认部位']};
}

/** Review the same selected images, plus the edges of motion windows whose cut can change the lesson. */
export async function blueprintReviewPictures(doc:ProjectDoc,signal?:AbortSignal,unitIds?:readonly string[],claimReview?:'source-claims-v1'){
 const {plans,assets}=planReviewBoards({value:doc,sha256:hash(JSON.stringify(doc)),hashMode:'project',assertUnchanged:async()=>{},claimReview});
 const visualUnits=new Set(doc.clipMentorAnalysis?.source_breakdown?.units.filter(visualOnlyTeachingUnit).map(unit=>unit.unit_id));
 const rows=humanBoardRows(plans).filter(row=>(row.stage==='explanation'||row.stage==='original'&&visualUnits.has(row.unit_id))
  &&(!unitIds||unitIds.includes(row.unit_id)));
 const temp=await mkdtemp(join(tmpdir(),'blueprint-review-pictures-'));
 try{
  const source=plans[0].source;
  const asset=assets.get(source.asset_id);
  const name=asset?.src.startsWith('/media/uploads/')?asset.src.slice('/media/uploads/'.length):'';
  const file=isSafeUploadName(name)?resolveUploadFile(name):null;
  const checkSource=async(message:string)=>{
   if(!file||await sha256File(file).catch(()=>undefined)!==source.sourceContentHash)throw new BlueprintReviewSourceError(message);
   return file;
  };
  const verifiedFile=await checkSource('审核画面的原片缺失或已变化');
  const selected=new Map<string,{unit:string;lineIds:string[];row:string;window:[number,number];frame:ReviewBoardRow['frames'][number];contextOnly?:true}>();
  const units=new Map<string,ReviewBoardRow[]>();
  for(const row of rows){
   const group=units.get(row.unit_id);
   if(group)group.push(row);else units.set(row.unit_id,[row]);
  }
  const incomplete=new Set([...units].filter(([,group])=>group.some(row=>row.replayIncomplete
    ||row.replayFrames&&row.replayFrames.length!==row.frames.length)).map(([unit])=>unit));
  const conflictingLabels=new Set([...units].filter(([,group])=>inspectReviewReplay(group,false).conflicts.length).map(([unit])=>unit));
  for(const row of rows){
   if(!row.range||incomplete.has(row.unit_id))continue;
   // An explicit replay selection defines the visible windows. Do not sample
   // the phase's envelope when it contains gaps between distinct windows.
   for(const frame of row.frames){
    const selection=frame.selection;
    const window:[number,number]=selection?.end!==undefined?[selection.start,selection.end]:row.range;
    if(conflictingLabels.has(row.unit_id)){
     // The original frame is still useful to read the narration. Neither conflicting label is verified.
     const key=JSON.stringify([row.key,frame.key]);
     if(!selected.has(key))selected.set(key,{unit:row.unit_id,lineIds:row.line_ids,row:row.key,window,frame,contextOnly:true});
     continue;
    }
    const selectionKey=JSON.stringify([row.key,window,frame.key]);
    selected.set(selectionKey,{unit:row.unit_id,lineIds:row.line_ids,row:row.key,window,frame});
    if(!selection||window[0]===window[1])continue;
    // Explicit slices retain their existing frame references and edge samples.
    const first=Math.ceil(window[0]*source.fps-1e-8);
    const last=Math.ceil(window[1]*source.fps-1e-8)-1;
    for(const at of [first,last]){
     if(at===frame.frame)continue;
     const key=hash(source.sourceContentHash+':'+at);
     const boundaryKey=JSON.stringify([row.key,window,key]);
     if(!selected.has(boundaryKey))selected.set(boundaryKey,{unit:row.unit_id,lineIds:row.line_ids,row:row.key,window,
      frame:{key,frame:at,seconds:at/source.fps,label:formatFrameLabel(at,source.fps)}});
    }
   }
  }
  // Only the first actual window assigned to a line can describe its planned entrance.
  // Multiple sentences on a line share a picture plan, not an audio onset.
  const entryForLine = new Map<string,string>();
  if(claimReview)for(const row of rows){
   const window=row.claimEntry;
   if(!window)continue;
   const first=window[0]===window[1]?contextReviewFrame(window,source.fps,source.duration_seconds,false):Math.ceil(window[0]*source.fps-1e-8);
   for(const id of row.line_ids){
    const line=JSON.stringify([row.unit_id,id]);
    if(!entryForLine.has(line))entryForLine.set(line,row.line_ids.length===1?JSON.stringify([row.key,window,first]):'');
   }
  }
  const required=[...selected.values()].filter(selection=>!selection.contextOnly);
  // A review that exceeds the current wire cap is explicitly left for human picture review.
  if(required.length>COPY_REVIEW_IMAGE_LIMIT)return [];
  const context=[...selected.values()].filter(selection=>selection.contextOnly).slice(0,COPY_REVIEW_IMAGE_LIMIT-required.length);
  const pictures=[];
  let encodedBytes=0;
  const batch:FrameBatch=new Map();
  try{
   const requests=orderedFrameBatches([...required,...context],({frame})=>
    sourceFrameBytes(batch,frame.key,verifiedFile,frame.seekSeconds??frame.seconds,temp,undefined,signal));
   for await(const {item:{frame,...selection},result} of requests){
    if(result.status==='rejected'){if(!selection.contextOnly||signal?.aborted)throw result.reason;continue;}
    const bytes=result.value;
    encodedBytes+=4*Math.ceil(bytes.length/3);
    if(encodedBytes>8*1024*1024)break;
    const entryLineIds=claimReview&&!selection.contextOnly?selection.lineIds.filter(id=>entryForLine.get(JSON.stringify([selection.unit,id]))===JSON.stringify([selection.row,selection.window,frame.frame])):[];
    pictures.push({...selection,...(entryLineIds.length?{entryLineIds}:{}),seconds:frame.seconds,shortLabel:selection.contextOnly?undefined:frame.selection?.shortLabel,
     sha256:hash(bytes),base64:bytes.toString('base64')});
   }
  }finally{
   await checkSource('审核取帧期间原片已变化');
  }
  await publishSourceFrames(batch);
  return pictures.length>=required.length?pictures:[];
 }finally{await rm(temp,{recursive:true,force:true});}
}

export async function renderReviewBoards(input:BoardInput,outDir:string,variant?:string,view:ReviewBoardView='planner'){
 return (await renderBoards(input,outDir,variant,view)).result;
}

export async function renderHumanReviewBoard(input:BoardInput,outDir:string){
 const {result,visibility}=await renderBoards(input,outDir,undefined,'human');
 const {shown,unreadableGroups}=visibility!;
 return {...result,shown,unreadableGroups};
}

async function renderBoards(input:BoardInput,outDir:string,variant:string|undefined,view:ReviewBoardView){
 if(view!=='human'&&view!=='planner'&&view!=='maintenance')fail('未知审片板视图');
 if(view!=='planner'&&variant&&variant!=='all')fail('人审版合并全部结尾，不单选variant');
 const start=performance.now(),prepared=planReviewBoards(input,variant),{assets,data,lint}=prepared;let plans=prepared.plans;
 if(view==='human' && !input.publicEndingSpeech)input={...input,publicEndingSpeech:await loadPublicEndingSpeech(input,prepared.doc)};
 if(view!=='planner'){
  const first=plans[0],rows=humanBoardRows(plans);
  const frameKeys=rows.flatMap(r=>[...r.frames.map(f=>f.key),...(r.full_picture?[r.full_picture.key]:[])]);
  if(frameKeys.length>REVIEW_BOARD_FRAME_LIMIT)fail('合并人审版帧数超限');
  plans=[{...first,variant:view,rows,frame_count:frameKeys.length,unique_frame_count:new Set(frameKeys).size}];
 }
 const files=new Map<string,string>(),checked=new Map<string,string>();
 // Preflight every required file before extraction; never hydrate/fetch media.
 for(const row of plans.flatMap(p=>p.rows)){
  const asset=assets.get(row.asset_id);if(!asset||asset.sourceContentHash!==row.asset_hash)fail('图片或原片身份不一致: '+row.asset_id);
  if(typeof asset.src!=='string'||![asset.width??576,asset.height??1024].every(n=>Number.isFinite(n)&&n>0))fail('素材地址或尺寸无效: '+row.asset_id);
  let file:string|null=null;if(asset.src.startsWith('/media/uploads/')){const name=asset.src.slice('/media/uploads/'.length);if(!isSafeUploadName(name))fail('非法本地素材路径');file=input.mediaDir?join(resolve(input.mediaDir),name):resolveUploadFile(name);}
  if(!file)fail('本地原片/图片不存在: '+row.asset_id);
  const digest=checked.get(file)??await sha256File(file).catch(()=>undefined);
  if(digest!==row.asset_hash)fail('本地原片/图片缺失或哈希不一致: '+row.asset_id);
  files.set(row.asset_id,file);
  checked.set(file,digest);
 }
 const temp=await mkdtemp(join(tmpdir(),'blueprint-board-')),cache=new Map<string,Buffer>(),sheets=new Map<string,string>();
 const batch:FrameBatch=new Map();
 const pending=new Map<string,Promise<Buffer>>();
 async function frameBytes(key:string,row:ReviewBoardRow,seconds:number,crop?:ReviewBoardRow['crop']):Promise<Buffer>{
  const cached=cache.get(key);if(cached)return cached;
  const existing=pending.get(key);
  if(existing){
   try{return await existing;}
   catch{return frameBytes(key,row,seconds,crop);}
  }
  const extraction=sourceFrameBytes(batch,key,files.get(row.asset_id)!,seconds,temp,crop);
  pending.set(key,extraction);
  try{
   const bytes=await extraction;
   cache.set(key,bytes);
   return bytes;
  }finally{pending.delete(key);}
 }
 try{
  for(const plan of plans){const begun=performance.now();
  const requests=orderedFrameBatches(plan.rows,async row=>{
   if(row.deliveryLayout)return;
   // Frame times are fixed by the plan. Layouts still render and attach in plan order.
   return Promise.allSettled(row.frames.map(sample=>frameBytes(sample.key,row,sample.seekSeconds??sample.seconds,row.crop)));
  });
  for await(const {item:row,result} of requests){
   if(row.deliveryLayout&&row.frames.length&&!cache.has(row.frames[0].key)){
    const frames=await renderDeliveryLayoutFrames(row.deliveryLayout,{
     resolve:name=>input.mediaDir?join(resolve(input.mediaDir),name):resolveUploadFile(name),hash:sha256File});
    row.frames.forEach((sample,index)=>cache.set(sample.key,frames[index]));
   }
   try{
    if(result.status==='rejected')throw result.reason;
    const prefetched=result.value;
    for(const [index,sample] of row.frames.entries()){
     const frame=prefetched?.[index];
     if(frame?.status==='rejected')throw frame.reason;
     const bytes=frame?.value??await frameBytes(sample.key,row,sample.seekSeconds??sample.seconds,row.crop);
     sample.jpeg=bytes.toString('base64');
    }
   }catch(error){
    if(view==='planner'||!row.replayFrames)throw error;
    row.frames=[];
    row.replayIncomplete=true;
   }
   if(row.full_picture)row.full_picture.jpeg=(await frameBytes(row.full_picture.key,row,0)).toString('base64');
   if(row.frames.length&&view==='planner'){
    const signature=hash(row.frames.map(f=>f.key).join(','));
    if(!sheets.has(signature)){
     const asset=assets.get(row.asset_id)!;
     const ratio=(asset.height??1024)*(1-(row.crop?.top??0)-(row.crop?.bottom??0))/((asset.width??576)*(1-(row.crop?.left??0)-(row.crop?.right??0)));
     const sheet=await tileContactSheet(row.frames.map(f=>({jpeg:cache.get(f.key)!,label:f.label})),
      {cellWidth:320,cols:3,cellHeight:Math.round(320*ratio)});
     sheets.set(signature,sheet.toString('base64'));
    }
    row.sheet=sheets.get(signature);
   }
  }plan.elapsed_ms=performance.now()-begun;}
  await input.assertUnchanged();for(const [file,expected]of checked)if(await sha256File(file)!==expected)fail('生成中素材已变化');
  await publishSourceFrames(batch);
  const visibility=view==='human'?humanBoardGroupVisibility(plans[0]):undefined;
  const artifacts=plans.map(plan=>{
   const began=performance.now();
   let html:string;
   if(visibility){
    const {embedded,readOnly,teachingExcerptUnit,teachingGoals,groupReview,publicEndingSpeech}=input;
    html=humanReviewBoardPage(plan,data,{embedded,readOnly,teachingExcerptUnit,teachingGoals,groupReview,publicEndingSpeech},visibility);
   }else if(view==='maintenance'){
    html=maintenanceReviewBoardPage(plan,data,lint,input.bindings??[prepared.doc],input.visualReferences,
     input.embedded,input.teachingExcerptUnit,input.narrationDecisions,input);
   }else html=blueprintReviewBoardPage(plan);
   plan.elapsed_ms+=performance.now()-began;
   if(Buffer.byteLength(html)>32_000_000)fail('单文件HTML超限');
   const safe=(s:string)=>s.replace(/[^\p{L}\p{N}_-]/gu,'_').slice(0,100);
   return {plan,html,path:join(resolve(outDir),`审片板-${safe(plan.candidate_id)}-${safe(plan.variant)}.html`)};
  });
  if(new Set(artifacts.map(a=>a.path)).size!==artifacts.length)fail('输出文件名冲突');
  await mkdir(outDir,{recursive:true});const staged:string[]=[];try{for(const a of artifacts){const began=performance.now();const path=a.path+'.'+hash(String(Math.random())).slice(0,12)+'.tmp';staged.push(path);await writeFile(path,a.html,{flag:'wx'});a.plan.elapsed_ms+=performance.now()-began;}await input.assertUnchanged();for(const [i,a]of artifacts.entries())await rename(staged[i],a.path);}finally{for(const path of staged)await rm(path,{force:true});}
  const result={artifacts:artifacts.map(({plan,path})=>({path,candidate_id:plan.candidate_id,candidate_revision:plan.candidate_revision,variant:plan.variant,candidate_sha256:plan.candidate_sha256,frame_count:plan.frame_count,unique_frame_count:plan.unique_frame_count,elapsed_ms:Math.round(plan.elapsed_ms)})),total_elapsed_ms:Math.round(performance.now()-start),provider_calls:0,network_calls:0,internal_review_only:true};
  return {result,visibility};
 }finally{await rm(temp,{recursive:true,force:true});}
}
