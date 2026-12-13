import {externalCall,readSavedExternalResponse} from './external-call';
import {sourceFrameSeekMs}from'../../shared/source-frame-seek';
import {deliveryReview} from '../../src/clipmentor/delivery-sections';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CopyReviewRequest, CopyReviewResult, CopyReviewFailure } from '../../shared/clipmentor-copy-review';
import { COPY_REVIEW_INPUT_POLICY, COPY_REVIEW_FAILURES, isCopyReviewFailure } from '../../shared/clipmentor-copy-review';
import { isCopyProductionReview, type CopyProductionReview } from '../../src/clipmentor/production-gate';
import { atomicWriteFile } from '../plugins/project-store-durable';
import {isResumablePreparation,publishOperationPreparation,tryLocalOperationLock} from './local-operation-lock';
import { sourceRelationsShape } from '../../src/clipmentor/source-alignment';
import { resolveUploadFile } from '../media-dir';
import { sha256File } from '../../shared/node-content-hash';
import { runtimeProfile } from '../runtime-profile';
import { extractOneFrame, type FrameCrop } from '../plugins/extract-frames';
import { CodexAppServerClient } from '../codex/app-server';
import { CodexTurnManager } from '../codex/turn-manager';
import { inspectCodexInstallation } from '../codex/installation';
import {selectedCopyReviewReferences} from './copy-review-reference-selection';
import {digestValue} from '../agent-runs/store-values';
import {deliveryLayoutStages,renderDeliveryLayoutFrames} from './delivery-layout-frames';
import {assertVisualCriteriaPlan,plannedVisualCriteria,visualReferenceFrames} from './visual-done-criteria';
import {
  METHOD, object, text, digest, frameInspection, failure, parseRequest, reviewSourceSamples,
  fitReviewSourceSamples, reviewRequirements, currentReviewContractMatches, reusableBody,
  endingReviewCriteria, deliveryFrameRequired, reviewPrompt, recordedReviewContract, receiptFromRaw,
  reviewFrameLabel, CopyReviewError, type Row, type ReviewFrame, type CopyReviewDependencies,
} from './copy-review-contract';
export {
  CopyReviewError, fitReviewSourceSamples, reviewFrameLabel, reviewSourceSamples,
  type CopyReviewDependencies, type ReviewFrame,
} from './copy-review-contract';

const RESPONSE_CONTRACT_REVALIDATION = 'saved-review-response-contract-v1' as const;
type ResponseContractRevalidation = {
  method: typeof RESPONSE_CONTRACT_REVALIDATION;
  originalLedgerSha256: string;
  actor: string;
};

/** Re-run the current receipt validator, never a reviewer, against immutable saved output. */
async function revalidateResponseContract(request: CopyReviewRequest, deps: CopyReviewDependencies,
  annotation: ResponseContractRevalidation, original: string, prior: Row): Promise<CopyReviewResult> {
  const fingerprint = digest((deps.runtime ? JSON.stringify(deps.runtime) : METHOD) + JSON.stringify(request));
  const contract=await recordedReviewContract(request,deps,prior);
  if (prior.fingerprint !== fingerprint || prior.status !== 'failed' || prior.requests_attempted !== 1
    || !isCopyReviewFailure(prior.diagnostic) || prior.diagnostic.code !== 'response_receipt_invalid'
    || prior.diagnostic.operationId !== request.operationId || prior.diagnostic.requestsAttempted !== 1
    || !object(prior.raw_review) || prior.source_hash !== request.source.hash
    || !contract) throw new Error('revalidation_original_unavailable');
  const file = deps.resolve(decodeURIComponent(request.source.src.slice('/media/uploads/'.length)));
  if (!file || await deps.hash(file) !== request.source.hash) throw new Error('revalidation_source_changed');
  const output = join(deps.directory, `${request.operationId}.revalidated-response-contract-v1.json`);
  let existing: Row | undefined;
  try {
    const value: unknown = JSON.parse(await readFile(output, 'utf8'));
    if (!object(value)) throw new Error('revalidation_record_invalid');
    existing = value;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  if (existing && (existing.method !== RESPONSE_CONTRACT_REVALIDATION || existing.fingerprint !== fingerprint
    || existing.originalLedgerSha256 !== annotation.originalLedgerSha256
    || digest(JSON.stringify(existing.annotation)) !== digest(JSON.stringify(annotation))
    || !Number.isSafeInteger(existing.revalidated_at) || Number(existing.revalidated_at) <= 0)) throw new Error('revalidation_already_recorded');
  const at = existing ? Number(existing.revalidated_at) : Date.now();
  const receipt = receiptFromRaw(prior.raw_review, request,contract.visual,contract.content);
  receipt.reviewed_at = at;
  Object.assign(receipt, {gate_revalidation: {method: RESPONSE_CONTRACT_REVALIDATION,
    actor: annotation.actor, at, original_status: 'failed', original_diagnostic: prior.diagnostic,
    original_ledger_sha256: annotation.originalLedgerSha256, provider_requests: 0}});
  const result: CopyReviewResult = {operationId: request.operationId, requestsAttempted: 1, cached: true, receipt,
    // New failures retain the actual sent image accounting. Legacy operations
    // never gain a cropped image retroactively through offline revalidation.
    inspection: prior.image_inspection ? structuredClone(prior.image_inspection) as CopyReviewResult['inspection']
      : {scope:'copy_and_planned_picture_only', sampled_frames:reviewSourceSamples(request).length+(request.packet.delivery_sections?.length??0),
        continuous_viewing:false, listening:false, input_policy:COPY_REVIEW_INPUT_POLICY}};
  const record = {method:RESPONSE_CONTRACT_REVALIDATION, operationId:request.operationId, fingerprint,
    originalLedgerSha256:annotation.originalLedgerSha256, annotation, revalidated_at:at,
    raw_review_sha256:digest(JSON.stringify(prior.raw_review)), result, providerRequests:0};
  if (existing && digest(JSON.stringify(existing)) !== digest(JSON.stringify(record))) throw new Error('revalidation_record_invalid');
  if (await readFile(join(deps.directory, `${request.operationId}.json`), 'utf8') !== original) throw new Error('revalidation_original_changed');
  if (await deps.hash(file) !== request.source.hash) throw new Error('revalidation_source_changed');
  if (!existing) {
    try { await writeFile(output, JSON.stringify(record), {flag:'wx',mode:0o600}); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      return revalidateResponseContract(request, deps, annotation, original, prior);
    }
  }
  return result;
}

/** Host-only offline migration of a consumed result. Never callable as an author tool.
 * Explicit host authorization permits scope annotations or receipt-contract revalidation.
 * Neither path overwrites the original ledger or calls a provider.
 */
export async function revalidateStoredCopyReview(value: unknown, deps: CopyReviewDependencies, annotation: ResponseContractRevalidation | {
  originalLedgerSha256: string;
  actor: string;
  scopes: Array<{unit_id: string; group_id?: string; relation_index: number; relation_sha256: string; reviewer_reason_quote: string; claim_impact: unknown}>;
}): Promise<CopyReviewResult> {
  const request = parseRequest(value);
  const ledger = join(deps.directory, `${request.operationId}.json`);
  const original = await readFile(ledger, 'utf8');
  if (!annotation || !text(annotation.actor) || digest(original) !== annotation.originalLedgerSha256) throw new Error('revalidation_binding_invalid');
  const prior = JSON.parse(original);
  if ('method' in annotation) {
    if (annotation.method !== RESPONSE_CONTRACT_REVALIDATION
      || Object.keys(annotation).some(k => !['method','originalLedgerSha256','actor'].includes(k))) throw new Error('revalidation_binding_invalid');
    return revalidateResponseContract(request, deps, annotation, original, prior);
  }
  if (!Array.isArray(annotation.scopes) || !annotation.scopes.length) throw new Error('revalidation_binding_invalid');
  const fingerprint = digest((deps.runtime ? JSON.stringify(deps.runtime) : METHOD) + JSON.stringify(request));
  if (prior.fingerprint !== fingerprint || prior.status !== 'completed' || !prior.raw_review
    || !isCopyProductionReview(prior.result?.receipt)) throw new Error('revalidation_original_unavailable');
  const file = deps.resolve(decodeURIComponent(request.source.src.slice('/media/uploads/'.length)));
  if (!file || await deps.hash(file) !== request.source.hash) throw new Error('revalidation_source_changed');
  const projected=structuredClone(selectedCopyReviewReferences(prior.raw_review,request.packet)) as Row;
  const used = new Set<string>();
  const changedAggregates=new Map<Row,Row[]>();
  for (const scope of annotation.scopes) {
    if(!object(scope)||!text(scope.unit_id)||scope.group_id!==undefined&&!text(scope.group_id))throw Error('revalidation_scope_invalid');
    const key = JSON.stringify([scope.unit_id,scope.group_id,scope.relation_index]);
    if (used.has(key) || !Number.isSafeInteger(scope.relation_index) || scope.relation_index < 0) throw new Error('revalidation_scope_invalid');
    used.add(key);
    const relationIn=(review:Row)=>{
      const units=review.copy_units;
      if(!Array.isArray(units))return {};
      const unit=units.find((entry):entry is Row=>object(entry)&&entry.unit_id===scope.unit_id);
      const groupChecks=unit?.group_checks;
      const aggregate=object(groupChecks)?groupChecks:undefined;
      const groups=Array.isArray(groupChecks)?groupChecks:aggregate?.group_reviews;
      const relationAt=(group:Row|undefined)=>{
        const relations=group?.source_relations;
        const relation=Array.isArray(relations)?relations[scope.relation_index]:undefined;
        return object(relation)?relation:undefined;
      };
      if(!Array.isArray(groups))return {relation:scope.group_id===undefined?relationAt(aggregate):undefined};
      if(!groups.every(object))return {};
      const matches=groups.filter(group=>group.group_id===scope.group_id);
      return {relation:scope.group_id&&matches.length===1?relationAt(matches[0]):undefined,aggregate,groups};
    };
    const {relation,aggregate,groups}=relationIn(projected),{relation:originalRelation}=relationIn(prior.raw_review);
    if (!relation || !originalRelation || originalRelation.assessment !== 'uncertain' || originalRelation.claim_impact !== undefined
      || digest(JSON.stringify(originalRelation)) !== scope.relation_sha256 || !text(scope.reviewer_reason_quote)
      || originalRelation.reason !== scope.reviewer_reason_quote) throw new Error('revalidation_scope_invalid');
    if(aggregate&&groups&&!changedAggregates.has(aggregate)){
      if(digestValue(aggregate.source_relations)!==digestValue(groups.flatMap(group=>group.source_relations)))
        throw Error('revalidation_scope_invalid');
      changedAggregates.set(aggregate,groups);
    }
    relation.claim_impact = scope.claim_impact;
    if (!sourceRelationsShape([relation])) throw new Error('revalidation_impact_invalid');
  }
  for(const [aggregate,groups] of changedAggregates)aggregate.source_relations=groups.flatMap(group=>group.source_relations);
  const priorReceipt=prior.result.receipt as CopyProductionReview;
  const contract=priorReceipt.l1_evidence_contract||priorReceipt.visual_criteria_digest
    ?await recordedReviewContract(request,deps,prior):undefined;
  if(priorReceipt.l1_evidence_contract&&!contract?.content
    ||priorReceipt.opening_comparison_digest!==contract?.content?.openingDigest
    ||priorReceipt.visual_criteria_digest!==contract?.visual?.digest)throw new Error('revalidation_original_unavailable');
  const receipt = receiptFromRaw(projected, request,contract?.visual,contract?.content);
  receipt.reviewed_at = prior.result.receipt.reviewed_at;
  const revalidation={
    method:'saved-review-claim-impact-v1',actor:annotation.actor,at:Date.now(),
    original_verdict:prior.result.receipt.verdict,original_ledger_sha256:annotation.originalLedgerSha256,
    annotations_sha256:digest(JSON.stringify(annotation)),provider_requests:0,
  };
  Object.assign(receipt,{gate_revalidation:revalidation});
  const result: CopyReviewResult = {...prior.result, receipt, cached:true};
  const record = {method:'saved-review-claim-impact-v1',operationId:request.operationId,
    originalLedgerSha256:annotation.originalLedgerSha256,annotation,originalReceipt:prior.result.receipt,
    projectedRawReview:projected,result,providerRequests:0};
  const output = join(deps.directory, `${request.operationId}.revalidated-source-impact-v1.json`);
  try { await writeFile(output, JSON.stringify(record), {flag:'wx',mode:0o600}); }
  catch(error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    const existing = JSON.parse(await readFile(output,'utf8'));
    if (digest(JSON.stringify(existing.annotation)) !== digest(JSON.stringify(annotation))
      || existing.originalLedgerSha256 !== annotation.originalLedgerSha256) throw new Error('revalidation_already_recorded');
    const previousAt=existing.result?.receipt?.gate_revalidation?.at;
    if(!Number.isSafeInteger(previousAt)||previousAt<=0)throw Error('revalidation_record_invalid');
    revalidation.at=previousAt;
    if(digestValue(existing)!==digestValue(JSON.parse(JSON.stringify(record))))throw Error('revalidation_record_invalid');
  }
  if (await readFile(ledger,'utf8') !== original) throw new Error('revalidation_original_changed');
  return result;
}

async function recoverArchivedCopyReview(request:CopyReviewRequest,fingerprint:string,prior:Row,original:string,
  deps:CopyReviewDependencies,signal?:AbortSignal):Promise<CopyReviewResult|undefined>{
  if(prior.requests_attempted!==1||(prior.status!=='reserved'&&!(prior.status==='failed'
    &&isCopyReviewFailure(prior.diagnostic)&&['review_cancelled_or_timed_out','model_turn_failed','review_storage_failed'].includes(prior.diagnostic.code))))return;
  try{
    signal?.throwIfAborted();
    const saved=await readSavedExternalResponse(deps.directory,request.operationId,{maxBytes:4_500_000,maxRecords:512});
    if(saved===undefined||prior.source_hash!==request.source.hash||!object(prior.image_inspection))return;
    const contract=await recordedReviewContract(request,deps,prior);
    if(!contract)return;
    let raw:unknown=saved;
    if(object(saved)&&saved.version==='copy-review-response-v1'){
      if(saved.fingerprint!==fingerprint||saved.prompt_sha256!==prior.prompt_sha256
        ||JSON.stringify(saved.inspection)!==JSON.stringify(prior.image_inspection))return;
      raw=saved.raw_review;
    }
    const inspection=prior.image_inspection as unknown as CopyReviewResult['inspection'];
    if(inspection.scope!=='copy_and_planned_picture_only'||inspection.continuous_viewing!==false||inspection.listening!==false
      ||!Number.isSafeInteger(inspection.sampled_frames)||inspection.sampled_frames<0)return;
    const file=deps.resolve(decodeURIComponent(request.source.src.slice('/media/uploads/'.length)));
    if(!file||await deps.hash(file)!==request.source.hash)return;
    for(const section of request.packet.delivery_sections??[]){
      for(const material of [section.picture,section.voice.existing_audio].filter(Boolean)){
        const media=material! as {src:string;sha256:string};
        const path=deps.resolve(decodeURIComponent(media.src.slice('/media/uploads/'.length)));
        if(!path||await deps.hash(path)!==media.sha256)return;
      }
    }
    const result:CopyReviewResult={operationId:request.operationId,requestsAttempted:1,cached:true,
      receipt:receiptFromRaw(raw,request,contract.visual,contract.content),inspection:structuredClone(inspection)};
    signal?.throwIfAborted();
    if(await readFile(join(deps.directory,`${request.operationId}.json`),'utf8')!==original||await deps.hash(file)!==request.source.hash)return;
    return result;
  }catch{signal?.throwIfAborted();return;}
}

export async function reviewClipMentorCopy(value: unknown, deps: CopyReviewDependencies, outerSignal?: AbortSignal,
  mode:boolean|'resume_preparation'=false): Promise<CopyReviewResult> {
  let request: CopyReviewRequest;
  const operationId = object(value) && typeof value.operationId === 'string'
    && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value.operationId) ? value.operationId : undefined;
  try { request = parseRequest(value); }
  catch (error) { throw failure(error instanceof Error && error.message === 'picture_plan_shape_invalid' ? 'picture_plan_shape_invalid' : error instanceof Error && error.message === 'source_review_scope_missing' ? 'source_review_scope_missing' : 'request_invalid', 0, operationId); }
  const fingerprint = digest((deps.runtime ? JSON.stringify(deps.runtime) : METHOD) + JSON.stringify(request));
  const ledger = join(deps.directory, `${request.operationId}.json`);
  if(mode===true)return runCopyReviewOperation(request,deps,outerSignal,mode,ledger,fingerprint);
  if(outerSignal?.aborted)throw failure('review_cancelled_or_timed_out',0,request.operationId);
  let release:(()=>void)|undefined;
  try {
    await mkdir(deps.directory,{recursive:true,mode:0o700});
    release=tryLocalOperationLock(ledger+'.owner');
  } catch { throw failure('review_storage_failed',0,request.operationId); }
  if(!release)throw failure('operation_unavailable',null,request.operationId);
  try {
    const result=await runCopyReviewOperation(request,deps,outerSignal,mode,ledger,fingerprint);
    if(deps.requirements&&!await currentReviewContractMatches(deps,request.projectId,result.receipt.visual_criteria_digest,{
      openingDigest:result.receipt.opening_comparison_digest,teachingDigest:result.receipt.teaching_brief_digest,
      endingPictures:result.receipt.ending_picture_contract==='v1'?true:undefined}))
      throw failure('review_requirements_changed',result.requestsAttempted===0||result.requestsAttempted===1?result.requestsAttempted:null,request.operationId);
    return result;
  }finally {release();}
}

async function runCopyReviewOperation(request:CopyReviewRequest,deps:CopyReviewDependencies,
  outerSignal:AbortSignal|undefined,mode:boolean|'resume_preparation',ledger:string,fingerprint:string):Promise<CopyReviewResult> {
  const readOnly=mode===true;
  const preparationIdentity=deps.preparationIdentity?.();
  let preparing:Row|undefined;
  const previous = async (): Promise<CopyReviewResult | undefined> => {
    let prior: Row, original:string;
    try {
      original=await readFile(ledger,'utf8');
      const value: unknown = JSON.parse(original);
      if (!object(value)) throw new Error();
      prior = value;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw failure('operation_unavailable', null, request.operationId);
    }
    if (prior.fingerprint !== fingerprint) throw failure('operation_unavailable', null, request.operationId);
    if(!readOnly&&isResumablePreparation(prior)){
      if(prior.preparation_identity!==preparationIdentity)throw failure('operation_unavailable',0,request.operationId);
      preparing=prior;return;
    }
    const recovered=await recoverArchivedCopyReview(request,fingerprint,prior,original,deps,outerSignal);
    if(recovered)return recovered;
    if (prior.status === 'failed' && isCopyReviewFailure(prior.diagnostic)
      && prior.diagnostic.operationId === request.operationId) throw new CopyReviewError(prior.diagnostic);
    if (prior.status !== 'completed') throw failure('legacy_failure_details_missing',
      prior.requests_attempted === 0 ? 0 : prior.requests_attempted === 1 ? 1 : null, request.operationId);
    return { ...(prior.result as CopyReviewResult), cached: true };
  };
  // Resolve consumed operations before source preflight: a later missing source
  // must not relabel a historical consumed attempt as a fresh zero-attempt error.
  const prior = await previous();
  if(readOnly){if(prior)return prior;throw failure('operation_unavailable',0,request.operationId);}
  if(mode==='resume_preparation'){
    if(prior)return prior;
    if(!preparing)throw failure('operation_unavailable',0,request.operationId);
  }
  const {visual,content:liveContent}=await reviewRequirements(deps,request.projectId,request.operationId);
  assertVisualCriteriaPlan(visual,request.packet.delivery_sections,request.packet.units.map(u=>u.unit_id));
  const criteria=plannedVisualCriteria(visual);
  const groups=liveContent?.teachingBrief?.confirmedGroups;
  if(groups&&!prior&&digestValue(groups.map(group=>[group.id,group.points.map(point=>[point.id,point.question,point.treatment])]))
    !==digestValue(request.packet.units.map(unit=>[unit.unit_id,unit.points.map(point=>
      [point.point_id,point.question,point.treatment??'explain'])])))
    throw failure('production_confirmed_groups_changed',0,request.operationId);
  if(prior&&prior.receipt.teaching_brief_digest!==liveContent?.teachingDigest)
    throw failure('review_requirements_changed',prior.requestsAttempted===0||prior.requestsAttempted===1?prior.requestsAttempted:null,request.operationId);
  if(prior&&(prior.receipt.visual_criteria_digest!==criteria?.digest
    ||prior.receipt.opening_comparison_digest!==liveContent?.openingDigest
    ||(prior.receipt.ending_picture_contract==='v1')!==!!liveContent?.endingPictures
    ||!!prior.receipt.l1_evidence_contract!==!!liveContent))throw failure('operation_unavailable',1,request.operationId);
  if(prior?.receipt.verdict==='pass'&&liveContent?.opening?.results
    &&deliveryReview(request.packet.delivery_sections??[],prior.receipt.delivery_checks,liveContent.opening,!!liveContent.endingPictures).verdict!=='pass')
    throw failure('review_requirements_changed',1,request.operationId);
  if(!prior&&liveContent?.opening&&(request.packet.delivery_sections??[]).filter(section=>section.kind==='performance_opening').length!==1)
    throw failure('opening_comparison_section_missing',0,request.operationId);
  if (!prior && request.packet.units.some(u => u.source_context?.scope !== 'frozen_task_scope')) throw failure('source_review_scope_missing', 0, request.operationId);
  let file: string | null;
  try {
    file = deps.resolve(decodeURIComponent(request.source.src.slice('/media/uploads/'.length)));
    if (!file || await deps.hash(file) !== request.source.hash) throw new Error();
  } catch { throw failure('source_unavailable_or_changed', prior ? 1 : 0, request.operationId); }
  if (prior) return prior;
  const reusedBody=await reusableBody(request,deps,criteria,liveContent);
  const content=reusedBody?{...liveContent,reusedBody}:liveContent;
  const scopedCriteria=endingReviewCriteria(criteria,reusedBody);
  const scopedDelivery=request.packet.delivery_sections?.filter(section=>!reusedBody||section.kind==='creator_invitation')??[];
  let positions: ReturnType<typeof reviewSourceSamples>;
  try { positions = reusedBody?[]:reviewSourceSamples(request); } catch { throw failure('frames_unavailable', 0, request.operationId); }
  const prompt = reviewPrompt(request, deps.runtime?.inlineFrames,criteria,content,false,groups?.length?'bound-selection-v1':'selection-v1');
  const reviewContract=content?{review_contract:{visual:criteria,content}}:{};
  const criteriaDigest=content?digest(JSON.stringify(['l1-evidence-v1',criteria?.digest,content.openingDigest,
    ...(content.teachingBrief?[content.teachingBrief]:[]),...(content.endingPictures?['ending-picture-v1']:[]),...(reusedBody?[digestValue(reusedBody)]:[])])):criteria?.digest??null;
  if(preparing&&preparing.criteria_digest!==criteriaDigest)
    throw failure(content?'review_requirements_changed':'operation_unavailable',0,request.operationId);
  if(outerSignal?.aborted)throw failure('review_cancelled_or_timed_out',0,request.operationId);
  try { if(!preparing)await publishOperationPreparation(ledger,{fingerprint,criteria_digest:criteriaDigest,...(preparationIdentity?{preparation_identity:preparationIdentity}:{})}); }
  catch (error) {
    if((error as NodeJS.ErrnoException).code==='EEXIST')throw failure('operation_unavailable',null,request.operationId);
    throw failure('review_storage_failed',0,request.operationId);
  }
  let attempts: 0 | 1 = 0, temporary: string | undefined, raw: unknown;
  let rawReceived = false;
  let stage: CopyReviewFailure['code'] = 'review_storage_failed';
  let signal = outerSignal;
  let inspection: CopyReviewResult['inspection'] | undefined;
  let frameFailure:CopyReviewFailure['frameFailure'];
  const capture=async(meta:Omit<NonNullable<CopyReviewFailure['frameFailure']>,'reason'>,input:string,output:string,crop?:FrameCrop)=>{
    let base64:string;
    try{base64=await deps.frame(input,meta.source_seconds,output,crop);}
    catch(error){frameFailure={...meta,reason:'extraction_failed'};throw error;}
    if(!base64||base64.length>3_000_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)){
      frameFailure={...meta,reason:'image_payload_invalid'};throw new Error('Frame unavailable');
    }
    return base64;
  };
  try {
    const workspace=join(deps.directory,`frames-${request.operationId}`);
    if(preparing)await rm(workspace,{recursive:true,force:true});
    await mkdir(workspace,{mode:0o700});
    temporary=workspace;
    stage = 'frames_unavailable';
    const frames: ReviewFrame[] = [];
    const plannedPictures=scopedDelivery.filter(section=>deliveryFrameRequired(section,scopedCriteria));
    const packedPositions=fitReviewSourceSamples(positions,(scopedCriteria?.entries.length??0)+plannedPictures.reduce((n,s)=>n+(s.picture.layout?deliveryLayoutStages(s.picture).length:s.picture.crop?2:1),0));
    for (const [i, p] of packedPositions.entries()) {
      outerSignal?.throwIfAborted();
      frames.push({ ...p, base64: await capture(p,file!,join(temporary, `${i}.jpg`)) });
    }
    for(const section of scopedDelivery){
      const picture=section.picture;let assetFile:string|null=null;
      const meta={unit_id:section.section_id,phase:'delivery' as const,source_seconds:0,asset_id:picture.asset_id};
      try{assetFile=deps.resolve(decodeURIComponent(picture.src.slice('/media/uploads/'.length)));if(!assetFile||await deps.hash(assetFile)!==picture.sha256)throw new Error('Delivery asset unavailable or changed');}
      catch(error){frameFailure={...meta,reason:'asset_unavailable_or_changed'};throw error;}
      if(section.voice.existing_audio){const audio=section.voice.existing_audio;try{const audioFile=deps.resolve(decodeURIComponent(audio.src.slice('/media/uploads/'.length)));if(!audioFile||await deps.hash(audioFile)!==audio.sha256)throw new Error('Delivery audio unavailable or changed');}catch(error){frameFailure={...meta,asset_id:audio.assetId,reason:'audio_unavailable_or_changed'};throw error;}}
      if(!plannedPictures.includes(section))continue;
      if(picture.layout){
        if(picture.layout.kind==='original_underlay'&&(picture.layout.source.src!==request.source.src||
          picture.layout.source.sha256!==request.source.hash||picture.layout.range[1]>request.source.duration))throw Error('Opening source binding mismatch');
        const composite=await renderDeliveryLayoutFrames(picture,{resolve:deps.resolve,hash:deps.hash,signal:outerSignal});
        const stages=deliveryLayoutStages(picture);
        composite.forEach((bytes,index)=>frames.push({...meta,delivery_view:'planned_composition',deliveryStage:stages[index],base64:bytes.toString('base64')}));
      }else for (const view of picture.crop ? ['supplied_full','planned_crop'] as const : ['supplied_full'] as const) {
        const crop=view==='planned_crop'?picture.crop:undefined;
        const base64=await capture({...meta,delivery_view:view},assetFile!,join(temporary,`delivery-${frames.length}.jpg`),crop);
        frames.push({unit_id:section.section_id,phase:'delivery',source_seconds:0,asset_id:picture.asset_id,delivery_view:view,...(crop?{crop:structuredClone(crop)}:{}),base64});
      }
      try{if(await deps.hash(assetFile!)!==picture.sha256)throw new Error('Delivery asset changed');}catch(error){frameFailure={...meta,reason:'asset_unavailable_or_changed'};throw error;}
    }
    if(scopedCriteria)for(const frame of await visualReferenceFrames(scopedCriteria,deps))frames.push({unit_id:frame.criterion.id,phase:'reference',source_seconds:frame.criterion.reference.seconds,base64:frame.base64});
    stage = 'source_unavailable_or_changed';
    if (await deps.hash(file!) !== request.source.hash) throw new Error('Source changed');
    stage = 'review_storage_failed';
    inspection = frameInspection(frames);
    await rm(temporary,{recursive:true,force:true});
    temporary=undefined;
    outerSignal?.throwIfAborted();
    if(deps.preparationIdentity?.()!==preparationIdentity){
      const error=failure('operation_unavailable',0,request.operationId);
      Object.assign(error,{preparationConfigurationChanged:true});throw error;
    }
    if(content&&!await currentReviewContractMatches(deps,request.projectId,criteria?.digest,content))
      throw failure('review_requirements_changed',0,request.operationId);
    if(reusedBody&&digestValue(reusedBody)!==digestValue(await reusableBody(request,deps,criteria,content)??null))
      throw failure('review_requirements_changed',0,request.operationId);
    outerSignal?.throwIfAborted();
    attempts = 1;
    await atomicWriteFile(ledger, JSON.stringify({ fingerprint, status: 'reserved', requests_attempted: attempts,
      source_hash:request.source.hash,prompt_sha256:digest(prompt),...reviewContract,image_inspection:inspection }));
    const timeout = AbortSignal.timeout(600_000);
    signal = outerSignal ? AbortSignal.any([timeout, outerSignal]) : timeout;
    signal.throwIfAborted();
    stage = 'model_turn_failed';
    const archived = await externalCall({directory:deps.directory,kind:'review',maxResponseBytes:4_500_000,purpose:'independent-copy-review-v1',requestId:request.operationId,preserveErrors:true,
      identity:{fingerprint,prompt_sha256:digest(prompt),inspection},signal,
      execute:async childSignal=>({version:'copy-review-response-v1',fingerprint,prompt_sha256:digest(prompt),inspection,
        raw_review:await deps.run(prompt,frames,`clipmentor-review:${request.operationId}`,request.projectId,childSignal,preparationIdentity)})});
    raw=object(archived)&&archived.version==='copy-review-response-v1'?archived.raw_review:archived;
    rawReceived = true;
    await atomicWriteFile(ledger,JSON.stringify({fingerprint,status:'reserved',requests_attempted:attempts,
      source_hash:request.source.hash,prompt_sha256:digest(prompt),...reviewContract,image_inspection:inspection,raw_review:raw}));
    signal.throwIfAborted();
    stage = 'source_unavailable_or_changed';
    if (await deps.hash(file!) !== request.source.hash) throw new Error('Source changed during review');
    stage = 'response_schema_invalid';
    const result: CopyReviewResult = { operationId: request.operationId, requestsAttempted: attempts,
      receipt: receiptFromRaw(raw, request,criteria,content), inspection };
    stage = 'review_storage_failed';
    await atomicWriteFile(ledger, JSON.stringify({ fingerprint, status: 'completed', requests_attempted: attempts,
      method: deps.runtime?.method ?? METHOD, ...(deps.runtime?{provider:deps.runtime.provider,apiMode:deps.runtime.apiMode}:{}), input_policy: COPY_REVIEW_INPUT_POLICY, model: deps.runtime?.model ?? null, model_note: deps.runtime ? 'Host-configured isolated API reviewer; no desktop fallback' : 'Codex configured default; exact upstream model not exposed by this transport',
      source_hash: request.source.hash, prompt_sha256: digest(prompt),...reviewContract, raw_review: raw, result }));
    return result;
  } catch (error) {
    if(error instanceof CopyReviewError&&Reflect.get(error,'preparationConfigurationChanged')===true)throw error;
    const original = error instanceof CopyReviewError ? error : failure(signal?.aborted ? 'review_cancelled_or_timed_out' : stage, attempts, request.operationId);
    const diagnostic = { ...original.diagnostic, operationId: request.operationId, requestsAttempted: attempts,
      ...(original.diagnostic.code==='frames_unavailable'&&frameFailure?{frameFailure}:{}) };
    try {
      await atomicWriteFile(ledger, JSON.stringify({ fingerprint, status: 'failed', requests_attempted: attempts,
        error: diagnostic.code, diagnostic, source_hash: request.source.hash, prompt_sha256: digest(prompt),...reviewContract,
        ...(inspection?{image_inspection:inspection}:{}),
        ...(rawReceived ? { raw_review: raw } : {}), ...(original.rawOutput !== undefined ? { raw_output: original.rawOutput } : {}) }));
    } catch { throw failure('review_storage_failed', attempts, request.operationId); }
    throw new CopyReviewError(diagnostic);
  } finally { if (temporary) await rm(temporary, { recursive: true, force: true }); }
}

export async function runIsolatedCodexReview(prompt: string, frames: ReviewFrame[], runId: string, projectId: string, signal: AbortSignal) {
  const installation = await inspectCodexInstallation();
  if (!installation.path || !installation.supported) throw failure('runner_unavailable');
  const client = new CodexAppServerClient(installation.path);
  const manager = new CodexTurnManager();
  const batches = Array.from({ length: Math.ceil(frames.length / 8) }, (_, i) => frames.slice(i * 8, i * 8 + 8));
  const seen = new Set<number>();
  let output = '', failed = false, oversized = false, invalidBatchCalls = 0;
  let finalAnswer: string | undefined, conflictingFinalAnswers = false;
  const runnerFailure = (code: CopyReviewFailure['code']) => new CopyReviewError({
    code, stage: COPY_REVIEW_FAILURES[code][1], requestsAttempted: 1, retryable: false,
    inspection: { expectedBatches: batches.length, deliveredBatches: seen.size, invalidBatchCalls, outputChars: output.length },
  }, output);
  try {
    await manager.run(client, { requestId: runId, projectId, askOnly: true,
      system: '你是独立文案与画面计划复核者，没有作者聊天历史。不得改稿、编辑工程或签发成片验收。',
      prompt: batches.length?`${prompt}\n图像共${batches.length}批，batch从0到${batches.length - 1}。`:prompt,
      tools: batches.length?[{ name: 'read_review_frames', description: 'Read a fixed batch of source frames with unit/phase/source-time labels; no editing or further sampling.',
        inputSchema: { type: 'object', additionalProperties: false, properties: { batch: { type: 'integer', minimum: 0, maximum: batches.length - 1 } }, required: ['batch'] } }]:[],
    }, (event) => {
      if (event.type === 'text-delta') { if (output.length + event.delta.length > 1_000_000) oversized = true; output = (output + event.delta).slice(0, 1_000_000); if (oversized) { failed = true; client.stop(); } }
      if (event.type === 'error') failed = true;
      if (event.type === 'tool-start') {
        const args = event.args;
        const index = object(args) ? args.batch : null;
        const batch = typeof index === 'number' && Number.isSafeInteger(index) ? batches[index] : undefined;
        if (!batch || !object(args) || Object.keys(args).length !== 1) { invalidBatchCalls++; manager.settleToolResult({ requestId: runId, callId: event.callId, success: false, result: { error: 'Invalid batch' } }); return; }
        const settled = manager.settleToolResult({ requestId: runId, callId: event.callId, success: true,
          result: { note: batch.map((f, i) => `Image ${i+1}: ${reviewFrameLabel(f)}`).join('; '),
            __images: batch.map((f, i) => ({ frame: i, base64: f.base64 })) } });
        if (settled === 'ok') seen.add(index as number);
      }
    }, signal, answer => {
      if (answer.length > 1_000_000) { oversized = true; return; }
      if (finalAnswer !== undefined && finalAnswer !== answer) conflictingFinalAnswers = true;
      finalAnswer = answer;
    });
    if (signal.aborted) throw runnerFailure('review_cancelled_or_timed_out');
    if (oversized) throw runnerFailure('response_too_large');
    if (failed) throw runnerFailure('model_turn_failed');
    if (seen.size !== batches.length) throw runnerFailure('frame_inspection_incomplete');
    if (conflictingFinalAnswers) throw runnerFailure('response_not_json');
    // Older app servers omit phase metadata. Keep their strict single-JSON path.
    output = finalAnswer ?? output;
    try { return JSON.parse(output.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/, '$1')) as unknown; }
    catch { throw runnerFailure('response_not_json'); }
  } finally { client.stop(); }
}

export function copyReviewDependencies(): CopyReviewDependencies {
  return { directory: join(runtimeProfile().rootDir, 'clipmentor-copy-review'), resolve: resolveUploadFile, hash: sha256File,
    async requirements(projectId){const {productionCopyRequirements}=await import('./production-review-requirements');return productionCopyRequirements(projectId);},
    async sharedBodyReview(projectId){const {loadSharedCopyReview}=await import('./production-continuation');return loadSharedCopyReview(projectId);},
    // Source samples are snapped to frame starts. Rounding milliseconds upward can select
    // the next frame, or EOF for the last frame; seek no later than the requested instant.
    async frame(file, seconds, output, crop) { await extractOneFrame(file, sourceFrameSeekMs(seconds * 1000), output, true, crop); return (await readFile(output)).toString('base64'); },
    run: runIsolatedCodexReview };
}
