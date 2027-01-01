import {validBlueprintBinding} from '../../shared/clipmentor-blueprint-mode';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {sha256File} from '../../shared/node-content-hash';
import {handoffDigest, type OpeningComparisonCriterion} from '../../shared/clipmentor-handoff';
import type {AnalysisEvidence, AnalysisUnit, ClipMentorAnalysis} from '../../src/clipmentor/analysis';
import {
  deliverySectionsFromDoc, openingPerformanceHeadlines, type DeliverySection,
} from '../../src/clipmentor/delivery-bindings';
import {bindCopyProductionReview, checkCopyProduction, copyReviewSubject, type V2CopyAttempt, type V2ReviewIssue, type V2ReviewState} from '../../src/clipmentor/production-gate';
import type {SourceBreakdown} from '../../src/clipmentor/source-breakdown';
import type {MediaAsset, ProjectDoc} from '../../src/editor/types';
import {panelEndingEvidence, panelPartnerPicture, panelSalesEvidence, partnerStoryboardRequired} from './production-panel-delivery';
import {currentTeachingGroup, teachingCaptionLines} from './production-teaching-edits';
import type {WindowFrameRef} from './director-plan-types';
import type {ProductionTask} from './production-types';
import {v2GroupErrors, v3CalloutErrors, validateV3Ending} from './v2-copy-validation';
import type {V2Bilingual, V2Blueprint, V2Generation, V2Group, V2Revision} from './v2-blueprint-generator';
import {v2UploadPath, type V2DossierFacts} from './v2-source-dossier';
import {v2SourceSentences,type V2Window,type V2Sentence} from './v2-source-sentences';
import {isSourceTranscription} from '../../shared/clipmentor-asr';
import {bindV2VisualPlan, type V2VisualPlanBinding} from './v2-visual-plan';
import {OPENING_UNDERLAY_MIN_SECONDS, resolveCleanOpeningStart, v2OpeningQuestion} from './v2-opening';
import {v2ClaimErrors} from './v2-copy-claims';
import {sentenceThrough} from './v2-replay-end';
import {prepareV2StoryboardEnding} from './v2-storyboard';

type Source = ClipMentorAnalysis['source'];
type Line = {
  id: string; point_ids: string[]; narration_ms: string; zh: string; caption_lines: string[];
  source_seconds: V2Window; labels: string[];
};
type V2Unit = AnalysisUnit & {
  v2: Pick<V2Group, 'focus_note'|'stateAnchors'|'secondary_frame_id'|'mainline_role' | 'stage' | 'sentence_ids' | 'quote_zh' | 'frame_id' | 'visible_action' | 'claim_boundary' | 'visual_emphasis'> & {
    teachingFrames?: WindowFrameRef[];
    windowFrames?: WindowFrameRef[];
  };
  v2OpeningHook?: V2Bilingual;
  v2MainlineZh?: string;
  internal_review: {
    current_script_candidate: 'copy'; current_picture_plan: 'picture';
    copy: {lines: Line[]};
    picture: {
      script_candidate_id: 'copy'; original_playback: {mode: 'selected_cuts'; purpose: string; ranges: V2Window[]};
      source_binding: Source;
      phases: Array<{mode: 'original' | 'explanation'; source_range_seconds: V2Window; picture: string; line_id?: string}>;
      delivery_sections?: DeliverySection[];
    };
  };
};

function quoteEvidence(group: V2Group, dossier: V2DossierFacts, source: Source, unitId: string): AnalysisEvidence[] {
  const [from, stop] = group.replay_window;
  return group.sentence_ids.map((id, index) => {
    const registered = dossier.sentences.find(sentence => sentence.id === id);
    const sentence = registered && sentenceThrough(registered, stop, dossier.transcription.words, from);
    if (!sentence) throw Error('blueprint_quote_outside_replay:' + id);
    return {evidence_id: unitId + '-' + id, kind: 'original_claim', status: 'source_asr_not_listening_verified',
      text: sentence.text, ...(group.quoteMeanings?.[id]?{meaning_zh:group.quoteMeanings[id]}:index === 0 ? {meaning_zh: group.quote_zh} : {}), source_ids: [source.asset_id],
      supporting_evidence_ids: [], source_range_seconds: sentence.window, provenance: 'Fun-ASR · 原片说法'};
  });
}

// Project V2 titles into the legacy fields required by source-breakdown.ts and analysis.ts.
function legacyPointFields(title: string) {
  return {
    source: {buying_concern: title, teaching_question: title},
    importance: 'must_explain' as const,
    analysis: {buying_reason_or_function: title},
  };
}

function mapGroup(group: V2Group, index: number, dossier: V2DossierFacts, source: Source) {
  const unitId = 'U' + String(index + 1).padStart(2, '0');
  const segmentId = unitId + '-source';
  const pointId = unitId + '-point';
  const lineId = unitId + '-narration';
  const frame = dossier.frames.find(entry => entry.id === group.frame_id)!;
  const window = group.replay_window;
  const quote = quoteEvidence(group, dossier, source, unitId);
  const visible: AnalysisEvidence = {
    evidence_id: unitId + '-frame', kind: 'visible_action', status: 'structured_blueprint_observation',
    text: group.visible_action, time_seconds: frame.seconds, source_frame: frame.frame, source_ids: [source.asset_id],
    source_range_seconds: [frame.seconds, frame.seconds], supporting_evidence_ids: [],
    observation_method: 'source_frame_contact_sheet', call_status: 'succeeded',
  };
  const evidence = [visible, ...quote];
  const segment: SourceBreakdown['segments'][number] = {
    segment_id: segmentId, source_range_seconds: window, visible_evidence_ids: [visible.evidence_id],
    claim_evidence_ids: quote.map(entry => entry.evidence_id), interpretation_evidence_ids: [], unknowns: group.claim_boundary?[group.claim_boundary]:[],
  };
  const legacy = legacyPointFields(group.design_why_zh);
  const point: SourceBreakdown['points'][number] = {
    point_id: pointId, segment_ids: [segmentId], ...legacy.source,
    filming_conditions: [group.visible_action], role: 'primary', importance: legacy.importance,
  };
  const sourceUnit: SourceBreakdown['units'][number] = {
    unit_id: unitId, original_segment_ids: [segmentId], original_source_ranges: [window], explanation_segment_ids: [segmentId],
    coverage: [{point_id: pointId, treatment: 'explain'}], revisits: [], revisit_purpose: '回看该组原片，说明动作如何承接原声。',
  };
  const analysisPoint: ClipMentorAnalysis['points'][number] = {
    point_id: pointId, unit_id: unitId, source_range_seconds: window, ...legacy.analysis,
    filming_conditions: [group.visible_action], evidence_ids: evidence.map(entry => entry.evidence_id),
    uncertainties: group.claim_boundary?[group.claim_boundary]:[], required: true, explanation_priority: 'primary', status: 'planned',
    review_status: 'pending', provenance: 'blueprint_v2',
  };
  const inWindow = dossier.frames.filter(f => f.seconds >= window[0] && f.seconds < window[1])
    .map(({id, seconds}) => ({id, seconds}));
  const named = new Set([group.frame_id, ...(group.visual_emphasis.detail.match(/F\d+/gu) ?? [])]);
  const v2: V2Unit['v2'] = {stage: group.stage, sentence_ids: group.sentence_ids, quote_zh: group.quote_zh,
    frame_id: group.frame_id, visible_action: group.visible_action, claim_boundary: group.claim_boundary,
    ...(group.mainline_role!==undefined ? {mainline_role:group.mainline_role} : {}),
    ...(group.stateAnchors?{stateAnchors:group.stateAnchors,focus_note:group.focus_note}:{}),
    ...(group.secondary_frame_id?{secondary_frame_id:group.secondary_frame_id}:{}),
    visual_emphasis: group.visual_emphasis,
    teachingFrames: inWindow.filter(f => named.has(f.id)),
    windowFrames: [...new Map(inWindow.map(f => [f.id, f])).values()].sort((a, b) => a.seconds - b.seconds),
  };
  const unit: V2Unit = {unit_id: unitId, intent_zh: group.design_why_zh, point_ids: [pointId], line_guidance: group.claim_boundary||group.mainline_role||group.design_why_zh, v2,
    internal_review: {current_script_candidate: 'copy', current_picture_plan: 'picture',
      copy: {lines: [{id: lineId, point_ids: [pointId], narration_ms: group.narration_ms,
        zh: group.narration_zh, caption_lines: teachingCaptionLines(group.narration_ms), labels: group.callout_labels, source_seconds: window}]},
      picture: {script_candidate_id: 'copy', source_binding: source,
        original_playback: {mode: 'selected_cuts', purpose: '回放原声及对应动作', ranges: [window]},
        phases: [{mode: 'original', source_range_seconds: window, picture: group.visible_action},
          {mode: 'explanation', line_id: lineId, source_range_seconds: window,
            picture: group.visual_emphasis.technique + ' · ' + group.visual_emphasis.detail}]},
    },
  };
  return {evidence, segment, point, sourceUnit, analysisPoint, unit};
}

type PictureAsset = Pick<DeliverySection['picture'], 'asset_id' | 'src' | 'sha256'>;
async function imageBinding(doc: ProjectDoc, id: string, expected: string): Promise<PictureAsset> {
  const image = doc.assets.find(asset => asset.id === id && asset.kind === 'image');
  if (!image || image.sourceContentHash !== expected) throw Error('blueprint_image_binding:' + id);
  const path = v2UploadPath(image);
  if (await sha256File(path) !== expected) throw Error('blueprint_image_hash_changed:' + id);
  const {width, height, pages} = await sharp(path).metadata();
  if (!width || !height || (pages ?? 1) !== 1) throw Error('blueprint_still_image_required:' + id);
  return {asset_id: id, src: image.src, sha256: expected};
}

export async function readV2Bookends(doc:ProjectDoc, scope:NonNullable<ProductionTask['input']['panelDelivery']>,
  metrics:V2DossierFacts['metrics'], signal:AbortSignal) {
  signal.throwIfAborted();
  const product=await imageBinding(doc,scope.productAssetId,scope.productAssetHash);
  let sales:PictureAsset|undefined;
  if (metrics) {
    signal.throwIfAborted();
    if (!scope.salesAssetId || !scope.salesAssetHash) throw Error('blueprint_opening_metrics_unbound');
    sales=await imageBinding(doc,scope.salesAssetId,scope.salesAssetHash);
  }
  signal.throwIfAborted();
  const poster=scope.audience==='existing_partner' ? undefined : await imageBinding(doc,scope.ctaAssetId,scope.ctaAssetHash);
  return {product,sales,poster};
}
type Bookends=Awaited<ReturnType<typeof readV2Bookends>>;

async function buildV2Delivery(doc: ProjectDoc, task: ProductionTask, source: MediaAsset, dossier: V2DossierFacts,
  draft: V2Blueprint, signal:AbortSignal, assets?:Bookends) {
  const scope = task.input.panelDelivery;
  if (!scope) return {sections: [], evidence: []};
  const {voice} = task.input;
  if (!voice) throw Error('blueprint_delivery_voice_required');
  const metrics = dossier.metrics;
  const {product,sales,poster}=assets ?? await readV2Bookends(doc,scope,metrics,signal);
  const headline = metrics ? openingPerformanceHeadlines(metrics) : [];
  const performance = sales ? panelSalesEvidence(source.id, sales.asset_id, metrics!) : null;
  const mediaEvidence = (evidence_id: string, text: string, sourceId: string): AnalysisEvidence => ({
    evidence_id, text, kind: 'operator_supplied', source_ids: [sourceId], supporting_evidence_ids: [], status: 'uploaded_asset_binding',
  });
  const showSales = headline.length > 0;
  const openingEvidence = showSales ? performance!
    : mediaEvidence('V2-opening-product', '片头商品图', product.asset_id);
  const evidence = [openingEvidence, ...(!showSales && performance ? [performance] : [])];
  const line = (id: string, content: V2Bilingual): DeliverySection['line'] => ({
    line_id: id + '-voice', narration_ms: content.ms, caption_lines: teachingCaptionLines(content.ms), meaning_zh: content.zh, labels: [],
  });
  const clock = dossier.transcription.duration_seconds;
  const resultLine = v2OpeningQuestion(task.input.product, metrics, draft.opening.hook);
  const preferredStart = Math.max(0, Math.min(clock, draft.groups[0].replay_window[0]));
  const baseStart = clock - preferredStart >= OPENING_UNDERLAY_MIN_SECONDS
    ? preferredStart
    : Math.max(0, clock - OPENING_UNDERLAY_MIN_SECONDS);
  let start = baseStart;
  try {
    start = await resolveCleanOpeningStart({
      filePath: v2UploadPath(source),
      baseStart,
      durationSeconds: clock,
      signal,
    });
  } catch (error) {
    if (signal.aborted || !(error instanceof Error && error.message.startsWith('blueprint_upload_missing:'))) {
      throw error;
    }
  }
  const sections: DeliverySection[] = [
    {section_id: 'performance_opening', kind: 'performance_opening', line: line('opening', resultLine),
      evidence_ids: [openingEvidence.evidence_id], voice: {...voice, speed: 1},
      picture: {...(showSales ? sales! : product), description: showSales ? '原片压暗铺底与已核对的成绩图' : '原片压暗铺底与商品图',
        layout: {kind: 'original_underlay',
        source: {asset_id: source.id, src: source.src, sha256: dossier.transcription.source_hash},
        range: [start < clock ? start : 0, clock], shade: 0.55, show_sales: showSales,
        ...(!showSales ? {show_product: true as const} : {}), headline, transition: ['Kenapa video ini menonjol?']}}},
  ];
  if (scope.audience !== 'new_contact') {
    const composition = panelPartnerPicture(doc, scope);
    if (!composition) throw Error('required_delivery_output_unbound:existing_partner');
    const partner = panelEndingEvidence('existing_partner', [product.asset_id, composition.layout.storyboard.asset_id, composition.asset_id]);
    evidence.push(partner);
    sections.push({section_id: 'existing_partner', kind: 'creator_invitation',
      line: line('existing_partner', draft.endings.existing_partner),
      evidence_ids: [partner.evidence_id], voice: {...voice, speed: 1},
      picture: {...composition, description: 'Produk + Storyboard'}});
  }
  if (scope.audience !== 'existing_partner') {
    if (!poster) throw Error('blueprint_recruitment_poster_binding_changed');
    const recruitment = mediaEvidence('V2-new-contact-poster', '新建联版完整上传海报', poster.asset_id);
    evidence.push(recruitment);
    sections.push({section_id: 'new_contact', kind: 'creator_invitation',
      line: line('new_contact', draft.endings.new_contact),
      evidence_ids: [recruitment.evidence_id], voice: {...voice, speed: 1},
      picture: {...poster, description: '用户上传的完整招募海报', layout: {kind: 'recruitment_card', poster}}});
  }
  return {sections, evidence};
}

function replaceV2Row<T>(rows: T[], next: T, key: keyof T) {
  const index = rows.findIndex(row => row[key] === next[key]);
  if (index < 0) throw Error('blueprint_final_feedback_group_binding:' + String(next[key]));
  rows[index] = next;
}

function adaptPreviewGroups(doc: ProjectDoc, draft: V2Blueprint, revision: V2Revision, dossier: V2DossierFacts): ProjectDoc {
  const next = structuredClone(doc);
  const analysis = next.clipMentorAnalysis!;
  const breakdown = analysis.source_breakdown!;
  if (draft.groups.length !== analysis.blueprint.length) throw Error('blueprint_final_feedback_group_count');
  const mainline = (analysis.blueprint[0] as V2Unit).v2MainlineZh ?? revision.current.mainline_zh ?? draft.mainline_zh;
  const replaceEvidence = new Set<string>();
  const updatedEvidence: AnalysisEvidence[] = [];
  for (const [index, unit] of analysis.blueprint.entries()) {
    if (revision.locked.includes(index)) continue;
    const previous = currentTeachingGroup(next, unit.unit_id);
    const entry = mapGroup(draft.groups[index], index, dossier, analysis.source);
    if (!previous || entry.unit.unit_id !== unit.unit_id) throw Error('blueprint_final_feedback_group_binding:' + unit.unit_id);
    const oldPoint = analysis.points.find(point => point.point_id === entry.analysisPoint.point_id);
    if (!oldPoint) throw Error('blueprint_final_feedback_group_binding:' + unit.unit_id);
    for (const id of oldPoint.evidence_ids) replaceEvidence.add(id);
    updatedEvidence.push(...entry.evidence);
    // The picture phases and their evidence change with the group. Existing
    // delivery and stage cues still refer to the same group and narration ID.
    const picture = entry.unit.internal_review.picture;
    for (const key of ['delivery_sections', 'viewer_stage_cues'] as const) {
      if (Object.hasOwn(previous.plan, key)) Object.assign(picture, {[key]: previous.plan[key]});
    }
    const opening = (unit as V2Unit).v2OpeningHook;
    if (opening) entry.unit.v2OpeningHook = opening;
    analysis.blueprint[index] = entry.unit;
    replaceV2Row(breakdown.units, entry.sourceUnit, 'unit_id');
    replaceV2Row(breakdown.segments, entry.segment, 'segment_id');
    replaceV2Row(breakdown.points, entry.point, 'point_id');
    replaceV2Row(analysis.points, entry.analysisPoint, 'point_id');
  }
  if (mainline!==undefined) (analysis.blueprint[0] as V2Unit).v2MainlineZh = mainline;
  analysis.evidence = [...analysis.evidence.filter(item => !replaceEvidence.has(item.evidence_id)), ...updatedEvidence];
  analysis.revision++;
  return next;
}

function v2SourceAnalysis(doc: ProjectDoc, task: ProductionTask, source: MediaAsset, dossier: V2DossierFacts): ClipMentorAnalysis {
  const previous = doc.clipMentorAnalysis;
  const {source_hash, duration_seconds, fps} = dossier.transcription;
  return {
    schema_version: 1, analysis_id: previous?.analysis_id ?? randomUUID(), revision: (previous?.revision ?? 0) + 1,
    source: {asset_id: source.id, sourceContentHash: source_hash, duration_seconds, fps},
    ...(task.input.blueprintMode==='v3'?{blueprintMode:'v3',protocolHash:task.input.protocolHash}:{}),
    product: task.input.product, import_origin: 'blueprint_v2', source_transcription: dossier.transcription,
    transcripts: [], reviews: [], audit: previous?.audit ?? [], evidence: [], points: [], blueprint: [],
  };
}

export async function prepareV2Delivery(
  doc: ProjectDoc, task: ProductionTask, source: MediaAsset, dossier: V2DossierFacts,
  result: Pick<V2Generation,'blueprint'|'storyboard'>,
  signal: AbortSignal = AbortSignal.timeout(60_000), assets?:Bookends,
) {
  const scope = task.input.panelDelivery;
  const base = {...doc, clipMentorAnalysis: v2SourceAnalysis(doc, task, source, dossier)};
  const needsStoryboard=scope&&(task.input.blueprintMode==='v3'||partnerStoryboardRequired(base,scope));
  if(needsStoryboard&&!result.storyboard)throw Error('storyboard_document_v2_shots_missing');
  const prepared=scope&&result.storyboard?await prepareV2StoryboardEnding(base,scope,result.storyboard,signal):base;
  const {sections, evidence} = await buildV2Delivery(prepared, task, source, dossier, result.blueprint,signal,assets);
  prepared.clipMentorAnalysis.evidence.push(...evidence);
  return {doc: prepared, sections};
}

export async function adaptV2Blueprint(input: {
  doc: ProjectDoc; task: ProductionTask; source: MediaAsset; dossier: V2DossierFacts;
  result: Pick<V2Generation,'blueprint'|'storyboard'>;
  revision?: V2Revision; signal?: AbortSignal;
}): Promise<ProjectDoc> {
  const {doc, task, source, dossier, result} = input;
  if (input.revision?.preserveDelivery) return adaptPreviewGroups(doc, result.blueprint, input.revision, dossier);
  const previous = doc.clipMentorAnalysis;
  const {doc: prepared, sections} = await prepareV2Delivery(doc, task, source, dossier, result, input.signal);
  const analysis = prepared.clipMentorAnalysis;
  const groups = result.blueprint.groups.map((group, index) => {
    if (!input.revision?.locked.includes(index)) return mapGroup(group, index, dossier, analysis.source);
    const unit = previous?.blueprint[index] as V2Unit | undefined;
    if (!previous?.source_breakdown || !unit?.v2) throw Error('blueprint_locked_group_missing');
    const {units, segments, points} = previous.source_breakdown;
    const sourceUnit = units.find(row => row.unit_id === unit.unit_id);
    const segment = segments.find(row => row.segment_id === unit.unit_id + '-source');
    const point = points.find(row => row.point_id === unit.point_ids[0]);
    const analysisPoint = previous.points.find(row => row.point_id === point?.point_id);
    if (!sourceUnit || !point || !segment || !analysisPoint) throw Error('blueprint_locked_group_missing');
    return {unit: structuredClone(unit), sourceUnit, point, segment, analysisPoint,
      evidence: previous.evidence.filter(item => analysisPoint.evidence_ids.includes(item.evidence_id))};
  });
  groups[0].unit.v2OpeningHook = result.blueprint.opening.hook;
  const mainline = input.revision?.current.mainline_zh ?? result.blueprint.mainline_zh;
  if (mainline!==undefined) groups[0].unit.v2MainlineZh = mainline;
  if (sections.length) {
    const review = groups[0].unit.internal_review;
    review[review.current_picture_plan].delivery_sections = sections;
  }
  analysis.evidence.unshift(...groups.flatMap(group => group.evidence));
  analysis.points = groups.map(group => group.analysisPoint);
  analysis.blueprint = groups.map(group => group.unit);
  analysis.source_breakdown = {
    version: 1, review_scope: {kind: 'full_source', instruction: task.input.brief},
    segments: groups.map(group => group.segment), points: groups.map(group => group.point),
    units: groups.map(group => group.sourceUnit),
  };
  return prepared;
}

export async function readV2Blueprint(doc: ProjectDoc): Promise<V2Blueprint> {
  const analysis = doc.clipMentorAnalysis;
  if (analysis?.import_origin !== 'blueprint_v2') throw Error('blueprint_v2_revision_source_missing');
  const units = analysis.blueprint as V2Unit[];
  const sections = deliverySectionsFromDoc(doc);
  const speech = (id: string): V2Bilingual => {
    const line = sections.find(section => section.section_id === id)?.line;
    return line ? {ms: line.narration_ms, zh: line.meaning_zh} : {ms: 'Jom tengok cara dia buat.', zh: '接着看原作者的做法。'};
  };
  const {units: subject} = await copyReviewSubject(doc);
  const hook = units[0].v2OpeningHook;
  if (!hook) throw Error('blueprint_v2_opening_missing');
  const mainline = units[0].v2MainlineZh;
  return {...(mainline!==undefined ? {mainline_zh:mainline} : {}),opening: {hook}, groups: units.map(unit => {
    const {narration_ms, meaning_zh, labels} = subject.find(row => row.unit_id === unit.unit_id)!.lines[0];
    const window = analysis.source_breakdown!.units.find(row => row.unit_id === unit.unit_id)!.original_source_ranges![0];
    const {windowFrames: _windowFrames, ...group} = unit.v2;
    return {...group, design_why_zh: unit.intent_zh, narration_ms, narration_zh: meaning_zh,
      replay_window: window, callout_labels: labels};
  }), endings: {existing_partner: speech('existing_partner'), new_contact: speech('new_contact')}};
}

export async function checkedV2CopySubject(doc: ProjectDoc) {
  const analysis = doc.clipMentorAnalysis;
  if (analysis?.import_origin !== 'blueprint_v2') throw Error('blueprint_v2_document_missing');
  let sentences:V2Sentence[]=[];
  if(!validBlueprintBinding(analysis))throw Error('blueprint_mode_mismatch');
  if(analysis.blueprintMode==='v3') {
    const asr=analysis.source_transcription;
    if(!isSourceTranscription(asr)||asr.status!=='completed'||!asr.words.length||asr.source_hash!==analysis.source.sourceContentHash||
      asr.duration_seconds!==analysis.source.duration_seconds||asr.fps!==analysis.source.fps)throw Error('v3_formal_asr_required');
    sentences=v2SourceSentences(asr.words,asr.duration_seconds);
    if(!(analysis.blueprint[0] as V2Unit)?.v2MainlineZh?.trim())throw Error('v3_mainline_missing');
  }
  const subject = await copyReviewSubject(doc);
  for (const unit of subject.units) {
    const replay_window=analysis.source_breakdown!.units.find(row=>row.unit_id===unit.unit_id)!.original_source_ranges![0];
    for (const line of unit.lines) {
      const errors = v2GroupErrors({replay_window,narration_ms: line.narration_ms, narration_zh: line.meaning_zh},analysis.blueprintMode);
      if(analysis.blueprintMode==='v3') {
        const meta=(analysis.blueprint.find(u=>u.unit_id===unit.unit_id) as V2Unit).v2;
        const [start,end]=replay_window;
        const speech=sentences.flatMap(s=>sentenceThrough(s,end,analysis.source_transcription!.words,start)??[]);
        if(!meta.mainline_role?.trim()||!meta.quote_zh?.trim())errors.push('主线分工或原声译义缺失');
        if(meta.sentence_ids.length!==speech.length||speech.some((s,i)=>meta.sentence_ids[i]!==s.id))errors.push('本窗原声句号不匹配');
        const quotes=speech.map(s=>{
          const e=analysis.evidence.find(item=>item.evidence_id===unit.unit_id+'-'+s.id);
          if(e?.kind!=='original_claim'||!e.source_ids.includes(analysis.source.asset_id)||e.text!==s.text||
            e.source_range_seconds?.[0]!==s.window[0]||e.source_range_seconds[1]!==s.window[1])errors.push('原声证据与转写不符');
          return s.text;
        });
        const frames=meta.stateAnchors??[];
        const fps=doc.timelines.find(t=>t.id===doc.activeTimelineId)?.fps??0;
        const primary=analysis.evidence.find(e=>e.evidence_id===unit.unit_id+'-frame');
        const pool=meta.windowFrames??[],teaching=meta.teachingFrames??[];
        if(frames.length!==2||teaching.length!==2||pool.length<2||pool.length>6||
          frames[0].id!==meta.frame_id||frames[1].id!==meta.secondary_frame_id||frames[0].id===frames[1].id||
          frames[0].seconds!==primary?.time_seconds||frames[0].observation!==primary?.text||
          primary?.text!==meta.visible_action||!primary?.source_ids.includes(analysis.source.asset_id)||
          new Set(pool.map(f=>f.id)).size!==pool.length||new Set(pool.map(f=>Math.round(f.seconds*fps))).size!==pool.length||
          pool.some(f=>typeof f.id!=='string'||!f.id.trim()||!Number.isFinite(f.seconds)||
            ![f.seconds,Math.round(f.seconds*fps)/fps].every(t=>t>=start&&t<end))||
          frames.some((f,i)=>teaching[i].id!==f.id||teaching[i].seconds!==f.seconds||
            !pool.some(t=>t.id===f.id&&t.seconds===f.seconds)))errors.push('状态帧未绑定');
        errors.push(...v3CalloutErrors(line.labels, quotes, meta.visible_action, {window:replay_window, frames}));
      }
      if (errors.length) throw Error('blueprint_v2_copy_validation:' + unit.unit_id + ':' + errors.join(','));
    }
  }
  const openingHook = (analysis.blueprint[0] as V2Unit).v2OpeningHook;
  if (!openingHook) throw Error('blueprint_v2_opening_missing');
  const sections = deliverySectionsFromDoc(doc);
  const bookends = [
    {id: 'opening.hook', text: openingHook},
    ...sections.map(section => ({id: section.section_id, text: {ms: section.line.narration_ms, zh: section.line.meaning_zh}})),
  ];
  for (const {id, text} of bookends) {
    if(analysis.blueprintMode==='v3'&&['existing_partner','new_contact'].includes(id))validateV3Ending(text);
    const errors = v2ClaimErrors(text);
    if (errors.length) throw Error('blueprint_v2_copy_validation:' + id + ':' + errors.join(','));
  }
  return {analysis, subject, sections};
}

export async function bindV2CopyReceipt(input: {
  doc: ProjectDoc; taskId: string; now: number; review: V2ReviewState; issue?:V2ReviewIssue; editorUnits?:string[];
  editorEndings?:Array<'existing_partner'|'new_contact'>;
  opening?: OpeningComparisonCriterion; teachingBriefDigest?: string; endingPictureRequired?: boolean;
  visualPlan?: V2VisualPlanBinding;
  attempt?: V2CopyAttempt;
}) {
  const {doc, taskId, now, review, opening, teachingBriefDigest, endingPictureRequired} = input;
  const {analysis, subject, sections} = await checkedV2CopySubject(doc);
  const visualReceipt = await bindV2VisualPlan(sections, input.visualPlan);
  const verdict = review !== 'unavailable' ? 'pass'
    : input.issue === 'revision_rejected' ? 'needs_revision' : 'insufficient_evidence';
  const receipt = await bindCopyProductionReview(doc, {
    analysis_revision: subject.revision, content_digest: subject.digest, reviewed_at: now,
    author_run_id: taskId, reviewer_run_id: taskId + ':v2-validation', verdict,
    blueprint_validation: {method: 'structured-output', light_review: review,
      ...(input.issue ? {issue:input.issue} : {}), ...(input.editorUnits ? {editor_units:input.editorUnits} : {}),
      ...(input.editorEndings?.length ? {editor_endings:input.editorEndings} : {}),
      ...(input.attempt ? {attempt: input.attempt} : {})},
    units: subject.units.map(unit => ({unit_id: unit.unit_id, candidate_id: unit.candidate_id, verdict, findings: []})),
    ...visualReceipt,
    ...(opening ? {opening_comparison_digest: await handoffDigest(opening)} : {}),
    ...(teachingBriefDigest ? {teaching_brief_digest: teachingBriefDigest} : {}),
    ...(endingPictureRequired ? {ending_picture_contract: 'v1'} : {}),
  });
  const reviewed = {...doc, clipMentorAnalysis: {...analysis, production_copy_review: receipt}};
  const gate = await checkCopyProduction(reviewed, 'clipmentor', undefined, opening, endingPictureRequired, teachingBriefDigest);
  if (!gate.allowed && gate.code !== 'copy_review_incomplete') throw Error('blueprint_v2_copy_gate:' + JSON.stringify(gate));
  return {doc: reviewed, digest: subject.digest, gate};
}

// Apply only a submitted bilingual ending. The owning stage will re-sign the full subject.
export function editedV3Ending(doc:ProjectDoc,edit:NonNullable<ProductionTask['endingEdit']>) {
  const next=structuredClone(doc);
  const a=next.clipMentorAnalysis;
  if(a?.blueprintMode!=='v3'||!validBlueprintBinding(a)||!['existing_partner','new_contact'].includes(edit.audience))
    throw Error('blueprint_ending_binding_changed');
  validateV3Ending(edit);
  const unit=a.blueprint[0] as V2Unit;
  const target=unit.internal_review[unit.internal_review.current_picture_plan].delivery_sections?.find(x=>x.section_id===edit.audience);
  if(!target||target.kind!=='creator_invitation')throw Error('blueprint_ending_missing');
  target.line={...target.line,narration_ms:edit.ms,meaning_zh:edit.zh,caption_lines:teachingCaptionLines(edit.ms)};
  a.revision++;
  return next;
}
