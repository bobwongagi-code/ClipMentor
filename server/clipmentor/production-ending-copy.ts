import {labelTranslationsShape} from '../../src/clipmentor/author-translations';
import type {DeliverySection} from '../../src/clipmentor/delivery-bindings';
import type {ProjectDoc} from '../../src/editor/types';
import type {ProductionInput} from './production-task';

export const endingAudiences = ['new_contact', 'existing_partner'] as const;
export type EndingAudience = typeof endingAudiences[number];
type EndingWords = Pick<DeliverySection['line'], 'narration_ms'|'meaning_zh'|'caption_lines'|'labels'|'labels_zh'>;
export type ConfirmedEndings = Partial<Record<EndingAudience, EndingWords>>;
export type EndingRequests = Partial<Record<EndingAudience, string>>;

const object = (value:unknown):value is Record<string,unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value:unknown):value is string => typeof value === 'string' && !!value.trim();

function audienceEntries(value:unknown, valid:(item:unknown)=>boolean) {
  return object(value) && Object.keys(value).length > 0 && Object.entries(value).every(([key,item])=>
    endingAudiences.some(audience=>audience===key) && valid(item));
}

export const isEndingRequests = (value:unknown):value is EndingRequests => audienceEntries(value,text);
export function isConfirmedEndings(value:unknown):value is ConfirmedEndings {
  return audienceEntries(value,item=>object(item) && Object.keys(item).every(key=>['narration_ms','meaning_zh','caption_lines','labels','labels_zh'].includes(key))
    && Array.isArray(item.labels) && item.labels.every(text) && labelTranslationsShape(item.labels_zh,item.labels)
    && text(item.narration_ms) && text(item.meaning_zh) && Array.isArray(item.caption_lines)
    && item.caption_lines.length>0 && item.caption_lines.every(text)
    && item.caption_lines.join(' ').replace(/\s+/gu,' ').trim()===item.narration_ms.replace(/\s+/gu,' ').trim());
}

/** Only the words travel. Media, evidence, layout, voice and line identity belong to the current task. */
export function captureEndingWords(sections:DeliverySection[], approved:readonly EndingAudience[]) {
  const words:ConfirmedEndings={};
  for(const audience of approved){
    const section=sections.find(item=>item.kind==='creator_invitation' && item.section_id===audience);
    if(!section)continue;
    const {line_id:_id,...wordsOnly}=section.line;
    words[audience]=structuredClone(wordsOnly);
  }
  if(!Object.keys(words).length)return;
  if(!isConfirmedEndings(words))throw Error('confirmed_ending_copy_invalid');
  return words;
}

export function endingMaterialHash(section:DeliverySection) {
  if(section.section_id==='new_contact')return section.picture.sha256;
  const layout=section.picture.layout;
  return layout?.kind==='product_storyboard'?layout.product.sha256:undefined;
}

export function inheritedEndingWords(doc:ProjectDoc,input:ProductionInput):ConfirmedEndings {
  const delivery=input.panelDelivery, reference=delivery?.creatorReference, source=doc.clipMentorAnalysis?.source;
  if(!source||!reference?.endings||source.asset_id!==input.sourceAssetId||source.sourceContentHash!==reference.originalSha256
    ||delivery?.salesAssetHash!==reference.salesSha256)return {};
  return Object.fromEntries(endingAudiences.filter(audience=>reference.endings?.[audience]
    && (!reference.endingMaterialHashes?.[audience] || reference.endingMaterialHashes[audience]===
        (audience==='new_contact'?delivery.ctaAssetHash:delivery.productAssetHash))
    && (!delivery.audience||delivery.audience===audience) && !delivery.endingNarrationRequests?.[audience])
    .map(audience=>[audience,reference.endings![audience]]));
}

export function applyEndingWords(args:Record<string,unknown>,words:ConfirmedEndings,compact:boolean){
  if(!Object.keys(words).length||!['set_copy_candidate','set_picture_plan'].includes(String(args.action))||!object(args.record))return args;
  const record=args.record, plan=compact?record:record.plan;
  if(!object(plan)||!Array.isArray(plan.delivery_sections))return args;
  const sections=plan.delivery_sections.map(section=>{
    if(!object(section))return section;
    const audience=endingAudiences.find(value=>value===section.section_id);
    const copy=audience&&words[audience];
    if(!copy)return section;
    const line=compact?copy:{...copy,line_id:object(section.line)?section.line.line_id:'delivery-'+audience};
    return {...section,line};
  });
  const updated={...plan,delivery_sections:sections};
  return {...args,record:compact?updated:{...record,plan:updated}};
}
