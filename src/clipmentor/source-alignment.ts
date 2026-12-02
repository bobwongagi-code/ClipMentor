/** Original-expression evidence and accounting inside the existing copy-review packet. */
import type { ClipMentorAnalysis } from './analysis';

export interface SourceEvidence {
  evidence_id: string;
  observation: string;
  time_seconds?: number[];
  operator_supplied_context?: string;
}
export type SourceReviewScope = { kind: 'full_source'; instruction: string }
  | { kind: 'local_ranges'; source_ranges: Array<[number, number]>; instruction: string };
export interface SourceContext {
  scope: 'frozen_task_scope' | 'legacy_scope_unconfirmed';
  source_ranges: Array<[number, number]>;
  evidence_ids: string[];
  speech: 'asr_available_not_listening_verified' | 'model_observation_not_listening_verified' | 'unavailable';
}
export interface SourceClaimImpact {
  status: 'affects_current_claim' | 'does_not_affect_current_claim' | 'unresolved';
  unknown_detail: string;
  reason: string;
  claims: Array<{line_id: string; channel: 'narration' | 'caption' | 'label'; quote: string}>;
}
export interface SourceRelation {
  relation: string;
  evidence_ids: string[];
  point_ids: string[];
  line_ids: string[];
  assessment: 'covered' | 'material_gap' | 'optional_depth' | 'uncertain';
  reason: string;
  /** Reviewer/operator scope judgment, never inferred from keywords or IDs alone. */
  claim_impact?: SourceClaimImpact;
}
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(text) && new Set(v).size === v.length;
const validRange = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2
  && v.every(n => typeof n === 'number' && Number.isFinite(n)) && v[0] >= 0 && v[1] > v[0];
const overlaps = (range: [number, number], times: number[]) => times.length === 1
  ? times[0] >= range[0] && times[0] < range[1] : times[0] < range[1] && times[1] > range[0];

export function isSourceContext(v: unknown): v is SourceContext {
  return object(v) && ['frozen_task_scope', 'legacy_scope_unconfirmed'].includes(v.scope as string) && Array.isArray(v.source_ranges)
    && v.source_ranges.length > 0 && v.source_ranges.every(validRange) && strings(v.evidence_ids)
    && ['asr_available_not_listening_verified', 'model_observation_not_listening_verified', 'unavailable'].includes(v.speech as string);
}

export function isSourceReviewScope(v: unknown): v is SourceReviewScope {
  return object(v) && text(v.instruction) && (v.kind === 'full_source'
    ? Object.keys(v).every(k => ['kind', 'instruction'].includes(k))
    : v.kind === 'local_ranges' && Object.keys(v).every(k => ['kind', 'instruction', 'source_ranges'].includes(k))
      && Array.isArray(v.source_ranges) && v.source_ranges.length > 0 && v.source_ranges.every(validRange));
}

/** Task scope is recorded before clip selection; absent legacy scope cannot approve. */
export function sourceReviewRanges(a: ClipMentorAnalysis): Array<[number, number]> {
  const scope = a.source_breakdown?.review_scope;
  return scope?.kind === 'local_ranges' ? scope.source_ranges : [[0, a.source.duration_seconds]];
}

// Adjacent parts of a single registered interval have no excluded time between them.
export function mergeSourceRanges(ranges: Array<[number, number]>) {
  const merged: Array<[number, number]> = [];
  for (const range of ranges.slice().sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  return merged;
}

/** A source-bound ASR attachment takes precedence over legacy project transcripts. */
export function registeredTranscriptStreams(a: ClipMentorAnalysis) {
  const transcription = a.source_transcription;
  return transcription ? (transcription.source_hash === a.source.sourceContentHash
    ? [{ source_id: transcription.operation_id, status: transcription.status, provider: transcription.model, words: transcription.words }] : []) : a.transcripts;
}

/** Add original facts/speech from the review scope, including those not selected as points.
 * No WHY entries, author verdicts, old reviews or reference answers enter this context.
 * Transcript words are compacted into <=32-word passages, once in source_evidence.
 */
export function buildSourceContext(a: ClipMentorAnalysis, ranges: Array<[number, number]>, pool: SourceEvidence[]): SourceContext {
  if(ranges.some(range=>!validRange(range)||range[1]>a.source.duration_seconds))throw new Error('source_context_range_invalid');
  const merged=mergeSourceRanges(ranges);
  if (!merged.length) throw new Error('source_context_range_missing');
  const ids = new Set<string>();
  const add = (e: SourceEvidence) => {
    const existing = pool.find(p => p.evidence_id === e.evidence_id);
    if (existing && JSON.stringify(existing) !== JSON.stringify(e)) throw new Error('source_context_evidence_collision');
    if (!existing) pool.push(e);
    ids.add(e.evidence_id);
  };
  let modelSpeech = false;
  for (const e of a.evidence) {
    if (!['original_claim', 'visible_action', 'source_frame'].includes(e.kind)) continue;
    const times = e.source_range_seconds ?? (e.time_seconds === undefined ? undefined : [e.time_seconds]);
    if (!times || !merged.some(r => times.length === 1 ? overlaps(r, times) : times[0] >= r[0] && times[1] <= r[1])) continue;
    if(e.kind==='original_claim'&&e.observation_method==='saved_source_video_model_receipt'&&e.call_status==='succeeded') modelSpeech=true;
    add({ evidence_id: e.evidence_id, observation: `[${e.kind}; ${e.status}] ${e.text}`, time_seconds: times });
  }
  let speech = false;
  for (const stream of registeredTranscriptStreams(a)) {
    const words = stream.words.filter(w => text(w.text) && Number.isFinite(w.start_seconds) && Number.isFinite(w.end_seconds)
      && w.start_seconds >= 0 && w.end_seconds >= w.start_seconds && w.end_seconds <= a.source.duration_seconds
      && merged.some(r => overlaps(r, w.end_seconds === w.start_seconds ? [w.start_seconds] : [w.start_seconds, w.end_seconds]))).sort((a, b) => a.start_seconds - b.start_seconds);
    for (let i = 0; i < words.length; i += 32) {
      const passage = words.slice(i, i + 32);
      const start = passage[0].start_seconds;
      // Never create a passage that bridges an excluded source window.
      const range = merged.find(r => overlaps(r, passage[0].end_seconds === start ? [start] : [start, passage[0].end_seconds]))!;
      const current = passage.filter(w => overlaps(range, w.start_seconds === w.end_seconds ? [w.start_seconds] : [w.start_seconds, w.end_seconds]));
      i -= passage.length - current.length;
      const stop = Math.max(...current.map(w => w.end_seconds));
      add({ evidence_id: `raw-speech:${stream.source_id}:${start}:${stop}`,
        observation: `[original_asr; ${stream.provider}; ${stream.status}; not listening verified${start < range[0] || stop > range[1] ? '; boundary context; sentence boundary unverified' : ''}] ${current.map(w => w.text).join(' ')}`,
        time_seconds: [start, stop] });
      speech = true;
    }
  }
  return { scope: a.source_breakdown?.review_scope ? 'frozen_task_scope' : 'legacy_scope_unconfirmed', source_ranges: merged, evidence_ids: [...ids],
    speech: speech ? 'asr_available_not_listening_verified' : modelSpeech ? 'model_observation_not_listening_verified' : 'unavailable' };
}

function claimImpactShape(v: unknown): v is SourceClaimImpact {
  return object(v) && Object.keys(v).every(k => ['status','unknown_detail','reason','claims'].includes(k))
    && ['affects_current_claim','does_not_affect_current_claim','unresolved'].includes(v.status as string)
    && text(v.unknown_detail) && text(v.reason) && Array.isArray(v.claims) && (v.status==='unresolved'||v.claims.length > 0)
    && v.claims.every(c => object(c) && Object.keys(c).every(k => ['line_id','channel','quote'].includes(k))
      && text(c.line_id) && ['narration','caption','label'].includes(c.channel as string) && text(c.quote));
}
export function sourceRelationsShape(value: unknown): value is SourceRelation[] {
  return Array.isArray(value) && value.every(r => object(r) && text(r.relation) && text(r.reason)
    && strings(r.evidence_ids) && strings(r.point_ids) && strings(r.line_ids)
    && typeof r.assessment === 'string' && ['covered', 'material_gap', 'optional_depth', 'uncertain'].includes(r.assessment)
    && (r.claim_impact === undefined || (r.assessment === 'uncertain' && claimImpactShape(r.claim_impact))));
}

/** Structural references and declared material gaps only; not a semantic quality oracle. */
export function assessSourceAlignment(context: SourceContext, points: Array<{point_id: string; treatment?: string}>,
  lines: Array<{line_id: string; point_ids: string[]; narration_ms?: string; caption_lines?: string[]; labels?: string[]}>, value: unknown) {
  const unknown = (issue: string) => ({ verdict: 'insufficient_evidence' as const, issues: [issue] });
  if (!isSourceContext(context) || context.scope !== 'frozen_task_scope' || !sourceRelationsShape(value) || !value.length) return unknown('source_relations_missing');
  for (const r of value) {
    if (!object(r) || !text(r.relation) || !text(r.reason) || !strings(r.evidence_ids) || !strings(r.point_ids) || !strings(r.line_ids)
      || typeof r.assessment !== 'string' || !['covered', 'material_gap', 'optional_depth', 'uncertain'].includes(r.assessment)) return unknown('source_relation_invalid');
    if (r.evidence_ids.some(id => !context.evidence_ids.includes(id)) || (!r.evidence_ids.length && r.assessment !== 'uncertain')
      || r.point_ids.some(id => !points.some(p => p.point_id === id)) || r.line_ids.some(id => !lines.some(l => l.line_id === id))) return unknown('source_relation_reference_invalid');
    if (r.assessment === 'covered' && (!r.point_ids.length || !r.point_ids.every(id =>
      points.some(p => p.point_id === id && p.treatment === 'visual_only')
      || lines.some(l => r.line_ids.includes(l.line_id) && l.point_ids.includes(id))))) return unknown('source_relation_landing_missing');
  }
  const relations = value as SourceRelation[];
  const gaps = relations.filter(r => r.assessment === 'material_gap');
  if (gaps.length) return { verdict: 'needs_revision' as const, issues: gaps.map(r => r.relation) };
  const diagnostics: Array<{relation_index:number;code:string;evidence_ids:string[];point_ids:string[];line_ids:string[];
    quoted_claim_refs:Array<{line_id:string;channel:string;point_ids:string[];quote_matches:boolean}>}> = [];
  for (const [index,r] of relations.entries()) {
    if (r.assessment !== 'uncertain') continue;
    const impact = r.claim_impact;
    const quoteMatches = (c: SourceClaimImpact['claims'][number]) => {
      const line = lines.find(l => l.line_id === c.line_id);
      const words = c.channel === 'narration' ? [line?.narration_ms] : c.channel === 'caption' ? line?.caption_lines : line?.labels;
      return !!words?.some(w => typeof w === 'string' && w.includes(c.quote));
    };
    const note = (code:string) => diagnostics.push({relation_index:index,code,evidence_ids:[...r.evidence_ids],point_ids:[...r.point_ids],line_ids:[...r.line_ids],
      // A trace of existing quotes, never synthesized outer references or approval.
      quoted_claim_refs:(impact?.claims??[]).map(c=>({line_id:c.line_id,channel:c.channel,
        point_ids:[...(lines.find(l=>l.line_id===c.line_id)?.point_ids??[])],quote_matches:quoteMatches(c)}))});
    if (!impact) { note('source_unknown_claim_impact_missing'); continue; }
    if (impact.status !== 'does_not_affect_current_claim') { note(impact.status==='affects_current_claim'?'source_unknown_affects_current_claim':'source_unknown_impact_unresolved'); continue; }
    if (!r.point_ids.length) note('source_unknown_point_refs_missing');
    if (!r.line_ids.length) note('source_unknown_line_refs_missing');
    if (!r.evidence_ids.length) note('source_unknown_evidence_refs_missing');
    if (new Set(impact.claims.map(c => JSON.stringify(c))).size !== impact.claims.length) note('source_unknown_duplicate_quotes');
    if (impact.claims.some(c=>!quoteMatches(c))) note('source_unknown_quote_invalid');
    if (impact.claims.some(c=>!r.line_ids.includes(c.line_id))) note('source_unknown_quoted_line_not_scoped');
    if (r.line_ids.some(id=>!impact.claims.some(c=>c.line_id===id))) note('source_unknown_line_quote_missing');
    const scoped = lines.filter(l=>r.line_ids.includes(l.line_id));
    if (r.point_ids.some(id=>!scoped.some(l=>l.point_ids.includes(id)))
      ||scoped.some(l=>!l.point_ids.some(id=>r.point_ids.includes(id)))) note('source_unknown_point_line_mismatch');
    // Check each real point/line pair separately: multiple supported current
    // claims need not have been combined into one covered reviewer relation.
    // The supported claim may use different evidence from the unknown detail;
    // requiring a shared evidence ID confuses independent support with missing support.
    if (r.point_ids.some(id=>scoped.filter(l=>l.point_ids.includes(id)).some(line=>!relations.some(other=>
      other.assessment==='covered'&&other.point_ids.includes(id)&&other.line_ids.includes(line.line_id)
      &&other.evidence_ids.length>0)))) note('source_unknown_covered_support_missing');
  }
  return diagnostics.length ? {...unknown('source_relationship_uncertain'),diagnostics} : { verdict: 'pass' as const, issues: [] };
}
