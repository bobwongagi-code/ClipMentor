import type {AnalysisEvidence, ClipMentorAnalysis} from '../../src/clipmentor/analysis';
import type {ProjectDoc} from '../../src/editor/types';
import {storyboardEvidenceInRow, validateCreatorDocument, type CreatorStoryboardDocument} from './creator-storyboard-document';
import {createPanelStoryboard, preparePanelPartnerCard} from './production-panel-delivery';
import type {ProductionTask} from './production-types';
import type {V2SourceDossier} from './v2-source-dossier';
import type {V2Window} from './v2-source-sentences';

const frameDescription = (seconds: number) => 'Bingkai rakaman asal pada ' + seconds.toFixed(2) + ' saat.';
const storyboardSpeechLimit = 220;

function quoteForStoryboard(text: string) {
  if (text.length <= storyboardSpeechLimit) return text;
  const prefix = text.slice(0, storyboardSpeechLimit);
  const lastSpace = prefix.lastIndexOf(' ');
  return (lastSpace > 0 ? prefix.slice(0, lastSpace) : prefix) + '…';
}

function storyboardRows(source: ClipMentorAnalysis['source'], dossier: V2SourceDossier) {
  const {duration_seconds: duration, fps, asset_id: sourceId} = source;
  const frames = [...new Set(dossier.frames.map(item => item.frame))]
    .filter(frame => Number.isSafeInteger(frame) && frame >= 0 && frame / fps < duration)
    .sort((a, b) => a - b);
  if (!frames.length) throw Error('storyboard_document_v2_frames_missing');

  const claims = dossier.sentences.map(({id, text, window}): AnalysisEvidence => ({
    evidence_id: 'V2-storyboard-' + id, kind: 'original_claim', status: 'source_asr_not_listening_verified',
    text, source_ids: [sourceId], source_range_seconds: window, supporting_evidence_ids: [],
    provenance: 'Fun-ASR · 原片说法',
  }));
  const count = Math.min(24, frames.length, Math.ceil(duration / 8));
  const images: AnalysisEvidence[] = [];
  const usedClaims = new Set<string>();
  const rows: CreatorStoryboardDocument['rows'] = Array.from({length: count}, (_, index) => {
    const first = Math.floor(index * frames.length / count);
    const next = Math.floor((index + 1) * frames.length / count);
    const range: V2Window = [index === 0 ? 0 : frames[first] / fps, next === frames.length ? duration : frames[next] / fps];
    const sourceFrames = [...new Set([frames[first], frames[next - 1]])];
    const visible = sourceFrames.map(frame => {
      const seconds = frame / fps;
      const evidence: AnalysisEvidence = {
        evidence_id: 'V2-storyboard-frame-' + frame, kind: 'visible_action', status: 'structured_blueprint_observation',
        text: frameDescription(seconds), source_ids: [sourceId], source_frame: frame, time_seconds: seconds,
        source_range_seconds: [seconds, seconds], supporting_evidence_ids: [],
        observation_method: 'source_frame_contact_sheet', call_status: 'succeeded',
      };
      images.push(evidence);
      return evidence;
    });
    const inRow = claims.filter(item => storyboardEvidenceInRow(item.source_range_seconds!, range));
    const speech = inRow.find(item => item.source_range_seconds![0] >= range[0]) ?? inRow[0];
    if (speech) usedClaims.add(speech.evidence_id);
    return {
      source_range_seconds: range, source_frames: sourceFrames,
      shot_ms: visible.map(item => item.text).join(' '),
      information_ms: speech
        ? 'Petikan suara asal (Fun-ASR): “' + quoteForStoryboard(speech.text) + '”'
        : 'Tiada petikan dalam transkripsi suara asal untuk julat ini.',
      visible_evidence_ids: visible.map(item => item.evidence_id), claim_evidence_ids: speech ? [speech.evidence_id] : [],
    };
  });
  return {rows, evidence: [...images, ...claims.filter(item => usedClaims.has(item.evidence_id))]};
}

export async function prepareV2StoryboardEnding(
  doc: ProjectDoc & {clipMentorAnalysis: ClipMentorAnalysis},
  scope: NonNullable<ProductionTask['input']['panelDelivery']>, dossier: V2SourceDossier,
  signal: AbortSignal,
) {
  const analysis = doc.clipMentorAnalysis;
  const {source} = analysis;
  const {rows, evidence} = storyboardRows(source, dossier);
  const next = {...doc, clipMentorAnalysis: {...analysis, evidence: [...analysis.evidence, ...evidence]}};
  const content = validateCreatorDocument(next, {source_sha256: source.sourceContentHash, rows});
  next.assets = next.assets.map(asset => asset.id === source.asset_id
    ? {...asset, props: {...asset.props, clipmentorCreatorStoryboard: content}} : asset);
  const storyboard = await createPanelStoryboard(next, signal);
  if (storyboard) next.assets = [...next.assets.filter(asset => asset.id !== storyboard.id), storyboard];
  const card = await preparePanelPartnerCard(next, scope, signal);
  if (card) next.assets = [...next.assets.filter(asset => asset.id !== card.id), card];
  return next;
}
