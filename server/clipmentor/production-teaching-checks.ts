import type {TeachingPacket} from '../../src/clipmentor/production-gate';
import type {checkSourceBreakdown} from '../../src/clipmentor/source-breakdown';
import type {ProjectDoc,Timeline,TimelineItem} from '../../src/editor/types';
import {effectivePreviewTransform,previewCandidateGeometry} from '../../src/components/preview/previewTransform';
import {mobileCaptionIssues,productionCaptionTrack,readMobileCaptionPlans} from './production-caption-cards';

type SourceBindings=ReturnType<typeof checkSourceBreakdown>['bindings'];
type MeasuredVoice={lineId:string;assetId:string;durationSeconds:number};
const flat=(text:unknown)=>typeof text==='string'?text.replace(/\s+/gu,' ').trim():'';
const techniques=['freeze_overlay','action_steps','closeup_focus','split_compare'] as const;
const end=(item:TimelineItem)=>item.startFrame+item.durationInFrames;
const overlapFrames = (a: TimelineItem, b: TimelineItem) =>
  Math.max(0, Math.min(end(a), end(b)) - Math.max(a.startFrame, b.startFrame));

function emphasis(unit:TeachingPacket['units'][number]){
  const phases=unit.picture_plan?.execution_plan?.content.phases;
  if(!Array.isArray(phases))return;
  const picture=phases.find(phase=>phase?.mode==='explanation')?.picture;
  return techniques.find(technique=>typeof picture==='string'&&picture.startsWith(technique+' · '));
}

function zoomed(item:TimelineItem){
  const transform=item.transform;
  return !!item.zoom&&(item.zoom.magnification??1.5)>1.05 || Number(transform?.scale??1)>1.05
    ||Number(transform?.scaleX??1)>1.05||Number(transform?.scaleY??1)>1.05
    ||Object.values(transform?.crop??{}).some(value=>value>0);
}

function canAppearOnCanvas(timeline:Timeline,item:TimelineItem){
  // Leave moving evidence to rendered review; only reject static placements
  // that the editor's own geometry proves are outside the canvas.
  if(item.zoom||Object.values(item.keyframes??{}).some(keys=>keys?.length))return true;
  const transform=effectivePreviewTransform(item,item.startFrame);
  const {corners}=previewCandidateGeometry(timeline,{item,localFrame:0,transform});
  return corners.some(({x})=>x>0)&&corners.some(({x})=>x<timeline.width)
    &&corners.some(({y})=>y>0)&&corners.some(({y})=>y<timeline.height);
}

/** Structural proof of the selected technique. Pixel-level relevance stays with preview review. */
export function teachingPictureIssues(doc:ProjectDoc,packet:TeachingPacket,bindings:SourceBindings){
  if(doc.clipMentorAnalysis?.import_origin!=='blueprint_v2')return [];
  const timeline=doc.timelines.find(t=>t.id===doc.activeTimelineId)!;
  const byId=new Map(timeline.items.map(item=>[item.id,item]));
  const visible=(item:TimelineItem)=>!timeline.tracks?.[item.track]?.hidden&&(item.transform?.opacity??1)>0;
  const minFrames=Math.max(1,Math.round(timeline.fps*.4));
  let dynamicGroups = 0;
  return packet.units.flatMap(unit=>{
    const technique=emphasis(unit);
    if(!technique)return [];
    const narration=new Set(unit.lines.map(line=>line.narration_ms));
    const voiceAssets=new Set(doc.assets.filter(asset=>asset.kind==='audio'
      && narration.has((asset.props?.generation as {text:string}|undefined)?.text??'')).map(asset=>asset.id));
    const groupVoices=timeline.items.filter(item=>item.kind==='audio'&&voiceAssets.has(item.sourceAssetId??'')&&visible(item));
    const illustrates=(item:TimelineItem)=>groupVoices.some(voice=>
      overlapFrames(voice,item)>=minFrames);
    const pictures=bindings.filter(binding=>binding.unit_id===unit.unit_id&&binding.phase==='explanation').flatMap(binding=>{
      const item=byId.get(binding.item_id);
      return item&&visible(item)&&canAppearOnCanvas(timeline,item)&&illustrates(item)?[{item,source:binding.source_range_seconds}]:[];
    });
    const stills=pictures.filter(({item})=>item.kind==='image');
    const sourceStarts=new Set(pictures.map(({source})=>Math.round(source[0]*timeline.fps)));
    const split=pictures.some(({item:a,source},i)=>pictures.slice(i+1).some(({item:b,source:other})=>
      source[0]!==other[0]&&a.track!==b.track
      && overlapFrames(a,b)>=minFrames
      && ((a.transform?.x??0)!==(b.transform?.x??0)||(a.transform?.y??0)!==(b.transform?.y??0))));
    const issues: Array<{code:string;id:string;targets:string[]}> = [];
    const labelsOnScreen: TimelineItem[] = [];
    for(const line of unit.lines){
      const assetIds=new Set(doc.assets.filter(asset=>asset.kind==='audio'
        && (asset.props?.generation as {text?:unknown}|undefined)?.text===line.narration_ms).map(asset=>asset.id));
      const voices=timeline.items.filter(item=>item.kind==='audio'&&assetIds.has(item.sourceAssetId??'')&&visible(item));
      const callouts=timeline.items.filter(item=>item.kind==='text'&&visible(item)&&canAppearOnCanvas(timeline,item)
        && item.track!==productionCaptionTrack&&item.props?.placement!=='top_strip'
        && voices.some(voice=>item.startFrame>=voice.startFrame&&end(item)<=end(voice))
        && item.durationInFrames>=minFrames && line.labels.some(label => flat(label) === flat(item.props?.text)));
      labelsOnScreen.push(...callouts);
      const labels=new Set(callouts.map(item=>flat(item.props?.text)));
      const missing=line.labels.filter(label=>!labels.has(flat(label)));
      if(missing.length)issues.push({code:'teaching_callout_missing',id:line.line_id,targets:missing});
    }
    const spans = [...new Set(labelsOnScreen)].sort((a,b)=>a.startFrame-b.startFrame);
    if (spans.some((item,index)=>index>0 && item.startFrame<end(spans[index-1]))) {
      issues.push({code:'teaching_callout_overlap',id:unit.unit_id,targets:unit.lines.flatMap(line=>line.labels)});
    }
    let implemented: boolean;
    switch (technique) {
      case 'freeze_overlay': implemented = stills.length > 0; break;
      case 'closeup_focus': implemented = stills.length > 0 || pictures.some(({item}) => zoomed(item)); break;
      case 'split_compare': implemented = split; break;
      case 'action_steps': {
        if (sourceStarts.size >= 2 && stills.length > 0) {
          implemented = true;
          break;
        }
        const shot = pictures.length === 1 ? pictures[0].item : undefined;
        if (!shot || shot.kind !== 'video' || shot.durationInFrames > 6 * timeline.fps) {
          implemented = false;
          break;
        }
        const required = Math.min(shot.durationInFrames, Math.max(minFrames, Math.round(shot.durationInFrames * 0.5)));
        const covered = spans.reduce((total, label) => total + overlapFrames(shot, label), 0);
        implemented = covered >= required;
        if (implemented) {
          dynamicGroups++;
          implemented = dynamicGroups <= 2;
        }
        break;
      }
    }
    if (!implemented) issues.push({code:'teaching_picture_technique_missing',id:unit.unit_id,targets:[technique]});
    return issues;
  });
}

export function hasMobileTeaching(doc:ProjectDoc,packet:TeachingPacket){
  return doc.clipMentorAnalysis?.import_origin==='blueprint_v2'
    && (packet.units.some(emphasis)
      || !!doc.timelines.find(t=>t.id===doc.activeTimelineId)?.tracks?.[productionCaptionTrack]);
}

export async function verifyTeachingEdit(
 doc:ProjectDoc,packet:TeachingPacket,bindings:SourceBindings,measured:MeasuredVoice[],frozenPaintThrough?:number,
){
  if(!hasMobileTeaching(doc,packet))return;
  const timeline=doc.timelines.find(t=>t.id===doc.activeTimelineId)!;
  const plans=await readMobileCaptionPlans(doc,packet,measured);
  const issues=[...mobileCaptionIssues(timeline,plans,frozenPaintThrough),...teachingPictureIssues(doc,packet,bindings)];
  if(issues.length)throw Error('Actual sequence mapping incomplete: '+JSON.stringify(issues).slice(0,1600));
  return {status:'matches' as const,scope:'native_caption_cards',card_count:plans.reduce((n,line)=>n+line.caption_cards.length,0)};
}
