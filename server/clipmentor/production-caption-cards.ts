import {teachingCaptionLines} from '../../src/clipmentor/teaching-caption-cards';
import type {TeachingPacket} from '../../src/clipmentor/production-gate';
import {captionTrackEntries,timelineTrackIds,type ProjectDoc,type Timeline,type TimelineItem} from '../../src/editor/types';
import {visibleVisualFrameRect} from '../../src/editor/visualFrameGeometry';
import {resolveCaptionWords} from '../../src/captions/resolve';
import {createSpeechAnchorReader,type SpeechAnchors} from './word-anchors';
import {isNativeTextTopStrip} from '../../shared/native-text-style';

export type CaptionCard = {text: string; start_seconds: number; end_seconds: number};
export const productionCaptionTrack = 'clipmentor-mobile-captions';
export const timelineTextKey = (text: unknown) => typeof text === 'string' ? text.replace(/\s+/gu,' ').trim() : '';

export function teachingLabelStyle(scale:number){
  const edge=Math.max(1,Math.round(2*scale));
  const shadow=`0 ${Math.round(3*scale)}px ${Math.round(10*scale)}px rgba(0,0,0,0.65)`;
  return {align:'center',fontSize:Math.round(30*scale),fontWeight:700,color:'#FFF4CC',
    backgroundOpacity:0,paddingX:Math.round(28*scale),textShadow:`${outlineShadow(edge)}, ${shadow}`};
}

/** Times are relative to the measured voice, never an inferred word clock. */
export function captionCardTiming(pages: string[], duration: number, anchors?: SpeechAnchors): CaptionCard[] {
  if (anchors?.status === 'ready' && anchors.caption_anchors.length === pages.length) {
    const measured = anchors.caption_anchors.flatMap((anchor, index) => anchor.status === 'ready'
      && anchor.text === pages[index] && anchor.start_seconds >= 0
      && anchor.end_seconds > anchor.start_seconds && anchor.end_seconds <= duration ? [anchor] : []);
    if (measured.length === pages.length
      && measured.every((anchor,index) => index === 0 || anchor.start_seconds >= measured[index-1].end_seconds)) {
      return measured.map(({text,start_seconds,end_seconds}) => ({text,start_seconds,end_seconds}));
    }
  }
  const weights = pages.map(text => Array.from(timelineTextKey(text)).length);
  const total = weights.reduce((sum,n) => sum+n,0);
  let elapsed = 0, weight = 0;
  return pages.map((text,index) => {
    weight += weights[index];
    const end = index === pages.length-1 ? duration : duration*weight/total;
    const card = {text,start_seconds:elapsed,end_seconds:end};
    elapsed = end;
    return card;
  });
}

export type PlannedCards = {
  line_id: string; assetId: string; text: string; durationSeconds: number; caption_cards: CaptionCard[];
  approvedCaptions: string[]; labels: string[]; y?: number;
};

const captionOutline = (width:number) => Math.max(1,Math.round(2*width/720));

export function plannedCaptionCardY(doc:ProjectDoc,packet:TeachingPacket,lineId:string) {
  const section=packet.delivery_sections?.find(s=>s.section_id==='new_contact' && s.line.line_id===lineId);
  if(section?.picture.layout?.kind!=='recruitment_card')return 25;
  const timeline=doc.timelines.find(t=>t.id===doc.activeTimelineId)!;
  const poster=doc.assets.find(a=>a.id===section.picture.asset_id);
  if(!poster?.width || !poster.height)return 25;
  const rect=visibleVisualFrameRect(timeline,{width:poster.width,height:poster.height},timeline.fit??'contain');
  const gap=timeline.height-rect.y-rect.height;
  const {fontSize}=captionCardStyle(timeline.width);
  const outline=captionOutline(timeline.width);
  // Transform y is a percentage from canvas centre. Fit both lines and the outline in the margin.
  if(gap<2*(fontSize*1.2+outline))return 25;
  return 50-50*gap/timeline.height;
}

export async function readMobileCaptionPlans(doc:ProjectDoc,packet:TeachingPacket,measured:Array<{
  lineId:string; assetId:string; durationSeconds:number;
}>):Promise<PlannedCards[]> {
  const timeline=doc.timelines.find(t=>t.id===doc.activeTimelineId)!;
  const lines=[...packet.units.flatMap(unit=>unit.lines),...(packet.delivery_sections??[]).map(section=>section.line)];
  const readAnchors=createSpeechAnchorReader();
  return Promise.all(measured.map(async ({lineId,assetId,durationSeconds})=>{
    const line=lines.find(entry=>entry.line_id===lineId)!;
    const pages=teachingCaptionLines(line.narration_ms);
    const asset=doc.assets.find(entry=>entry.id===assetId)!;
    const anchors=await readAnchors(asset,line.narration_ms,durationSeconds,timeline,pages);
    return {line_id:lineId,assetId,durationSeconds,text:line.narration_ms,y:plannedCaptionCardY(doc,packet,lineId),
      caption_cards:captionCardTiming(pages,durationSeconds,anchors),approvedCaptions:line.caption_lines,labels:line.labels};
  }));
}

export function measuredVoiceItem(timeline: Timeline, assetId: string) {
  const voices = timeline.items.filter(i => i.kind === 'audio' && i.sourceAssetId === assetId
    && !timeline.tracks?.[i.track]?.hidden && !timeline.tracks?.[i.track]?.muted && (i.volume ?? 1) > 0);
  return voices.length === 1 ? voices[0] : undefined;
}

function lineCardFrames(timeline: Timeline, voice: TimelineItem, line: PlannedCards) {
  const count = line.caption_cards.length;
  if (voice.durationInFrames < count) throw Error('production_caption_window_too_short:'+line.line_id);
  let afterPrevious = 0;
  return line.caption_cards.map((card,index) => {
    // Round each measured interval to the output clock, reserving one frame
    // for every remaining card even if a reported word interval is sub-frame.
    const latestEnd = voice.durationInFrames - (count - index - 1);
    const desiredStart = Math.round(card.start_seconds * timeline.fps);
    const desiredEnd = card.end_seconds === line.durationSeconds ? voice.durationInFrames
      : Math.round(card.end_seconds * timeline.fps);
    const start = Math.min(latestEnd - 1, Math.max(afterPrevious, desiredStart));
    const end = Math.min(latestEnd, Math.max(start + 1, desiredEnd));
    afterPrevious = end;
    return {startFrame:voice.startFrame+start,durationInFrames:end-start};
  });
}

function narrationText(text: string, line: PlannedCards) {
  return !!text && (line.approvedCaptions.some(caption => timelineTextKey(caption) === text)
    || ` ${timelineTextKey(line.text)} `.includes(` ${text} `));
}

function competingCaption(item:TimelineItem,voice:TimelineItem,line:PlannedCards){
  if(item.kind!=='text'||item.track===productionCaptionTrack||item.props?.placement==='top_strip'
    ||item.startFrame>=voice.startFrame+voice.durationInFrames||item.startFrame+item.durationInFrames<=voice.startFrame)
    return false;
  const text=timelineTextKey(item.props?.text);
  return !line.labels.some(label=>timelineTextKey(label)===text)&&narrationText(text,line);
}

function outlineShadow(edge: number) {
  const offsets = [
    [-edge, 0], [edge, 0], [0, -edge], [0, edge],
    [-edge, -edge], [edge, -edge], [-edge, edge], [edge, edge],
  ];
  return offsets.map(([x, y]) => `${x}px ${y}px 0 #000`).join(', ');
}

function captionCardStyle(canvasWidth: number) {
  const scale = canvasWidth / 720;
  return {
    align: 'center', fontSize: Math.round(36 * scale), fontWeight: 700, color: '#FFFFFF',
    backgroundOpacity: 0, paddingX: Math.round(42 * scale),
    textShadow: outlineShadow(captionOutline(canvasWidth)),
  };
}

function sameCaptionCard(
  item: TimelineItem, card: CaptionCard, frames: ReturnType<typeof lineCardFrames>[number],
  timeline: Timeline, frozenPaint: boolean, y: number,
) {
  const props=item.props;
  const transform=item.transform;
  const {backgroundOpacity,textShadow,...typography}=captionCardStyle(timeline.width);
  return item.kind==='text' && item.startFrame===frames.startFrame && item.durationInFrames===frames.durationInFrames
    && card.text.split('\n').length<=2 && Array.from(card.text).length<=48
    && item.width===timeline.width && item.height===timeline.height && !item.zoom
    && !isNativeTextTopStrip(props)
    && transform?.y===y && !transform.x && !transform.rotation && !transform.crop
    && [transform.scale,transform.scaleX,transform.scaleY,transform.opacity].every(value=>value===undefined||value===1)
    && !Object.values(item.keyframes??{}).some(frames=>frames?.length)
    && props?.text===card.text
    && Object.entries(typography).every(([key,value])=>props[key]===value)
    && (frozenPaint || props.backgroundOpacity===backgroundOpacity && props.textShadow===textShadow);
}

/** Compare each saved text instance to the same frame schedule used to place it. */
export function mobileCaptionIssues(timeline: Timeline, lines: PlannedCards[], frozenPaintThrough = 0) {
  const saved=timeline.items.filter(item=>item.track===productionCaptionTrack);
  const issues:{code:string;id:string}[]=[];
  const expected=new Set<string>();
  const nativeWords=captionTrackEntries(timeline).flatMap(({id,captions})=>
    captions?.enabled&&!timeline.tracks?.[id]?.hidden?resolveCaptionWords(captions,timeline.items,timeline.fps):[]);
  for(const line of lines){
    const voice=measuredVoiceItem(timeline,line.assetId);
    if(!voice){
      issues.push({code:'mobile_caption_voice_missing_or_ambiguous',id:line.line_id});
      continue;
    }
    const frames=lineCardFrames(timeline,voice,line);
    const frozenPaint=voice.startFrame+voice.durationInFrames<=frozenPaintThrough;
    for(const [index,card] of line.caption_cards.entries()){
      const id='clipmentor-caption-'+line.line_id+'-'+index;
      expected.add(id);
      const item=saved.find(entry=>entry.id===id);
      if(!item || !sameCaptionCard(item,card,frames[index],timeline,frozenPaint,line.y??25))
        issues.push({code:'mobile_caption_card_mismatch',id});
    }
    for(const item of timeline.items)
      if(!timeline.tracks?.[item.track]?.hidden&&(item.transform?.opacity??1)>0&&competingCaption(item,voice,line))
        issues.push({code:'mobile_caption_duplicate',id:item.id});
    const from=voice.startFrame/timeline.fps*1000;
    const to=(voice.startFrame+voice.durationInFrames)/timeline.fps*1000;
    if(nativeWords.some(word=>word.start<to&&word.end>from))
      issues.push({code:'mobile_caption_second_lane',id:line.line_id});
  }
  const lanes=captionTrackEntries(timeline);
  const captionsOff=timeline.captionsHidden===true
    ||timeline.captionsHidden===undefined&&lanes.length>0&&lanes.every(entry=>!entry.captions?.enabled);
  if(saved.length!==expected.size||timeline.tracks?.[productionCaptionTrack]?.hidden||captionsOff)
    issues.push({code:'mobile_caption_track_mismatch',id:productionCaptionTrack});
  return issues;
}

/** Place exact frames on a dedicated native text track after the edit has placed the voice. */
export function applyProductionCaptionCards(doc: ProjectDoc, lines: PlannedCards[], editableFrom = 0): ProjectDoc {
  const timeline = doc.timelines.find(t => t.id === doc.activeTimelineId)!;
  const track = productionCaptionTrack;
  const existing = timeline.tracks?.[track];
  if (existing && (existing.kind !== 'video' || existing.name !== 'Mobile captions' || existing.hidden))
    throw Error('production_caption_track_conflict');
  const replaced = new Set<string>();
  const callouts = new Set<string>();
  const cards: TimelineItem[] = [];
  const scale = timeline.width / 720;
  const style = captionCardStyle(timeline.width);
  for (const line of lines) {
    const voice = measuredVoiceItem(timeline,line.assetId);
    if (!voice || voice.startFrame < editableFrom) continue;
    const end = voice.startFrame + voice.durationInFrames;
    const labels = new Set(line.labels.map(timelineTextKey));
    for (const item of timeline.items) {
      if (item.kind !== 'text' || item.startFrame < editableFrom || item.props?.placement === 'top_strip'
        || item.startFrame >= end || item.startFrame + item.durationInFrames <= voice.startFrame) continue;
      const text = timelineTextKey(item.props?.text);
      if (labels.has(text)) callouts.add(item.id);
      else if (competingCaption(item,voice,line)) replaced.add(item.id);
    }
    if (timelineTextKey(line.caption_cards.map(card => card.text).join(' ')) !== timelineTextKey(line.text))
      throw Error('production_caption_text_mismatch:'+line.line_id);
    const frames=lineCardFrames(timeline,voice,line);
    for (const [index, card] of line.caption_cards.entries()) {
      cards.push({
        id:'clipmentor-caption-'+line.line_id+'-'+index, kind:'text', name:card.text, track,
        ...frames[index],
        width:timeline.width,height:timeline.height,transform:{y:line.y??25},
        props:{text:card.text,...style},
      });
    }
  }
  if (!cards.length) return doc;
  const pending=new Map(cards.map(card=>[card.id,card]));
  const items = timeline.items.flatMap(item => {
    if (item.startFrame < editableFrom) return [item];
    if (item.track === track) {
      const card=pending.get(item.id);
      pending.delete(item.id);
      return card?[card]:[];
    }
    if (replaced.has(item.id)) return [];
    if (!callouts.has(item.id)) return [item];
    const {boxMode,backgroundColor,borderRadius,paddingY,shadow,...props}=item.props??{};
    return [{...item,width:timeline.width,height:timeline.height,
      transform:item.transform===undefined?{y:-38}:item.transform,
      props:{...props,...teachingLabelStyle(scale)}}];
  });
  const updated = {...timeline,captionsHidden:false,items:[...items,...pending.values()],
    ...(!existing?{tracks:{...timeline.tracks,[track]:{name:'Mobile captions',kind:'video' as const}},
      trackOrder:[track,...timelineTrackIds(timeline).filter(id=>id!==track)]}:{})};
  return {...doc,timelines:doc.timelines.map(t=>t===timeline?updated:t)};
}
