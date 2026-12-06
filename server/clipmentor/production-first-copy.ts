import {originalPhaseLabel} from '../../src/clipmentor/blueprint-picture-notices';
import {bindTeachingLine} from '../../src/clipmentor/teaching-line-binding';
import {requiresTeachingLine} from './production-generation';
import {spokenTeachingView} from './source-viewer-lesson';
import {unsupportedFilmingInstruction} from './production-filming-action';
import {applyEndingWords,type ConfirmedEndings} from './production-ending-copy';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import Ajv from 'ajv';
import type {ProductionTask} from './production-task';
import {approvedSourcePictures,confirmedPicturePhases,frozenTeachingTopics} from './production-source-policy';
import type {primarySpokenPoints} from '../../src/clipmentor/teaching-selection';
import {bridgeCopyMaxSentences,creatorCopyMeasures,creatorNarrationRelationships,firstCopySpokenSentences,isSpokenViewTour} from './production-creator-quality';
import type {AgentToolSchema} from '../../src/agent/tool-schema';
import type {ProjectDoc} from '../../src/editor/types';
import type {ClipMentorAnalysis} from '../../src/clipmentor/analysis';
import {teachingWindowIntersection} from '../../src/clipmentor/teaching-layers';
import {hasCurrentTeachingSource,teachingVisualWindows} from '../../src/clipmentor/teaching-source-evidence';
import {labelTranslationsShape} from '../../src/clipmentor/author-translations';
import {isBackwardPlaybackCut, originalPlaybackRanges, rangesCover, registerGroupedPlayback, visualOnlyTeachingUnit} from '../../src/clipmentor/source-breakdown';
import {teachingCaptionLines} from './production-teaching-edits';
import {blueprintSourceSample} from './blueprint-review-board';
import {contextReviewFrame, matchesRequiredReviewView, movingWindowFrameBounds, reviewFrameLabelConflicts} from './blueprint-review-board-human-context';
import type {SourceReviewView} from '../../shared/clipmentor-handoff';
import { containsOpeningMetric, openingSpokenMetrics } from '../../src/clipmentor/opening-spoken-metrics';

const tool = 'revise_clipmentor_analysis';
const copy = 'set_copy_candidate';
const sentencesPerDecision = 2;
const laterWrites = ['set_picture_plan', 'select_copy_lines'];
type Row = Record<string, unknown>;
type Range = [number, number];
type Cue = {text: string; enter: string; exit: string; zh?: string};

const defaultRevisitCue: Cue = {text: 'Lihat semula', zh: '回看讲解', enter: '讲解开始', exit: '讲解结束'};
const choice = {type: 'integer', minimum: 1};
const describedChoice = (description: string) => ({...choice, description});
const nonempty = {type: 'string', pattern: '\\S'};
const list = (items: Row, minItems = 0) => ({type: 'array', items, minItems});
const shape = (properties: Row, required = Object.keys(properties)) =>
  ({type: 'object', additionalProperties: false, properties, required});
const labels = {labels: list(nonempty), labels_zh: list(nonempty)};
const cue = shape({text: nonempty, enter: nonempty, exit: nonempty, zh: nonempty}, ['text', 'enter', 'exit']);
const line = shape({narration_ms: nonempty, zh: nonempty, point_choices: {...list(choice, 1), uniqueItems: true,
  description: 'Select registered evidence points in this group.'},
  cue: {...cue, description: 'Optional stage-strip copy. For a continuous block showing the registered required_views, set it once on the opening line or omit it. The host applies one strip to the whole block; no cue or conflicting legacy titles use Lihat semula.'},
  caption_lines: list(nonempty, 1), ...labels}, ['narration_ms', 'zh', 'point_choices']);
const detail = shape({window_choice: choice, purpose: nonempty,
  label_choice: describedChoice('For a named demonstration, select the 1-based index in the chosen sentence’s labels and labels_zh. Omit for an unlabeled window. Purpose is prose, never a label selector.')},
  ['window_choice', 'purpose']);
const phase = shape({window_choice: describedChoice('For original sound select an original window. For a narrated phase select an explanation window.'), picture: nonempty,
  sentence: describedChoice('Omit for original sound. For explanation, select the 1-based index in lines.'),
  detail: {...list(detail),
    description: 'Choose the actual focus window or a registered still for each short label. The main window stays in place. Do not put a frame or time selection only in prose.'}}, ['window_choice', 'picture']);
const assetRef = shape({asset_id: choice});
const fraction = {type: 'number', minimum: 0, maximum: 1};
const crop = shape({top: fraction, right: fraction, bottom: fraction, left: fraction});
const layoutFields = {
  original_underlay: {window_choice: describedChoice('Select a first-group window marked opening_underlay.'), shade: fraction, show_sales: {type: 'boolean'},
    headline: list(nonempty), transition: list(nonempty, 1)},
  recruitment_card: {poster: assetRef},
  product_storyboard: {product: assetRef, storyboard: assetRef, attachment: assetRef},
  product_commission: {product_crop: crop, commission_crop: crop},
};
const deliveryLayout = {
  type: 'object', properties: {kind: {type: 'string', enum: Object.keys(layoutFields)},
    ...Object.assign({}, ...Object.values(layoutFields))}, required: ['kind'],
  allOf: Object.entries(layoutFields).map(([kind, fields]) => ({
    if: {properties: {kind: {const: kind}}}, then: shape({kind: {const: kind}, ...fields}),
  })),
};
const delivery = shape({
  section_id: {type: 'string', enum: ['opening', 'new_contact', 'existing_partner']},
  line: shape({narration_ms: nonempty, meaning_zh: nonempty, caption_lines: list(nonempty, 1), ...labels},
    ['narration_ms', 'meaning_zh']),
  evidence_ids: {...list(choice, 1), uniqueItems: true},
  picture: shape({asset_id: choice, description: nonempty, crop, layout: deliveryLayout}, ['asset_id', 'description']),
});
const record = shape({lines: list(line, 1), phases: {...list(phase, 1),
  description: 'List pictures in playback order. If this group has one registered original playback range, you may submit only the narrated pictures. The host inserts that original before them. For multiple original ranges, place the original pictures explicitly.'},
  original_cue: {...cue, description: 'Omit for one registered original playback range: the host supplies Video asal and its start and end. Otherwise provide the original stage cue.'},
  conclusion_sentence: describedChoice("Select the 1-based lines[] entry carrying this group's teaching decision. For creator-quality review the host binds a sole eligible main-point line. When several qualify, choose one explicitly. Count saved lines, not punctuation."),
  line_guidance: nonempty, delivery_sections: list(delivery, 1)},
  ['lines', 'phases', 'line_guidance']);
const firstCopySchema = shape({action: {const: copy}, group: choice, record,
  referenceRetry: describedChoice('Only when correcting a rejected reference.')},
  ['action', 'group', 'record']);
const validate = new Ajv({allErrors: true, strict: false}).compile(firstCopySchema);

type DraftLine = {narration_ms: string; zh: string; point_choices: number[]; cue?: Cue; caption_lines?: string[];
  labels?: string[]; labels_zh?: string[]};
type Picture = {window_choice: number; picture: string; sentence?: number;
  detail?: {window_choice: number; purpose: string; label_choice?: number}[]};
type DraftDelivery = {section_id: string; line: Omit<DraftLine, 'zh'|'point_choices'|'cue'> & {meaning_zh: string};
  evidence_ids: string[]; picture: {asset_id: string; description: string; crop?: Row; layout?: Row}};
type Draft = {lines: DraftLine[]; phases: Picture[]; original_cue?: Cue; conclusion_sentence?: number;
  line_guidance: string; delivery_sections?: DraftDelivery[]};
type References = (name: string, args: Row, id: string) => {args: Row; failure?: Row; operation?: string; stop?: () => void};

const inspectWindow = shape({group:choice,window_choice:choice});
const scopedInspectWindow = shape({...inspectWindow.properties,sample:{const:'boundaries',
  description:'Show the first and last frame inside this window. A registered still is shown once.'}},inspectWindow.required);
const windowValidator = new Ajv({strict:false});
const validateWindow = windowValidator.compile(inspectWindow);
const validateScopedWindow = windowValidator.compile(scopedInspectWindow);
const previewNote = 'Use view_asset_frames with group and window_choice to see this registered window’s actual entry and key frame. '
 +'This is a frame sample. Check continuous source when order or motion matters.';

export function firstCopyFrameSchema(schema:AgentToolSchema,scopedWindowEvidence=false):AgentToolSchema {
  const input=schema.input_schema;
  const window=scopedWindowEvidence?scopedInspectWindow:inspectWindow;
  const description=[schema.description,previewNote].join('\n')+(scopedWindowEvidence?' With group and window_choice, pass sample="boundaries" for the first and last frame inside the window.':'');
  return {...schema,description,
    input_schema:{...input,properties:{...input.properties,...window.properties},
      allOf:[...(Array.isArray(input.allOf)?input.allOf:[]),
        {if:{anyOf:Object.keys(window.properties).map(key=>({required:[key]}))},then:window}]}};
}

export function firstCopyPreviewFrames(range:Range,fps:number,duration:number,boundaries=false) {
  const {first}=movingWindowFrameBounds(range,fps);
  const still=range[0]===range[1];
  // A frame which starts before a fractional exit is still inside the shot.
  const key=boundaries&&!still?Math.ceil(range[1]*fps-1e-8)-1:contextReviewFrame(range,fps,duration,true);
  if(key===undefined||(boundaries&&!still&&(key<first||key/fps>=duration||key/fps>=range[1])))return [];
  return still||first===key?[key]:[first,key];
}

type RequiredViews={decisionId:string;views:readonly SourceReviewView[]};

// Build cuts only at actual playback boundaries and registered visual observations.
// Sampled evidence supports its returned frames, not the gap between them.
function forwardCutEvidence(segment: Range, lastOriginalEnd: number, evidenceIds: string[],
  evidence: ReturnType<typeof windowEvidenceIndex>, fps: number) {
  const [start,end]=segment;
  const intervals: Range[]=[];
  const boundaries=new Set<number>();
  const firstFrame=(t:number)=>Math.ceil(t*fps-1e-8);
  let longEnd=lastOriginalEnd;
  for (const id of evidenceIds) {
    const observation=evidence.index.get(id);
    if (!observation || observation.archived) continue;
    const [from,to]=observation.range;
    const before=intervals.length;
    if (observation.samples) {
      for (const time of observation.samples) {
        if (time<start || time>=end || time<from || time>to) continue;
        const frame=Math.floor(time*fps+1e-8);
        if (frame<firstFrame(start)) continue;
        intervals.push([frame,frame+1]);
      }
    } else {
      const left=Math.max(start,from),right=Math.min(end,to);
      if (firstFrame(left)>=firstFrame(right)) continue;
      intervals.push([firstFrame(left),firstFrame(right)]);
      boundaries.add(right);
    }
    if (intervals.length>before && to>=lastOriginalEnd && to<=end) {
      const exclusive=from===to?Math.min(end,(Math.floor(to*fps+1e-8)+1)/fps):to;
      longEnd=Math.max(longEnd,exclusive);
    }
  }
  // A run of consecutive sampled frames needs one boundary, not a menu item per frame.
  const runs: Range[]=[];
  for (const [first,limit] of intervals.sort((a,b)=>a[0]-b[0])) {
    const last=runs.at(-1);
    if (last && first<=last[1]) last[1]=Math.max(last[1],limit);
    else runs.push([first,limit]);
  }
  for (const [,limit] of runs) boundaries.add(Math.min(end,limit/fps));
  // Keep the previously published long option in its position when it has real support.
  const originalCut: Range | undefined=start<lastOriginalEnd && lastOriginalEnd<longEnd
    && firstFrame(lastOriginalEnd)<firstFrame(longEnd)
    && runs.some(([first,limit])=>first<firstFrame(longEnd)&&firstFrame(lastOriginalEnd)<limit)
    ? [lastOriginalEnd,longEnd] : undefined;
  if (originalCut) boundaries.add(originalCut[1]);
  return {originalCut,boundaries,runs};
}

function forwardSlices(start:number,end:number,cutTimes:number[],runs:Range[],fps:number) {
  const cuts:Range[]=[];
  let left=start,run=0;
  for (const right of cutTimes) {
    if (right<=left) continue;
    if (right>end) break;
    const first=Math.ceil(left*fps-1e-8),limit=Math.ceil(right*fps-1e-8);
    while (run<runs.length && runs[run][1]<=first) run++;
    if (run===runs.length) break;
    if (first<limit && runs[run][0]<limit) cuts.push([left,right]);
    left=right;
  }
  return cuts;
}

function groupChoices(view:ReturnType<typeof spokenTeachingView>, required?: RequiredViews) {
  const doc=view.doc;
  const analysis = doc.clipMentorAnalysis;
  const breakdown = analysis?.source_breakdown;
  if (!analysis || !breakdown) return [];
  const evidence = new Map(analysis.evidence.map(entry => [entry.evidence_id, entry]));
  const frameTimes = [...new Set((analysis.observations ?? []).flatMap(observation => {
    if (observation.status !== 'images_returned' || observation.source_hash !== analysis.source.sourceContentHash) return [];
    return observation.frame_evidence_ids.flatMap(id => {
      const frame = evidence.get(id);
      if (frame?.kind !== 'source_frame' || frame.observation_id !== observation.observation_id
          || frame.call_status !== 'succeeded' || frame.source_frame === undefined) return [];
      const seconds = frame.source_frame / analysis.source.fps;
      return observation.requested_times_seconds.includes(seconds) && frame.time_seconds === seconds ? [seconds] : [];
    });
  }))];
  const pointsById=new Map(breakdown.points.map(point=>[point.point_id,point]));
  const forwardEvidence = breakdown.units.some(unit=>unit.revisit_purpose===null) && hasCurrentTeachingSource(doc)
    ? windowEvidenceIndex(analysis) : undefined;
  return breakdown.units.map((unit, index) => {
    const originalWindows=originalPlaybackRanges(breakdown,unit);
    const views = required && unit.teaching_selection?.creator_quality?.confirmed_decision_id === required.decisionId
      ? required.views : [];
    const segmentWindows = breakdown.segments.flatMap(segment => {
      const original = unit.original_segment_ids.includes(segment.segment_id);
      const explanation = unit.explanation_segment_ids.includes(segment.segment_id);
      if (!original && !explanation) return [];
      const points = breakdown.points.filter(point => point.segment_ids.includes(segment.segment_id));
      const fromEvidence = segment.visible_evidence_ids.flatMap(id => {
        const range = evidence.get(id)?.source_range_seconds;
        return range && range[0] < range[1] ? [range] : [];
      });
      const [segmentStart, segmentEnd] = segment.source_range_seconds;
      const reviewWindows = explanation ? views.filter(view=>view.kind==='moving').map(({range:[start,end]}):Range =>
        [Math.max(start,segmentStart),Math.min(end,segmentEnd)]) : [];
      const registered = [segment.source_range_seconds, ...(unit.original_source_ranges ?? []), ...fromEvidence, ...reviewWindows];
      const ranges = new Map(registered.filter(([start, end]) =>
        start >= 0 && end <= analysis.source.duration_seconds && start >= segmentStart && end <= segmentEnd && end > start
        && movingWindowFrameBounds([start,end],analysis.source.fps).first/analysis.source.fps<end)
        .map(seconds => [seconds.join(':'), seconds]));
      const moving=[...ranges.values()].map(seconds => ({segments:[segment], seconds, explanation, points, still:false, openingUnderlay:index===0 && original,
        original:original&&originalWindows.some(range=>range[0]===seconds[0]&&range[1]===seconds[1]),
      })).filter(window=>window.original||window.explanation||window.openingUnderlay);
      const stills=explanation ? frameTimes.filter(t=>t>=segmentStart&&t<segmentEnd).map((t) => ({
        segments:[segment], openingUnderlay:false, seconds:[t,t] as Range, original:false, explanation:true, points, still:true,
      })) : [];
      return [...moving,...stills];
    });
    // Keep existing choice numbers stable. Additional opening shots and continuous
    // playback spanning more than one evidence segment are offered after them.
    const windows = segmentWindows.filter(window => window.original || window.explanation);
    windows.push(...segmentWindows.filter(window => !window.original && !window.explanation));
    for (const seconds of originalWindows) {
      const [start, end] = seconds;
      if (start < 0 || end > analysis.source.duration_seconds || end <= start
          || movingWindowFrameBounds(seconds, analysis.source.fps).first / analysis.source.fps >= end
          || windows.some(w => w.original && w.seconds[0] === start && w.seconds[1] === end)) continue;
      const segments = breakdown.segments.filter(s => unit.original_segment_ids.includes(s.segment_id)
        && s.source_range_seconds[0] < end && s.source_range_seconds[1] > start);
      if (!segments.length || !rangesCover(segments.map(s => s.source_range_seconds), seconds, 1e-6)) continue;
      const points = breakdown.points.filter(p => segments.some(s => p.segment_ids.includes(s.segment_id)));
      windows.push({segments, seconds, original:true, explanation:false, still:false, openingUnderlay:index===0, points});
    }
    const lastOriginalEnd=originalWindows.at(-1)?.[1];
    if (unit.revisit_purpose===null && lastOriginalEnd!==undefined && forwardEvidence) {
      const playable=windows.filter(w=>!w.still&&(w.original||w.explanation));
      const firstOriginalEnd=Math.min(...originalWindows.map(([,end])=>end));
      const exits=new Set(playable.map(w=>w.seconds[1]));
      const segments=breakdown.segments.flatMap(segment=>{
        if (!unit.explanation_segment_ids.includes(segment.segment_id) || firstOriginalEnd>=segment.source_range_seconds[1]) return [];
        const moving=playable.filter(w=>w.explanation&&w.segments.includes(segment));
        if (!moving.length) return [];
        const {originalCut,boundaries,runs}=forwardCutEvidence(segment.source_range_seconds,lastOriginalEnd,
          segment.visible_evidence_ids,forwardEvidence,analysis.source.fps);
        for (const time of boundaries) exits.add(time);
        const registered=new Set(moving.map(w=>w.seconds.join(':')));
        const makeWindow=(seconds:Range)=>({...moving[0],seconds,original:false,openingUnderlay:false});
        if (originalCut&&!moving.some(w=>w.seconds[0]>=originalCut[0]&&w.seconds[1]<=originalCut[1])) {
          windows.push(makeWindow(originalCut));
          registered.add(originalCut.join(':'));
        }
        return [{segment,runs,registered,makeWindow}];
      });
      // Playback can move between overlapping segment registrations. Share cut times
      // across the group, but accept each slice only against its own segment's evidence.
      const ordered=[...exits].filter(time=>time>=firstOriginalEnd).sort((a,b)=>a-b);
      for (const {segment,runs,registered,makeWindow} of segments) {
        const [start,end]=segment.source_range_seconds;
        for (const seconds of forwardSlices(Math.max(start,firstOriginalEnd),end,ordered,runs,analysis.source.fps)) {
          if (!registered.has(seconds.join(':'))) windows.push(makeWindow(seconds));
        }
      }
    }
    const originalChoices = originalWindows.flatMap(([start, end]) => {
      const index = windows.findIndex(w => w.original && w.seconds[0] === start && w.seconds[1] === end);
      return index < 0 ? [] : [index + 1];
    });
    return {unit, group: index + 1, windows, views, originalChoices, originalWindows,
      points: unit.coverage.map((coverage, index) => {
        const point = pointsById.get(coverage.point_id);
        return {...coverage, choice:index + 1, point:point && view.pointFor(unit,point)};
      })};
  });
}

type Group = ReturnType<typeof groupChoices>[number];
// The writer and the save tool read the same teaching fields from the selected analysis.
export function firstCopyLesson(unit:Group['unit'], points:ReturnType<typeof primarySpokenPoints>, relationship?:string, confirmed:string[]=[], editorOwnsSelectionReason=false){
  return {unit_id:unit.unit_id,omission_loss:editorOwnsSelectionReason ? undefined : unit.teaching_selection?.omission_loss,
    buyerQuestions:points.map(point=>({point_id:point.point_id,question:point.buying_concern,
      ...(point.teaching_question ? {teachingQuestion:point.teaching_question} : {})})),
    ...(relationship ? {requiredRelationship:relationship} : {}), ...(confirmed.length ? {confirmedSpoken:confirmed} : {})};
}

function matchesDeliveredLesson(delivered:Row|undefined,registered:ReturnType<typeof firstCopyLesson>,unit:Group['unit']){
  if(!delivered || !isDeepStrictEqual(delivered.hook_curiosity,unit.teaching_selection?.hook_curiosity))return false;
  const {sourceSegments:_sources,registrationIssues:_issues,hook_curiosity:_hook,invalid_hook_point:_invalid,...content}=delivered;
  // Optional undefined values disappear on the wire. Compare every actual teaching key as well as the expected ones.
  const expected:Row=registered;
  return Object.keys({...expected,...content}).every(key=>isDeepStrictEqual(content[key],expected[key]));
}

type Window = Group['windows'][number];

function nextExplanationChoices(windows: Window[], previousEnd?: number) {
  return windows.flatMap((w,index)=>w.explanation && !w.still
    && (previousEnd===undefined || !isBackwardPlaybackCut(previousEnd,w.seconds[0])) ? [index+1] : []);
}

function sameFirstCopyChoices(sent:Group,current:Group|undefined) {
  return current?.unit.unit_id === sent.unit.unit_id
    && sent.unit.revisit_purpose===current.unit.revisit_purpose
    && isDeepStrictEqual(sent.originalWindows,current.originalWindows)
    && isDeepStrictEqual(sent.originalChoices,current.originalChoices)
    && isDeepStrictEqual(sent.points,current.points)
    && isDeepStrictEqual(sent.windows,current.windows);
}
function detailChoices(group:Group,main:Window) {
  if(!main.explanation)return [];
  return group.windows.flatMap((window,index)=>window.explanation&&window.segments[0].segment_id===main.segments[0].segment_id
    &&window.seconds[0]>=main.seconds[0]&&window.seconds[0]<main.seconds[1]
    &&window.seconds[1]<=main.seconds[1]?[index+1]:[]);
}

function focusPicture(window:Window, shortLabel:{ms:string;zh:string}|null, fps:number, duration:number) {
  const frame = contextReviewFrame(window.seconds,fps,duration,!!shortLabel);
  return frame === undefined ? undefined : {key:String(frame),seconds:frame/fps,selection:{
    segmentId:window.segments[0].segment_id,start:window.seconds[0],end:window.seconds[1],shortLabel:shortLabel??undefined,
  }};
}

// A paragraph registered to a segment can describe several different shots.
function windowEvidenceIndex(analysis:ClipMentorAnalysis) {
  const visual=teachingVisualWindows(analysis);
  const externalImport=analysis.audit.some(event=>event.action==='native_blueprint_import'&&event.actor.executor==='external_planner');
  const byId=new Map(analysis.evidence.map(entry=>[entry.evidence_id,entry]));
  const index=new Map<string,{text:string;range:readonly [number,number];samples?:number[];archived?:boolean}>();
  for(const entry of analysis.evidence){
    if(entry.kind!=='visible_action'&&entry.kind!=='source_frame')continue;
    const images=entry.supporting_evidence_ids.filter(id=>byId.get(id)?.kind==='source_frame');
    // Imported whole-video observations in older projects predate host receipts.
    // Preserve them as dated planning context, never as proof at the current cut.
    const archived=externalImport&&entry.kind==='visible_action'&&entry.call_status==='succeeded'
      &&entry.status==='model_observed_source_not_independent_quality_approval'
      &&entry.observation_method==='full_original_mp4_with_synchronized_audio_5fps_model_observation'
      &&!!entry.observation_id&&entry.source_ids.includes(entry.observation_id)&&!entry.supporting_evidence_ids.length;
    const range=visual.get(entry.evidence_id)??(archived?entry.source_range_seconds:undefined);
    if(!range||!range.every(Number.isFinite)||range[0]<0||range[1]>analysis.source.duration_seconds||range[0]>range[1])continue;
    const samples=images.flatMap(id=>{const point=visual.get(id);return point?[point[0]]:[];});
    if(samples.length!==images.length)continue;
    if(!samples.length&&range[0]===range[1])samples.push(range[0]);
    index.set(entry.evidence_id,{text:entry.text,range,...(samples.length?{samples}:{}),...(archived?{archived:true}:{})});
  }
  return {index,byId};
}

function scopedWindowFacts(window:Window,points:Group['points'],source:ReturnType<typeof windowEvidenceIndex>|undefined) {
  if(!source)return {point_choices:[],...(!window.still?{visible:[]}:{})};
  const {index,byId}=source;
  const matching=new Set<string>();
  const visible:string[]=[];
  const surrounding:Array<{text:string;source_range_seconds:readonly [number,number];sampled_in_window?:number[];historical_candidate?:true}>=[];
  for(const id of new Set(window.segments.flatMap(segment=>segment.visible_evidence_ids))){
    const entry=index.get(id);
    if(!entry)continue;
    const inWindow=entry.samples?.filter(t=>teachingWindowIntersection(window.seconds,[t,t]));
    if(inWindow?!inWindow.length:!teachingWindowIntersection(window.seconds,entry.range))continue;
    matching.add(id);
    if(window.still)continue;
    const [a,b]=window.seconds;
    if(!entry.archived&&!inWindow&&a<=entry.range[0]&&entry.range[1]<=b)visible.push(entry.text);
    else surrounding.push({text:entry.text,source_range_seconds:entry.range,...(inWindow?{sampled_in_window:inWindow}:{}),...(entry.archived?{historical_candidate:true as const}:{})});
  }
  const point_choices=points.filter(p=>{
    if(p.treatment==='omit'||!window.points.some(point=>point.point_id===p.point_id))return false;
    const visualIds=p.point?.teaching_basis?.evidence_ids.filter(id=>{
      const kind=byId.get(id)?.kind;
      return !kind||kind==='visible_action'||kind==='source_frame';
    })??[];
    return !visualIds.length||visualIds.some(id=>matching.has(id));
  }).map(p=>p.choice);
  return {point_choices,...(!window.still?{visible}:{}),...(surrounding.length?{surrounding_observations:surrounding}:{})};
}

function firstCopyChoices(doc: ProjectDoc, groups: ReturnType<typeof groupChoices>, scopedWindowEvidence:boolean, mainPoint?:string, writeDelivery=true) {
  const evidence = new Map(doc.clipMentorAnalysis?.evidence.map(item => [item.evidence_id, item.text]));
  const source=doc.clipMentorAnalysis?.source;
  const windowEvidence=scopedWindowEvidence&&doc.clipMentorAnalysis&&hasCurrentTeachingSource(doc)?windowEvidenceIndex(doc.clipMentorAnalysis):undefined;
  return groups.map(({unit, group, windows, points, views, originalChoices}) => ({
    group, unit_id: unit.unit_id, original_playback_choices: originalChoices,
    spokenRole:visualOnlyTeachingUnit(unit)?'visual_only' as const
      :mainPoint?(unit.coverage.some(point=>point.point_id===mainPoint&&point.treatment==='explain')?'main' as const:'bridge' as const):undefined,
    ...(unit.revisit_purpose === null && originalChoices.length ? {after_original_choices:
      nextExplanationChoices(windows,windows[originalChoices.at(-1)!-1].seconds[1])} : {}),
    points: points.map(({choice, point_id, treatment, point}) =>
      ({choice, point_id, treatment, source_buyer_question: point?.buying_concern})),
    ...(mainPoint&&points.some(point=>point.point_id===mainPoint&&point.treatment==='explain')?{
      mainTeaching:points.filter(point=>point.point_id===mainPoint&&point.treatment==='explain').map(({choice,point})=>({
        choice,buyerConcern:point?.buying_concern,filmingDecision:unit.teaching_selection?.decision??point?.teaching_question,
        viewerCanJudge:point?.teaching_basis?.connection,
      }))[0],
    }:{}),
    ...(source&&views.length?{required_views:views.map(({labelZh,labelMs,...view})=>({
      label_zh:labelZh,label_ms:labelMs,kind:view.kind,
      detail_choices:windows.flatMap((window,index)=>{
        const frame=window.explanation&&focusPicture(window,{zh:labelZh,ms:labelMs},source.fps,source.duration_seconds);
        return frame&&matchesRequiredReviewView(frame,{labelZh,labelMs,...view},source.fps)?[index+1]:[];
      }),
    }))}:{}),
    windows: windows.map(({segments, seconds, original, explanation, points: related, still, openingUnderlay}, index) => ({
      choice: index + 1, seconds, original, ...(writeDelivery&&openingUnderlay ? {opening_underlay:true} : {}), explanation:explanation&&!still,
      ...(still?{detail_only:'still'}:explanation?{detail_choices:detailChoices(groups[group-1],windows[index])}:{}),
      ...(scopedWindowEvidence?scopedWindowFacts(windows[index],points,windowEvidence):{
        point_choices: points.filter(p => related.some(entry => entry.point_id === p.point_id)).map(p => p.choice),
        ...(!still?{visible:[...new Set(segments.flatMap(s => s.visible_evidence_ids))].map(id => evidence.get(id)).filter(Boolean)}:{})}),
    })),
  }));
}

const firstCopyDescription = 'Save a first-draft group with set_copy_candidate. Choose group, evidence points and picture windows by number. The host fills all IDs and revisions. For evidence, use append or revise.';

// Keep author instructions and the validator on the same field definition.
function describeFirstCopyFields(schema: Row): string {
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (Array.isArray(schema.enum)) return schema.enum.map(value => JSON.stringify(value)).join(' | ');
  if (schema.type === 'array') return 'Array<' + describeFirstCopyFields(schema.items as Row) + '>';
  if (schema.type === 'object') {
    if (Array.isArray(schema.allOf) && schema.allOf.every(branch=>branch.then?.properties)) return schema.allOf.map(branch => describeFirstCopyFields(branch.then)).join(' | ');
    const required = Array.isArray(schema.required) ? schema.required : [];
    const fields = Object.entries(schema.properties as Record<string, Row>).map(([key, field]) =>
      key + (required.includes(key) ? '' : '?') + ': ' + describeFirstCopyFields(field));
    return '{' + fields.join(', ') + '}';
  }
  return schema.type === 'integer' ? 'integer' : String(schema.type);
}

const firstCopyModelDescription = [
  firstCopyDescription,
  'set_copy_candidate input ' + describeFirstCopyFields(firstCopySchema),
  ...[line, phase, detail, record, firstCopySchema].flatMap(schema =>
    Object.entries(schema.properties as Record<string, Row>).flatMap(([name, field]) =>
      typeof field.description === 'string' ? [name + ': ' + field.description] : [])),
  'List phases in playback order.',
].join('\n');

type ConfirmedCopyLimit = {group:number; referenceWords:number; maxWords:number};
const wordCount = (text:string) => text.trim().split(/\s+/u).length;

const lengthView = 'draft_length';
const lengthRequest = shape({view:{const:lengthView}, group:choice, narration_ms:list(nonempty,1)});
const validLengthRequest = windowValidator.compile(lengthRequest);

function draftLength(lines:string[], limit?:ConfirmedCopyLimit,maxSentences=sentencesPerDecision) {
  const sentences = lines.flatMap(firstCopySpokenSentences);
  const words = wordCount(lines.join(' '));
  return {sentences, sentenceCount:sentences.length, maxSentences, words,
    ...(limit ? {maxWords:limit.maxWords} : {}),
    withinLength:sentences.length>0 && sentences.length<=maxSentences && (!limit || words<=limit.maxWords)};
}

function confirmedCopyLimits(approved:ReturnType<typeof approvedSourcePictures>, groups:Group[], task:Pick<ProductionTask,'input'>, duration:number): ConfirmedCopyLimit[] {
  return groups.flatMap(({group,unit}) => {
    const decision = unit.teaching_selection?.creator_quality?.confirmed_decision_id;
    const reference = approved?.groups.find(item => item.confirmedDecisionId === decision);
    if (!reference) return [];
    const anchor = task.input.panelDelivery?.creatorReference?.groups.find(item => item.id === decision);
    if (!anchor) return [];
    // The archived wording still measures this group's length budget after an editor changes its lesson.
    const spoken = new Set(confirmedPicturePhases(anchor.pictures,duration).flatMap(phase =>
      phase.stage === 'explanation' && phase.narration ? [phase.narration.text] : []));
    if (!spoken.size) return [];
    const measured = creatorCopyMeasures([...spoken].map(narration => ({narration})));
    if (measured.sentences !== anchor.sentences || measured.longestSentence !== anchor.longestSentence) return [];
    const referenceWords = wordCount([...spoken].join(' '));
    return [{group,referenceWords,maxWords:Math.floor(Math.max(referenceWords + 5,referenceWords * 1.25))}];
  });
}

export function firstCopySchemaForModel(schema: AgentToolSchema, endings:ConfirmedEndings={}, listenerDraft=false, scopedWindowEvidence=false, limits:ConfirmedCopyLimit[]=[], writeDelivery=true): AgentToolSchema {
  if (listenerDraft && schema.name==='read_clipmentor_analysis') {
    const input=schema.input_schema, fields=input.properties??{};
    const view=fields.view as {enum:string[]};
    return {...schema,description:schema.description+' Before your first save, use draft_length with the exact Malay lines to see the sentences and word count the save tool will count.',
      input_schema:{...input,properties:{...fields,...lengthRequest.properties,view:{...view,enum:[...view.enum,lengthView]}},
        allOf:[...(Array.isArray(input.allOf)?input.allOf:[]),
          {if:{required:['view'],properties:{view:{const:lengthView}}},then:lengthRequest,
            else:{not:{anyOf:[{required:['group']},{required:['narration_ms']}]}}}]}};
  }
  if (schema.name !== tool) return schema;
  const audiences=Object.keys(endings);
  const item=audiences.length?{...delivery,required:delivery.required.filter(key=>key!=='line'),
    allOf:[{if:{properties:{section_id:{not:{enum:audiences}}}},then:{required:['line']}}]}:delivery;
  const detailUse='Only an explanation phase with a sentence may use detail_choices. On original playback omit detail or send an empty array, including when that window is also available for explanation.';
  const scopedPhase={...phase,description:detailUse,anyOf:[{required:['sentence']},{properties:{detail:{maxItems:0}}}]};
  const {delivery_sections:_delivery,...bodyFields}=record.properties;
  const copyRecord={...record,properties:{...bodyFields,
    ...(listenerDraft?{lines:{...record.properties.lines as Row,maxItems:sentencesPerDecision,
      description:[`1–${sentencesPerDecision} Malay sentences in total for this group's teaching decision.`,
        ...limits.map(item=>`Group ${item.group}: up to ${item.maxWords} words (confirmed copy: ${item.referenceWords}).`)].join(' ')}}:{}),
    ...(writeDelivery?{delivery_sections:list(item,1)}:{}),
    ...(scopedWindowEvidence?{phases:{...record.properties.phases as Row,items:scopedPhase}}:{})}};
  const contract={...firstCopySchema,properties:{...firstCopySchema.properties,record:copyRecord}};
  const description=firstCopyModelDescription.replace(describeFirstCopyFields(firstCopySchema),describeFirstCopyFields(contract))
    +(writeDelivery&&audiences.length?'\n'+audiences.join('、')+' 的 line 由宿主从确认稿填入。其他交付段仍须提交 line。':'');
  return {...schema, description: description+(scopedWindowEvidence?'\n'+scopedPhase.description+
    '\nSurrounding observations describe their registered interval; sampled_in_window marks only the instants seen. Choose a registered still for a single moment, or use view_asset_frames with group, window_choice and sample="boundaries" to check both ends before describing a moving shot.':'')+(listenerDraft
    ?'\nWrite what the creator hears in lines[].narration_ms. Put directions for the editor in phases[].picture. Before submitting, read draft_length with these exact lines. If over length, retain what the buyer learns and how the creator demonstrates it.':''),
    input_schema: {type: 'object', properties: {...firstCopySchema.properties,
      action: {type: 'string', enum: [copy, 'import', 'revise', 'append', 'set_source_breakdown']},
      record: {type: 'object', properties: copyRecord.properties, description: 'Group copy and pictures for set_copy_candidate. Other actions use their existing evidence fields.'}},
      required: ['action'],
      allOf: [
        {if: {properties: {action: {const: copy}}}, then: contract},
        {if: {properties: {action: {not: {const: copy}}}}, then: {properties: schema.input_schema.properties, required: schema.input_schema.required,
          ...(Array.isArray(schema.input_schema.allOf) ? {allOf: schema.input_schema.allOf} : {})}},
      ]}};
}

/** Materialize approved original playback without giving the writer a narration slot. */
export function materializeVisualOnlyCopy(doc:ProjectDoc,writable?:readonly string[]){
  const analysis=doc.clipMentorAnalysis;
  const breakdown=analysis?.source_breakdown;
  if(!analysis||!breakdown)return doc;
  const updatedUnits=new Map<string,typeof breakdown.units[number]>();
  const blueprint=analysis.blueprint.map(entry=>{
    const unit=breakdown.units.find(group=>group.unit_id===entry.unit_id);
    if(!unit||!visualOnlyTeachingUnit(unit)||writable&&!writable.includes(entry.unit_id))return entry;
    const ranges=originalPlaybackRanges(breakdown,unit);
    if(!ranges.length)throw Error('仅播画面的段落需要已核定的原片窗。');
    const phases=ranges.map(range=>{
      const segments=breakdown.segments.filter(segment=>unit.original_segment_ids.includes(segment.segment_id));
      if(!rangesCover(segments.map(segment=>segment.source_range_seconds),range,1e-6)||range[1]<=range[0])
        throw Error('仅播画面的窗口超出已登记原片。');
      return {mode:'original',source_range_seconds:range,picture:originalPhaseLabel.text,
        segment_ids:segments.filter(segment=>segment.source_range_seconds[0]<range[1]&&segment.source_range_seconds[1]>range[0])
          .map(segment=>segment.segment_id)};
    });
    const prior=(entry as {internal_review?:Row}).internal_review??{};
    const old=prior[String(prior.current_script_candidate)] as Row|undefined;
    const oldPlan=prior[String(prior.current_picture_plan)] as Row|undefined;
    if(Array.isArray(old?.lines)&&!old.lines.length&&!unit.revisits.length&&isDeepStrictEqual(oldPlan?.phases,phases))return entry;
    const id=randomUUID(),candidateId='script_candidate_'+id,planId='picture_plan_'+id;
    const pending={status:'candidate',review_status:'pending',production_allowed:false};
    const candidate={...pending,lines:[],base_revision:analysis.revision,source_candidate_id:prior.current_script_candidate??null};
    const plan={...pending,phases,selected_narration:[],script_candidate_id:candidateId,source_binding:analysis.source,
      base_analysis_revision:analysis.revision,viewer_stage_cues:{
        original:{...originalPhaseLabel,enter:'原片开始',exit:'原片结束'},revisit:[],layout:{placement:'top_strip'}},
      ...(oldPlan?.delivery_sections?{delivery_sections:oldPlan.delivery_sections}:{})};
    const playback={...unit};
    registerGroupedPlayback(playback,plan,candidate);
    updatedUnits.set(unit.unit_id,playback);
    return {...entry,internal_review:{...prior,current_script_candidate:candidateId,current_picture_plan:planId,
      [candidateId]:candidate,[planId]:plan}};
  });
  if(!updatedUnits.size)return doc;
  const {production_copy_review:_oldApproval,...draft}=analysis;
  const source_breakdown={...breakdown,units:breakdown.units.map(unit=>updatedUnits.get(unit.unit_id)??unit)};
  return {...doc,clipMentorAnalysis:{...draft,blueprint,source_breakdown,revision:analysis.revision+1}};
}

export function firstCopyAuthor(getDoc: () => ProjectDoc, required?:RequiredViews, endings:ConfirmedEndings={}, scopedWindowEvidence=false,
  lessonTask?:Pick<ProductionTask,'input'>, requireTeachingLine=!!lessonTask&&requiresTeachingLine(lessonTask.input),
  mainPoint?:string, writeDelivery=true, openingMetrics?: ReturnType<typeof openingSpokenMetrics>) {
  const readView = () => spokenTeachingView(getDoc(),lessonTask);
  const view=readView(), doc=view.doc;
  const groups = structuredClone(groupChoices(view,required));
  const approved = lessonTask && approvedSourcePictures(doc,lessonTask);
  const limits = lessonTask && confirmedCopyLimits(approved,groups,lessonTask,doc.clipMentorAnalysis?.source.duration_seconds ?? 0);
  const topics = lessonTask && frozenTeachingTopics(doc,lessonTask);
  const relationships = creatorNarrationRelationships(topics && 'guidance' in topics ? topics.guidance : undefined);
  const source = structuredClone(doc.clipMentorAnalysis?.source);
  const pendingLengths = new Map<string,ReturnType<typeof draftLength>>();
  const groupId = (args: Row) => groups[Number(args.group) - 1]?.unit.unit_id
    ?? groups.find(({unit}) => unit.unit_id === args.id)?.unit.unit_id;
  const choices=firstCopyChoices(doc,groups,scopedWindowEvidence,mainPoint,writeDelivery);
  return {
    limits,
    choices,
    groupId,
    prepareLengthRead(args:Row,id:string) {
      const group=groups.find(item=>item.group===args.group);
      const role=choices.find(item=>item.group===args.group)?.spokenRole;
      if (!validLengthRequest(args) || !group||role==='visual_only')
        return {args,failure:{error:'请选择现行组号，并按行传入马来语正文。'}};
      pendingLengths.set(id,draftLength(args.narration_ms as string[],limits?.find(item=>item.group===args.group),role==='bridge'?bridgeCopyMaxSentences:undefined));
      return {args:{view:'current_copy',copyPart:'summary',unitId:group.unit.unit_id}};
    },
    takeLengthRead(id:string) {
      const result=pendingLengths.get(id);
      pendingLengths.delete(id);
      return result;
    },
    isWindowRequest(args:Row){
      return Object.hasOwn(args,'group')||Object.hasOwn(args,'window_choice')||(scopedWindowEvidence&&Object.hasOwn(args,'sample'));
    },
    async inspectWindow(args:Row,signal:AbortSignal){
      if(!(scopedWindowEvidence?validateScopedWindow:validateWindow)(args))return {error:scopedWindowEvidence
        ?'请选本组 group 和 window_choice。查看首尾可另填 sample="boundaries"。':'请只填本组 group 和 window_choice。'};
      const group=groups[Number(args.group)-1];
      const index=Number(args.window_choice)-1;
      const selected=group?.windows[index];
      const view=readView(), live=view.doc;
      const liveGroup=groupChoices(view,required)[Number(args.group)-1];
      if(!selected||!sameFirstCopyChoices(group,liveGroup)||!isDeepStrictEqual(live.clipMentorAnalysis?.source,doc.clipMentorAnalysis?.source))
        return {error:'请选择当前组登记的窗口。'};
      const source=live.clipMentorAnalysis!.source;
      const boundaries=args.sample==='boundaries';
      const frames=firstCopyPreviewFrames(selected.seconds,source.fps,source.duration_seconds,boundaries);
      if(!frames.length)return {error:'该窗口内没有可显示的原片帧。'};
      const sample=await blueprintSourceSample(live,frames,signal);
      if(!sample)return {error:'暂时无法读取已登记的原片帧。'};
      return {group:group.group,window_choice:index+1,assetId:source.asset_id,source_range_seconds:selected.seconds,
        ...(!selected.still&&group.unit.revisit_purpose===null?{next_explanation_choices:nextExplanationChoices(group.windows,selected.seconds[1])}:{}),
        frames:frames.map((frame,index)=>({frame,sourceTimeMs:frame/source.fps*1000,role:selected.still?'定格':index===0?'实际入点':boundaries?'窗内末帧':'标注预览帧',
          sha256:sample.pictures.get(frame)!.sha256})),
        __images:frames.map(frame=>({frame,base64:sample.pictures.get(frame)!.bytes.toString('base64')}))};
    },
    resolve(args: Row, id: string, actor: Row, voice?: {provider: string; voiceId: string}, references?: References, deliveredLesson?: Row) {
      const view=readView(), live=view.doc;
      if(!writeDelivery&&args.action===copy&&args.record&&typeof args.record==='object'&&!Array.isArray(args.record)){
        const {delivery_sections:_delivery,...body}=args.record as Row;
        args={...args,record:body};
      }
      const index = Number(args.group) - 1;
      let current=groups;
      if (args.action === copy && groups[index]) {
        const role=choices[index]?.spokenRole;
        if(role==='visual_only')return failure(args,groups[index].unit.unit_id,'first_copy_visual_only','本组按已核定的原片画面播放，无需口播。');
        const lines=(args.record as Partial<Draft>|undefined)?.lines;
        if(role==='bridge'&&Array.isArray(lines)&&lines.every(line=>typeof line?.narration_ms==='string')
           &&draftLength(lines.map(line=>line.narration_ms)).sentenceCount>bridgeCopyMaxSentences)
          return failure(args,groups[index].unit.unit_id,'first_copy_bridge_length','承接只用一句，保留它与整片主讲的关系。');
        current = groupChoices(view,required);
        if (lessonTask && current[index]) {
          const unit = current[index].unit;
          const decision = unit.teaching_selection?.creator_quality?.confirmed_decision_id;
          const reference = approved?.groups.find(item=>item.confirmedDecisionId===decision);
          const spoken = [...new Set(reference?.phases.flatMap(p=>p.narration?[p.narration.text]:[]))];
          const points = view.primaryPoints(unit);
          const originalSelection=groups[index].unit.teaching_selection;
          const editorOwnsSelectionReason = lessonTask?.input.blueprintGeneration?.authorEvidence === 'scoped-source-v1' || current[index].views.length > 1;
          if (unit.teaching_selection?.decision!==originalSelection?.decision || decision!==originalSelection?.creator_quality?.confirmed_decision_id
            || !matchesDeliveredLesson(deliveredLesson,firstCopyLesson(unit,points,decision && relationships.get(decision),spoken,editorOwnsSelectionReason),unit))
            return failure(args,unit.unit_id,'first_copy_choices_changed','本组收到的教学取舍与登记不一致，或混入了画面安排。本次首稿未保存。');
        }
        const sections = (args.record as Partial<Draft> | undefined)?.delivery_sections;
        const usesOpening = Array.isArray(sections) && sections.some(section => section?.picture?.layout?.kind === 'original_underlay');
        if (!isDeepStrictEqual(source, live.clipMentorAnalysis?.source) || !sameFirstCopyChoices(groups[index], current[index])
            || (usesOpening && !sameFirstCopyChoices(groups[0], current[0]))) {
          return failure(args, groups[index].unit.unit_id, 'first_copy_choices_changed', '本组使用的原片、证据或窗口已更新，请从现行分析重新取得写稿选项。');
        }
      }
      const resolved=resolveFirstCopy(live,current,groupId(args),applyEndingWords(args,endings,true),
        id,actor,voice,references,limits,requireTeachingLine,openingMetrics);
      if(args.action===copy&&mainPoint&&choices[index]?.spokenRole==='main'&&!resolved.failure&&requireTeachingLine){
        const record=resolved.args.record as {lines:Array<{id:string;point_ids:string[]}>;plan:{creator_conclusion_line_id?:string}};
        const conclusion=record.lines.find(line=>line.id===record.plan.creator_conclusion_line_id);
        if(!conclusion?.point_ids.includes(mainPoint))return failure(args,groups[index].unit.unit_id,
          'first_copy_main_teaching_line','请选择实际讲到整片主讲的那句口播。');
      }
      return resolved;
    },
  };
}

function failure(args: Row, unitId: string | undefined, code: string, error: string, fields?: string[], allowed_fields?: string[]) {
  return {args, failure: {code, error, location: '组 ' + (unitId ?? '未选择'),
    ...(fields ? {fields} : {}), ...(allowed_fields ? {allowed_fields} : {})}};
}

function assetBinding(doc: ProjectDoc, id: unknown) {
  const asset = doc.assets.find(a => a.id === id);
  if (!asset?.src || !asset.sourceContentHash) throw Error('交付图片未登记或缺少已登记的素材指纹。');
  return {asset_id: asset.id, src: asset.src, sha256: asset.sourceContentHash};
}

function deliveryPlan(doc: ProjectDoc, item: DraftDelivery, firstWindows: ReturnType<typeof groupChoices>[number]['windows'],
  voice: {provider: string; voiceId: string} | undefined) {
  const {line, picture, section_id} = item;
  if (!voice) throw Error('没有已登记的交付配音。');
  const layout = picture.layout;
  let currentLayout: Row | undefined;
  if (layout?.kind === 'original_underlay') {
    const {window_choice, ...presentation} = layout;
    const window = firstWindows[Number(window_choice) - 1];
    if (!window?.openingUnderlay) throw Error('片头铺底请选择第一组标为 opening_underlay 的原片窗口。');
    currentLayout = {...presentation, source: assetBinding(doc, doc.clipMentorAnalysis?.source.asset_id), range: window.seconds};
  } else if (layout) {
    currentLayout = {...layout};
    for (const key of ['poster', 'product', 'storyboard', 'attachment']) {
      if (layout[key]) currentLayout[key] = assetBinding(doc, (layout[key] as Row).asset_id);
    }
  }
  const {layout: _layout, asset_id, ...presentation} = picture;
  return {section_id, kind: section_id === 'opening' ? 'performance_opening' : 'creator_invitation',
    line: {...line, line_id: 'delivery-' + section_id, caption_lines: line.caption_lines ?? teachingCaptionLines(line.narration_ms), labels: line.labels ?? []},
    evidence_ids: item.evidence_ids,
    picture: {...presentation, ...assetBinding(doc, asset_id), ...(currentLayout ? {layout: currentLayout} : {})},
    voice: {...voice, speed: 1}};
}

// A literal list of registered picture labels is detectable without judging Malay prose.
function listsDemonstrationLabels(sentence: string, views: readonly SourceReviewView[]) {
  if (views.length < 3) return false;
  const labels = views.map(view => view.labelMs.toLocaleLowerCase('ms'));
  const parts = sentence.toLocaleLowerCase('ms').split(/(?:[,;]\s*(?:(?:dan|atau|serta)\s+)?|\s+(?:dan|atau|serta)\s+)/u)
    .map(part => part.trim().replace(/[^\p{L}\p{N}]+$/u, ''));
  for (let i = 1; i < parts.length - 1; i++) {
    const middle = parts[i];
    if (!labels.includes(middle)) continue;
    const first = labels.find(label => parts[i-1] === label || parts[i-1].endsWith(' ' + label));
    const last = labels.find(label => parts[i+1] === label || parts[i+1].startsWith(label + ' '));
    if (first && last && new Set([first, middle, last]).size === 3) return true;
  }
  return false;
}

function resolveFirstCopy(doc: ProjectDoc, groups: ReturnType<typeof groupChoices>, unitId: string | undefined, args: Row, id: string, actor: Row,
  voice?: {provider: string; voiceId: string}, resolve?: References, limits?:ConfirmedCopyLimit[], requireTeachingLine=false,
  openingMetrics?: ReturnType<typeof openingSpokenMetrics>): ReturnType<References> {
  const fail = (code: string, error: string, fields?: string[], allowed?: string[]) => failure(args, unitId, code, error, fields, allowed);
  if (laterWrites.includes(String(args.action))) return fail('first_copy_action', '首轮请用 set_copy_candidate 保存本组口播和画面安排。');
  if (args.action !== copy) return resolve?.(tool, args, id) ?? {args};
  if (!validate(args)) {
    const errors = validate.errors ?? [];
    const extra = errors.filter(issue => issue.keyword === 'additionalProperties');
    const fields = [...new Set(extra.map(issue => (issue.instancePath || '/') + ' ' + issue.params.additionalProperty))];
    const fieldsByObject = new Map(extra.map(issue => {
      // JSON Pointer in schemaPath points back to the same advertised contract.
      const path = issue.schemaPath.split('/').slice(1, -1);
      const schema = path.reduce<unknown>((entry, key) => (entry as Row | undefined)?.[key], firstCopySchema) as Row | undefined;
      return [issue.instancePath || '/', Object.keys(schema?.properties as Row ?? {})] as const;
    }));
    const guidance = [...fieldsByObject].map(([path, allowed]) => path + ' 允许字段 ' + allowed.join('、'));
    return fields.length ? fail('extra_fields', '首稿包含额外字段。' + fields.join('、') + '。' + guidance.join('；'),
      fields, [...new Set([...fieldsByObject.values()].flat())])
      : fail('first_copy_input', '首稿参数不完整：' + errors.slice(0, 4).map(issue => issue.instancePath + ' ' + issue.message).join('；'));
  }
  const group = groups[Number(args.group) - 1];
  const analysis = doc.clipMentorAnalysis;
  const liveUnit = analysis?.blueprint.find(unit => unit.unit_id === group?.unit.unit_id);
  if (!analysis || !group || !liveUnit) return fail('first_copy_group', '请选择已登记的组号。');
  const references = resolve?.(tool, args, id);
  if (references?.failure) return references;
  const draft = (references?.args ?? args).record as Draft;
  if (limits) {
    // Each saved group has one selected teaching decision. Windows, evidence points and labels are its examples.
    const limit = limits.find(item=>item.group === group.group);
    const {sentences,words} = draftLength(draft.lines.map(line=>line.narration_ms),limit);
    if (!sentences.length || sentences.length > sentencesPerDecision)
      return fail('first_copy_input', `本组一个教学决定允许 1–${sentencesPerDecision} 句马来语，当前为 ${sentences.length} 句。`);
    const normalized = sentences.map(sentence=>sentence.toLocaleLowerCase('ms').replace(/[^\p{L}\p{N}]+/gu,' ').trim());
    if (new Set(normalized).size !== sentences.length)
      return fail('first_copy_input', '本组两句口播重复了同一句。');
    if (isSpokenViewTour(sentences.join(' '),group.views.map(view=>view.labelMs))
      || sentences.some(sentence => listsDemonstrationLabels(sentence, group.views)))
      return fail('first_copy_input', '本组口播逐一列举了画面已给的部位。口播保留本组选镜判断和用途。');
    if (limit && words > limit.maxWords)
      return fail('first_copy_input', `本组确认口播 ${limit.referenceWords} 词，当前首稿上限 ${limit.maxWords} 词。`);
  }
  const content = draft.lines.map(({point_choices, cue: _cue, ...words}, index) => ({
    ...words, id: group.unit.unit_id + '-L' + (index + 1),
    caption_lines: words.caption_lines ?? teachingCaptionLines(words.narration_ms),
    point_ids: point_choices.map(p => group.points[p - 1]?.point_id),
  }));
  if (content.some(line => line.point_ids.some(id => !id))) return fail('first_copy_evidence', '请选择本组已登记的证据点编号。');
  const phases = [];
  const focusFrames:NonNullable<ReturnType<typeof focusPicture>>[]=[];
  const galleryRuns:Array<{each:typeof focusFrames;sentences:number[]}>=[];
  let galleryRun:typeof galleryRuns[number]|undefined;
  const ranges: Range[][] = content.map(() => []);
  for (const [index, phase] of draft.phases.entries()) {
    const window = group.windows[phase.window_choice - 1];
    const isOriginal = phase.sentence === undefined;
    const sentence = isOriginal ? undefined : content[phase.sentence! - 1];
    const previousChoice=draft.phases[index-1]?.window_choice ?? (group.originalChoices.length===1?group.originalChoices[0]:undefined);
    const previousEnd=group.unit.revisit_purpose===null && previousChoice!==undefined ? group.windows[previousChoice-1]?.seconds[1] : undefined;
    const wrongRole=!window || window.still || (isOriginal ? !window.original : !window.explanation);
    const backward=!wrongRole && !isOriginal && previousEnd!==undefined && isBackwardPlaybackCut(previousEnd,window.seconds[0]);
    if (wrongRole || backward) {
      const alternatives=isOriginal ? group.originalChoices : nextExplanationChoices(group.windows,previousEnd);
      const role=isOriginal?'原声':'讲解';
      const hint=alternatives.length ? '可选编号：'+alternatives.join('、')
        : !isOriginal&&previousEnd!==undefined ? '上一窗结束后没有可用讲解窗，请核对登记片段和原片证据。' : '本组尚无可用的'+role+'窗。';
      const reason=backward?'本组已登记顺接，该讲解窗从上一窗结束前起播。':`第 ${index + 1} 个画面用于${role}，不能使用窗 ${phase.window_choice}。`;
      return fail(backward?'picture_plan_revisit_purpose_missing':'first_copy_window',reason+hint);
    }
    const source_range_seconds = window.seconds;
    const picture = {mode: isOriginal ? 'original' : 'explanation', source_range_seconds, segment_ids: window.segments.map(s => s.segment_id), picture: phase.picture};
    if (isOriginal) {
      if (phase.detail?.length) return fail('first_copy_window_detail', '原声画面只选原片窗口。请将说明细节放在对应的讲解画面。');
      phases.push(picture);
      galleryRun=undefined;
      continue;
    }
    if (!sentence) return fail('first_copy_sentence', `第 ${index + 1} 个画面请选择本组这一稿中的口播句序号。`);
    if(!galleryRun){
      galleryRun={each:[],sentences:[]};
      galleryRuns.push(galleryRun);
    }
    galleryRun.sentences.push(phase.sentence!);
    const options=detailChoices(group,window);
    const details = (phase.detail ?? []).map(detail => ({...detail, window: group.windows[detail.window_choice - 1]}));
    const outside = details.find(({window_choice}) => !options.includes(window_choice));
    if (outside)
      return fail('first_copy_window_detail', `第 ${phase.sentence} 句的画面 ${index + 1} 中，细节窗请选择讲解窗 ${phase.window_choice} 清单中的编号 ${options.join('、')}。`);
    const detailRanges = [];
    for (const {window, window_choice, purpose, label_choice} of details) {
      let short_label = null;
      if (label_choice !== undefined) {
        const ms = sentence.labels?.[label_choice - 1], zh = sentence.labels_zh?.[label_choice - 1];
        if (!ms?.trim() || !zh?.trim() || !labelTranslationsShape(sentence.labels_zh, sentence.labels))
          return fail('first_copy_window_label', `第 ${phase.sentence} 句的细节窗 ${window_choice} 请选择本句已有的一对马来语和中文短标编号。`);
        short_label = {ms, zh: zh.trim()};
      }
      const focus=focusPicture(window,short_label,analysis.source.fps,analysis.source.duration_seconds);
      if(!focus)return fail('first_copy_window_detail',`第 ${phase.sentence} 句选择的细节窗 ${window_choice} 没有可读帧，请换本句已有窗口。`);
      focusFrames.push(focus);
      if(window.still||phase.window_choice===window_choice)galleryRun.each.push(focus);
      detailRanges.push({segment_id: window.segments[0].segment_id, source_range_seconds: window.seconds, purpose, short_label});
    }
    ranges[phase.sentence! - 1].push(source_range_seconds);
    phases.push({...picture, line_id: sentence.id, point_ids: sentence.point_ids,
      ...(detailRanges.length ? {detail_source_ranges: detailRanges} : {})});
  }
  if (ranges.some(windows => !windows.length)) return fail('first_copy_sentence_window', '每句口播须选对应的讲解窗口。');
  if (limits) {
    let sourceEvidence: ReturnType<typeof windowEvidenceIndex> | undefined;
    for (const [index, line] of content.entries()) {
      const unsupported = unsupportedFilmingInstruction(line.narration_ms, () => {
        if (!hasCurrentTeachingSource(doc)) return [];
        sourceEvidence ??= windowEvidenceIndex(analysis);
        return draft.phases.filter(phase => phase.sentence === index + 1).flatMap(phase => {
          const window = group.windows[phase.window_choice - 1];
          // A sampled still or the author's picture direction cannot establish a separate take.
          return window.segments.flatMap(segment => segment.visible_evidence_ids.flatMap(id => {
            const observation = sourceEvidence!.index.get(id);
            const entry = sourceEvidence!.byId.get(id);
            if (!observation || observation.archived || entry?.kind !== 'visible_action' || entry.call_status !== 'succeeded') return [];
            const hasMotionReceipt = entry.observation_method === 'saved_source_video_model_receipt'
              || (!!entry.observation_id && new Set(observation.samples).size > 1
                && observation.samples!.every(time => window.seconds[0] <= time && time < window.seconds[1]));
            return hasMotionReceipt && observation.range[0] < observation.range[1]
              && window.seconds[0] <= observation.range[0] && observation.range[1] <= window.seconds[1]
              ? [observation.text] : [];
          }));
        });
      });
      if (unsupported) return fail('first_copy_input', `第 ${index + 1} 行「${unsupported}」要求新增拍摄，本句原片窗口没有同动作依据。`);
    }
  }
  const originalRanges = group.unit.original_source_ranges;
  const singleOriginal = originalRanges?.length === 1 && group.originalChoices.length === 1
    ? group.windows[group.originalChoices[0] - 1] : undefined;
  let originalCue = draft.original_cue;
  if (!originalCue && singleOriginal) {
    const [start, end] = singleOriginal.seconds;
    originalCue = {...originalPhaseLabel, enter: `原片开始（${start} 秒）`, exit: `原片结束（${end} 秒）`};
  }
  if (!originalCue) return fail('first_copy_input', '仅有一个已登记原声窗时可省略 original_cue。请为明确安排的原声段填写阶段提示。');
  if (draft.phases.every(phase => phase.sentence !== undefined)) {
    if (!singleOriginal) {
      return fail('first_copy_original', '请在讲解前安排本组已登记的原声画面。可用原声窗见 original_playback_choices。');
    }
    phases.unshift({mode: 'original', source_range_seconds: singleOriginal.seconds,
      segment_ids: singleOriginal.segments.map(segment => segment.segment_id), picture: originalCue.text});
  }
  if (originalRanges?.length && !isDeepStrictEqual(phases.filter(p => p.mode === 'original').map(p => p.source_range_seconds), originalRanges)) {
    return fail('first_copy_original', '请按分析登记的播放顺序保留各段原声，对应窗号为 ' + group.originalChoices.join('、') + '。');
  }
  const conflicts=reviewFrameLabelConflicts(focusFrames);
  if(conflicts.length)return fail('first_copy_window_labels',`${conflicts.join('。')}。请为不同对象选择各自可见的窗口；同一结果帧要一起读时，使用一条能说明两个对象的短标。`);
  const shows=(frames:typeof focusFrames,view:SourceReviewView)=>frames.some(frame=>matchesRequiredReviewView(frame,view,analysis.source.fps));
  const continuousGallery = group.views.length
    ? galleryRuns.find(run=>group.views.every(view=>shows(run.each,view))) : undefined;
  if(group.views.length&&!continuousGallery){
    const missing=group.views.filter(view=>!galleryRuns.some(run=>shows(run.each,view)));
    return fail('first_copy_required_views',missing.length
      ?`请把 required_views 中的动态示范窗直接选为讲解主窗，用同一编号绑定对应短标。待选：${missing.map(view=>view.labelZh).join('、')}。`
      :'请将已确认的示范放在同一段连续讲解中，中间不要插入原声段。');
  }
  // Stage cues are bound to saved lines. A registered gallery uses its actual playback order.
  const galleryLines = new Set(continuousGallery?.sentences);
  const revisit = draft.lines.flatMap(({cue}, index) => galleryLines.has(index + 1) ? [] :
    [{...(cue ?? defaultRevisitCue), line_ids: [content[index].id]}]);
  if (continuousGallery) {
    const first = continuousGallery.sentences[0] - 1;
    const last = continuousGallery.sentences.at(-1)! - 1;
    const opening = draft.lines[first].cue ?? defaultRevisitCue;
    const conflicting = [...galleryLines].some(number => {
      const cue = draft.lines[number - 1].cue;
      return cue && cue.text !== opening.text;
    });
    // Conflicting legacy titles describe individual lines, not the whole stage.
    const stage = conflicting ? defaultRevisitCue : opening;
    revisit.push({...stage, enter: opening.enter, exit: draft.lines[last].cue?.exit ?? defaultRevisitCue.exit,
      line_ids: [...galleryLines].map(number => content[number - 1].id)});
  }
  let conclusionId=draft.conclusion_sentence===undefined?undefined:content[draft.conclusion_sentence-1]?.id;
  if (requireTeachingLine) {
    const selection=draft.conclusion_sentence===undefined?{id:undefined}:{number:draft.conclusion_sentence};
    const binding=bindTeachingLine(analysis.source_breakdown!,group.unit,content,selection);
    if ('error' in binding) return fail(binding.code,binding.error);
    conclusionId=binding.id;
  } else if (draft.conclusion_sentence!==undefined&&!conclusionId) return fail('first_copy_conclusion','请选择本组现行稿中的口播行号。');
  const internal = (liveUnit as {internal_review?: Row}).internal_review;
  const oldPlanId = internal?.current_picture_plan;
  const oldPlan = typeof oldPlanId === 'string' ? internal?.[oldPlanId] as Row | undefined : undefined;
  let sections = oldPlan?.delivery_sections;
  if (draft.delivery_sections) {
    try {
      const updated = new Map((Array.isArray(sections) ? sections : []).map(section => [section.section_id, section]));
      const seen = new Set<string>();
      for (const item of draft.delivery_sections) {
        if (seen.has(item.section_id)) throw Error('同一交付段请只提交一次。');
        seen.add(item.section_id);
        const section = deliveryPlan(doc, item, groups[0].windows, voice);
        if (item.section_id === 'opening' && openingMetrics) {
          const phrases = Object.values(openingMetrics);
          const { narration_ms, caption_lines } = section.line;
          if (![narration_ms, caption_lines.join(' ')].every(line => phrases.every(phrase => containsOpeningMetric(line, phrase))))
            throw Error('片头口播和同文字幕用已确认的完整读法：' + phrases.join('、') + '。');
        }
        updated.set(item.section_id, section);
      }
      sections = [...updated.values()];
    } catch (error) {
      return fail('first_copy_delivery', error instanceof Error ? error.message : String(error));
    }
  }
  const suffix = randomUUID();
  return {...references, args: {action: copy, id: group.unit.unit_id, expectedRevision: analysis.revision, actor,
    reason: '保存本组首轮口播和逐句画面', record: {
      source_candidate_id: internal?.current_script_candidate ?? null, candidate_id: 'script_candidate_' + suffix,
      plan_id: 'picture_plan_' + suffix, line_guidance: draft.line_guidance,
      lines: content.map((line, index) => ({...line, source_seconds: [
        Math.min(...ranges[index].map(window => window[0])), Math.max(...ranges[index].map(window => window[1])),
      ]})),
      plan: {phases, ...(conclusionId ? {creator_conclusion_line_id: conclusionId} : {}),
        viewer_stage_cues: {original: originalCue, revisit,
          layout: {placement: 'top_strip'}}, ...(sections ? {delivery_sections: sections} : {})},
    }}};
}
