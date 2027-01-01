import type {AnalysisEvidence, ClipMentorAnalysis} from '../../src/clipmentor/analysis';
import type {ProjectDoc} from '../../src/editor/types';
import {
  creatorStoryboardTitle, v2StoryboardSpeechText,
  validateCreatorDocument, type CreatorStoryboardDocument,
} from './creator-storyboard-document';
import {createPanelStoryboard, preparePanelPartnerCard} from './production-panel-delivery';
import type {ProductionTask} from './production-types';
import {sameStoryboardFrameIds, type V2Storyboard} from './v2-storyboard-plan';

export function storyboardRows(source:ClipMentorAnalysis['source'], storyboard:V2Storyboard){
  const {asset_id:sourceId}=source;
  const evidence:AnalysisEvidence[]=[];
  const rows:CreatorStoryboardDocument['rows']=storyboard.rows.map(({id,range,frames,sentences,uncertain},index)=>{
    const shot=storyboard.shots[index];
    if (shot?.id !== id || !sameStoryboardFrameIds(shot.frame_ids, frames.map(frame => frame.id)))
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
