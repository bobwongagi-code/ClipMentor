import {teachingCaptionLines} from '../../src/clipmentor/teaching-caption-cards';
import type {ProjectDoc, TimelineItem} from '../../src/editor/types';
import type {SpeechAnchors} from './word-anchors';

export type CaptionCard = {text: string; start_seconds: number; end_seconds: number};
export const productionCaptionTrack = 'clipmentor-mobile-captions';
const flat = (text: string) => text.replace(/\s+/gu,' ').trim();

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
  const weights = pages.map(text => Array.from(flat(text)).length);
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

type PlannedCards = {
  line_id: string; assetId: string; text: string; durationSeconds: number; caption_cards: CaptionCard[];
  approvedCaptions: string[]; labels: string[];
};

/** Place exact frames on a dedicated native text track after the edit has placed the voice. */
export function applyProductionCaptionCards(doc: ProjectDoc, lines: PlannedCards[]): ProjectDoc {
  const timeline = doc.timelines.find(t => t.id === doc.activeTimelineId)!;
  const track = productionCaptionTrack;
  const existing = timeline.tracks?.[track];
  if (existing && (existing.kind !== 'video' || existing.name !== 'Mobile captions' || existing.hidden))
    throw Error('production_caption_track_conflict');
  const replaced = new Set<string>();
  const callouts = new Set<string>();
  const cards: TimelineItem[] = [];
  const scale = timeline.width / 720;
  for (const line of lines) {
    const voices = timeline.items.filter(i => i.kind === 'audio' && i.sourceAssetId === line.assetId
      && !timeline.tracks?.[i.track]?.hidden && !timeline.tracks?.[i.track]?.muted
      && (i.volume ?? 1) > 0);
    if (voices.length !== 1) continue; // The existing execution gate reports the missing or ambiguous voice.
    const voice = voices[0];
    const end = voice.startFrame + voice.durationInFrames;
    const captionTexts = new Set([line.text,...line.approvedCaptions,...teachingCaptionLines(line.text)].map(flat));
    const labels = new Set(line.labels.map(flat));
    for (const item of timeline.items) {
      if (item.kind !== 'text' || item.props?.placement === 'top_strip'
        || item.startFrame >= end || item.startFrame + item.durationInFrames <= voice.startFrame) continue;
      const text = typeof item.props?.text === 'string' ? flat(item.props.text) : '';
      if (labels.has(text)) callouts.add(item.id);
      else if (captionTexts.has(text)) replaced.add(item.id);
    }
    if (flat(line.caption_cards.map(card => card.text).join(' ')) !== flat(line.text))
      throw Error('production_caption_text_mismatch:'+line.line_id);
    for (const [index, card] of line.caption_cards.entries()) {
      const start = Math.round(card.start_seconds*timeline.fps);
      const stop = card.end_seconds === line.durationSeconds
        ? voice.durationInFrames : Math.min(voice.durationInFrames,Math.round(card.end_seconds*timeline.fps));
      if (stop <= start) throw Error('production_caption_window_too_short:'+line.line_id);
      cards.push({
        id:'clipmentor-caption-'+line.line_id+'-'+index, kind:'text', name:card.text, track,
        startFrame:voice.startFrame+start, durationInFrames:stop-start,
        width:timeline.width,height:timeline.height,transform:{y:25},
        props:{text:card.text,align:'center',fontSize:Math.round(36*scale),fontWeight:700,color:'#FFFFFF',
          backgroundColor:'#121212',backgroundOpacity:.82,paddingX:Math.round(42*scale)},
      });
    }
  }
  if (!cards.length) return doc;
  const items = timeline.items.filter(item => item.track !== track && !replaced.has(item.id)).map(item => {
    if (!callouts.has(item.id)) return item;
    return {...item,width:timeline.width,height:timeline.height,transform:{y:11},
      props:{...item.props,align:'center',fontSize:Math.round(34*scale),fontWeight:700,color:'#211A08',
        backgroundColor:'#FFD861',backgroundOpacity:1,paddingX:Math.round(135*scale),shadow:0}};
  });
  const updated = {...timeline,items:[...items,...cards],tracks:{...timeline.tracks,[track]:{name:'Mobile captions',kind:'video' as const}},
    trackOrder:[track,...(timeline.trackOrder??Object.keys(timeline.tracks??{})).filter(id=>id!==track)]};
  return {...doc,timelines:doc.timelines.map(t=>t===timeline?updated:t)};
}
