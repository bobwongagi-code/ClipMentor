// The reviewer reads the words and pixels. The host checks that the chosen evidence
// can answer that question in this edition, without promoting source frames to mixed audio.
import {claimEvidenceInstruction,claimEvidenceKinds,claimEvidenceLimits} from '../../shared/clipmentor-claim-evidence';
import type {PlayedReference} from './production-review-evidence';

export const blueprintClaimInstruction = claimEvidenceInstruction + claimEvidenceLimits +
 '在 evidence_boundary 的 claim_checks 先按现行马来语逐自然句判定要核什么，每项填 {line_id,sentence,kind,basis,status}，sentence 从1开始，一句含多个事实可交多项。' +
 'kind=existence 核本镜确实出现的对象或作为建议举例的画面，basis=picture，选本行实配 frame_index；若仅转述原声，用 basis=attributed、original_claim_ids 选能支持本句话的原声登记编号数组。' +
 'kind=reference 仅用于原句明确指回已播放画面，basis=earlier，按同句 earlier_citations 指到原镜；把旧画面接回作者讲述时用 basis=attributed，同时选 original_claim_ids。' +
 'kind=identity 指解说自己断言前后就是同一实物。两端短镜或作者自述只到各自事实，basis=endpoints，不能判过；只有前后同一可核实的唯一标记才选 basis=identifier，附本句前镜引用、本行 frame_index 和 identifier（两处可辨的具体标记）。' +
 'kind=timing 要分清蓝图切入（basis=source_entry，只看标有 entry_line_ids 的该行首镜，交 frame_index）与实际配音起声（basis=speech_onset）。没有这版混音的起声和相邻画面时后者保留 unresolved。后段出现不能补证入点。' +
 '若自然句只作邀请、提问或建议而不主张可核事实，单交 {line_id,sentence,kind:"none",basis:"no_claim",status:"ok"}，该句的 source_choices 可填 null，无需选图。每项 status=ok/fix/unresolved。事实证据项通过须覆盖本组全部自然句，退回或待核只须交有问题的句；核事实与首次听懂教学仍分开。';

type ClaimKind=typeof claimEvidenceKinds[number]|'none';
type Basis='no_claim'|'picture'|'attributed'|'earlier'|'endpoints'|'identifier'|'source_entry'|'speech_onset';
type Status='ok'|'fix'|'unresolved';
type Frame={frame_index:number;sha256:string;seconds:number;entry:boolean;window?:readonly [number,number]};
type OriginalClaim={id:string;text:string;range:readonly [number,number]};
export type BlueprintClaimLine={
 line_id:string;sentences:string[];claimSource?:{sourceHash:string;frames:Frame[];originalClaims:OriginalClaim[]};
 earlier?:PlayedReference[];
};
type Citation={line_id:string;sentence:number;quote:string;frame:number;source_unit?:string};
export type BlueprintClaim={
 line_id:string;sentence:number;quote:string;kind:ClaimKind;basis:Basis;status:Status;verdictValidity:'valid'|'stale';
 sourceHash:string;frame_index?:number;frameHash?:string;seconds?:number;original_claim_ids?:string[];originals?:OriginalClaim[];identifier?:string;earlierSources?:Array<{frame:number;source_unit?:string;quote:string}>;
};
type Boundary={status:Status;answer:string;line_id?:string;earlier_citations?:Citation[];claim_checks?:BlueprintClaim[];pending_claims?:Array<{line_id:string;sentence:number;quote:string}>};
const bases:Record<ClaimKind,readonly Basis[]>={none:['no_claim'],existence:['picture','attributed'],reference:['earlier','attributed'],identity:['endpoints','identifier'],timing:['source_entry','speech_onset']};

export function bindBlueprintClaims(submitted:unknown,boundary:Boundary,lines:BlueprintClaimLine[],saved:boolean){
 const invalid=()=>Error('creator_review_criteria_invalid');
 if(!Array.isArray(submitted)||!submitted.length)throw invalid();
 const claims:BlueprintClaim[]=[];
 const covered=new Set<string>();
 for(const item of submitted){
  if(!item||typeof item!=='object')throw invalid();
  const line=lines.find(l=>l.line_id===item.line_id);
  const source=line?.claimSource;
  const sentence=Number.isSafeInteger(item?.sentence)&&line?.sentences[item.sentence-1];
  if(!Object.hasOwn(bases,item.kind)||!bases[item.kind as ClaimKind].includes(item.basis)
   ||!['ok','fix','unresolved'].includes(item.status))throw invalid();
  const {kind,basis}=item as BlueprintClaim;
  if(saved&&(item.verdictValidity==='stale'||!source||item.quote!==sentence||source.sourceHash!==item.sourceHash)){
   claims.push({...item,status:'unresolved',verdictValidity:'stale'});
   covered.add(JSON.stringify([item.line_id,item.sentence]));
   continue;
  }
  if(!line||!source||!sentence)throw invalid();
  const cites=boundary.earlier_citations?.filter(c=>c.line_id===line.line_id&&c.sentence===item.sentence);
  const sameSource=saved&&source.sourceHash===item.sourceHash;
  const frame=source.frames.find(f=>saved
   ?sameSource&&f.seconds===item.seconds&&(basis!=='source_entry'||f.entry)
   :f.frame_index===item.frame_index);
  // A changed menu thumbnail does not remove a reviewed source frame that still plays.
  const withinWindow=sameSource&&Number.isFinite(item.seconds)&&source.frames.some(f=>f.window&&f.window[0]<=item.seconds
   &&(item.seconds<f.window[1]||f.window[0]===f.window[1]&&item.seconds===f.window[0]));
  const hasFrame=!!frame||withinWindow&&basis!=='source_entry';
  const identifier=typeof item.identifier==='string'?item.identifier.trim():'';
  if(basis==='no_claim'&&item.status!=='ok')throw invalid();
  const needsFrame=['picture','identifier','source_entry'].includes(basis);
  const needsPrior=kind==='reference'||basis==='identifier';
  const earlierSources=cites?.map(({frame,source_unit,quote})=>({frame,...(source_unit?{source_unit}:{}),quote}));
  const priorChanged=saved&&Array.isArray(item.earlierSources)&&item.earlierSources.some((ref:Citation)=>
   !earlierSources?.some(now=>now.frame===ref.frame&&now.source_unit===ref.source_unit&&now.quote===ref.quote));
  const ids=item.original_claim_ids;
  const originals=Array.isArray(ids)?ids.map(id=>source.originalClaims.find(original=>original.id===id)):[];
  const hasOriginal=originals.length>0&&originals.every(original=>!!original);
  const changedSpeech=saved&&Array.isArray(item.originals)&&(!hasOriginal||
   item.originals.some((prior:OriginalClaim)=>!originals.some(now=>now&&now.id===prior.id&&now.text===prior.text
    &&now.range[0]===prior.range[0]&&now.range[1]===prior.range[1])));
  const stale=saved&&(priorChanged||item.frameHash!==undefined&&!hasFrame||basis==='source_entry'&&item.frameHash!==undefined&&!frame?.entry||changedSpeech
   ||needsPrior&&item.status==='ok'&&!cites?.length);
  let status:Status=item.status;
  if(stale||basis==='speech_onset'||needsFrame&&(!hasFrame||basis==='source_entry'&&(!frame?.entry||item.sentence!==1))
   ||status==='ok'&&(needsPrior&&!cites?.length||basis==='attributed'&&!hasOriginal||basis==='identifier'&&!identifier))status='unresolved';
  if(!stale&&basis==='endpoints'&&status==='ok')status='fix';
  if(stale){
   claims.push({...item,status:'unresolved',verdictValidity:'stale'});
   covered.add(JSON.stringify([item.line_id,item.sentence]));
   continue;
  }
  const claim:BlueprintClaim={line_id:line.line_id,sentence:item.sentence,quote:sentence,kind,basis,status,
   verdictValidity:'valid',sourceHash:source.sourceHash,
   ...(frame?{frame_index:frame.frame_index,frameHash:frame.sha256,seconds:frame.seconds}:withinWindow?{frameHash:item.frameHash,seconds:item.seconds}:{}),
   ...(basis==='identifier'&&identifier?{identifier}:{}),
   ...(earlierSources?.length&&(kind==='identity'||kind==='reference')?{earlierSources}:{}),
   ...(hasOriginal?{original_claim_ids:originals.map(o=>o!.id),originals:originals.map(o=>o!)}:{})};
  claims.push(claim);covered.add(JSON.stringify([line.line_id,item.sentence]));
 }
 const missing=lines.flatMap(line=>line.sentences.flatMap((quote,i)=>covered.has(JSON.stringify([line.line_id,i+1]))?[]:[{line_id:line.line_id,sentence:i+1,quote}]));
 if(!saved&&boundary.status==='ok'&&missing.length)throw invalid();
 if(saved&&missing.length){
  boundary.pending_claims=missing;
  if(boundary.status==='ok'){
   boundary.status='unresolved';boundary.line_id=missing[0].line_id;
   boundary.answer='新句还需独立核对依据。'+missing[0].quote.slice(0,300);
  }
 }
 boundary.claim_checks=claims;
 const failing=claims.find(c=>c.status==='fix')??claims.find(c=>c.status==='unresolved');
 if(failing&&(claims.some(c=>c.verdictValidity==='stale')||boundary.status!==failing.status)){
  boundary.status=failing.status;boundary.line_id=failing.line_id;
  boundary.answer=(failing.verdictValidity==='stale'?'原判所据的句子或画面已变，需要核对现稿。原审句为：':
   failing.basis==='speech_onset'?'还需核对这句配音起声时的成片画面。':
   failing.basis==='endpoints'?'两处画面不能确认这句所说的是同一件实物。':'这句口播所需的原片证据还需核对。')+failing.quote.slice(0,300);
 }
}

export function sentenceWithoutClaim(items:unknown,lineId:string,sentence:number){
 if(!Array.isArray(items))return false;
 const matches=items.filter(item=>item?.line_id===lineId&&item.sentence===sentence);
 return matches.length===1&&matches[0].kind==='none'&&matches[0].basis==='no_claim'&&matches[0].status==='ok';
}
