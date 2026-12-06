import {digestValue} from '../agent-runs/store-values';
import {deliverySectionsFromDoc,type DeliverySection} from '../../src/clipmentor/delivery-bindings';
import type {ProjectDoc} from '../../src/editor/types';
import type {BoardInput,ReviewBoardRow} from './blueprint-review-board';
import {endingAudiences,endingMaterialHash,inheritedEndingWords,isEndingRequests,mentionsSpokenCommission,
 unrequestedSpokenCommission,type EndingSpeechScope} from './production-ending-copy';
import {readPanelSourceRegistration,readReusableRegistration} from './production-panel-source-requirements';
import {latestPanelProductionTask} from './production-task-store';

const copyKey=(section:string,picture:string,line:string,ms:string,zh:string,captions:string)=>
 digestValue([section,picture,line,ms,zh,captions.replace(/\s+/gu,' ').trim()]);

export function publicEndingSpeechPending(row:ReviewBoardRow,allowed:readonly string[]=[]){
 return row.lines.some(line=>{
  const captions=line.cards.flat().join(' ');
  return mentionsSpokenCommission(line.ms+' '+line.zh+' '+captions)
   && !allowed.includes(copyKey(row.unit_id,row.asset_hash,line.id,line.ms,line.zh,captions));
 });
}

/** Match only this audience's authorized words to the source and picture used for this invitation. */
export function publicEndingSpeechFor(doc:ProjectDoc,input:{sourceAssetId:string;panelDelivery?:EndingSpeechScope},
 sections:readonly DeliverySection[]=deliverySectionsFromDoc(doc)){
 const scope=input.panelDelivery,source=doc.clipMentorAnalysis?.source;
 if(!scope || !source || source.asset_id!==input.sourceAssetId)return [];
 const approved=inheritedEndingWords(doc,input);
 return sections.flatMap(section=>{
  if(section.kind!=='creator_invitation'||!mentionsSpokenCommission(section.line.narration_ms+' '+section.line.meaning_zh))return [];
  const audience=endingAudiences.find(key=>key===section.section_id)??scope.audience;
  if(!audience || (scope.audience && scope.audience!==audience))return [];
  const {line,picture}=section;
  const material=endingMaterialHash({...section,section_id:audience});
  if(!material || material!==(audience==='new_contact'?scope.ctaAssetHash:scope.productAssetHash))return [];
  const boundWords=scope.creatorReference?.endingMaterialHashes?.[audience]===material?approved:{};
  if(unrequestedSpokenCommission([{section_id:audience,line}],scope.endingNarrationRequests,boundWords))return [];
  return [copyKey(section.section_id,picture.sha256,line.line_id,line.narration_ms,line.meaning_zh,line.caption_lines.join(' '))];
 });
}

async function registeredSpeech(doc:ProjectDoc,sections:DeliverySection[],projectId?:string){
 const source=doc.assets.find(a=>a.id===doc.clipMentorAnalysis?.source.asset_id);
 const opening=sections.find(s=>s.kind==='performance_opening');
 const sales=opening?.picture.layout?.kind==='original_underlay' && opening.picture.layout.show_sales
  ?doc.assets.find(a=>a.id===opening.picture.asset_id):undefined;
 if(!source||!sales)return [];
 // A detached file may reuse the words that a human approved for these same materials.
 // A new request belongs to its registered project and is never inferred from a JSON export.
 const reg=projectId?await readPanelSourceRegistration(projectId,source,sales):await readReusableRegistration(source,sales);
 if(!reg)return [];
 const fresh=sections.find(s=>s.section_id==='new_contact'),partner=sections.find(s=>s.section_id==='existing_partner');
 return publicEndingSpeechFor(doc,{sourceAssetId:source.id,panelDelivery:{
  creatorReference:reg.creatorReference,salesAssetHash:sales.sourceContentHash,ctaAssetHash:fresh&&endingMaterialHash(fresh),
  productAssetHash:partner&&endingMaterialHash(partner),
  ...('endingNarrationRequests' in reg && isEndingRequests(reg.endingNarrationRequests)?{endingNarrationRequests:reg.endingNarrationRequests}:{}),
 }},sections);
}

export async function loadPublicEndingSpeech(input:BoardInput,doc:ProjectDoc){
 const docs=input.bindings??[doc];
 const permits:string[]=[];
 for(const current of docs){
  const sections=deliverySectionsFromDoc(current);
  if(!sections.some(s=>s.kind==='creator_invitation' && mentionsSpokenCommission(s.line.narration_ms+' '+s.line.meaning_zh)))continue;
  const projectId=input.hashMode==='project'&&!input.bindings?input.projectId:undefined;
  try{
   const task=projectId?await latestPanelProductionTask(projectId):undefined;
   permits.push(...(task?publicEndingSpeechFor(current,task.input,sections):await registeredSpeech(current,sections,projectId)));
  }catch{
   // A missing or unreadable authorization leaves just the invitation copy pending.
  }
 }
 return permits;
}
