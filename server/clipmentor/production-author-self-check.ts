import {newContactNarrationPurpose} from '../../src/clipmentor/delivery-sections';
import {resolveUploadFile} from '../media-dir';
import {sha256File} from '../../shared/node-content-hash';
import {renderDeliveryLayoutFrames} from './delivery-layout-frames';
import {productionWorkDeadline} from './production-shared-clock';
import { createRun, flushRunPersistence } from '../agent-runs/store';
import { executeRun } from '../agent-runs/executor';
import { loadAgentRuntimeSidecar } from '../../src/persist/agentRuntimeStore';
import type { AgentRunRecord } from '../../src/persist/agentRuntimeTypes';
import { digestValue } from '../agent-runs/store-values';
import { currentAgentSessionGeneration } from '../../src/persist/agentSessionGeneration';
import { lintBlueprint, readBlueprint } from '../../src/clipmentor/blueprint-lint';
import type { ProjectDoc } from '../../src/editor/types';
import type { createProductionPreparation } from './production-readiness';
import type { ProductionTask, StageContext } from './production-task';
import type { HandoffBrief } from '../../shared/clipmentor-handoff';
import type { TeachingPacket } from '../../src/clipmentor/production-gate';
import type { AnalysisEvidence } from '../../src/clipmentor/analysis';
import type { ReviewReferenceIssue } from './review-references';

const questions = ['S1','S2','S3','S4','S5','S6','S7'];
const editorialQuestions = ['S2','S3','S4','S7'];
const maxReferences = 24;
type RepairResolution={finding_id:string;status:'resolved'|'unresolved';reference:string[];reason:string};
type CheckStatus='ok'|'fix'|'unresolved';
type TeachingCheck={
 unit_id:string;status:CheckStatus;source_role:string;source_evidence_ids:string[];takeaway:string;reason:string;
 delivered?:{line_id:string;quote:string}|{evidence_id:string;source_seconds:number};
};
type Check = { id:string; status:CheckStatus; reference:string|string[]; reason:string;repair_resolutions?:RepairResolution[];teaching_units?:TeachingCheck[] };
const shortReference=(value:string)=>/^[\p{L}\p{N}]{2,3}$/u.test(value);
export const blockingAuthorBlueprintChecks=(checks:readonly Check[],panelDraft:boolean,strictEditorial:boolean)=>
 checks.filter(check=>check.status!=='ok'&&(!panelDraft||
  (!strictEditorial&&check.id!=='S5'&&check.id!=='S6'&&!(check.id==='S7'&&check.status==='unresolved'))));
export function usesProductionAuthorCheck(task:ProductionTask,panelDraft:boolean) {
 return !!task.input.humanBlueprintReview&&(panelDraft||task.input.panelDelivery?.editorialPolicy!=='exemplar-v1');
}
type AuthorCheckResult = { digest:string; sourceDigest:string; runId:string; checks:Check[]; referenceIssues?:ReviewReferenceIssue[] };
class InvalidAuthorCheckResponse extends Error {
 readonly issues:ReviewReferenceIssue[];
 readonly checks:Check[];
 constructor(message:string,issues:ReviewReferenceIssue[]=[],checks:Check[]=[]) {
  super(message);this.issues=issues;this.checks=checks;
 }
}

type RepairEvidence=Pick<AnalysisEvidence,'kind'|'text'|'source_range_seconds'|'time_seconds'>;
function repairEvidenceIndexes(unit:RepairTarget['current'],evidence:readonly RepairEvidence[]) {
 const windows=[...(unit.picture_plan?.original_source_ranges??[]),
  ...(unit.picture_plan?.line_source_ranges.flatMap(line=>{
   const selected=[...line.evidence_source_ranges??[],...line.context_source_ranges??[]];
   return selected.length?selected.map(range=>range.source_range_seconds):[line.source_range_seconds];
  })??[])];
 return evidence.flatMap((item,index)=>{
  if(item.kind!=='visible_action'&&item.kind!=='original_claim')return [];
  const start=item.source_range_seconds?.[0]??item.time_seconds;
  const end=item.source_range_seconds?.[1]??start;
  if(start===undefined||end===undefined||!Number.isFinite(start)||!Number.isFinite(end)||end<start)return [];
  // Full-source context provides background for every group. Only a quote
  // within actual playback or selected line material can close this finding.
  return windows.some(([a,b])=>a===b?start===a&&end===b:a<=start&&start<b&&end<=b)?[index]:[];
 });
}

function repairSourceQuotes(unit:RepairTarget['current'],evidence:readonly RepairEvidence[]) {
 const quotes=unit.lines.flatMap(line=>[line.narration_ms,line.caption_lines.join(' '),...line.labels]);
 const picture=unit.picture_plan?.execution_plan?.content as {
  phases?:Array<{picture?:string}>;composition?:{detail?:string;comparison_detail?:string};
 }|undefined;
 quotes.push(...repairEvidenceIndexes(unit,evidence).map(index=>evidence[index].text));
 return [...quotes,...(picture?.phases?.map(phase=>phase.picture)??[]),picture?.composition?.detail,picture?.composition?.comparison_detail]
  .filter((quote):quote is string=>typeof quote==='string');
}

function validateTeachingUnits(value:unknown,packet:TeachingPacket):TeachingCheck[]{
 const invalid=(unit?:string)=>new InvalidAuthorCheckResponse('blueprint_author_self_check_invalid:S1'+(unit?':teaching_unit='+unit:''));
 if(!Array.isArray(value)||!packet.units.length||value.length!==packet.units.length)throw invalid();
 const nonempty=(v:unknown):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=500;
 const spans=([first,last=first]:number[],[start,end]:[number,number])=>{
  if(start===end)return first===last?first===start:first<=start&&start<last;
  if(first===last)return start<=first&&first<end;
  return first<end&&start<last;
 };
 return packet.units.map(unit=>{
  const matches=value.filter(check=>check?.unit_id===unit.unit_id),check=matches[0];
  if(matches.length!==1||!['ok','fix','unresolved'].includes(check.status)
   ||![check.source_role,check.takeaway,check.reason].every(nonempty)
   ||!Array.isArray(check.source_evidence_ids)||check.source_evidence_ids.length>8
   ||new Set(check.source_evidence_ids).size!==check.source_evidence_ids.length)throw invalid(unit.unit_id);
  const source=new Set(unit.source_context?.evidence_ids);
  const cited=check.source_evidence_ids.map((id:unknown)=>packet.source_evidence.find(e=>e.evidence_id===id&&source.has(e.evidence_id)));
  if(!cited.every((e:TeachingPacket['source_evidence'][number]|undefined)=>e?.time_seconds?.length
   &&/^\[(?:original_claim|original_asr|visible_action); /u.test(e.observation)))throw invalid(unit.unit_id);
  if(check.status==='ok'&&!cited.some((e:TeachingPacket['source_evidence'][number])=>
   unit.picture_plan?.original_source_ranges.some(range=>spans(e.time_seconds!,range))))throw invalid(unit.unit_id);
  const baselines=unit.points.filter(point=>point.role==='primary'&&point.treatment!=='omit'&&point.teaching_basis);
  const linked = check.status==='ok'&&baselines.length ? new Set(baselines.filter(point=>
   point.teaching_basis!.evidence_ids.some(id=>check.source_evidence_ids.includes(id))).map(point=>point.point_id)) : undefined;
  const delivery=Array.isArray(check.delivered)&&check.delivered.length===1?check.delivered[0]:check.delivered;
  if(check.status==='ok'||delivery!==undefined){
   if(!delivery||typeof delivery!=='object'||Array.isArray(delivery))throw invalid(unit.unit_id);
   if('line_id' in delivery){
    const line=unit.lines.find(line=>line.line_id===delivery.line_id),quote=delivery.quote;
    if(!line||(linked&&!line.point_ids.some(id=>linked.has(id)))||!nonempty(quote))throw invalid(unit.unit_id);
    const lines=[line.narration_ms,line.caption_lines.join(' '),...line.labels];
    if(!lines.some(text=>text===quote.trim()||quote.trim().length>=4&&text.includes(quote.trim())))throw invalid(unit.unit_id);
   }else{
    const evidence=packet.source_evidence.find(e=>e.evidence_id===delivery.evidence_id&&source.has(e.evidence_id));
    const t=delivery.source_seconds,times=evidence?.time_seconds;
    if(!evidence||typeof t!=='number'||!Number.isFinite(t)||!times?.length||!spans(times,[t,t])
     ||!/^\[visible_action; /u.test(evidence.observation))throw invalid(unit.unit_id);
    const shownInOriginal=unit.picture_plan?.original_source_ranges.some(range=>spans([t],range));
    const shownInExplanation=unit.picture_plan?.line_source_ranges.some(line=>{
     const selected=[...line.evidence_source_ranges??[],...line.context_source_ranges??[]];
     return selected.length?selected.some(({source_range_seconds})=>spans([t],source_range_seconds)):spans([t],line.source_range_seconds);
    });
    const bound=unit.points.some(point=>point.treatment==='visual_only'&&(!linked||linked.has(point.point_id))&&point.visual_evidence?.some(binding=>
     binding.evidence_ids.includes(evidence.evidence_id)&&spans([t],binding.source_range_seconds)
     &&(binding.phase==='original'?shownInOriginal:shownInExplanation)));
    if(!bound)throw invalid(unit.unit_id);
   }
  }
  return {unit_id:unit.unit_id,status:check.status,source_role:check.source_role,takeaway:check.takeaway,
   reason:check.reason,source_evidence_ids:check.source_evidence_ids,...(delivery?{delivered:'line_id' in delivery
    ?{line_id:delivery.line_id,quote:delivery.quote}:{evidence_id:delivery.evidence_id,source_seconds:delivery.source_seconds}}:{})};
 });
}

export async function runAuthorSelfCheckWithFormatRetry<T>(run:(formatError?:string)=>Promise<T>) {
  try { return await run(); }
  catch (error) {
    if (!(error instanceof InvalidAuthorCheckResponse)) throw error;
    return run(error.message);
  }
}

function parseAuthorSelfCheck(text:string, source:unknown) {
  let rows:unknown;
  try{rows=JSON.parse(text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/,'$1'));}
  catch{throw new InvalidAuthorCheckResponse('blueprint_author_self_check_invalid_json');}
  const panelSource=source as {panelTeachingReview?:true;editorialPolicy?:string;blueprint?:TeachingPacket}|undefined;
  const advisory=panelSource?.panelTeachingReview===true&&panelSource.editorialPolicy==='exemplar-v1';
  if(!Array.isArray(rows)||(!advisory&&rows.length!==questions.length))
   throw new InvalidAuthorCheckResponse('blueprint_author_self_check_incomplete');
  const excerpts:string[]=[];
  function collect(value:unknown){
    if(typeof value==='string')excerpts.push(value);
    else if(value&&typeof value==='object')Object.values(value).forEach(collect);
  }
  const {repairReview:_,unchangedReviewedDelivery:__,...currentSource}=(source??{}) as Record<string,unknown>;
  collect(currentSource);
  // Host-derived current reuse scope is valid context; historical reviewer prose is not current copy.
  collect(((source as any)?.unchangedReviewedDelivery??[]).map((entry:any)=>({section_id:entry.section_id,scope:entry.scope})));
  const result:Check[]=[];
  const issues:ReviewReferenceIssue[]=[];
  let firstError:string|undefined;
  const receipts=rows;
  for(const id of advisory?editorialQuestions:questions){
    try{
    const matching=receipts.filter(row=>row?.id===id);
    const row=matching[0];
    const references:unknown[]=Array.isArray(row?.reference)?row.reference:[row?.reference];
    const found=(quote:unknown):quote is string=>{
      if(typeof quote!=='string'||quote.length>500)return false;
      const excerpt=quote.trim();
      return excerpt.length>=4?excerpts.some(value=>value.includes(excerpt))
        :shortReference(excerpt)&&excerpts.some(value=>value.trim()===excerpt);
    };
    if(matching.length!==1||!['ok','fix','unresolved'].includes(row?.status)||typeof row.reason!=='string'
     ||!row.reason.trim()||row.reason.length>900||!references.length||references.length>maxReferences
     ||!references.every(found)) {
      const missing=references.filter(q=>typeof q==='string'&&!excerpts.some(v=>v.includes(q.trim())));
      const fields=references.flatMap((quote,index)=>found(quote)?[]:[{
       field:id+'.reference['+index+']',material:'current_author_check_source',
       ...(typeof quote==='string'?{value:quote.slice(0,500)}:{}),
      }]);
      throw new InvalidAuthorCheckResponse(`blueprint_author_self_check_invalid:${id}${missing.length?`:unmatched_reference=${JSON.stringify(missing).slice(0,1200)}`:''}`,fields);
    }
    const trimmed=references.map(quote=>quote.trim());
    const check:Check={id,status:row.status,reference:Array.isArray(row.reference)?trimmed:trimmed[0],reason:row.reason.trim()};
    if(id==='S1'&&panelSource?.panelTeachingReview){
     if(!panelSource.blueprint)throw new InvalidAuthorCheckResponse('blueprint_author_self_check_invalid:S1');
     check.teaching_units=validateTeachingUnits(row.teaching_units,panelSource.blueprint);
     if(check.teaching_units.some(unit=>unit.status==='fix'))check.status='fix';
     else if(check.status==='ok'&&check.teaching_units.some(unit=>unit.status==='unresolved'))check.status='unresolved';
    }
    const targets=(source as {repairReview?:RepairTarget[]})?.repairReview??[];
    if(!advisory&&id==='S2'&&targets.length){
     const resolutions=row.repair_resolutions;
     if(!Array.isArray(resolutions)||resolutions.length!==targets.length)
      throw new InvalidAuthorCheckResponse('blueprint_author_repair_coverage_incomplete');
     for(const target of targets){
      const matches=resolutions.filter((r:any)=>r?.finding_id===target.finding_id),r=matches[0];
      const evidence=(source as {sourceEvidence?:RepairEvidence[]}).sourceEvidence??[];
      const currentStrings=repairSourceQuotes(target.current,evidence);
      const plan=target.current.picture_plan?.execution_plan;
      const identifiers=new Set([target.finding_id,target.unit_id,plan?.plan_id,plan?.script_candidate_id,
       ...target.current.lines.map(line=>line.line_id),...target.current.points.map(point=>point.point_id),
       ...target.current.source_context?.evidence_ids??[]]);
      if(matches.length!==1||!['resolved','unresolved'].includes(r?.status)||typeof r.reason!=='string'||!r.reason.trim()
       ||!Array.isArray(r.reference)||!r.reference.length||r.reference.length>maxReferences
       ||!r.reference.every((q:unknown)=>typeof q==='string'&&q.length<=500&&!identifiers.has(q.trim())
        &&currentStrings.some(v=>q.trim().length>=4?v.includes(q.trim()):shortReference(q.trim())&&v.trim()===q.trim())))
       throw new InvalidAuthorCheckResponse('blueprint_author_repair_reference_invalid');
     }
     check.repair_resolutions=resolutions;
     if(resolutions.some((r:RepairResolution)=>r.status==='unresolved'))check.status='fix';
    }
    result.push(check);
    }catch(error){
      if(!(error instanceof InvalidAuthorCheckResponse))throw error;
      firstError??=error.message;
      issues.push(...(error.issues.length?error.issues:[{field:id,material:'current_author_check_source',value:error.message}]));
    }
  }
  if(issues.length)throw new InvalidAuthorCheckResponse(firstError??'blueprint_author_self_check_invalid:reference_selection',issues,result);
  return result;
}

export function validateAuthorSelfCheck(text:string,source:unknown) {
 return parseAuthorSelfCheck(text,source);
}

export function readAuthorCheckAttachment(text:string,source:unknown):Pick<AuthorCheckResult,'checks'|'referenceIssues'>{
 try{return {checks:parseAuthorSelfCheck(text,source)};}
 catch(error){
  if(!(error instanceof InvalidAuthorCheckResponse))throw error;
  return {checks:error.checks,referenceIssues:error.issues.length?error.issues:[{field:'receipt',material:'current_author_check_source',value:error.message}]};
 }
}

export function selectAuthorSelfCheckReceipt(
 runs:readonly AgentRunRecord[],task:ProductionTask,operationId:string,sourceDigest:string,blueprintAt:number,allowLegacy:boolean,
){
 const eligible=runs.filter(run=>run.projectId===task.projectId&&run.askOnly
  &&run.backend===(task.input.authorBackend??'api')&&run.modelId===task.input.author.model
  &&(run.provider===undefined||run.provider===task.input.author.provider)
  &&run.createdAt>=blueprintAt&&run.context?.transportStatus==='completed'
  &&!run.events.some(event=>['tool_requested','tool_started','tool_outcome'].includes(event.type)));
 const exact=eligible.find(run=>run.runId===operationId&&run.userInputDigest===sourceDigest);
 if(exact)return {run:exact,exact:true};
 // A receipt can finish after its parent's last checkpoint. Only the
 // historical identity-less fallback needs the old timestamp restriction.
 const legacy=eligible.length===1?eligible[0]:undefined;
 // Server runs without an explicit source binding used the request-shape hash
 // for both fields. A different explicit source digest is contrary evidence.
 if(allowLegacy&&legacy&&legacy.runId!==operationId&&legacy.updatedAt<=task.updatedAt
  &&legacy.userInputDigest===legacy.context?.requestShapeHash)
  return {run:legacy,exact:false};
}

export function authorSelfCheckText(events:readonly unknown[]):string {
 const chunks:string[]=[];
 let done=false;
 let expectedId=1;
 const incomplete=()=>new Error('blueprint_author_self_check_recovery_incomplete');
 for(const raw of events){
  const event=raw as {id?:unknown;type?:unknown;data?:{status?:unknown;text?:unknown}}|undefined;
  if(!event||event.id!==expectedId++||typeof event.type!=='string'||done)throw incomplete();
  if(event.type==='done'){
   if(event.data?.status!=='completed')throw incomplete();
   done=true;
  }else if(event.type==='text-delta'){
   if(typeof event.data?.text!=='string')throw incomplete();
   chunks.push(event.data.text);
  }else if(['tool-request','server-tool-request','tool-result','server-tool-result'].includes(event.type))throw incomplete();
 }
 if(!done)throw incomplete();
 return chunks.join('');
}

export function authorSelfCheckReceiptText(run:AgentRunRecord):{text:string;verified:boolean} {
 const events=run.events.map(row=>{
  try{return row.summary===undefined?undefined:JSON.parse(row.summary)?.serverEvent;}
  catch{return undefined;}
 });
 const text=authorSelfCheckText(events);
 let verified=true;
 for(const event of events){
  if(event.type!=='text-delta')continue;
  if(event.rawTextChanged===true)throw new Error('blueprint_author_self_check_recovery_text_changed');
  if(event.rawTextDigest===undefined)verified=false;
  else if(event.rawTextDigest!==digestValue(event.data.text))throw new Error('blueprint_author_self_check_recovery_text_changed');
 }
 return {text,verified};
}

export function productionAuthorSelfCheckSource(doc:ProjectDoc,prepared:{rawPacket:TeachingPacket;reviewed:Pick<Awaited<ReturnType<typeof createProductionPreparation>>['reviewed'],'subject'>},
 originalRequirements:HandoffBrief['doneCriteria'],panelDraft=false,reviewUnits?:readonly string[]){
 const { rawPacket, reviewed }=prepared;
 const evidence=doc.clipMentorAnalysis?.evidence;
 const failed=new Set(panelDraft?evidence?.filter(item=>item.call_status==='failed').map(item=>item.evidence_id):[]);
 const material=failed.size?{...rawPacket,source_evidence:rawPacket.source_evidence.filter(item=>!failed.has(item.evidence_id)),
  units:rawPacket.units.map(unit=>unit.source_context?{...unit,source_context:{...unit.source_context,
   evidence_ids:unit.source_context.evidence_ids.filter(id=>!failed.has(id))}}:unit)}:rawPacket;
 const blueprint=reviewUnits?{...material,units:material.units.filter(unit=>reviewUnits.includes(unit.unit_id))}:material;
 const frozenUnits=reviewUnits?material.units.filter(unit=>!reviewUnits.includes(unit.unit_id)): [];
 const {lines,groups,deliveryIds}=readBlueprint(doc);
 const omitted=reviewUnits?groups.filter(group=>!reviewUnits.includes(group.id)):[];
 const omittedLines=new Set(omitted.flatMap(group=>group.line_ids));
 const omittedPaths=[...omitted.map(group=>group.path),...(doc.clipMentorAnalysis?.source_breakdown?.units.flatMap((unit,index)=>
  reviewUnits&&!reviewUnits.includes(unit.unit_id)?['$.clipMentorAnalysis.source_breakdown.units['+index+']']:[])??[])];
 const retainedLocation=(location:string)=>deliveryIds.has(location)||location.includes('.delivery_sections')
  ||!omittedLines.has(location)&&!omittedPaths.some(path=>location===path||location.startsWith(path+'.')||location.startsWith(path+'['));
 const lint=lintBlueprint(doc).findings.filter(finding=>retainedLocation(finding.location)
  &&(finding.locations??[]).every(retainedLocation)).slice(0,80);
 return {
  originalRequirements:structuredClone(originalRequirements),
  blueprint,lint,
  reportBinding:{blueprint_digest:reviewed.subject.digest,loaded_unit_ids:rawPacket.units.map(unit=>unit.unit_id),
   ...(frozenUnits.length?{frozen_context:frozenUnits.map(({unit_id,lines,picture_plan})=>({
    unit_id,lines:lines.map(({line_id,narration_ms})=>({line_id,narration_ms})),
    original_source_ranges:picture_plan?.original_source_ranges,line_source_ranges:picture_plan?.line_source_ranges,
    phases:picture_plan?.execution_plan?.content.phases,
   })),scope_note:'S6 核对全片所用的现行口播与画面。S1 与定点返修只评 blueprint.units。'}:{}),
   delivery_ids:rawPacket.delivery_sections?.map(section=>section.section_id)??[],scope:'现行候选与登记画面的只读检查。未生成审核通过或成片验收。'},
  sourceEvidence:evidence?.filter(item=>item.call_status!=='failed').map(({evidence_id,kind,status,text,meaning_zh,source_range_seconds,time_seconds})=>({
   evidence_id,kind,status,text,meaning_zh,source_range_seconds,time_seconds,
  })),
  labelTranslations:lines.filter(line=>line.raw.labels_zh!==undefined&&retainedLocation(line.id)&&retainedLocation(line.path))
   .map(line=>({id:line.id,labels:line.raw.labels,labels_zh:line.raw.labels_zh})),
 };
}

type RepairTarget={finding_id:string;unit_id:string;original_quote:string;original_reason:string;current:TeachingPacket['units'][number]};
/** Author-only feedback: it cannot replace or enter the independent review packet. */
export function productionRepairTargets(task:Pick<ProductionTask,'repairContext'>,packet:Pick<TeachingPacket,'units'>):RepairTarget[]{
 const repair=task.repairContext?.activeRepair?.pending_review_repair??task.repairContext?.activeRepair?.repair;
 if(!repair)return [];
 if(repair.status!=='bound')throw new Error('author_repair_original_receipt_unbound');
 return (repair.units??[]).flatMap(unit=>(unit.findings??[]).map(f=>{
  const current=packet.units.find(u=>u.unit_id===unit.unit_id);
  if(!f.finding_id||!current)throw new Error('author_repair_target_missing');
  return {finding_id:f.finding_id,unit_id:unit.unit_id,original_quote:f.quote,original_reason:f.reason,current};
 }));
}

export function unchangedReviewedDelivery(task:Pick<ProductionTask,'repairContext'>,packet:{delivery_sections?:Array<{section_id:string}>}){
 const r=task.repairContext?.activeRepair?.pending_review_repair??task.repairContext?.activeRepair?.repair;
 if(r?.status!=='bound')return [];
 const checks=r.delivery_checks as Array<{section_id:string;verdict:string}>|undefined;
 return (packet.delivery_sections??[]).flatMap(section=>{
  const before=r.delivery_sections?.find(s=>s.section_id===section.section_id);
  const verdict=checks?.find(s=>s.section_id===section.section_id);
  return before&&verdict?.verdict==='pass'&&digestValue(before)===digestValue(section)
   ?[{section_id:section.section_id,prior_check:verdict,scope:'same_saved_delivery_plan_only_not_current_film_approval'}]:[];
 });
}

export function authorInvitationPicture(packet:Pick<TeachingPacket,'delivery_sections'>,scope:ProductionTask['input']['panelDelivery']){
 const picture=packet.delivery_sections?.find(section=>section.section_id==='new_contact')?.picture;
 if(!scope||scope.audience==='existing_partner'||!picture
  ||!['product_commission','recruitment_card'].includes(picture.layout?.kind??''))return;
 if(picture.asset_id!==scope.ctaAssetId||picture.sha256!==scope.ctaAssetHash)
  throw Error('delivery_invitation_registration_mismatch');
 return picture;
}

export async function authorSelfCheckMessage(payload:string,
 picture:NonNullable<ReturnType<typeof authorInvitationPicture>>,signal?:AbortSignal,
){
 const [bytes]=await renderDeliveryLayoutFrames(picture,{resolve:resolveUploadFile,hash:sha256File,signal});
 return {role:'user' as const,content:[{type:'text' as const,text:payload},
  {type:'image' as const,image:new Uint8Array(bytes),mediaType:'image/jpeg'}]};
}

export async function productionAuthorCheckMessage(payload:string,
 picture:ReturnType<typeof authorInvitationPicture>,signal?:AbortSignal,
){
 if(picture?.layout?.kind==='recruitment_card'){
  const {poster}=picture.layout;
  if(picture.crop||poster.asset_id!==picture.asset_id||poster.src!==picture.src||poster.sha256!==picture.sha256)
   throw Error('delivery_original_poster_not_whole');
  const file=resolveUploadFile(decodeURIComponent(poster.src.slice('/media/uploads/'.length)));
  if(!file||await sha256File(file)!==poster.sha256)throw Error('delivery_layout_media_changed');
 }
 if(picture?.layout?.kind==='product_commission')return authorSelfCheckMessage(payload,picture,signal);
 return {role:'user' as const,content:payload};
}

/** Fresh context, read-only and bound to the exact candidate. Its record stays outside reviewer input. */
export async function checkProductionAuthorBlueprint(
 task:ProductionTask,stage:StageContext,doc:ProjectDoc,prepared:Awaited<ReturnType<typeof createProductionPreparation>>,guide:string,
 originalRequirements:HandoffBrief['doneCriteria'],hostDeliveryEvidence?:Record<string,unknown>,panelDraft=false,reviewUnits?:readonly string[],
){
 const {reviewed}=prepared;
 const requirements=[task.input.brief,...Object.entries(task.input.panelDelivery?.endingNarrationRequests??{}).map(([audience,request])=>
  audience+' 片尾口播要求：'+request),...originalRequirements,...(task.blueprintFeedback?[task.blueprintFeedback]:[])];
 const advisory=panelDraft&&task.input.panelDelivery?.editorialPolicy==='exemplar-v1';
 const invitation=panelDraft?authorInvitationPicture(prepared.rawPacket,task.input.panelDelivery):undefined;
 const context=productionAuthorSelfCheckSource(doc,prepared,requirements,panelDraft,reviewUnits);
 const {lint,reportBinding,...material}=context;
 const source={...material,
  ...(advisory?{editorialPolicy:'exemplar-v1' as const}:{lint,reportBinding,hostDeliveryEvidence,
   repairReview:productionRepairTargets(task,context.blueprint),
   unchangedReviewedDelivery:unchangedReviewedDelivery(task,prepared.rawPacket)}),
  ...(panelDraft?{panelTeachingReview:true as const}:{}),
 };
 const checklist=(advisory?editorialQuestions:questions).join('、');
 const instructions=[
  guide,
  `只检查 ${checklist}。输出 JSON 数组，每项写 {id,status,reference,reason}。状态只能是 ok、fix、unresolved。reference 引用现行材料原句，不填编号或字段路径。reason 写具体问题。不要改稿或给出生产批准。`,
  prepared.rawPacket.delivery_sections?.some(s=>s.section_id==='new_contact')
   ?'S4 只核片尾口播授权。'+newContactNarrationPurpose:'',
  !advisory&&panelDraft
   ?'S1 给每组一条 teaching_units，包含 unit_id、status、source_role、source_evidence_ids、takeaway、reason；通过时附 delivered {line_id,quote} 或 {evidence_id,source_seconds}。':'',
  'repairReview' in source&&source.repairReview?.length
   ?'S2 对每个待核项另写 repair_resolutions {finding_id,status,reference,reason}。status 为 resolved 或 unresolved；reference 是本组现行原句或本组实际引用的原片材料。':'',
 ].filter(Boolean).join('\n');
 const sourceDigest=digestValue({source,instructions});
 const name='blueprint-author-self-check:'+sourceDigest;
 const prefix=`copy_review:${task.feedbackUsed?'feedback':'initial'}:${task.repairs}:`;
 const first=task.effects[prefix+name];
 const retry=task.effects[prefix+name+':format-retry'];
 if(!advisory&&retry&&(first?.kind!=='model'||retry.kind!=='model'))
  throw Error('blueprint_author_self_check_recovery_binding_mismatch');
 const exactEarlier=task.blueprintApproval?.teachingBrief?.confirmedGroups?.length
  ?Object.entries(task.effects).findLast(([key,effect])=>
   key.startsWith('copy_review:')&&key.endsWith(':'+name)&&effect.kind==='model'&&effect.status==='completed')?.[1]
  :undefined;
 if(!advisory&&!task.repairContext?.activeRepair?.review_contract_recheck&&task.repairContext?.diagnostics?.blueprint_digest===reviewed.subject.digest
  &&task.repairContext.diagnostics?.author_self_check_source_digest===sourceDigest&&!first&&!exactEarlier)
  throw Error('蓝图返修未改变送审内容');

 const resultFrom=(text:string,runId:string)=>({
  digest:reviewed.subject.digest,sourceDigest,runId,
  ...(advisory?readAuthorCheckAttachment(text,source):{checks:validateAuthorSelfCheck(text,source)}),
 });
 const bound=(result:AuthorCheckResult|undefined,operationId?:string)=>{
  if(result?.digest!==reviewed.subject.digest||result.sourceDigest!==sourceDigest||typeof result.runId!=='string'
   ||(operationId&&result.runId!==operationId))throw Error('blueprint_author_self_check_recovery_binding_mismatch');
  if(advisory)return result;
  try{return {...result,checks:validateAuthorSelfCheck(JSON.stringify(result.checks),source)};}
  catch(error){
   if(!(error instanceof InvalidAuthorCheckResponse))throw error;
   throw Error('blueprint_author_self_check_saved_result_invalid',{cause:error});
  }
 };
 const unavailable=(value:string)=>({
  digest:reviewed.subject.digest,sourceDigest,checks:[],
  referenceIssues:[{field:'receipt',material:'current_author_check_source',value}],
 });
 const readReceipt=(runId:string,readText:()=>string)=>{
  try{return resultFrom(readText(),runId);}
  catch(error){
   // A damaged optional receipt supplies no opinion. Preserve pause, ownership and persistence failures.
   if(!advisory||!(error instanceof Error)||!error.message.startsWith('blueprint_author_self_check_recovery_'))throw error;
   stage.signal.throwIfAborted();
   return {...unavailable(error.message),runId};
  }
 };
 // Verification of the fixed artwork is necessary even when the author has no remaining slot.
 const message=await productionAuthorCheckMessage(JSON.stringify(source),invitation,stage.signal);
 if(exactEarlier)return bound(exactEarlier.result as AuthorCheckResult,exactEarlier.operationId);
 if(advisory&&!first&&stage.remaining&&stage.remaining('model')<=1)
  return unavailable('author_check_budget_reserved_for_production');

 const attempt=async(formatError?:string)=>{
  const effectName=formatError?name+':format-retry':name;
  const result=await stage.effect<AuthorCheckResult>('model',effectName,async operationId=>{
   const author=task.input.author;
   const backend=task.input.authorBackend??'api';
   const run=createRun({id:operationId,userInputDigest:sourceDigest,projectId:task.projectId,
    sessionGeneration:await currentAgentSessionGeneration(task.projectId),backend,provider:author.provider,model:author.model,
    askOnly:true,context:{productionTaskId:task.taskId,stage:'blueprint_author_self_check'}});
   await flushRunPersistence(run);
   let requests=0;
   await executeRun(run,{backend,provider:author.provider,model:author.model,origin:author.origin,openAiApiMode:author.apiMode,
    cacheMode:'short',maxOutputTokens:4096,autonomousAcceptance:false,maxAcceptanceIterations:1,tools:[],
    ...(backend==='codex'?{localProductionCodex:true as const}:{}),
    instructions,messages:[message,...(formatError?[{role:'user' as const,
     content:`上次格式未读回（${formatError}）。请按同一材料和格式补交。`}]:[])],
    host:{signal:stage.signal,maxTurns:1,deadlineAt:productionWorkDeadline(task),
     async beforeRequest(){if(requests++!==0)throw Error('作者自检单轮额度已用完');},
     async execute(){throw Error('作者自检只读，不允许调用工具');}},
   });
   if(run.status!=='completed'){
    stage.signal.throwIfAborted();
    if(advisory)return {...unavailable('author_check_provider_unavailable'),runId:run.id};
    throw Error(run.error??'blueprint_author_self_check_failed');
   }
   return readReceipt(run.id,()=>authorSelfCheckText(run.events));
  },async operationId=>{
   const blueprint=task.completed.blueprint;
   if(task.effects[prefix+effectName]?.operationId!==operationId||!blueprint||blueprint.artifact.revision!==task.projectRevision)
    throw Error('blueprint_author_self_check_recovery_binding_mismatch');
   const sidecar=await loadAgentRuntimeSidecar(task.projectId);
   const selected=selectAuthorSelfCheckReceipt(sidecar.runs,task,operationId,sourceDigest,blueprint.at,false);
   return readReceipt(operationId,()=>{
    if(!selected)throw Error('blueprint_author_self_check_recovery_run_unverified');
    const {text,verified}=authorSelfCheckReceiptText(selected.run);
    if(!verified)throw Error('blueprint_author_self_check_recovery_text_unverified');
    return text;
   });
  });
  return bound(result,task.effects[prefix+effectName]?.operationId);
 };
 if(advisory)return attempt();
 if(retry)return attempt('已登记的格式补交');
 return runAuthorSelfCheckWithFormatRetry(attempt);
}
