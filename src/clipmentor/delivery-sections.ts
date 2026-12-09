import { deliveryCropShape as cropShape, deliveryAudio, deliverySectionsFromDoc, deliveryPictureRanges, deliveryRangesCovered, isFixedRecruitmentPoster, nativeDeliveryPicture, type DeliverySection } from './delivery-bindings';
export { deliveryAudio, deliverySectionsFromDoc, deliverySectionsShape, assertDeliveryPicturePreservation, type DeliverySection } from './delivery-bindings';
import type { ProjectDoc, Timeline, TimelineItem } from '../editor/types';
import { renderedVisualFrameRect } from '../editor/visualFrameGeometry';
import { flexCropRect, PREVIEW_CROP_MIN_SPAN } from '../editor/flexCrop';
import { isBackgroundFillActive } from '../editor/backgroundFill';
import { timelineTrackIds } from '../editor/timelineTypes';
import type { OpeningComparisonCriterion } from '../../shared/clipmentor-handoff';
import { containsOpeningMetric, openingSpokenMetrics } from './opening-spoken-metrics';
type Row=Record<string,unknown>;
const row=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const text=(v:unknown):v is string=>typeof v==='string'&&!!v.trim();
const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.length>0&&v.every(text)&&new Set(v).size===v.length;
const spokenScale={k:'ribu',m:'juta',b:'bilion'} as const;
function openingNumberForms(value:string){
 const suffix=value.slice(-1).toLowerCase();
 const word=Object.hasOwn(spokenScale,suffix)?spokenScale[suffix as keyof typeof spokenScale]:undefined;
 return word?[value,value.slice(0,-1)+' '+word]:[value];
}
function openingMetricsMatch(line:string,results:NonNullable<OpeningComparisonCriterion['results']>){
 if(!results.views||!results.units||!results.revenue)return false;
 const spoken=openingSpokenMetrics(results);
 const views=openingNumberForms(results.views).flatMap(value=>[`${value} tontonan`,`tontonan ${value}`,`ditonton ${value} kali`]);
 const units=openingNumberForms(results.units).flatMap(value=>[`${value} unit terjual`,`${value} unit dijual`,`terjual ${value} unit`,`jualan ${value} unit`]);
 const revenue=openingNumberForms(results.revenue).map(value=>'Revenue '+value);
 if(spoken){views.push(spoken.views);units.push(spoken.units);revenue.push(spoken.revenue);}
 return [views,units,revenue].every(metric=>metric.some(form=>containsOpeningMetric(line,form)));
}
export function confirmedOpeningResultsMatch(section:DeliverySection,results:NonNullable<OpeningComparisonCriterion['results']>){
 return [section.line.narration_ms,section.line.caption_lines.join(' ')].every(line=>openingMetricsMatch(line,results));
}

export function deliveryReview(sections:DeliverySection[],raw:unknown,openingComparisonRequired:boolean|OpeningComparisonCriterion=false,
  endingPictureRequired=false):{verdict:'pass'|'needs_revision'|'insufficient_evidence';issues:string[]}{
 if(openingComparisonRequired&&sections.filter(section=>section.kind==='performance_opening').length!==1)
  return {verdict:'insufficient_evidence',issues:['opening_comparison_section_missing_or_duplicate']};
 if(!sections.length)return {verdict:raw===undefined?'pass':'insufficient_evidence',issues:raw===undefined?[]:['unexpected_delivery_review']};
 if(!Array.isArray(raw)||raw.length!==sections.length||new Set(raw.filter(row).map(r=>r.section_id)).size!==sections.length)return{verdict:'insufficient_evidence',issues:['delivery_review_missing_or_duplicate']};
 let verdict:'pass'|'needs_revision'|'insufficient_evidence'='pass';const issues:string[]=[];
 for(const s of sections){
  const r=raw.find(r=>row(r)&&r.section_id===s.section_id);
  if(!row(r)||!['pass','needs_revision','insufficient_evidence'].includes(String(r.verdict))||!['supported','uncertain','contradicted'].includes(String(r.claims_supported))||typeof r.purpose_clear!=='boolean'||!text(r.reason)
   ||!strings(r.evidence_ids)||r.evidence_ids.length!==s.evidence_ids.length||r.evidence_ids.some(id=>!s.evidence_ids.includes(id))||!Array.isArray(r.narration_checks)||r.narration_checks.length!==1){issues.push(s.section_id+':incomplete');if(verdict!=='needs_revision')verdict='insufficient_evidence';continue;}
  const n=r.narration_checks[0];
  if(!row(n)||n.line_id!==s.line.line_id||!['necessary','redundant','uncertain'].includes(String(n.necessity))||!['natural','awkward','uncertain'].includes(String(n.naturalness))||!text(n.omission_loss)||!text(n.reason)){issues.push(s.section_id+':narration_incomplete');if(verdict!=='needs_revision')verdict='insufficient_evidence';continue;}
  if(openingComparisonRequired&&s.kind==='performance_opening'){
   const results=typeof openingComparisonRequired==='object'?openingComparisonRequired.results:undefined;
   if(results&&!confirmedOpeningResultsMatch(s,results)){
    issues.push(s.section_id+':opening_results_missing_or_changed');verdict='needs_revision';
   }
   const comparison=r.opening_comparison;
   if(!row(comparison)||!['preserved','changed','uncertain'].includes(String(comparison.status))||!text(comparison.reason)){
    issues.push(s.section_id+':opening_comparison_missing');if(verdict!=='needs_revision')verdict='insufficient_evidence';
   }else if(comparison.status==='changed'){
    issues.push(s.section_id+':opening_comparison_changed');verdict='needs_revision';
   }else if(comparison.status!=='preserved'||!openingQuotesMatch(s,comparison,results)){
    issues.push(s.section_id+':opening_comparison_evidence_invalid');if(verdict!=='needs_revision')verdict='insufficient_evidence';
   }
  }
  if((endingPictureRequired||typeof openingComparisonRequired==='object'&&openingComparisonRequired.results)
   &&s.kind==='creator_invitation'&&!isFixedRecruitmentPoster(s)){
   const observation=r.ending_picture;
   if(!row(observation)||observation.asset_id!==s.picture.asset_id||!text(observation.observation)
    ||endingPictureRequired&&(!s.picture.layout||observation.view!=='planned_composition')
    ||!['yes','no','unknown'].includes(String(observation.both_visible))){
    issues.push(s.section_id+':ending_picture_evidence_invalid');if(verdict!=='needs_revision')verdict='insufficient_evidence';
   }else if(observation.both_visible!=='yes'){
    issues.push(s.section_id+':ending_picture_not_confirmed');
    if(observation.both_visible==='no')verdict='needs_revision';
    else if(verdict!=='needs_revision')verdict='insufficient_evidence';
   }
  }
  if(r.verdict==='needs_revision'||r.claims_supported==='contradicted'||!r.purpose_clear||n.necessity==='redundant'||n.naturalness==='awkward'){issues.push(s.section_id+':needs_revision');verdict='needs_revision';}
  else if(r.verdict!=='pass'||r.claims_supported!=='supported'||n.necessity!=='necessary'||n.naturalness!=='natural'){issues.push(s.section_id+':uncertain');if(verdict!=='needs_revision')verdict='insufficient_evidence';}
 }
 return{verdict,issues};
}
function openingQuotesMatch(section:DeliverySection,comparison:Row,results?:OpeningComparisonCriterion['results']){
 const wrap=(value:string)=>value.trim().replace(/\s+/gu,' ');
 const words=[section.line.narration_ms,section.line.caption_lines.join(' ')].map(wrap);
 const premise=comparison.same_product_quote,question=comparison.outcome_question_quote;
 if(!text(premise)||!text(question))return false;
 const [sameProduct,outcome]=[premise,question].map(wrap);
 const phrase=(part:string)=>(part.match(/[\p{L}\p{N}]+/gu)?.length??0)>=2;
 const separate=(copy:string,first:string,second:string)=>{
  const index=copy.indexOf(first);
  return index>=0&&copy.includes(second,index+first.length);
 };
 if(sameProduct===outcome||!phrase(sameProduct)||!phrase(outcome))return false;
 if(!results)return words.every(copy=>separate(copy,sameProduct,outcome)||separate(copy,outcome,sameProduct));
 const invitation=comparison.invitation_quote;
 const singleClause=(value:string)=>!/[.!?。！？]/u.test(value.replace(/(?<=\d)\.(?=\d)/gu,'').replace(/[.!?。！？]+$/u,''));
 if(!text(invitation)||!singleClause(sameProduct)||!singleClause(outcome)||!/[?？]$/u.test(outcome)
  ||!openingMetricsMatch(outcome,results))return false;
 const ending=wrap(invitation);
 if(!phrase(ending)||!singleClause(ending))return false;
 // Only punctuation can sit outside the three quoted parts. Put any connector in its quote.
 const after=(copy:string,quote:string)=>copy.startsWith(quote)?copy.slice(quote.length).replace(/^[\s,.!?;:，。！？；：–—-]+/u,''):undefined;
 return words.every(copy=>{
  const afterPremise=after(copy,sameProduct);
  const afterQuestion=afterPremise===undefined?undefined:after(afterPremise,outcome);
  return afterQuestion!==undefined&&after(afterQuestion,ending)==='';
 });
}
/** The plan uses original-image margins; edit_item uses composition pixels.
 * Resolve through the same fitted source rectangle as preview and export.
 * This is a derived view, not a plan revision or an instruction to edit. */
export function deliveryPictureBinding(doc:ProjectDoc,s:DeliverySection){
 const timeline=doc.timelines.find(t=>t.id===doc.activeTimelineId),asset=doc.assets.find(a=>a.id===s.picture.asset_id);
 const crop=s.picture.crop;
 if(!timeline||![timeline.width,timeline.height].every(n=>Number.isSafeInteger(n)&&n>0))throw new Error('delivery_crop_canvas_missing');
 if(!asset||asset.kind!=='image'||asset.src!==s.picture.src||asset.sourceContentHash!==s.picture.sha256
  ||![asset.width,asset.height].every(n=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0))throw new Error('delivery_crop_source_dimensions_missing');
 if(!cropShape(crop))throw new Error('delivery_crop_invalid');
 const width=asset.width!,height=asset.height!;
 // The existing review extractor rounds x/y and width/height at original resolution.
 const source_rect={x:Math.round(width*crop!.left),y:Math.round(height*crop!.top),width:Math.round(width*(1-crop!.left-crop!.right)),height:Math.round(height*(1-crop!.top-crop!.bottom))};
 if(source_rect.width<=0||source_rect.height<=0||source_rect.x+source_rect.width>width||source_rect.y+source_rect.height>height)throw new Error('delivery_crop_source_rect_invalid');
 const fit=timeline.fit??'contain';if(fit!=='contain'&&fit!=='cover')throw new Error('delivery_crop_fit_invalid');
 // Contain is painted into the renderer's integer fitted box. Cover is a
 // replaced element in a canvas-sized box, so its object-fit scale is fractional.
 const scale=Math.max(timeline.width/width,timeline.height/height);
 const fitted=fit==='cover'?{x:(timeline.width-width*scale)/2,y:(timeline.height-height*scale)/2,width:width*scale,height:height*scale}
  :renderedVisualFrameRect(timeline,{width,height},fit);
 const left=Math.round(fitted.x+source_rect.x/width*fitted.width),top=Math.round(fitted.y+source_rect.y/height*fitted.height);
 const right=timeline.width-Math.round(fitted.x+(source_rect.x+source_rect.width)/width*fitted.width);
 const bottom=timeline.height-Math.round(fitted.y+(source_rect.y+source_rect.height)/height*fitted.height);
 if([left,top,right,bottom].some(n=>n<0)||left+right>=timeline.width||top+bottom>=timeline.height)throw new Error('delivery_crop_outside_canvas');
 if((timeline.width-left-right)/timeline.width<PREVIEW_CROP_MIN_SPAN||(timeline.height-top-bottom)/timeline.height<PREVIEW_CROP_MIN_SPAN)throw new Error('delivery_crop_below_editor_minimum');
 const transform_crop={left:left/timeline.width,top:top/timeline.height,right:right/timeline.width,bottom:bottom/timeline.height};
 return {section_id:s.section_id,asset_id:asset.id,source_dimensions:{width,height},canvas_dimensions:{width:timeline.width,height:timeline.height},fit,
  source_rect,canvas_rect:flexCropRect(transform_crop,timeline.width,timeline.height),
  tool_crop_px:{left,top,right,bottom},transform_crop};
}
function commissionCropBindings(doc:ProjectDoc,s:DeliverySection){
 const layout=s.picture.layout;
 if(layout?.kind!=='product_commission')return;
 const bind=(crop:typeof layout.product_crop)=>deliveryPictureBinding(doc,{...s,picture:{...s.picture,crop}});
 return {product:bind(layout.product_crop),commission:bind(layout.commission_crop)};
}
export function deliveryPictureBindings(doc:ProjectDoc,sections?:DeliverySection[]){
 try{return(sections??deliverySectionsFromDoc(doc)).filter(s=>s.picture.crop||s.picture.display||s.picture.layout?.kind==='product_commission').map(s=>{
  try{
   if(s.picture.display)deliveryPictureRanges(s,deliveryAudio(doc,s).frames,doc.timelines.find(t=>t.id===doc.activeTimelineId)?.fps??0);
   const roles=commissionCropBindings(doc,s);
   return{status:'ready' as const,...(s.picture.crop?deliveryPictureBinding(doc,s):{section_id:s.section_id,asset_id:s.picture.asset_id}),
    ...(s.picture.display?{display:structuredClone(s.picture.display)}:{}),...(roles?{roles}:{})};}
  catch(e){return{status:'unavailable' as const,section_id:s.section_id,reason:e instanceof Error?e.message:'delivery_crop_invalid'};}
 });}catch(e){return[{status:'unavailable' as const,reason:e instanceof Error?e.message:'delivery_crop_invalid'}];}
}
function openingUnderlayIssues(
 timeline: Timeline, section: DeliverySection,
 layout: Extract<NonNullable<DeliverySection['picture']['layout']>, {kind:'original_underlay'}>,
 start: number, end: number, pictures: TimelineItem[], required: ReturnType<typeof deliveryPictureRanges>,
 fitsCanvas: (item: TimelineItem) => boolean,
) {
 const issues: string[] = [];
 const tracks = timelineTrackIds(timeline);
 const endOf = (item: TimelineItem) => item.startFrame + item.durationInFrames;
 const visible = (item: TimelineItem) => !timeline.tracks?.[item.track]?.hidden && item.transform?.opacity !== 0;
 const hasKeys = (item: TimelineItem) => Object.values(item.keyframes ?? {}).some(frames => frames?.length);
 const above = (item: TimelineItem, lower: TimelineItem) => tracks.indexOf(item.track) < tracks.indexOf(lower.track);
 const source = timeline.items.find(item => item.kind === 'video' && visible(item)
  && item.sourceAssetId === layout.source.asset_id && item.src === layout.source.src
  && item.startFrame === start && endOf(item) === end && (item.playbackRate ?? 1) === 1
  && (item.srcInFrame ?? 0) >= Math.round(layout.range[0] * timeline.fps)
  && (item.srcInFrame ?? 0) + item.durationInFrames <= Math.round(layout.range[1] * timeline.fps));
 if (!source) issues.push(`delivery_opening_source_underlay_invalid: required output frames [${start},${end})`);

 const blackSolids = timeline.items.filter(item => item.kind === 'solid'
  && item.startFrame < end && endOf(item) > start
  && ['#000', '#000000', 'black'].includes(String(item.props?.color).toLowerCase()));
 const matteTiming = (item: TimelineItem) => item.startFrame === start && endOf(item) <= end && endOf(item) > start;
 const matteOpacity = (item: TimelineItem) => Math.abs((item.transform?.opacity ?? 1) - layout.shade) < 0.01;
 const matteLayer = (item: TimelineItem) => !timeline.tracks?.[item.track]?.hidden && (!source || above(item, source));
 const matteGeometry = (item: TimelineItem) => {
  const t = item.transform;
  return !(t?.x || t?.y || t?.rotation || t?.crop)
   && [t?.scale, t?.scaleX, t?.scaleY].every(n => n === undefined || n === 1);
 };
 const matte = source && blackSolids.find(item => visible(item) && matteTiming(item) && matteOpacity(item)
  && matteLayer(item) && matteGeometry(item) && !hasKeys(item));
 if (!matte) {
  const candidate = blackSolids.find(item => item.startFrame === start) ?? blackSolids[0];
  if (!candidate) issues.push('delivery_opening_matte_black_solid_missing');
  else {
   if (!matteTiming(candidate)) issues.push(`delivery_opening_matte_timing_invalid: start ${start}, end <= ${end}`);
   if (!matteOpacity(candidate) || !visible(candidate) && !timeline.tracks?.[candidate.track]?.hidden) {
    issues.push(`delivery_opening_matte_opacity_invalid: expected ${layout.shade}, actual ${candidate.transform?.opacity ?? 1}`);
   }
   if (!matteLayer(candidate)) issues.push('delivery_opening_matte_layer_invalid: visible track above original');
   if (!matteGeometry(candidate)) issues.push('delivery_opening_matte_geometry_invalid: use a full static black solid');
   if (hasKeys(candidate)) issues.push('delivery_opening_matte_keyframes_invalid: remove all keyframes');
  }
 }
 if (!layout.show_sales && !layout.show_product) {
  if (pictures.length) issues.push('delivery_opening_unplanned_product_picture');
  return issues;
 }
 if (!pictures.length) issues.push('delivery_opening_foreground_missing: place the bound image');
 for (const item of pictures) {
  if (matte && !above(item, matte)) issues.push('delivery_opening_foreground_layer_invalid: place above the matte');
  if (hasKeys(item)) issues.push('delivery_opening_foreground_keyframes_invalid: remove all keyframes');
  else if (!fitsCanvas(item)) issues.push('delivery_opening_foreground_geometry_invalid: keep the full image visible');
 }
 const ranges = pictures.map((item): [number, number] => [item.startFrame, endOf(item)]);
 const expected = section.picture.display ? required : matte ? [[start, endOf(matte)] as [number, number]] : [];
 if ((ranges.length && !ranges.some(([from]) => from === start)) || (expected.length && expected[0][0] !== start)) {
  issues.push(`delivery_opening_foreground_start_invalid: start at frame ${start}, actual ${JSON.stringify(ranges)}`);
 }
 if (ranges.some(([, to]) => to >= end) || section.picture.display && required.at(-1)![1] >= end) {
  issues.push(`delivery_opening_transition_missing: foreground must end before voice frame ${end}`);
 }
 if (!section.picture.display && matte && endOf(matte)>=end) {
  issues.push(`delivery_opening_matte_transition_missing: matte must end with foreground before voice frame ${end}`);
 }
 if (expected.length && pictures.length
  && (!deliveryRangesCovered(expected, ranges) || !deliveryRangesCovered(ranges, expected))) {
  issues.push(section.picture.display
   ? `delivery_opening_foreground_display_mismatch: expected ${JSON.stringify(expected)}, actual ${JSON.stringify(ranges)}`
   : `delivery_opening_matte_foreground_timing_mismatch: matte ${JSON.stringify(expected)}, foreground ${JSON.stringify(ranges)}`);
 }
 if (matte && section.picture.display && !deliveryRangesCovered(expected, [[start, endOf(matte)]])) {
  issues.push(`delivery_opening_matte_display_uncovered: matte ends at ${endOf(matte)}, cover ${JSON.stringify(expected)}`);
 }
 return issues;
}

export function deliveryTimeline(doc:ProjectDoc,sections=deliverySectionsFromDoc(doc),nativePlacements?:Record<string,{explanation_frames:[number,number]}>){
 const timeline=doc.timelines.find(t=>t.id===doc.activeTimelineId);const issues:string[]=[];
 if(!sections.length)return{offset:0,issues};
 if(sections.filter(s=>s.kind==='creator_invitation').length>1)return{offset:0,issues:['delivery_timeline_requires_one_audience']};
 if(!timeline)return{offset:0,issues:['delivery_timeline_missing']};
 const opening=sections.find(s=>s.kind==='performance_opening');let offset=0;
 try{if(opening)offset=deliveryAudio(doc,opening).frames;}catch(e){issues.push(String(e));}
 let middleEnd=0;
 for(const u of doc.clipMentorAnalysis?.blueprint??[]){
  const actual=nativePlacements?.[u.unit_id];
  if(actual){middleEnd=Math.max(middleEnd,actual.explanation_frames[1]-offset);continue;}
  const i=(u as unknown as Row).internal_review;if(!row(i))continue;const p=i[String(i.current_picture_plan)];
  try{const d=row(p)&&row(p.composition)&&typeof p.composition.detail==='string'?JSON.parse(p.composition.detail):null;
   for(const r of d?.production_rows??[])middleEnd=Math.max(middleEnd,Number(r.output_frames_reference?.[1])||0);
  }catch{issues.push('delivery_middle_rows_invalid');}
 }
 for(const s of sections){
  try{const a=deliveryAudio(doc,s),start=s.kind==='performance_opening'?0:offset+middleEnd,end=start+a.frames;
   const visible=(i:typeof timeline.items[number])=>!timeline.tracks?.[i.track]?.hidden&&i.transform?.opacity!==0;
   const audios=timeline.items.filter(i=>i.kind==='audio'&&i.sourceAssetId===a.asset.id&&visible(i));
   if(audios.length!==1||audios[0].src!==a.asset.src||audios[0].startFrame!==start||audios[0].durationInFrames!==a.frames||(audios[0].srcInFrame??0)!==0||(audios[0].playbackRate??1)!==1||timeline.tracks?.[audios[0].track]?.muted||!Number.isFinite(audios[0].volume??1)||(audios[0].volume??1)<=0)issues.push('delivery_audio_placement:'+s.section_id);
   const required=deliveryPictureRanges(s,a.frames,timeline.fps,start);
   const pictures=timeline.items.filter(i=>nativeDeliveryPicture(doc,timeline,i,s)&&i.startFrame<end&&i.startFrame+i.durationInFrames>start);
   const matchesCrop=(i:typeof pictures[number],binding:ReturnType<typeof deliveryPictureBinding>|null)=>{
    if(!binding)return !i.transform?.crop;
    // An inner zoom changes which source pixels lie behind the fixed clip path;
    // a full-poster background can reveal material excluded by the approved crop.
    if(i.width!==binding.source_dimensions.width||i.height!==binding.source_dimensions.height||!i.transform?.crop||i.zoom||isBackgroundFillActive(timeline,i))return false;
    const actual=i.transform.crop;
    if(Object.values(actual).some(v=>typeof v!=='number'||!Number.isFinite(v)))return false;
    const rectangle=flexCropRect(actual,timeline.width,timeline.height);
    if(!['x','y','width','height'].every(k=>rectangle[k as keyof typeof rectangle]===binding.canvas_rect[k as keyof typeof rectangle]))return false;
    // Static placement is allowed after clipping, provided it does not push any
    // approved source pixels off-screen. Animated geometry needs its own check.
    if(['x','y','scale','scaleX','scaleY','rotation'].some(k=>(i.keyframes?.[k as keyof typeof i.keyframes]?.length??0)>0))return false;
    const t=i.transform,sx=t.scaleX??t.scale??1,sy=t.scaleY??t.scale??1,x=t.x??0,y=t.y??0,angle=(t.rotation??0)*Math.PI/180;
    if(![sx,sy,x,y,angle].every(Number.isFinite)||sx<=0||sy<=0)return false;
    return [rectangle.x,rectangle.x+rectangle.width].every(px=>[rectangle.y,rectangle.y+rectangle.height].every(py=>{
     const dx=(px-timeline.width/2)*sx,dy=(py-timeline.height/2)*sy;
     const ox=timeline.width/2+x*timeline.width/100+dx*Math.cos(angle)-dy*Math.sin(angle);
     const oy=timeline.height/2+y*timeline.height/100+dx*Math.sin(angle)+dy*Math.cos(angle);
     return ox>=-1e-6&&oy>=-1e-6&&ox<=timeline.width+1e-6&&oy<=timeline.height+1e-6;
    }));
   };
   const layout=s.picture.layout;
   if(layout?.kind==='recruitment_card'||layout?.kind==='product_storyboard'){
    const wholePoster=layout.kind==='recruitment_card'&&layout.poster.asset_id===s.picture.asset_id;
    const ranges=pictures.filter(i=>{
     const t=i.transform??{};
     return (!wholePoster||timeline.fit!=='cover')&&!t.crop&&!i.zoom&&!isBackgroundFillActive(timeline,i)&&!(t.x||t.y||t.rotation)
      &&[t.scale,t.scaleX,t.scaleY,t.opacity].every(v=>v===undefined||v===1)
      &&!Object.values(i.keyframes??{}).some(k=>k?.length);
    }).map(i=>[i.startFrame,i.startFrame+i.durationInFrames] as [number,number]);
    if(!deliveryRangesCovered(required,ranges))issues.push('delivery_ending_card_not_preserved:'+s.section_id);
    continue;
   }
   const visibleBounds=(i:typeof pictures[number],rect:{x:number;y:number;width:number;height:number})=>{
    const t=i.transform??{};
    if(t.rotation||i.zoom||(t.opacity??1)<0.95||Object.values(i.keyframes??{}).some(k=>k?.length))return;
    const sx=t.scaleX??t.scale??1,sy=t.scaleY??t.scale??1;
    const x=timeline.width/2+(rect.x-timeline.width/2)*sx+(t.x??0)*timeline.width/100;
    const y=timeline.height/2+(rect.y-timeline.height/2)*sy+(t.y??0)*timeline.height/100;
    const w=rect.width*sx,h=rect.height*sy;
    if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||x+w>timeline.width+1e-6||y+h>timeline.height+1e-6
     ||w<timeline.width*0.15||h<timeline.height*0.035)return;
    return {top:y,bottom:y+h};
   };
   if(layout?.kind==='product_commission'){
    const {product,commission}=commissionCropBindings(doc,s)!;
    const parts=[product,commission].map(binding=>pictures.flatMap(i=>{
     const bounds=matchesCrop(i,binding)&&visibleBounds(i,binding.canvas_rect);
     return bounds?[{item:i,...bounds}]:[];
    }));
    const common=parts[0].flatMap(product=>parts[1].flatMap(commission=>product.bottom>commission.top?[]:[[
     Math.max(product.item.startFrame,commission.item.startFrame),
     Math.min(product.item.startFrame+product.item.durationInFrames,commission.item.startFrame+commission.item.durationInFrames),
    ] as [number,number]]));
    if(!deliveryRangesCovered([[start,end]],common))issues.push('delivery_new_contact_product_or_commission_missing');
    continue;
   }
   if(layout?.kind==='original_underlay'){
    issues.push(...openingUnderlayIssues(timeline,s,layout,start,end,pictures,required,
     item=>matchesCrop(item,null)&&typeof item.width==='number'&&typeof item.height==='number'
      &&!!visibleBounds(item,renderedVisualFrameRect(timeline,{width:item.width,height:item.height},'contain'))));
    continue;
   }
   const binding=s.picture.crop?deliveryPictureBinding(doc,s):null;
   const valid=pictures.filter(i=>matchesCrop(i,binding));
   const ranges=valid.map(i=>[i.startFrame,i.startFrame+i.durationInFrames] as [number,number]);
   const actual=pictures.map(i=>[Math.max(start,i.startFrame),Math.min(end,i.startFrame+i.durationInFrames)] as [number,number]);
   if(!deliveryRangesCovered(required,ranges)||(s.picture.display&&!deliveryRangesCovered(actual,required)))issues.push('delivery_picture_missing_or_crop_mismatch:'+s.section_id);
  }catch(e){issues.push(String(e));}
 }
 return{offset,issues};
}
export const newContactNarrationPurpose='新建联口播邀请达人联系合作。佣金等商业条件按要求在海报中展示；只有制作任务明确要求口播报出时，才写进旁白及同文字幕。';
export const DELIVERY_REVIEW_CRITERIA=`材料如有delivery_sections，是成绩片头或对达人的行动邀请，不是原片教学点。审数字口径与用户事实/截图一致、商品和行动清楚、马来语自然、计划画面可承载。不要要求邀请句新增教学知识，不把消费者促单和达人邀请混算。成绩开场可提问、对比或普通报数，不强制句式。对比或“很多人在卖”等前提必须有给定证据支持，无证据记claims_supported:uncertain，不能因使用问句而省略核实。不得暗示其他视频表现差或拆解能证明成交原因；有此暗示记needs_revision，并在reason引用具体措辞与依据。邀请看拍法不等于承诺解释成交原因。evidence为用户提供的业务事实，不当成外部独立验证或当前佣金承诺。另在JSON顶层返回delivery_checks，逐section恰好一次：{section_id,verdict:pass/needs_revision/insufficient_evidence,claims_supported:supported/uncertain/contradicted,purpose_clear:boolean,evidence_ids:[本段所用证据ID],reason:具体依据,narration_checks:[{line_id,necessity:necessary/redundant/uncertain,omission_loss:删去后损失的成绩背景或行动信息,naturalness:natural/awkward/uncertain,reason:具体依据}]}。必须看给定素材图片及裁切，不签发成片验收，不改稿。`;
/** Criteria are part of the existing review digest; changed criteria invalidate prior delivery approvals. */
export function deliveryReviewCriteria(sections: readonly DeliverySection[]): string {
 return composedDeliveryReviewCriteria(sections, '新建联同一屏必须认得商品与已确认佣金，只有佣金条时记 needs_revision。');
}

function composedDeliveryReviewCriteria(sections:readonly DeliverySection[],recruitmentComposition:string):string {
 const partnerComposition=sections.some(section=>section.picture.layout?.kind==='product_storyboard')
  ? '已合作核已登记的原商品图和本片 Storyboard 是否同时可辨，以及口播是否给出开拍动作。原商品图自带的印字是固定素材，只核商品辨识与构图。新增的口播、字幕、短标及 Storyboard 自写内容仍须核实，不能复述未经授权的商品功效。'
  : '已合作核本片拍摄参考和开拍动作。';
 const audienceChecks=sections.some(s=>s.section_id==='new_contact')&&sections.some(s=>s.section_id==='existing_partner')
  ? '\n本材料的两个达人片尾独立审。new_contact 核实际招商海报与联系合作的行动、可见佣金是否准确及广告预算有无被说成个人保证。existing_partner 核是否用本商品原片 Storyboard 承接开拍，不假设已到货。片头核同款提问是否保留，以及没有已绑定的本视频成绩证据时是否删去归属于该视频的数字。'
  : '';
 const layeredChecks=sections.some(s=>s.picture.layout)
  ? '\n计划整屏以 planned_composition 图片核对。片头要看到压暗原片、可读的已确认成绩前景（仅 show_sales 时）及回到原片的分段，不能用电商静图充当底层。'+recruitmentComposition+partnerComposition+'整屏图只证明计划构图，实际音画时机留到成片。'
  : '';
 return DELIVERY_REVIEW_CRITERIA + audienceChecks + layeredChecks + (sections.some(s=>s.picture.display)
  ? '\n若picture.display存在，fps是范围帧率，ranges为相对于本段音频起点的半开帧区间。逐段核对图片出现、退出与后续文字/画面的分工是否讲得通；不能以整句总时长替代这些阶段，也不能仅凭区间合法认定语义通过。范围缺失仍按全段要求，不从描述或代码猜范围。'
  : '');
}

export function authoredDeliveryReviewCriteria(sections:readonly DeliverySection[]):string {
 const composed=sections.filter(section=>!isFixedRecruitmentPoster(section));
 if(composed.length===sections.length)return deliveryReviewCriteria(sections);
 const authoredPoster='固定新建联片尾只审新增口播、同文字幕、短标。核对合作邀请清楚、马来语自然、没有新增未经授权的事实或承诺。原海报及其完整展示由宿主校验，无须查看海报或评价可读性。没有新增越权主张且邀请清楚自然时给 pass。固定海报的 delivery_checks 不填 ending_picture；若另有画面对照要求，只在 visual_criteria_checks 回答。逐段返回 delivery_checks，每项一次：{section_id,verdict:pass/needs_revision/insufficient_evidence,claims_supported:supported/uncertain/contradicted,purpose_clear:boolean,evidence_ids:[本段证据ID],reason:针对所审文案的具体依据,narration_checks:[{line_id,necessity:necessary/redundant/uncertain,omission_loss:删去后损失的行动信息,naturalness:natural/awkward/uncertain,reason:具体依据}]}。';
 return composed.length?composedDeliveryReviewCriteria(composed,'')+'\n'+authoredPoster:authoredPoster;
}
