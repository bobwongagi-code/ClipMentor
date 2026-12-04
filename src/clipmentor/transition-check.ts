/** Pure structural self-check shared by Agent QA and the CLI; never edits or approves media. */
export interface PictureLayer {
  item_id: string; track: string; kind: string;
  origin: 'original_video' | 'source_frame' | 'media_asset' | 'authored';
  asset_id?: string; source_hash?: string; source_revision?: string;
  parent_asset_id?: string; parent_source_hash?: string; parent_fps?: number;
  source_start_seconds?: number; playback_rate?: number;
  item_start_frame: number; item_end_frame: number;
  layout_digest: string; render_digest: string; render_state: Record<string, unknown>;
}
export type Scene = { start_frame: number; end_frame: number; label?: string } & (
  { kind: 'original' | 'video' | 'still' | 'relation'; content: number | number[]; layers?: never }
  | { kind: 'composition'; layers: PictureLayer[]; content?: never });
/** Layers are native scheduled paint order (bottom to top), not proof of visible pixels. */
export function validPictureLayers(value: unknown, start: number, end: number): value is PictureLayer[] {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  return value.every(l => {
    if (!row(l) || typeof l.item_id !== 'string' || !l.item_id || ids.has(l.item_id)
      || typeof l.track !== 'string' || !l.track || typeof l.kind !== 'string'
      || !['video','image','gif','svg','text','solid','motion-graphic'].includes(l.kind)
      || !['original_video','source_frame','media_asset','authored'].includes(String(l.origin))
      || !frame(l.item_start_frame) || !frame(l.item_end_frame) || l.item_start_frame > start || l.item_end_frame < end
      || typeof l.layout_digest !== 'string' || !/^[a-f0-9]{64}$/.test(l.layout_digest)
      || typeof l.render_digest !== 'string' || !/^[a-f0-9]{64}$/.test(l.render_digest) || !row(l.render_state)
      || (l.asset_id !== undefined && (typeof l.asset_id !== 'string' || !l.asset_id))
      || (l.source_hash !== undefined && (typeof l.source_hash !== 'string' || !/^[a-f0-9]{64}$/.test(l.source_hash)))
      || (l.source_revision !== undefined && typeof l.source_revision !== 'string')
      || (l.source_start_seconds !== undefined && (!finite(l.source_start_seconds) || l.source_start_seconds < 0))
      || (l.playback_rate !== undefined && (!finite(l.playback_rate) || l.playback_rate <= 0))) return false;
    if (l.parent_asset_id !== undefined || l.parent_source_hash !== undefined || l.parent_fps !== undefined) {
      if (!['original_video', 'source_frame'].includes(String(l.origin)) || typeof l.parent_asset_id !== 'string' || !l.parent_asset_id
        || typeof l.parent_source_hash !== 'string' || !/^[a-f0-9]{64}$/.test(l.parent_source_hash)
        || !finite(l.parent_fps) || l.parent_fps <= 0) return false;
    }
    if ((l.origin === 'original_video' || l.origin === 'source_frame') && !finite(l.source_start_seconds)) return false;
    if (l.origin === 'source_frame' && l.kind !== 'image') return false;
    if (l.origin === 'original_video' && l.kind !== 'video') return false;
    if ((l.origin === 'media_asset' || l.origin === 'authored') && l.source_start_seconds !== undefined) return false;
    if (l.origin !== 'authored' && !l.asset_id) return false;
    ids.add(l.item_id); return true;
  });
}
type Candidate = { code: 'composition_change' | 'pause_inserts_picture' | 'audio_gap_with_picture_change' | 'still_hold_review'; start_seconds: number; end_seconds: number; detail: string };
const row = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const frame = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const close = (a: number, b: number) => Math.abs(a - b) <= Number.EPSILON * Math.max(1, Math.abs(a), Math.abs(b)) * 4;
const pictureClass = (s: Scene) => s.kind === 'composition' ? `composition:${JSON.stringify(s.layers.map(l => [l.track,l.layout_digest]))}` : s.kind === 'relation' ? 'relation' : s.kind === 'original' ? 'original' : 'single_explanation';
// At a cut, compare the departing last displayed frame with the arriving first frame.
// content is an IN point for normal-speed video, but a fixed source position for stills.
function boundaryPicture(scene: Scene, edge: 'start' | 'end', fps: number): number[] {
  if (scene.kind === 'composition') return scene.layers.flatMap(l => l.source_start_seconds === undefined ? [] : [l.source_start_seconds + (edge === 'end' && l.kind === 'video' ? (scene.end_frame - scene.start_frame - 1) / fps * (l.playback_rate ?? 1) : 0)]);
  if (Array.isArray(scene.content)) return scene.content;
  const offset = edge === 'end' && (scene.kind === 'video' || scene.kind === 'original')
    ? (scene.end_frame - scene.start_frame - 1) / fps : 0;
  return [scene.content + offset];
}
function samePicture(a: Scene, aEdge: 'start' | 'end', b: Scene, bEdge: 'start' | 'end', fps: number) {
  if (pictureClass(a) !== pictureClass(b)) return false;
  if (a.kind === 'composition' && b.kind === 'composition' && JSON.stringify(a.layers.map(l=>[l.item_id,l.asset_id,l.source_hash,l.render_digest])) !== JSON.stringify(b.layers.map(l=>[l.item_id,l.asset_id,l.source_hash,l.render_digest]))) return false;
  const left = boundaryPicture(a, aEdge, fps), right = boundaryPicture(b, bEdge, fps);
  // Compare at this manifest's output-frame resolution, not exact float equality or perceptual tolerance.
  return left.length === right.length && left.every((t, i) => Math.round(t * fps) === Math.round(right[i] * fps));
}

function plainStillKey(scene: Scene) {
  if (scene.kind === 'still') return String(scene.content);
  if (scene.kind !== 'composition' || scene.layers.some(layer =>
    layer.origin !== 'source_frame' && layer.kind !== 'text' && layer.kind !== 'solid')) return undefined;
  const sources = scene.layers.filter(layer => layer.origin === 'source_frame');
  return sources.length ? JSON.stringify(sources.map(layer =>
    [layer.asset_id, layer.source_hash, layer.source_start_seconds, layer.layout_digest, layer.render_digest])) : undefined;
}

interface AudioSpan { start: number; end: number; kind?: string; line_id?: string }
function audioFacts(value: unknown, duration: number) {
  if (value === undefined) return { audio_check: 'not_provided' as const, audio_gaps: [], audio_boundaries: [] };
  if (!Array.isArray(value)) throw new Error('Invalid audio placements');
  const spans = value.map((a): AudioSpan => {
    if (!row(a) || !finite(a.start) || !finite(a.end) || a.start < 0 || a.end <= a.start
      || (a.end > duration && !close(a.end, duration))
      || (a.kind !== undefined && typeof a.kind !== 'string') || (a.line_id !== undefined && typeof a.line_id !== 'string')) throw new Error('Invalid audio placement');
    return { start: a.start, end: a.end, ...(typeof a.kind === 'string' ? { kind: a.kind } : {}), ...(typeof a.line_id === 'string' ? { line_id: a.line_id } : {}) };
  }).sort((a, b) => a.start - b.start || a.end - b.end);
  const audio_gaps: Array<{ start_seconds: number; end_seconds: number; duration_seconds: number; tail: boolean }> = [];
  let coveredEnd = 0;
  for (const span of spans) {
    if (span.start > coveredEnd && !close(span.start, coveredEnd)) audio_gaps.push({ start_seconds: coveredEnd, end_seconds: span.start, duration_seconds: span.start - coveredEnd, tail: false });
    coveredEnd = Math.max(coveredEnd, span.end);
  }
  if (coveredEnd < duration && !close(coveredEnd, duration)) audio_gaps.push({ start_seconds: coveredEnd, end_seconds: duration, duration_seconds: duration - coveredEnd, tail: true });
  return { audio_check: 'scheduled_coverage_only' as const, audio_gaps,
    audio_boundaries: spans.flatMap((span) => [
      { at_seconds: span.start, event: 'audio_start' as const, kind: span.kind, line_id: span.line_id },
      { at_seconds: span.end, event: 'audio_end' as const, kind: span.kind, line_id: span.line_id },
    ]).sort((a, b) => a.at_seconds - b.at_seconds) };
}

/** Merge only actual overlapping/touching evidence spans, never a perceptual time window. */
function groupCandidates(candidates: Candidate[]) {
  const groups: Array<{ start_seconds: number; end_seconds: number; signals: Candidate[]; next_action: 'agent_inspect'; quality_status: 'unverified' }> = [];
  for (const candidate of [...candidates].sort((a, b) => a.start_seconds - b.start_seconds || a.end_seconds - b.end_seconds)) {
    const last = groups.at(-1);
    if (last && (candidate.start_seconds <= last.end_seconds || close(candidate.start_seconds, last.end_seconds))) {
      last.end_seconds = Math.max(last.end_seconds, candidate.end_seconds); last.signals.push(candidate);
    } else groups.push({ start_seconds: candidate.start_seconds, end_seconds: candidate.end_seconds, signals: [candidate], next_action: 'agent_inspect', quality_status: 'unverified' });
  }
  return groups;
}

export function checkTransitionManifest(input: unknown) {
  if (!row(input) || !finite(input.fps) || input.fps <= 0 || !frame(input.total_frames) || input.total_frames === 0
    || !Array.isArray(input.scenes) || !input.scenes.length) throw new Error('Expected fps, total_frames and frame-based scenes; do not hand-fill a second Shot timeline');
  const fps = input.fps;
  let previousEnd = 0;
  const scenes = input.scenes.map((value): Scene => {
    if (!row(value) || !frame(value.start_frame) || !frame(value.end_frame) || value.end_frame <= value.start_frame
      || value.start_frame !== previousEnd || value.end_frame > Number(input.total_frames)
      || !(typeof value.kind === 'string' && ['original', 'video', 'still', 'relation', 'composition'].includes(value.kind))
      || (value.label !== undefined && typeof value.label !== 'string')) throw new Error('Invalid, unsorted, overlapping or discontinuous picture range');
    if (value.kind === 'composition') {
      if (value.content !== undefined || !validPictureLayers(value.layers,value.start_frame,value.end_frame)) throw new Error('Invalid composition layers or source provenance');
      previousEnd = value.end_frame; return value as Scene;
    }
    const relation = value.kind === 'relation';
    if (relation ? !Array.isArray(value.content) || value.content.length !== 2 || !value.content.every((t) => finite(t) && t >= 0)
      : !finite(value.content) || value.content < 0) throw new Error('Missing or invalid source position; no inferred evidence');
    previousEnd = value.end_frame;
    return value as Scene;
  });
  if (previousEnd !== input.total_frames) throw new Error('Picture coverage does not reach total_frames');
  const holdReviewSeconds = finite(input.still_hold_review_seconds) && input.still_hold_review_seconds > 0
    ? input.still_hold_review_seconds : undefined;
  const candidates: Candidate[] = [];
  if (holdReviewSeconds !== undefined) {
    let held: { key: string; start: number; end: number } | undefined;
    for (const scene of [...scenes, undefined]) {
      const key = scene && plainStillKey(scene);
      if (held && key !== held.key && (held.end - held.start) / fps > holdReviewSeconds) {
        candidates.push({ code: 'still_hold_review', start_seconds: held.start / fps, end_seconds: held.end / fps,
          detail: '静帧停留超过本次查看标准。请结合实际口播看画面如何引导读图，核对构图、短标或指向是否够用。' });
      }
      if (scene && key !== undefined) held = { key, start: held?.key === key ? held.start : scene.start_frame, end: scene.end_frame };
      else held = undefined;
    }
  }
  for (let i = 0; i < scenes.length; i++) {
    const current = scenes[i], previous = scenes[i - 1], next = scenes[i + 1];
    // Inspect the pause itself: a silent interval need not introduce a third picture.
    if (current.label === 'breath' && previous && next && !samePicture(previous, 'end', current, 'start', fps) && !samePicture(current, 'end', next, 'start', fps)) {
      candidates.push({ code: 'pause_inserts_picture', start_seconds: current.start_frame / fps, end_seconds: current.end_frame / fps,
        detail: '停顿使用了与前后不同的画面；核对是否必要，不自动删除或延长。' });
    }
    // The manifest records presentation kinds, not pixels, output geometry or perceived rhythm.
    // A relation/single change is review evidence at ANY duration, never a seconds-based failure.
    if (previous && (current.kind === 'relation' || previous.kind === 'relation' || current.kind === 'composition' || previous.kind === 'composition') && pictureClass(current) !== pictureClass(previous)) {
      candidates.push({ code: 'composition_change', start_seconds: current.start_frame / fps, end_seconds: current.end_frame / fps,
        detail: '画面层级或单幅／关系图切换；请连同前后观看确认尺度与注意转移，不能只凭时长判突兀。' });
    }
  }
  const cut_events = scenes.slice(1).map((scene, i) => ({
    at_seconds: scene.start_frame / fps, scene_index: i + 1,
    layout_before: pictureClass(scenes[i]), layout_after: pictureClass(scene),
    layout_changed: pictureClass(scenes[i]) !== pictureClass(scene),
    medium_before: scenes[i].kind, medium_after: scene.kind,
    ...(scene.kind==='composition'?{scheduled_media_after:scene.layers.map(l=>l.kind)}:{}),
    ...(scenes[i].kind==='composition'?{scheduled_media_before:scenes[i].layers.map(l=>l.kind)}:{}),
    medium_changed: scenes[i].kind !== scene.kind || (scenes[i].kind==='composition'&&scene.kind==='composition'&&JSON.stringify(scenes[i].layers.map(l=>l.kind))!==JSON.stringify(scene.layers.map(l=>l.kind))),
    duration_after_seconds: (scene.end_frame - scene.start_frame) / fps,
    // Labels identify execution segments, not proven semantic content types.
    from_label: scenes[i].label, to_label: scene.label,
    ...(scene.kind === 'composition' ? {layers_after: scene.layers} : {}),
    ...(scenes[i].kind === 'composition' ? {layers_before: scenes[i].layers} : {}),
    source_end_before_seconds: boundaryPicture(scenes[i], 'end', fps), source_start_after_seconds: boundaryPicture(scene, 'start', fps),
  }));
  const layouts = cut_events.filter((cut) => cut.layout_changed);
  const layout_change_pairs = layouts.slice(1).map((cut, i) => ({
    from_seconds: layouts[i].at_seconds, to_seconds: cut.at_seconds, elapsed_seconds: cut.at_seconds - layouts[i].at_seconds,
  }));
  const audio = audioFacts(input.audios, input.total_frames / fps);
  for (const gap of audio.audio_gaps) {
    // This is an interval intersection, not "nearby means simultaneous".
    const cuts = cut_events.filter((cut) => cut.layout_changed && cut.at_seconds >= gap.start_seconds && cut.at_seconds < gap.end_seconds);
    if (cuts.length && !gap.tail) candidates.push({ code: 'audio_gap_with_picture_change', start_seconds: gap.start_seconds, end_seconds: gap.end_seconds,
      detail: '无音轨安排区间内有呈现类别切换；交Agent结合蓝图检查作用，不凭间隔判卡顿。' });
  }
  const review_groups = groupCandidates(candidates).map((group, index) => ({ ...group, group_id: `transition-${index + 1}`,
    cut_events: cut_events.filter((cut) => cut.at_seconds >= group.start_seconds && cut.at_seconds <= group.end_seconds),
    audio_gaps: audio.audio_gaps.filter((gap) => gap.start_seconds < group.end_seconds && gap.end_seconds > group.start_seconds),
  }));
  const narrationSpans: Array<{ line_id: string; start_seconds: number; end_seconds: number; duration_seconds: number }> = [];
  if (input.lines !== undefined) {
    if (!Array.isArray(input.lines)) throw new Error('Invalid narration lines');
    const ids = new Set<string>();
    let lineEnd = 0;
    for (const l of input.lines) {
      if (!row(l) || typeof l.line_id !== 'string' || !l.line_id.trim() || ids.has(l.line_id)
        || !finite(l.start) || !finite(l.end) || l.start < 0
        // Ignore arithmetic round-off only, not a perceptual/sync tolerance or actual overlap.
        || l.start + Number.EPSILON * Math.max(1, l.start, lineEnd) * 4 < lineEnd
        || l.end <= l.start || l.end > input.total_frames / fps) throw new Error('Invalid narration placement');
      ids.add(l.line_id); lineEnd = l.end;
      narrationSpans.push({ line_id: l.line_id, start_seconds: l.start, end_seconds: l.end, duration_seconds: l.end - l.start });
    }
  }
  return { scope: 'execution_manifest_transition_candidates', fps, duration_seconds: input.total_frames / fps, status: candidates.length ? 'review_required' : 'no_mechanical_candidates',
    review_groups, human_review_requested: false,
    next: 'Agent先按合并区间对照蓝图自检；只修本次授权内有依据的执行偏差，未知保留。不要逐项询问用户，不自动改稿/删镜头或追加模型。最终预览只附合并后仍待核区间。',
    candidates, cut_events, layout_change_pairs, ...audio, narration_spans: narrationSpans,
    limits: ['scenes来自frame-based执行快照；composition.layers保留实际绘制顺序和来源，不证明遮挡后实际可见。MG内部动态和听审句界未推断。', 'kind只映射本执行格式的呈现类别，video/still属于同一单幅布局；实际像素、尺寸、动态与听感未检查。', '音轨间隔来自所有安排区间的并集，不是实际发声边界；缺少audios记未检查。',
      '不按3/5秒或价值占比判文案优劣；没有疑点不等于教学、自然度或成片通过。'],
    semantic_review: 'not_performed', continuous_viewing: false, listening: false, full_film_accepted: false };
}


/** Only this mode is data-only: no export lookup, frame extraction, vision or provider request. */
export function isManifestSelfCheckCall(args?: Readonly<Record<string, unknown>>) {
  return args?.executionManifest !== undefined && args.src === undefined && args.renderId === undefined;
}
export function transitionSelfCheckResult(input: unknown) {
  try {
    const report = checkTransitionManifest(input);
    return { ok: true, scope: 'local_manifest_self_check_only', transition_self_check: report,
      preview_binding: 'not_verified', human_review_requested: false, full_film_accepted: false, next: report.next };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Invalid execution manifest', scope: 'local_manifest_self_check_only',
      human_review_requested: false, full_film_accepted: false };
  }
}
