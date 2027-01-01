import {readFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import type {ProjectDoc} from '../../src/editor/types';
import {deliverySectionsFromDoc} from '../../src/clipmentor/delivery-bindings';
import {isSafeUploadName,resolveUploadFile} from '../media-dir';
import {creatorStoryboard,creatorStoryboardSource} from './creator-storyboard';
import {deliveryFileName} from './delivery-filename';
import {partnerStoryboardRequired,panelStoryboardAsset} from './production-panel-delivery';
import type {ProductionInput} from './production-task';
import {sha256File} from '../../shared/node-content-hash';
import {loadCreatorStoryboardDocument,currentCreatorDocument} from './creator-storyboard-document';

/** A supplement without a declared storyboard layout does not gate the MP4. */
export function storyboardAttachmentRequired(doc:ProjectDoc,scope?:ProductionInput['panelDelivery']){
 return doc.clipMentorAnalysis?.blueprintMode==='v3'||partnerStoryboardRequired(doc,scope)
  ||deliverySectionsFromDoc(doc).some(section=>section.picture.layout?.kind==='product_storyboard');
}

/** The task determines obligations. The current plan supplies the bound output slots. */
export async function productionAttachmentSlots(doc:ProjectDoc,io={resolve:resolveUploadFile,read:readFile},at=Date.now(),scope?:ProductionInput['panelDelivery']){
 const outputs=[],sections=deliverySectionsFromDoc(doc);
 const required=partnerStoryboardRequired(doc,scope)||doc.clipMentorAnalysis?.blueprintMode==='v3';
 const slots=sections.flatMap(section=>section.picture.layout?.kind==='product_storyboard'
  ?[{sectionId:section.section_id,expected:section.picture.layout.attachment}]:[]);
 const sourceId=doc.clipMentorAnalysis?.source.asset_id;
 const hasStoryboardCover=sourceId&&doc.assets.some(asset=>asset.props?.clipmentorStoryboardSource===sourceId);
 if(required||scope?.audience&&hasStoryboardCover){
  const attachment=panelStoryboardAsset(doc,await currentCreatorDocument(doc));
  if(required&&!attachment)throw Error('required_delivery_output_unbound:'+ (scope?.audience??'existing_partner'));
  if(partnerStoryboardRequired(doc,scope)&&!slots.some(slot=>slot.sectionId==='existing_partner'&&slot.expected.asset_id===attachment?.id))
   throw Error('required_delivery_output_unbound:existing_partner');
  if(!slots.length&&attachment?.sourceContentHash)slots.push({sectionId:scope?.audience??'existing_partner',
   expected:{asset_id:attachment.id,src:attachment.src,sha256:attachment.sourceContentHash}});
 }
 for(const {sectionId,expected} of slots){
  const asset=doc.assets.find(a=>a.id===expected.asset_id);
  const name=expected.src.startsWith('/media/uploads/')?expected.src.slice('/media/uploads/'.length):'';
  const file=isSafeUploadName(name)?io.resolve(name):null;
  if(!asset||asset.kind!=='image'||asset.src!==expected.src||asset.sourceContentHash!==expected.sha256||!file)
   throw Error('required_delivery_output_unavailable:'+sectionId);
  const bytes=await io.read(file);
  if(!bytes.length||createHash('sha256').update(bytes).digest('hex')!==expected.sha256)
   throw Error('required_delivery_output_changed:'+sectionId);
  const metadata=await sharp(bytes).metadata();
  if(!metadata.width||!metadata.height)throw Error('required_delivery_output_unreadable:'+sectionId);
  const {source}=creatorStoryboardSource(doc);
  const original=doc.assets.find(a=>a.id===source.asset_id);
  const sourceName=original?.src.startsWith('/media/uploads/')?original.src.slice('/media/uploads/'.length):'';
  const sourceFile=original?.kind==='video'&&original.sourceContentHash===source.sourceContentHash&&isSafeUploadName(sourceName)
   ?io.resolve(sourceName):null;
  const sourceInfo=sourceFile?await stat(sourceFile).catch(()=>null):null;
  if(!sourceInfo?.isFile()||!sourceInfo.size)throw Error('required_delivery_source_unavailable:'+sectionId);
  if((required||scope?.audience)&&await sha256File(sourceFile!)!==source.sourceContentHash)
   throw Error('required_delivery_source_changed:'+sectionId);
  const document=await loadCreatorStoryboardDocument(doc);
  outputs.push({sectionId,assetId:asset.id,
   fileName:deliveryFileName(document.title??doc.clipMentorAnalysis!.product.name,undefined,'storyboard',at)});
 }
 return outputs;
}

export async function productionDeliverables(doc:ProjectDoc,io={resolve:resolveUploadFile,read:readFile,storyboard:creatorStoryboard},
 at=Date.now(),scope?:ProductionInput['panelDelivery'],assetId?:string){
 const registered=await productionAttachmentSlots(doc,io,at,scope);
 const slots=assetId===undefined?registered:registered.filter(slot=>slot.assetId===assetId);
 if(!slots.length)return [];
 const document=await io.storyboard(doc);
 if(document.bytes.subarray(0,5).toString('ascii')!=='%PDF-'||document.pages<1)throw Error('required_delivery_pdf_unreadable');
 // assetId is the authorized attachment slot, not a claim that the screen PNG
 // contains these PDF bytes. No PNG URL is published as the document's location.
 return slots.map(slot=>({...slot,mimeType:'application/pdf',sha256:createHash('sha256').update(document.bytes).digest('hex'),bytes:document.bytes}));
}
