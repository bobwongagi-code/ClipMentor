import type {AnalysisEvidence, ClipMentorAnalysis} from '../../src/clipmentor/analysis';
import type {ProjectDoc} from '../../src/editor/types';
import {
  creatorStoryboardTitle, v2StoryboardSpeechText,
  validateCreatorDocument, type CreatorStoryboardDocument,
} from './creator-storyboard-document';
import {createPanelStoryboard, preparePanelPartnerCard} from './production-panel-delivery';
import type {ProductionTask} from './production-types';
import type {V2SourceDossier, V2SourceFrame} from './v2-source-dossier';
import type {StoryboardFrameSample} from './storyboard-frame-samples';
import {speechOverlaps, verifiedStoryboardSpeech, type V2Sentence, type V2Window} from './v2-source-sentences';

type SampledFrame = V2SourceFrame & {sample:StoryboardFrameSample};
type StoryboardRow = {id:string; range:V2Window; frames:SampledFrame[]; sentences:V2Sentence[]; uncertain:boolean};
export type V2StoryboardPlan = readonly StoryboardRow[];
export type V2StoryboardShot = {id:string; frame_ids:string[]; shot_ms:string};
export type V2Storyboard = {rows:V2StoryboardPlan; shots:V2StoryboardShot[]};

export function planV2Storyboard(dossier: V2SourceDossier): V2StoryboardPlan {
  const {duration_seconds:duration}=dossier.transcription;
  const frames=dossier.frames.filter((frame):frame is SampledFrame=>!!frame.sample&&frame.sample.seconds>=0
    &&frame.sample.seconds<duration).sort((a,b)=>a.sample.pts-b.sample.pts);
  if (!frames.length) throw Error('storyboard_document_v2_frames_missing');
  const {sentences,unavailable}=verifiedStoryboardSpeech(dossier.transcription);
  const count = Math.min(24, frames.length, Math.ceil(duration / 8));
  const targets=Array.from({length:count-1},(_,i)=>(i+1)*duration/count);
  const safeCuts=[...sentences.map(sentence=>sentence.window[1]),...targets]
    .filter(cut=>cut>0&&cut<duration&&!sentences.some(({window:[start,end]})=>start<cut&&end>cut));
  const boundaries=[0];
  for(const target of targets){
    const start=boundaries.at(-1)!;
    const first=frames.find(({sample})=>sample.seconds>=start)!;
    const cut=safeCuts.filter(cut=>cut>first.sample.seconds&&cut<=frames.at(-1)!.sample.seconds)
      .sort((a,b)=>Math.abs(a-target)-Math.abs(b-target))[0];
    if(cut!==undefined)boundaries.push(cut);
  }
  boundaries.push(duration);
  return boundaries.slice(1).map((end,index)=>{
    const range:V2Window=[boundaries[index],end];
    const inside=frames.filter(({sample})=>sample.seconds>=range[0]&&sample.seconds<end);
    return {id:'R'+(index+1),range,frames:inside.length>1?[inside[0],inside.at(-1)!]:inside,
      sentences:sentences.filter(({window})=>window[0]>=range[0]&&window[1]<=end),
      uncertain:unavailable.some(window=>speechOverlaps(window,range))};
  });
}

function storyboardRows(source:ClipMentorAnalysis['source'], storyboard:V2Storyboard){
  const {asset_id:sourceId}=source;
  const evidence:AnalysisEvidence[]=[];
  const rows:CreatorStoryboardDocument['rows']=storyboard.rows.map(({id,range,frames,sentences,uncertain},index)=>{
    const shot=storyboard.shots[index];
    if(shot?.id!==id||shot.frame_ids.join(',')!==frames.map(frame=>frame.id).join(','))
      throw Error('storyboard_document_v2_shot_binding_changed:'+id);
    const visible=frames.map(({frame,sample:{pts,seconds,sha256}}):AnalysisEvidence=>{
      return {
        evidence_id:'V2-storyboard-frame-'+pts+'-'+sha256,kind:'visible_action',status:'structured_blueprint_observation',
        text:shot.shot_ms, source_ids: [sourceId], source_frame: frame, time_seconds: seconds,
        source_range_seconds: [seconds, seconds], supporting_evidence_ids: [],
        observation_method: 'source_frame_contact_sheet', call_status: 'succeeded',
      };
    });
    const claims=sentences.map(({id,text,window}):AnalysisEvidence=>({
      evidence_id:'V2-storyboard-'+id, kind:'original_claim', status:'source_asr_not_listening_verified',
      text,source_ids:[sourceId],source_range_seconds:window,supporting_evidence_ids:[],provenance:'Fun-ASR · 原片说法',
    }));
    evidence.push(...visible,...claims);
    return {
      source_range_seconds:range,source_frames:frames.map(frame=>frame.frame),
      source_samples:frames.map(frame=>frame.sample),shot_ms:shot.shot_ms,
      information_ms:v2StoryboardSpeechText(sentences.map(sentence=>sentence.text),uncertain),
      visible_evidence_ids:visible.map(item=>item.evidence_id),claim_evidence_ids:claims.map(item=>item.evidence_id),
    };
  });
  return {rows,evidence};
}

export async function prepareV2StoryboardEnding(
  doc: ProjectDoc & {clipMentorAnalysis: ClipMentorAnalysis},
  scope: NonNullable<ProductionTask['input']['panelDelivery']>, storyboard: V2Storyboard,
  signal: AbortSignal,
) {
  const analysis = doc.clipMentorAnalysis;
  const {source} = analysis;
  const {rows, evidence} = storyboardRows(source, storyboard);
  const next = {...doc, clipMentorAnalysis: {...analysis, evidence: [...analysis.evidence, ...evidence]}};
  const content = validateCreatorDocument(next, {source_sha256: source.sourceContentHash,
    title:creatorStoryboardTitle(analysis.product.name), rows});
  next.assets = next.assets.map(asset => asset.id === source.asset_id
    ? {...asset, props: {...asset.props, clipmentorCreatorStoryboard: content}} : asset);
  const cover = await createPanelStoryboard(next, signal);
  if (cover) next.assets = [...next.assets.filter(asset => asset.id !== cover.id), cover];
  const card = await preparePanelPartnerCard(next, scope, signal);
  if (card) next.assets = [...next.assets.filter(asset => asset.id !== card.id), card];
  return next;
}
