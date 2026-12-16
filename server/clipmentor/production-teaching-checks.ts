import type {TeachingPacket} from '../../src/clipmentor/production-gate';
import type {checkSourceBreakdown} from '../../src/clipmentor/source-breakdown';
import type {ProjectDoc,Timeline,TimelineItem} from '../../src/editor/types';
import {effectivePreviewTransform,previewCandidateGeometry} from '../../src/components/preview/previewTransform';
import {measuredVoiceItem,mobileCaptionIssues,productionCaptionTrack,readMobileCaptionPlans,timelineTextKey} from './production-caption-cards';

type SourceBindings=ReturnType<typeof checkSourceBreakdown>['bindings'];
type MeasuredVoice={lineId:string;assetId:string;durationSeconds:number};
const techniques=['freeze_overlay','action_steps','closeup_focus','split_compare'] as const;
const end=(item:TimelineItem)=>item.startFrame+item.durationInFrames;
const overlapFrames = (a: TimelineItem, b: TimelineItem) =>
  Math.max(0, Math.min(end(a), end(b)) - Math.max(a.startFrame, b.startFrame));

export function emphasis(unit:TeachingPacket['units'][number]){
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

export function motionLabelCoverage(shot:TimelineItem,labels:Iterable<TimelineItem>,fps:number){
  const required=Math.min(shot.durationInFrames,Math.max(1,Math.round(fps*.4),Math.round(shot.durationInFrames*.5)));
  let covered=0;
  for(const label of labels)covered+=overlapFrames(shot,label);
  return covered>=required;
}

/** Structural proof of the selected technique. Pixel-level relevance stays with preview review. */
export function teachingPictureIssues(doc:ProjectDoc,packet:TeachingPacket,bindings:SourceBindings,
  voiceBindings: ReadonlyArray<{line_id:string; assetId:string}>){
  if(doc.clipMentorAnalysis?.import_origin!=='blueprint_v2')return [];
  const timeline=doc.timelines.find(t=>t.id===doc.activeTimelineId)!;
  const byId=new Map(timeline.items.map(item=>[item.id,item]));
  const visible=(item:TimelineItem)=>!timeline.tracks?.[item.track]?.hidden&&(item.transform?.opacity??1)>0;
  const minFrames=Math.max(1,Math.round(timeline.fps*.4));
  const byLine = new Map(voiceBindings.map(binding =>
    [binding.line_id, measuredVoiceItem(timeline,binding.assetId)] as const));
  const approvedLabels = new Set(packet.units.flatMap(unit => unit.lines.flatMap(line => line.labels.map(timelineTextKey))));
  const callouts = timeline.items.filter(item => item.kind === 'text' && item.track !== productionCaptionTrack
    && item.props?.placement !== 'top_strip' && approvedLabels.has(timelineTextKey(item.props?.text))
    && visible(item) && canAppearOnCanvas(timeline,item)).sort((a,b) => a.startFrame-b.startFrame);
  let dynamicGroups = 0;
  return packet.units.flatMap(unit=>{
    const technique=emphasis(unit);
    if(!technique)return [];
    const groupVoices = unit.lines.flatMap(line => byLine.get(line.line_id) ?? []);
    const illustrates=(item:TimelineItem)=>groupVoices.some(voice=>
      overlapFrames(voice,item)>=minFrames);
    const pictures=bindings.filter(binding=>binding.unit_id===unit.unit_id&&binding.phase==='explanation').flatMap(binding=>{
      const item=byId.get(binding.item_id);
      return item&&visible(item)&&canAppearOnCanvas(timeline,item)&&illustrates(item)?[{item,source:binding.source_range_seconds}]:[];
    });
    const stills=pictures.filter(({item})=>item.kind==='image');
    const split=pictures.some(({item:a,source},i)=>pictures.slice(i+1).some(({item:b,source:other})=>
      source[0]!==other[0]&&a.track!==b.track
      && overlapFrames(a,b)>=minFrames
      && ((a.transform?.x??0)!==(b.transform?.x??0)||(a.transform?.y??0)!==(b.transform?.y??0))));
    const issues: Array<{code:string;id:string;targets:string[]}> = [];
    const spans = new Set<TimelineItem>();
    for(const line of unit.lines){
      const voice = byLine.get(line.line_id);
      const expected = new Set(line.labels.map(timelineTextKey));
      const located = callouts.filter(item => voice && item.startFrame >= voice.startFrame && end(item) <= end(voice)
        && item.durationInFrames >= minFrames && expected.has(timelineTextKey(item.props?.text)));
      for (const item of located) spans.add(item);
      const labels = new Set(located.map(item => timelineTextKey(item.props?.text)));
      const missing=line.labels.filter(label=>!labels.has(timelineTextKey(label)));
      if(missing.length)issues.push({code:'teaching_callout_missing',id:line.line_id,targets:missing});
    }
    const overlaps = groupVoices.some(voice => {
      const shown = callouts.filter(item => overlapFrames(item,voice) > 0);
      return shown.some((item,index) => index > 0 && item.startFrame < end(shown[index-1]));
    });
    if (overlaps) {
      issues.push({code:'teaching_callout_overlap',id:unit.unit_id,targets:unit.lines.flatMap(line=>line.labels)});
    }
    let implemented: boolean;
    switch (technique) {
      case 'freeze_overlay': implemented = stills.length > 0; break;
      case 'closeup_focus': implemented = stills.length > 0 || pictures.some(({item}) => zoomed(item)); break;
      case 'split_compare': implemented = split; break;
      case 'action_steps': {
        const motion = pictures.filter(({item}) => item.kind === 'video');
        if (motion.length === 0) {
          implemented = new Set(stills.map(({source}) => Math.round(source[0] * timeline.fps))).size >= 2;
          break;
        }
        const shot = motion[0].item;
        if (motion.length !== 1 || shot.durationInFrames > 6 * timeline.fps) {
          implemented = false;
          break;
        }
        implemented = motionLabelCoverage(shot,spans,timeline.fps);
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
  const issues=[...mobileCaptionIssues(timeline,plans,frozenPaintThrough),...teachingPictureIssues(doc,packet,bindings,plans)];
  if(issues.length)throw Error('Actual sequence mapping incomplete: '+JSON.stringify(issues).slice(0,1600));
  return {status:'matches' as const,scope:'native_caption_cards',card_count:plans.reduce((n,line)=>n+line.caption_cards.length,0)};
}
