import {labelTranslationsShape} from '../../src/clipmentor/author-translations';
import {quantityKeys} from '../../src/clipmentor/blueprint-quantities';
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
const commission = /佣金|返佣|抽成|提成|\b(?:komisen|komisyen|komisi|commissions?)\b|(?:peratus|%)\s+(?:(?:bagi|untuk|daripada|dari)\s+)?setiap jualan/iu;
export function mentionsSpokenCommission(words:string){return commission.test(words);}
const asksToSay = /(?:口播|旁白)(?:中|里)?(?:要|请|须|只|也|需|可|明确|直接|可以|允许)*(?:说|提|念|报|讲|介绍|播|包含)|(?:请|要|须|明确)(?:说|提|念|报|讲)|播报|念出|报出|说出|\b(?:say|mention|narrate|announce|sebut(?:kan)?|nyatakan)\b/iu;
const denied = /不(?:要|许|能|用|得|需|必)?|禁止|切勿|无需|别|\b(?:not|never|avoid|without|jangan|tanpa|tidak)\b/iu;
function rates(words:string) {
 const digits='零一二三四五六七八九';
 const normalized=words.normalize('NFKC').replace(/\bper\s*cent\b/giu,'%')
   .replace(/百分之(\d+(?:\.\d+)?|一百|[一二三四五六七八九]?十[一二三四五六七八九]?|[零一二三四五六七八九])(?![零一二三四五六七八九十百点\d])/gu,(_,value:string)=>{
     if(/^\d/u.test(value))return value+'%';
     if(value==='一百')return '100%';
     if(!value.includes('十'))return digits.indexOf(value)+'%';
     const [tens,ones]=value.split('十');
     return ((tens?digits.indexOf(tens):1)*10+(ones?digits.indexOf(ones):0))+'%';
   });
 if(normalized.includes('百分之'))return undefined;
 return quantityKeys(normalized).filter(item=>item.endsWith('%'));
}

function requestsSpokenCommission(request:string, speech:string) {
 const clauses=request.split(/[，,；;。!?！？\n]|\.(?!\d)/u);
 const spoken=rates(speech);
 if(!spoken)return false;
 if(clauses.some(clause=>denied.test(clause) && (commission.test(clause)||(spoken.length>0&&/比例|百分|%|peratus|percentage/iu.test(clause)))
   && /[说提念报讲]|口播|旁白|sebut|mention|say/iu.test(clause)))return false;
 return clauses.some(clause=>{
   if(!commission.test(clause)||!asksToSay.test(clause)||denied.test(clause))return false;
   const requested=rates(clause);
   if(!requested)return false;
   if(!requested.length){
     const limits=rates(request);
     if(!limits)return false;
     if(!limits.length)return true;
     // A generic invitation cannot override a rate specified elsewhere in this brief.
     return new Set(limits).size===1 && spoken.length>0 && spoken.every(rate=>rate===limits[0]);
   }
   return spoken.length>0 && spoken.every(rate=>requested.includes(rate));
 });
}

/** A poster establishes what is visible. Only the words cleared for this audience may be spoken. */
export function unrequestedSpokenCommission(sections:unknown, requests?:EndingRequests, approved:ConfirmedEndings={}) {
 if(!Array.isArray(sections))return;
 for(const section of sections){
   if(!object(section)||!object(section.line))continue;
   const audience=endingAudiences.find(key=>key===section.section_id);
   if(!audience)continue;
   const line=section.line;
   const captions=Array.isArray(line.caption_lines)?line.caption_lines.filter(text).join(' '):'';
   const speech=[line.narration_ms,line.meaning_zh,captions].filter(text).join(' ');
   if(!commission.test(speech))continue;
   const prior=approved[audience];
   if(prior && prior.narration_ms===line.narration_ms && prior.meaning_zh===line.meaning_zh && prior.caption_lines.join(' ')===captions)continue;
   if(!requestsSpokenCommission(requests?.[audience]??'',speech))return audience;
 }
}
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

export type EndingSpeechScope=Pick<NonNullable<ProductionInput['panelDelivery']>,'audience'|'creatorReference'|'endingNarrationRequests'|'salesAssetHash'>
  & Partial<Pick<NonNullable<ProductionInput['panelDelivery']>,'ctaAssetHash'|'productAssetHash'>>;
export function inheritedEndingWords(doc:ProjectDoc,input:{sourceAssetId:string;panelDelivery?:EndingSpeechScope}):ConfirmedEndings {
  const delivery=input.panelDelivery, reference=delivery?.creatorReference, source=doc.clipMentorAnalysis?.source;
  if(!source||!reference?.endings||source.asset_id!==input.sourceAssetId||source.sourceContentHash!==reference.originalSha256
    ||delivery?.salesAssetHash!==reference.salesSha256)return {};
  const frozen:ConfirmedEndings={};
  for(const audience of endingAudiences){
    const words=reference.endings[audience];
    if(!words || (delivery.audience && delivery.audience!==audience) || delivery.endingNarrationRequests?.[audience])continue;
    const hash=reference.endingMaterialHashes?.[audience];
    if(hash && hash!==(audience==='new_contact'?delivery.ctaAssetHash:delivery.productAssetHash))continue;
    frozen[audience]=words;
  }
  return frozen;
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
