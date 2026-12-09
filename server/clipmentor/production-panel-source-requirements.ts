import {isEndingRequests,type EndingRequests} from './production-ending-copy';
import {digestValue} from '../agent-runs/store-values';
import {sourceTeachingCriterion} from '../../shared/clipmentor-handoff';
import type {ConfirmedBlueprintUse,IntakeBlueprintConfirmation} from '../../shared/clipmentor-review-feedback';
import {confirmedBlueprintFields,hasConfirmedPictureReferences,isCreatorConfirmedReference,type CreatorConfirmedReference} from './production-creator-quality';
import {readFile,mkdir,readdir} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {runtimeProfile} from '../runtime-profile';
import {atomicWriteFile} from '../plugins/project-store-durable';
import {bindPanelSourceCriteria} from './production-source-policy';

type MaterialBinding={id:string;sourceContentHash?:string};
const sha=/^[a-f0-9]{64}$/u;
const declarations=()=>join(runtimeProfile().rootDir,'clipmentor-source-requirements');

function reusableDeclarationPath(source:MaterialBinding,sales?:MaterialBinding){
 const original=source.sourceContentHash,performance=sales?.sourceContentHash;
 if(!original||!performance||!sha.test(original)||!sha.test(performance))return;
 return join(declarations(),'same-materials',original+'-'+performance+'.json');
}

const confirmedOriginalPath=(original:string)=>join(declarations(),'confirmed-originals',original+'.json');

async function readDeclaration(file:string){
 return readFile(file,'utf8').then(bytes=>JSON.parse(bytes)).catch((error:NodeJS.ErrnoException)=>{
  if(error.code==='ENOENT')return undefined;
  throw error;
 });
}

function declarationPath(projectId:string){
 if(!/^[a-zA-Z0-9_-]{1,160}$/.test(projectId))throw Error('source_criteria_project_invalid');
 return join(declarations(),projectId+'.json');
}

export async function readReusableRegistration(source:MaterialBinding,sales?:MaterialBinding){
 if(!sales)return;
 const reusableFile=reusableDeclarationPath(source,sales);
 if(!reusableFile)return;
 const reusable=await readDeclaration(reusableFile);
 if(reusable===undefined)return;
 if(reusable?.version!==1||reusable.originalSha256!==source.sourceContentHash||reusable.salesSha256!==sales.sourceContentHash)
  throw Error('source_criteria_reuse_binding_changed');
 const doneCriteria=bindPanelSourceCriteria(reusable.doneCriteria,source,sales);
 const reference=validateReference(reusable.creatorReference,doneCriteria,source,sales);
 return {doneCriteria,...(reference?{creatorReference:reference}:{})};
}

/** Host-owned intake data. The business client can only start the saved project. */
export async function readPanelSourceRegistration(projectId:string,source:MaterialBinding,sales?:MaterialBinding){
 const value=await readDeclaration(declarationPath(projectId));
 if(value===undefined)return readReusableRegistration(source,sales);
 const requests=value?.endingNarrationRequests;
 if(requests!==undefined&&!isEndingRequests(requests))throw Error('ending_request_invalid');
 if(value?.projectId!==projectId)throw Error('source_criteria_project_invalid');
 const doneCriteria=bindPanelSourceCriteria(value.doneCriteria,source,sales);
 const reusable=await readReusableRegistration(source,sales);
 if(reusable?.creatorReference&&digestValue(reusable.doneCriteria)===digestValue(doneCriteria))
  return {doneCriteria,creatorReference:reusable.creatorReference,...(requests?{endingNarrationRequests:requests}:{})};
 return {doneCriteria,...(requests?{endingNarrationRequests:requests}:{})};
}

export async function readPanelSourceCriteria(projectId:string,source:MaterialBinding,sales?:MaterialBinding){
 return (await readPanelSourceRegistration(projectId,source,sales))?.doneCriteria;
}

type IntakeRegistration=Awaited<ReturnType<typeof readPanelSourceRegistration>>;

export function panelBlueprintConfirmation(reference:CreatorConfirmedReference,criteria:readonly unknown[],duration?:number):ConfirmedBlueprintUse{
 const teaching=sourceTeachingCriterion(criteria);
 const fields=confirmedBlueprintFields(reference,teaching&&'guidance' in teaching?teaching.guidance:undefined,duration);
 return {revision:reference.revision,fields,
  ...(!hasConfirmedPictureReferences(reference,duration)?{pictureReferencesIncomplete:true}:{})};
}

/** The source expectation persists separately from the exact materials binding.
 * Older registrations can still establish that expectation by their file contents.
 */
async function expectsCreatorReference(source:MaterialBinding,registration:IntakeRegistration){
 const teaching=sourceTeachingCriterion(registration?.doneCriteria??[]);
 if(teaching&&'guidance' in teaching&&teaching.guidance.some(item=>item.confirmedDecisionId))return true;
 const original=source.sourceContentHash;
 if(!original||!sha.test(original))return false;
 if(await readDeclaration(confirmedOriginalPath(original))!==undefined)return true;
 const directory=join(declarations(),'same-materials');
 const files=await readdir(directory).catch((error:NodeJS.ErrnoException)=>{
  if(error.code==='ENOENT')return [];
  throw error;
 });
 for(const file of files){
  const salesHash=file.slice(original.length+1,-5);
  if(!file.startsWith(original+'-')||!file.endsWith('.json')||!sha.test(salesHash))continue;
  const value=await readDeclaration(join(directory,file));
  if(value?.creatorReference!==undefined)return true;
 }
 return false;
}

export async function readPanelSourceIntake(projectId:string,source:MaterialBinding,sales?:MaterialBinding):
 Promise<{confirmation:IntakeBlueprintConfirmation;registration?:IntakeRegistration}>{
 try{
  const registration=await readPanelSourceRegistration(projectId,source,sales);
  if(registration?.creatorReference){
   const reference=registration.creatorReference;
   return {confirmation:{status:'confirmed',...panelBlueprintConfirmation(reference,registration.doneCriteria)},registration};
  }
  if(sales&&await expectsCreatorReference(source,registration))return {confirmation:{status:'unavailable'}};
  return {confirmation:{status:'none'},registration};
 }catch(error){
  console.error('ClipMentor source declaration unavailable',projectId,error);
  return {confirmation:{status:'unavailable'}};
 }
}

function validateReference(value:unknown,criteria:ReturnType<typeof bindPanelSourceCriteria>,source:MaterialBinding,sales?:MaterialBinding){
 if(value===undefined)return;
 const teaching=sourceTeachingCriterion(criteria);
 const ids=teaching&&'guidance' in teaching?teaching.guidance.flatMap(item=>item.confirmedDecisionId?[item.confirmedDecisionId]:[]):[];
 if(!isCreatorConfirmedReference(value)||value.originalSha256!==source.sourceContentHash||value.salesSha256!==sales?.sourceContentHash
  ||ids.length!==value.groups.length||ids.some((id,index)=>id!==value.groups[index]?.id))
  throw Error('creator_reference_declaration_changed');
 return value;
}

function comparableCreatorCriteria(criteria:ReturnType<typeof bindPanelSourceCriteria>){
 return criteria.map(entry=>entry.kind==='source_teaching'&&'guidance' in entry
  ?{...entry,guidance:entry.guidance.map(({narrationRelationship:_relationship,...guidance})=>guidance)}
  :entry);
}

function sameCreatorCriteria(left:ReturnType<typeof bindPanelSourceCriteria>,right:ReturnType<typeof bindPanelSourceCriteria>){
 return digestValue(comparableCreatorCriteria(left))===digestValue(comparableCreatorCriteria(right));
}

export async function registerPanelSourceCriteria(projectId:string,value:unknown,source:MaterialBinding,sales:MaterialBinding|undefined,options:{reuseSameMaterials?:boolean;creatorReference?:CreatorConfirmedReference;endingNarrationRequests?:EndingRequests}={}){
 const doneCriteria=bindPanelSourceCriteria(value,source,sales);
 const requests=options.endingNarrationRequests;
 if(requests!==undefined&&(options.reuseSameMaterials||!isEndingRequests(requests)))throw Error('ending_request_requires_current_project');
 const file=declarationPath(projectId);
 const reusableFile=options.reuseSameMaterials?reusableDeclarationPath(source,sales):undefined;
 let reference=validateReference(options.creatorReference,doneCriteria,source,sales);
 if(reference&&!reusableFile)throw Error('creator_reference_requires_same_materials');
 if(options.reuseSameMaterials&&!reusableFile)throw Error('source_criteria_reuse_binding_changed');
 if(reusableFile&&sales){
  if(!reference){
   const previous=await readDeclaration(reusableFile);
   if(previous?.creatorReference!==undefined&&previous.version===1&&previous.originalSha256===source.sourceContentHash
    &&previous.salesSha256===sales.sourceContentHash
    &&sameCreatorCriteria(bindPanelSourceCriteria(previous.doneCriteria,source,sales),doneCriteria))
    reference=validateReference(previous.creatorReference,doneCriteria,source,sales);
  }
  if(reference){
   const expectation=confirmedOriginalPath(reference.originalSha256);
   await mkdir(dirname(expectation),{recursive:true,mode:0o700});
   await atomicWriteFile(expectation,JSON.stringify({originalSha256:reference.originalSha256}));
  }
  await mkdir(dirname(reusableFile),{recursive:true,mode:0o700});
  await atomicWriteFile(reusableFile,JSON.stringify({version:1,projectId,originalSha256:source.sourceContentHash,
   salesSha256:sales.sourceContentHash,doneCriteria,...(reference?{creatorReference:reference}:{})}));
 }else{
  await mkdir(dirname(file),{recursive:true,mode:0o700});
  await atomicWriteFile(file,JSON.stringify({projectId,doneCriteria,...(requests?{endingNarrationRequests:requests}:{})}));
 }
 return doneCriteria;
}
