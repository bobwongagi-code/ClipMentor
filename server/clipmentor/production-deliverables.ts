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

/** The task determines obligations. The current plan supplies the bound output slots. */
export async function productionAttachmentSlots(doc:ProjectDoc,io={resolve:resolveUploadFile,read:readFile},at=Date.now(),scope?:ProductionInput['panelDelivery']){
 const outputs=[],sections=deliverySectionsFromDoc(doc);
 const required=partnerStoryboardRequired(doc,scope);
 if(required){
  const layout=sections.find(s=>s.section_id==='existing_partner')?.picture.layout;
  if(layout?.kind!=='product_storyboard'||panelStoryboardAsset(doc,await currentCreatorDocument(doc))?.id!==layout.attachment.asset_id)
   throw Error('required_delivery_output_unbound:existing_partner');
 }
 for(const section of sections){
  const layout=section.picture.layout;
  if(layout?.kind!=='product_storyboard')continue;
  const expected=layout.attachment,asset=doc.assets.find(a=>a.id===expected.asset_id);
  const name=expected.src.startsWith('/media/uploads/')?expected.src.slice('/media/uploads/'.length):'';
  const file=isSafeUploadName(name)?io.resolve(name):null;
  if(!asset||asset.kind!=='image'||asset.src!==expected.src||asset.sourceContentHash!==expected.sha256||!file)
   throw Error('required_delivery_output_unavailable:'+section.section_id);
  const bytes=await io.read(file);
  if(!bytes.length||createHash('sha256').update(bytes).digest('hex')!==expected.sha256)
   throw Error('required_delivery_output_changed:'+section.section_id);
  const metadata=await sharp(bytes).metadata();
  if(!metadata.width||!metadata.height)throw Error('required_delivery_output_unreadable:'+section.section_id);
  const {source}=creatorStoryboardSource(doc);
  const original=doc.assets.find(a=>a.id===source.asset_id);
  const sourceName=original?.src.startsWith('/media/uploads/')?original.src.slice('/media/uploads/'.length):'';
  const sourceFile=original?.kind==='video'&&original.sourceContentHash===source.sourceContentHash&&isSafeUploadName(sourceName)
   ?io.resolve(sourceName):null;
  const sourceInfo=sourceFile?await stat(sourceFile).catch(()=>null):null;
  if(!sourceInfo?.isFile()||!sourceInfo.size)throw Error('required_delivery_source_unavailable:'+section.section_id);
  if(required&&await sha256File(sourceFile!)!==source.sourceContentHash)
   throw Error('required_delivery_source_changed:'+section.section_id);
  const document=await loadCreatorStoryboardDocument(doc);
  outputs.push({sectionId:section.section_id,assetId:asset.id,
   fileName:deliveryFileName(document.title??doc.clipMentorAnalysis!.product.name,undefined,'storyboard',at)});
 }
 return outputs;
}

export async function productionDeliverables(doc:ProjectDoc,io={resolve:resolveUploadFile,read:readFile,storyboard:creatorStoryboard},at=Date.now(),scope?:ProductionInput['panelDelivery']){
 const slots=await productionAttachmentSlots(doc,io,at,scope);
 if(!slots.length)return [];
 const document=await io.storyboard(doc);
 if(document.bytes.subarray(0,5).toString('ascii')!=='%PDF-'||document.pages<1)throw Error('required_delivery_pdf_unreadable');
 // assetId is the authorized attachment slot, not a claim that the screen PNG
 // contains these PDF bytes. No PNG URL is published as the document's location.
 return slots.map(slot=>({...slot,mimeType:'application/pdf',sha256:createHash('sha256').update(document.bytes).digest('hex'),bytes:document.bytes}));
}
