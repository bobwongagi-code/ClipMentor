import {bindBlueprintClaims,sentenceWithoutClaim,type BlueprintClaim,type BlueprintClaimLine} from './production-blueprint-claim-review';
import {earlierPlayback} from './production-review-evidence';
import {creatorTeachingLines,teachingLineMirrorMatches} from '../../src/clipmentor/teaching-line-binding';
import {teachingVisualWindows} from '../../src/clipmentor/teaching-source-evidence';
import {groupTeachingLayers,hasReaderDecision,teachingLayerQuestions,teachingLayerOrder} from '../../src/clipmentor/teaching-layers';
import {captureEndingWords,endingMaterialHash,endingAudiences,isConfirmedEndings,type ConfirmedEndings,type EndingAudience} from './production-ending-copy';
import {approvedEditingReference,creatorEditingAdvisories,creatorEditingFacts,creatorCopyTerminologyGaps} from './creator-edit-calibration';
import type {OpeningComparisonCriterion,SourceTeachingGuidance} from '../../shared/clipmentor-handoff';
import { deliverySectionsFromDoc } from '../../src/clipmentor/delivery-bindings';
import { creatorAnswer, creatorFilmQuestions, creatorGroupQuestions, creatorQuestions } from '../../src/clipmentor/creator-teaching-quality';
import { authoredLineScreenText, readBlueprint } from '../../src/clipmentor/blueprint-lint';
import { originalPlaybackRanges, type SourceBreakdown } from '../../src/clipmentor/source-breakdown';
import { hasConciseFilmingChoice } from '../../src/clipmentor/teaching-selection';
import type { ProjectDoc } from '../../src/editor/types';
import { creatorExemplarCards, creatorExemplars, creatorJudgment, currentExemplarIndex, legacyCreatorExamples } from './creator-exemplar-cards';
import { confirmedPicturePhases, confirmedTeachingDifferences } from './production-source-policy';

export const creatorQualityVersion = 'creator-teaching-v1';
const copyGroupQuestions = [...creatorGroupQuestions,'evidence_boundary','copy_form','picture_support'] as const;
const copyFilmQuestions = [...creatorFilmQuestions,'stage_visual'] as const;
type GroupQuestion = typeof copyGroupQuestions[number];
const readbackQuestion='teaching_readback' as const;
type FilmQuestion = typeof copyFilmQuestions[number]|'ending_speech';
type Row = Record<string, unknown>;
const row = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);
const normalize = (value: string) => value.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
function worksheetQuestions(expanded: boolean) {
  return {group:expanded?copyGroupQuestions:creatorGroupQuestions,film:expanded?copyFilmQuestions:creatorFilmQuestions};
}

function questionText(expanded: boolean, copy: boolean,compareConfirmedTeaching=false) {
  const {group,film}=worksheetQuestions(expanded);
  const questions: Record<string,string>=Object.fromEntries([...group,...film].map(key=>[key,creatorQuestions[key]]));
  if(!copy)questions.opening='计划给观众什么继续看的理由？如何用当前已登记的三项成绩提问？';
  if(compareConfirmedTeaching)questions.teaching_readback=creatorQuestions.teaching_readback;
  return questions;
}
const selected = (doc: ProjectDoc) => new Map(readBlueprint(doc).selectedPlans.map(plan => [plan.unit.unit_id, plan]));
const text = (value: unknown) => typeof value === 'string' ? value : undefined;

export function creatorNarrationRelationships(guidance: readonly SourceTeachingGuidance[] = []) {
  return new Map(guidance.flatMap(({confirmedDecisionId,narrationRelationship}) =>
    confirmedDecisionId && narrationRelationship ? [[confirmedDecisionId,narrationRelationship] as const] : []));
}

export function creatorOpeningMetricsValid(results: OpeningComparisonCriterion['results']) {
  if (!results) return false;
  const number = /^(?:[0-9]+(?:[., ][0-9]+)*)(?:\s*(?:[kmb]|ribu|juta|bilion|万|亿))?$/iu;
  const currency = /^(?:\p{Sc}|[A-Z]{2,3})\s*|\s*(?:\p{Sc}|[A-Z]{2,3})$/gu;
  const readable = (value: string) => value.normalize('NFKC').trim();
  return number.test(readable(results.views)) && number.test(readable(results.units))
    && number.test(readable(results.revenue).replace(currency,''));
}

// The editor and the independent selector compare topics against the same editorial question.
export const filmPriorityInstruction = '沿原声和画面先辨认买家在意什么，再定本片最值得教达人的一个决定。比较主讲和备选：拿掉各自的片段，达人分别少学什么？前后段若共同提出、回应一个问题，用原片说明这层联系。只在旁支会改变这个决定时才要求补讲。';

export function creatorAuthorInstruction(doc: ProjectDoc, decisions: readonly string[] = [], relationships: ReadonlyMap<string,string> = new Map(), rubric=false,threeLayers=false) {
  const baseline = doc.clipMentorAnalysis?.source_breakdown;
  const needsExamples=!baseline?.units.length||baseline.units.some(unit=>
    !creatorExemplars.has(unit.teaching_selection?.creator_quality?.analogy.entry??''));
  return {
    version: rubric?'creator-teaching-v3':creatorQualityVersion, judgment: creatorJudgment,
    questions: threeLayers?teachingLayerQuestions:questionText(rubric,true),
    ...(rubric
      ? { ...(needsExamples?{exemplar_index:currentExemplarIndex}:{}),
          instruction_for_examples:'选新主讲点时，换成达人自己的商品，她会怎样展示或介绍，自己的观众因此能判断什么？只交代背景的段落可以保留原声。按本片证据选定取舍后，从索引择一至两条参考，每组只登记一条实际用到的判断。按给出的单条 file 读取。弱锚点只供参考。'}
      : {cards:creatorExemplarCards.map(({title,file,use})=>({title,file,use}))}),
    ...(decisions.length ? { confirmed_decision_ids: decisions } : {}),
    ...(relationships.size ? { narration_relationships: {
      by_confirmed_decision_id: Object.fromEntries(relationships),
      instruction: '只按本组绑定的 confirmed_decision_id 使用具体要求。在马来语正文直接讲清对应的拍法与观众据此能判断什么，并按当前保存工具说明选定本组承载该关系的现行主讲句。句式自定。中文回译、标题、画面备注和作者问卷不能代替口播原句。',
    }} : {}),
    worksheet: baseline?.creator_quality,
    groups: baseline?.units.map(unit => {
      const selection=unit.teaching_selection;
      const entry=selection?.creator_quality?.analogy.entry;
      const exemplar=rubric&&entry?creatorExemplars.get(entry):undefined;
      return {unit_id:unit.unit_id,...selection,...(exemplar?{exemplar}:{})};
    }),
    instruction: '分析阶段保留 decision、first_glance、omission_loss。各组 teaching_selection.creator_quality 写 next_decision、narration_why、still_focus 及 analogy:{entry,evidence_ids,application,difference}。'+(rubric?'先看本组现有类比或用单条索引选相近例子。':'先看共同判断，再用 load_skill 按 file 读取最接近的一至两张卡，借其中对本片有用的判断。')+'只能用本任务该组已选证据编号。application 说清这项判断如何改变本组，difference 写本片成立条件和边界。如有已确认决定，从 confirmed_decision_ids 选择本组登记项，填在 teaching_selection.creator_quality.confirmed_decision_id。全片 source_breakdown.creator_quality 写 opening、balance。'+(rubric&&!decisions.length?filmPriorityInstruction:'')+'写蓝图时按已核定的表编排实际原声、画面和马来语口播。每个讲解组按当前保存工具说明选择一个真正讲出取舍和作用的本组主讲句。只需要看图的细节作为组内画面或辅助点，写清读图任务。意外发现登记为建议。',
  };
}

export function creatorAnalogyEvidenceIssues(baseline: SourceBreakdown, evidence: ReadonlySet<string>) {
  const segments = new Map(baseline.segments.map(segment => [segment.segment_id, segment]));
  const points = new Map(baseline.points.map(point => [point.point_id, point]));
  return baseline.units.flatMap(unit => {
    const selected = unit.teaching_selection?.creator_quality?.analogy?.evidence_ids;
    if (!selected?.length) return [];
    const unitSegments = new Set([...unit.original_segment_ids,...unit.explanation_segment_ids]);
    const associated = new Set(unit.coverage.filter(item => item.treatment !== 'omit').flatMap(item =>
      (points.get(item.point_id)?.segment_ids ?? []).flatMap(id => {
        const segment = segments.get(id);
        if (!segment || !unitSegments.has(id)) return [];
        const selectedPoint = points.get(item.point_id)?.teaching_basis?.evidence_ids;
        return [...segment.visible_evidence_ids,...segment.claim_evidence_ids].filter(id => evidence.has(id) && (!selectedPoint || selectedPoint.includes(id)));
      })));
    const rejected = selected.filter(id => !associated.has(id));
    return rejected.length ? [{unit_id: unit.unit_id, rejected, allowed: [...associated]}] : [];
  });
}

export function creatorWorksheetGaps(doc: ProjectDoc, decisions: readonly string[], evidence: ReadonlySet<string>, rubric=false) {
  const analysis = doc.clipMentorAnalysis, baseline = analysis?.source_breakdown;
  if (!analysis || !baseline) return ['film:worksheet'];
  const invalidEvidence = new Set(creatorAnalogyEvidenceIssues(baseline, evidence).map(issue => issue.unit_id));
  const gaps = creatorFilmQuestions.filter(question => !creatorAnswer(baseline.creator_quality?.[question])).map(question => 'film:' + question);
  const used = new Map<string, number>();
  const usedCards = new Set<string>();
  for (const unit of baseline.units) {
    const selection = unit.teaching_selection, quality = selection?.creator_quality;
    const add = (field: string) => gaps.push(unit.unit_id + ':' + field);
    if (!creatorAnswer(selection?.decision) || !hasConciseFilmingChoice(selection.decision)) add('decision');
    for (const field of ['first_glance','omission_loss'] as const)
      if (!creatorAnswer(selection?.[field])) add(field);
    for (const field of ['next_decision','narration_why','still_focus'] as const)
      if (!creatorAnswer(quality?.[field])) add(field);
    if (quality && normalize(quality.narration_why) === normalize(selection!.decision)) add('narration_why');
    const analogy = quality?.analogy;
    const exemplar = analogy && creatorExemplars.get(analogy.entry);
    const eligible = exemplar && (rubric || legacyCreatorExamples.has(exemplar.id));
    if (!rubric && eligible) usedCards.add(exemplar.anchor.basis);
    if (!analogy || !eligible || normalize(analogy.application) === normalize(analogy.difference)
      || invalidEvidence.has(unit.unit_id)) add('analogy');
    const decision = quality?.confirmed_decision_id;
    if (decision) {
      if (!decisions.includes(decision)) add('confirmed_decision_id');
      used.set(decision, (used.get(decision) ?? 0) + 1);
    }
  }
  if (!rubric && usedCards.size > 2) gaps.push('film:analogy_card_limit');
  for (const id of decisions) if (used.get(id) !== 1) gaps.push('film:confirmed_decision:' + id);
  return [...new Set(gaps)].sort();
}

export function creatorBlueprintFacts(doc: ProjectDoc) {
  const analysis = doc.clipMentorAnalysis, baseline = analysis?.source_breakdown;
  if (!analysis || !baseline) return [];
  const plans = selected(doc);
  const units = new Map(baseline.units.map(unit => [unit.unit_id,unit]));
  const boardIds = new Set(analysis.blueprint.map(unit => unit.unit_id));
  const names = [...boardIds,...baseline.units.filter(unit => !boardIds.has(unit.unit_id)).map(unit => unit.unit_id)];
  return names.flatMap(id => {
    const unit = units.get(id);
    if (!unit) return [];
    const plan = plans.get(unit.unit_id);
    const explained = new Set(unit.coverage.filter(item => item.treatment === 'explain').map(item => item.point_id));
    const internal = row(plan?.unit.internal_review) ? plan.unit.internal_review : undefined;
    const candidate = plan && internal?.[plan.candidate_id];
    const currentLines = row(candidate) && Array.isArray(candidate.lines) ? candidate.lines : [];
    const lines = creatorTeachingLines(baseline,unit,currentLines).map(({number:_number,...fact})=>fact);
    const bound = plan && teachingLineMirrorMatches(currentLines,plan.plan.selected_narration);
    const conclusion = text(plan?.plan.creator_conclusion_line_id);
    const original = originalPlaybackRanges(baseline, unit);
    const matches = currentLines.filter(line => row(line) && line.id === conclusion);
    return [{ unit_id: unit.unit_id, decision: unit.teaching_selection?.creator_quality?.confirmed_decision_id,
      narrated: explained.size > 0 || lines.length > 0,
      conclusion: bound && lines.some(line => line.id === conclusion && line.primary) ? conclusion : undefined,
      unambiguousConclusion: matches.length === 1,
      lines, original, originalSeconds: original.reduce((duration, [from, to]) => duration + to - from, 0),
      phases: plan?.resolved?.phases ?? [] }];
  });
}

export function creatorSharedTeaching(doc: ProjectDoc) {
  return {
    film: doc.clipMentorAnalysis?.source_breakdown?.creator_quality,
    groups: creatorBlueprintFacts(doc).map(({unit_id,conclusion,lines})=>({unit_id,conclusion,lines})),
  };
}

interface GroupReference {
  id: string;
  originalSeconds: number;
  sentences: number;
  longestSentence: number;
  comparison?: Pick<ReturnType<typeof groupTeachingLayers>,'decision'|'differences'> & {windowBasis?:'observed'};
  claimLimits?: string[];
  pictures?: Array<{
    stage: 'original'|'explanation';
    source_range_seconds: [number,number];
    selected?: Array<{source_range_seconds:[number,number];purpose:string;short_label?:{ms:string;zh:string}|null}>;
    narration?: {text:string;takeaway?:string};
    picture: string;
  }>;
}

export interface CreatorConfirmedReference {
  revision: string;
  originalSha256: string;
  salesSha256: string;
  groups: GroupReference[];
  endings?:ConfirmedEndings;
  endingMaterialHashes?:Partial<Record<EndingAudience,string>>;
}

export function hasConfirmedPictureReferences(reference:CreatorConfirmedReference,duration?:number){
  return reference.groups.every(group=>{
    const explanation=group.pictures?.filter(picture=>picture.stage==='explanation')??[];
    const available=confirmedPicturePhases(explanation,duration);
    return available.length>0&&available.length===explanation.length&&available.every(picture=>picture.narration)&&!!group.claimLimits?.length;
  });
}

export function confirmedBlueprintFields(reference:CreatorConfirmedReference,guidance:readonly SourceTeachingGuidance[]=[],duration?:number){
  const phases=reference.groups.flatMap(group=>confirmedPicturePhases(group.pictures,duration));
  const differences=reference.groups.flatMap(group=>confirmedTeachingDifferences(group.comparison,duration));
  return [
    ...(reference.endings?['已确认的片尾口播与字幕']:[]),
    ...(differences.length?['原片做法、产品依据与窗口']:[]),
    ...(differences.some(item=>item.comparison)?['同品类做法对照']:[]),
    ...(guidance.some(item=>item.category==='teaching_decision')?['教学决定与顺序']:[]),
    ...(phases.some(picture=>picture.stage==='explanation')?['回看窗口与选镜理由']:[]),
    ...(phases.some(picture=>picture.narration)?['口播原句与对应画面']:[]),
    ...(guidance.some(item=>item.category==='fact_boundary')||reference.groups.some(group=>group.claimLimits?.length)?['事实边界']:[]),
  ];
}

const referenceRange=(value:unknown):value is [number,number]=>Array.isArray(value)&&value.length===2
  &&value.every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0)&&value[0]<=value[1];
const referenceLabel=(value:unknown):value is {ms:string;zh:string}|null=>value===null
  ||row(value)&&creatorAnswer(value.ms)&&creatorAnswer(value.zh);
const referenceText=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0;

export function isCreatorConfirmedReference(value: unknown): value is CreatorConfirmedReference {
  if (!row(value) || typeof value.revision !== 'string' || !/^v[0-9]+-[a-f0-9]{8,64}$/u.test(value.revision)
    || ![value.originalSha256,value.salesSha256].every(item => typeof item === 'string' && /^[a-f0-9]{64}$/u.test(item))
    || !Array.isArray(value.groups) || !value.groups.length) return false;
  if(value.endings!==undefined&&!isConfirmedEndings(value.endings))return false;
  if(value.endingMaterialHashes!==undefined&&(!row(value.endingMaterialHashes)||!isConfirmedEndings(value.endings)
    ||Object.entries(value.endingMaterialHashes).some(([key,hash])=>!endingAudiences.some(id=>id===key&&value.endings&&Object.hasOwn(value.endings,id))
      ||typeof hash!=='string'||!/^[a-f0-9]{64}$/u.test(hash))))return false;
  return value.groups.every(item => row(item) && creatorAnswer(item.id)
    && typeof item.originalSeconds === 'number' && item.originalSeconds > 0 && Number.isFinite(item.originalSeconds)
    && [item.sentences,item.longestSentence].every(count => Number.isSafeInteger(count) && Number(count) >= 0)
    && (item.sentences === 0) === (item.longestSentence === 0)
    && (item.comparison===undefined||row(item.comparison)
      &&(item.comparison.windowBasis===undefined||item.comparison.windowBasis==='observed')
      &&(item.comparison.decision===undefined||referenceText(item.comparison.decision))
      &&Array.isArray(item.comparison.differences)&&item.comparison.differences.every(entry=>row(entry)
        &&[entry.method,entry.product,entry.effect].every(referenceText)&&(entry.comparison===undefined||referenceText(entry.comparison))
        &&Array.isArray(entry.windows)&&entry.windows.every(referenceRange)))
    && (item.claimLimits===undefined||Array.isArray(item.claimLimits)&&item.claimLimits.length>0&&item.claimLimits.every(referenceText))
    && (item.pictures===undefined||Array.isArray(item.pictures)&&item.pictures.every(picture=>row(picture)
      &&(picture.stage==='original'||picture.stage==='explanation')&&referenceRange(picture.source_range_seconds)
      &&referenceText(picture.picture)
      &&(picture.narration===undefined||picture.stage==='explanation'&&row(picture.narration)&&referenceText(picture.narration.text)
        &&(picture.narration.takeaway===undefined||referenceText(picture.narration.takeaway)))
      &&(picture.selected===undefined||Array.isArray(picture.selected)&&picture.selected.every(selection=>row(selection)
        &&referenceRange(selection.source_range_seconds)&&typeof selection.purpose==='string'&&!!selection.purpose.trim()
        &&(selection.short_label===undefined||referenceLabel(selection.short_label)))))))
    && new Set(value.groups.map(item => item.id)).size === value.groups.length;
}

const malaySentences=new Intl.Segmenter('ms',{granularity:'sentence'});
function splitSpoken(narration:string,continues:(previous:string,next:string)=>boolean){
  const sentences:string[]=[];
  for(const {segment} of malaySentences.segment(narration)){
    if(sentences.length&&continues(sentences[sentences.length-1],segment))sentences[sentences.length-1]+=segment;
    else sentences.push(segment);
  }
  return sentences.map(sentence=>sentence.trim()).filter(sentence=>/[\p{L}\p{N}]/u.test(sentence));
}
// Saved editor marks address a sentence by index and character range. Keep their original boundaries.
export function creatorSpokenSentences(narration:string){
  return splitSpoken(narration,previous=>/\bDr\.\s*$/iu.test(previous));
}

// The first-draft budget counts grammatical sentences, independent of stored review coordinates.
export const bridgeCopyMaxSentences=1;
export function firstCopySpokenSentences(narration:string){
  return splitSpoken(narration,(previous,next)=>
    /\b(?:Dr|En|Pn|Prof)\.\s*$/iu.test(previous) && /^\p{Lu}/u.test(next.trimStart())
    || /\bSdn\.\s*$/iu.test(previous) && /^Bhd\./iu.test(next.trimStart())
    || /[!?][”’"]\s*$/u.test(previous) && /^\p{Ll}/u.test(next.trimStart()));
}
// Only a tour made entirely of registered labels and pointing/sequence words is mechanical.
const pointingWords=new Set('mula mulakan di ke dari pada sebelum beralih selepas itu seterusnya kemudian akhir sekali tengok lihat pula dan bahagian'.split(' '));
export function isSpokenViewTour(narration:string,viewLabels:readonly string[]){
  const normalize=(text:string)=>text.toLocaleLowerCase('ms').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const labels=[...new Set(viewLabels.map(normalize).filter(Boolean))].sort((a,b)=>b.length-a.length);
  if(labels.length<3)return false;
  let rest=' '+normalize(narration)+' ';
  for(const label of labels){
    const span=' '+label+' ';
    if(!rest.includes(span))return false;
    rest=rest.replaceAll(span,'  ');
  }
  return rest.trim().split(/\s+/u).filter(Boolean).every(word=>pointingWords.has(word));
}
// Keep the display text verbatim, including punctuation inside numbers and product names.
export function creatorSpokenParts(sentence:string):string[] {
  return sentence.split(/(?<=[,;:，；：])\s+/u);
}

export function creatorCopyMeasures(lines: readonly { narration: string }[]) {
  const lengths = lines.flatMap(line => line.narration.split(/[!?。！？]+|\.(?!\d)/u))
    .map(part => part.match(/[\p{L}\p{N}]+/gu)?.length ?? 0).filter(Boolean);
  return { sentences: lengths.length, longestSentence: Math.max(0, ...lengths) };
}

export function captureCreatorReference(doc: ProjectDoc, revision: string, salesSha256: string, units: Record<string,string>, approvedAudiences:readonly EndingAudience[] = []) {
  const facts = creatorBlueprintFacts(doc);
  const ledger=doc.clipMentorAnalysis?.source_breakdown;
  const visible=doc.clipMentorAnalysis&&teachingVisualWindows(doc.clipMentorAnalysis);
  const blueprint=doc.clipMentorAnalysis?.blueprint;
  const names = Object.keys(units);
  if (!facts.length || names.length !== facts.length || facts.some(group => !Object.hasOwn(units,group.unit_id)))
    throw Error('creator_reference_group_mapping_invalid');
  const sections=approvedAudiences.length?deliverySectionsFromDoc(doc):[];
  const endings=captureEndingWords(sections,approvedAudiences);
  const endingMaterialHashes=Object.fromEntries(sections.flatMap(section=>{
    const hash=endingMaterialHash(section);
    return hash&&endings&&Object.hasOwn(endings,section.section_id)?[[section.section_id,hash]]:[];
  }));
  const reference = {
    ...(endings?{endings,endingMaterialHashes}:{}),revision, originalSha256: doc.clipMentorAnalysis?.source.sourceContentHash, salesSha256,
    groups: facts.map(group => {
      const blueprintUnit=blueprint?.find(unit=>unit.unit_id===group.unit_id) as {internal_review?:unknown}|undefined;
      const internal=blueprintUnit?.internal_review;
      const pointer=row(internal)?internal.current_script_candidate:undefined;
      const candidate=row(internal)&&typeof pointer==='string'?internal[pointer]:undefined;
      const lines=row(candidate)&&Array.isArray(candidate.lines)?candidate.lines.filter(row):[];
      const ledgerUnit=ledger?.units.find(unit=>unit.unit_id===group.unit_id);
      const claimLimits=[...new Set(ledger?.points.flatMap(point=>
        ledgerUnit?.coverage.some(item=>item.point_id===point.point_id&&item.treatment!=='omit')
        &&referenceText(point.teaching_basis?.claim_limit)?[point.teaching_basis.claim_limit]:[])??[])];
      const pictures=group.phases.flatMap((phase):NonNullable<GroupReference['pictures']>=>{
        const {mode,picture}=phase,range=phase.source_range_seconds??phase.source_seconds;
        if((mode!=='original'&&mode!=='explanation')||!referenceRange(range)||typeof picture!=='string'||!picture.trim())return [];
        const contexts=Array.isArray(phase.context_source_ranges)?phase.context_source_ranges:[];
        const details=Array.isArray(phase.detail_source_ranges)?phase.detail_source_ranges:[];
        const selected=[...contexts,...details].flatMap(entry=>
          row(entry)&&referenceRange(entry.source_range_seconds)&&typeof entry.purpose==='string'&&entry.purpose.trim()
            ?[{source_range_seconds:entry.source_range_seconds,purpose:entry.purpose,
              ...(referenceLabel(entry.short_label)?{short_label:entry.short_label}:{})}]:[]);
        const line=mode==='explanation'&&group.lines.find(line=>line.id===phase.line_id);
        const previous=lines.find(entry=>entry.id===phase.line_id);
        const narration=line?{text:line.narration,...(referenceText(previous?.zh)?{takeaway:previous.zh}:{})}:undefined;
        return [{stage:mode,source_range_seconds:range,picture,...(selected.length?{selected}:{}),...(narration?{narration}:{})}];
      });
      const layers=ledger&&ledgerUnit&&groupTeachingLayers(ledger,ledgerUnit,visible);
      return {...(layers?{comparison:{windowBasis:'observed' as const,decision:layers.decision,differences:layers.differences}}:{}),id:units[group.unit_id],originalSeconds:group.originalSeconds,...creatorCopyMeasures(group.lines),
        ...(pictures.length?{pictures}:{}),...(claimLimits.length?{claimLimits}:{})};
    }),
  };
  if (!isCreatorConfirmedReference(reference)) throw Error('creator_reference_projection_invalid');
  return reference;
}

export function creatorRelationshipGaps(facts: ReturnType<typeof creatorBlueprintFacts>, relationships: ReadonlyMap<string,string>) {
  return [...relationships.keys()].flatMap(decision => {
    const groups = facts.filter(group => group.decision === decision);
    return groups.length === 1 && groups[0].conclusion && groups[0].unambiguousConclusion ? []
      : [{ code: 'creator_narration_relationship_missing', id: groups.length === 1 ? groups[0].unit_id : decision }];
  });
}

export function creatorRegressionGaps(facts: ReturnType<typeof creatorBlueprintFacts>, reference?: CreatorConfirmedReference,
  relationships: ReadonlyMap<string,string> = new Map(), copyFormAdvisory=false) {
  const missing = facts.flatMap(group => group.narrated && !group.conclusion && !(group.decision && relationships.has(group.decision))
    ? [{ code: 'creator_conclusion_missing', id: group.unit_id }] : []);
  const gaps = [...missing,...creatorRelationshipGaps(facts,relationships)];
  if (!reference) return gaps;
  const previous = new Map(reference.groups.map(group => [group.id, group]));
  const order = facts.flatMap(group => group.decision && previous.has(group.decision) ? [group.decision] : []);
  if (facts.length !== reference.groups.length || order.length !== reference.groups.length || order.some((id,index) => id !== reference.groups[index].id))
    gaps.push({ code: 'creator_confirmed_group_order_changed', id: 'teaching' });

  for (const group of facts) {
    const before = group.decision && previous.get(group.decision);
    if (!before) continue;
    // Compare like-for-like to the confirmed group, allowing concise rephrasing and small cut changes.
    if (!copyFormAdvisory && group.narrated && before.sentences > 0) {
      const { sentences, longestSentence } = creatorCopyMeasures(group.lines);
      if (sentences > before.sentences + 1 || longestSentence > Math.max(before.longestSentence + 5, before.longestSentence * 1.25))
        gaps.push({ code: 'creator_copy_expanded', id: group.unit_id });
    }
    if (group.originalSeconds > Math.max(before.originalSeconds + 1, before.originalSeconds * 1.25))
      gaps.push({ code: 'creator_original_expanded', id: group.unit_id });
  }
  return gaps;
}

export function creatorRubricFindings(doc:ProjectDoc, facts=creatorBlueprintFacts(doc),copyFormAdvisory=false) {
  return [...creatorEditingFacts(doc).findings,...(copyFormAdvisory?[]:creatorCopyTerminologyGaps(facts)),
    ...facts.filter(group=>group.narrated&&group.conclusion&&!group.unambiguousConclusion)
      .map(group=>({code:'creator_conclusion_ambiguous',id:group.unit_id,targets:[group.conclusion!]}))];
}

export function creatorReviewWorksheet(doc: ProjectDoc, copy: boolean, evidence: ReadonlySet<string>,
  performance?: OpeningComparisonCriterion['results'], relationships: ReadonlyMap<string,string> = new Map(), rubric=false, sameMaterial=false,
  compareConfirmedTeaching=false,reviewEndingSpeech=false,layerContract:boolean|'three-layers-v2'=false,replayEditing=false) {
  const baseline = doc.clipMentorAnalysis?.source_breakdown;
  if (!baseline) throw Error('creator_worksheet_missing');
  const threeLayers=layerContract==='three-layers-v2'?copy:layerContract;
  const visible=threeLayers&&layerContract==='three-layers-v2'?teachingVisualWindows(doc.clipMentorAnalysis!):undefined;
  const facts = copy ? creatorBlueprintFacts(doc) : [];
  const editing=copy&&rubric?creatorEditingFacts(doc):undefined;
  const advisory=creatorEditingAdvisories(editing?.facts,sameMaterial?undefined:approvedEditingReference);
  const sections=copy?deliverySectionsFromDoc(doc):[];
  const opening=sections.find(section=>section.kind==='performance_opening');
  const endings=reviewEndingSpeech?sections.filter(section=>section.kind==='creator_invitation').map(section=>({section_id:section.section_id,narration:section.line.narration_ms})):[];
  const blueprint=copy&&rubric?readBlueprint(doc):undefined;
  const screenByLine=new Map(blueprint?.lines.map(line=>[line.id,{
    line_id:line.id,
    captions:Array.isArray(line.raw.caption_lines)?line.raw.caption_lines:[],
    labels:authoredLineScreenText(line,blueprint),
  }]));
  const bookendScreenText=blueprint?sections.map(section=>{
    const {layout}=section.picture;
    const title=layout?.kind==='original_underlay'?[...layout.headline,...layout.transition]:[];
    const screen=screenByLine.get(section.line.line_id);
    return {section_id:section.section_id,narration:section.line.narration_ms,
      captions:section.line.caption_lines,labels:[...(screen?.labels??section.line.labels),...title]};
  }):undefined;
  return {
    version: rubric?'creator-teaching-v3':creatorQualityVersion, judgment: creatorJudgment,
    ...(threeLayers?{threeLayers:true as const}:{}),
    ...(threeLayers&&copy&&replayEditing?{replayEditing:true as const}:{}),
    ...(layerContract==='three-layers-v2'?{layerVersion:layerContract}:{}),
    questions: Object.assign(threeLayers
      ?{...teachingLayerQuestions,...Object.fromEntries([...creatorFilmQuestions,'stage_visual' as const].map(key=>[key,creatorQuestions[key]]))}
      :questionText(copy && rubric,copy,compareConfirmedTeaching),endings.length?{ending_speech:'片尾实际说了哪些条件、邀请达人做什么？对照本任务的口播要求和确认措辞。海报可见的条件仅证明事实，还需判断是否要求念出。'}:{}),
    ...(endings.length?{endings}:{}),
    ...(bookendScreenText?.length?{bookendScreenText}:{}),
    ...(advisory.length?{editing_advisories:advisory}:{}),
    ...(editing?{picture_evidence:editing.groups}:{}),
    ...(performance ? { performance } : {}),
    ...(opening ? { opening: { narration: opening.line.narration_ms, caption_lines: opening.line.caption_lines, layout: opening.picture.layout } } : {}),
    film: baseline.creator_quality,
    groups: baseline.units.map(unit => {
      const selection = unit.teaching_selection, quality = selection?.creator_quality;
      const analogy = quality?.analogy, example = analogy && creatorExemplars.get(analogy.entry);
      const neutral = example && { payoff: example.payoff, why: example.why, mistake: example.mistake, limit: example.limit, ...(rubric?{dimension:example.dimension,layers:example.layers,viewed:example.anchor.viewed,strength:example.writingControl?'writing_control':example.anchor.strength}:{}) };
      return {
        unit_id: unit.unit_id,...(threeLayers?{layers:groupTeachingLayers(baseline,unit,visible)}:{}), decision: selection?.decision, first_glance: selection?.first_glance, omission_loss: selection?.omission_loss,
        next_decision: quality?.next_decision, narration_why: quality?.narration_why, still_focus: quality?.still_focus,
        analogy: analogy && { ...neutral, evidence_ids: analogy.evidence_ids.filter(id => evidence.has(id)), application: analogy.application, difference: analogy.difference },
      };
    }),
    ...(copy ? { copy: facts.map(({unit_id,decision,narrated,conclusion,unambiguousConclusion,lines,original,phases}) => {
      const relationship = decision && relationships.get(decision);
      return {unit_id,narrated,conclusion:relationship&&!unambiguousConclusion?undefined:conclusion,lines,original,phases,
        ...(blueprint?{screenText:lines.flatMap(line=>{
          const screen=screenByLine.get(line.id);
          return screen?[screen]:[];
        })}:{}),
        ...(relationship ? {required_relationship:relationship} : {})};
    }) } : {}),
  };
}

export type BoundarySourceLocation={kind:'picture'|'original_claim';range:readonly [number,number]};
export type BoundarySourceOption=BoundarySourceLocation&({evidence_id:string}|{frame_index:number});
type Criterion<Q> = { question: Q; status: 'ok' | 'fix' | 'unresolved'; answer: string; comparison_quote?:string; claim_checks?:BlueprintClaim[]; pending_claims?:Array<{line_id:string;sentence:number;quote:string}>; earlier_citations?:Array<{line_id:string;sentence:number;quote:string;choice:number;frame:number;source_unit?:string;only_earlier?:true}>; source_choices?:Array<number|null>; source_locations?:Array<BoundarySourceLocation&{line_id:string;sentence:string}>; frame_index?:number; line_id?:string; corrects_readback?:true; pending_for?:'category_comparison'|'picture'; picture_repair?:'group_playback' };
type SpokenEdit = {
  line:number; sentence:number; part?:number; words?:[number,number]; kind:'notice'|'repeat'|'listen'; reason:string; line_id:string; quote:string;
};

type EditLine = BlueprintClaimLine & {choices:BoundarySourceOption[]};

// The editor selects words by position. The saved transcript owns their spelling and punctuation.
export function spokenEditRange(sentence:string,selection:{part?:number;words?:readonly [number,number]}):[number,number] {
  const invalid=()=>Error('creator_review_criteria_invalid');
  if(selection.words!==undefined){
    if(selection.part!==undefined||!Array.isArray(selection.words)||selection.words.length!==2)throw invalid();
    const [first,last]=selection.words;
    const words=[...sentence.matchAll(/\S+/gu)];
    if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||first<1||last<first||last>words.length)throw invalid();
    return [words[first-1].index,words[last-1].index+words[last-1][0].length];
  }
  if(selection.part===undefined)return [0,sentence.length];
  const parts=creatorSpokenParts(sentence);
  if(!Number.isSafeInteger(selection.part)||selection.part<1||selection.part>parts.length)throw invalid();
  let end=0;
  for(let i=0;i<selection.part;i++)end=sentence.indexOf(parts[i],end)+parts[i].length;
  return [end-parts[selection.part-1].length,end];
}

function readSpokenEdits(value:unknown, lines:EditLine[]):SpokenEdit[] {
  const invalid=()=>Error('creator_review_criteria_invalid');
  if (!Array.isArray(value)) throw invalid();
  const occupied=new Map<string,Array<[number,number]>>();
  return value.map(note=>{
    if (!row(note) || !Number.isSafeInteger(note.line) || !Number.isSafeInteger(note.sentence)
      || !(note.kind==='notice'||note.kind==='repeat'||note.kind==='listen'&&typeof note.line_id==='string'&&typeof note.quote==='string') || !creatorAnswer(note.reason)) throw invalid();
    const line=lines[Number(note.line)-1];
    const sentence=Number(note.sentence);
    const words=line?.sentences[sentence-1];
    if (!words || !line.choices.some(choice=>'frame_index' in choice)) throw invalid();
    const parts=creatorSpokenParts(words);
    const selection:{part?:number;words?:[number,number]}={};
    if(note.part!==undefined){
      if(typeof note.part!=='number')throw invalid();
      selection.part=note.part;
    }
    if(note.words!==undefined){
      if(!Array.isArray(note.words)||note.words.length!==2||!note.words.every(n=>typeof n==='number'))throw invalid();
      selection.words=[note.words[0],note.words[1]];
    }
    if(note.kind==='repeat'&&parts.length>1&&selection.part===undefined&&selection.words===undefined)throw invalid();
    const [start,end]=spokenEditRange(words,selection);
    const quote=words.slice(start,end);
    if ((note.quote!==undefined&&note.quote!==quote)||(note.line_id!==undefined&&note.line_id!==line.line_id)) throw invalid();
    const key=JSON.stringify([note.line,sentence]);
    const ranges=occupied.get(key)??[];
    if(ranges.some(([a,b])=>start<b&&end>a))throw invalid();
    ranges.push([start,end]);
    occupied.set(key,ranges);
    // Equivalent word and clause selections round-trip to the same repair location.
    if(start===0&&end===words.length){
      delete selection.part;
      delete selection.words;
      // A whole multi-clause repeat must stay an explicit selection when reopened.
      if(note.kind==='repeat'&&parts.length>1)selection.words=[1,words.split(/\s+/u).length];
    }else if(selection.words){
      const part=parts.findIndex((_,index)=>{
        const [a,b]=spokenEditRange(words,{part:index+1});
        return a===start&&b===end;
      });
      if(part>=0){selection.part=part+1;delete selection.words;}
    }
    return {line:Number(note.line),sentence,...selection,kind:note.kind,reason:note.reason,line_id:line.line_id,quote};
  });
}

/** A later editor can disagree with a first listener without authorizing removal of the clue they used. */
export function retainListenerCues(checks:CreatorChecks|undefined, worksheet:ReturnType<typeof creatorReviewWorksheet>,
  readings:readonly {unit_id:string;protectedSpans?:readonly {line:number;sentence:number;start:number;end:number}[]}[]) {
  for(const group of checks?.groups??[]){
    const protectedSpans=readings.find(item=>item.unit_id===group.unit_id)?.protectedSpans;
    if(!protectedSpans?.length)continue;
    const lines=worksheet.copy?.find(item=>item.unit_id===group.unit_id)?.lines;
    for(const note of group.spoken_edits??[]){
      if(note.kind!=='repeat')continue;
      const line=lines?.[note.line-1];
      if(!line||line.id!==note.line_id)continue;
      const sentence=creatorSpokenSentences(line.narration)[note.sentence-1];
      const [start,end]=spokenEditRange(sentence,note);
      if(protectedSpans.some(span=>span.line===note.line&&span.sentence===note.sentence&&span.start<end&&start<span.end)){
        note.kind='listen';
      }
    }
  }
}

// Only the host, after comparing the two independent readings, can mark a disagreement for audition.
export function assertEditorMarkKinds(review:unknown) {
  const checks=row(review)&&review.creator_checks;
  if(row(checks)&&Array.isArray(checks.groups)&&checks.groups.some(group=>row(group)&&Array.isArray(group.spoken_edits)
    &&group.spoken_edits.some(note=>row(note)&&note.kind==='listen')))throw Error('creator_review_criteria_invalid');
}

export function spokenEditKey(unitId:string,note:SpokenEdit) {
  return [unitId,'spoken_edit',note.line_id,note.sentence,note.words?.join('-')??note.part??0].join(':');
}

export function spokenEditFinding(note:SpokenEdit) {
  return '「'+note.quote+'」'+note.reason;
}

export type CreatorChecks = {
  film: Criterion<FilmQuestion>[];
  groups: { unit_id: string; spoken_edits?:SpokenEdit[]; checks: Criterion<GroupQuestion|typeof readbackQuestion>[]; analogy: Omit<Criterion<'analogy'>,'question'> & { evidence_id?: string; reference_only?: true }; conclusion_line_id?: string }[];
  suggestions?: string[];
};

function readCriteria<Q extends string>(value: unknown, questions: readonly Q[],lines?:readonly {id:string}[],perSentence=false): Criterion<Q>[] {
  if (!Array.isArray(value) || value.length !== questions.length) throw Error('creator_review_criteria_invalid');
  return questions.map(question => {
    const matches = value.filter(item => row(item) && item.question === question);
    const item = matches[0];
    if (matches.length !== 1 || !row(item) || !creatorAnswer(item.answer) || normalize(item.answer).length < 2
      || (item.status !== 'ok' && item.status !== 'fix' && item.status !== 'unresolved')) throw Error('creator_review_criteria_invalid');
    if(lines && question==='teaching_readback' && item.status==='ok'&&!hasReaderDecision(item.answer))throw Error('creator_review_readback_missing');
    const lineId=item.line_id??(perSentence&&question==='evidence_boundary'&&item.status==='ok'?lines?.[0]?.id:undefined);
    if(lines?.length && !lines.some(line=>line.id===lineId))throw Error('creator_review_line_outside_group');
    const pendingFor=lines!==undefined&&item.status!=='fix'
      &&(question==='picture_support'&&item.pending_for==='category_comparison'||question==='teaching_readback'&&item.pending_for==='picture')
      ?item.pending_for as 'category_comparison'|'picture':undefined;
    const groupPlayback=question==='picture_support'&&item.status==='fix'&&item.picture_repair==='group_playback';
    return { question, status: pendingFor?'unresolved':item.status, answer: item.answer,
      ...(groupPlayback?{picture_repair:'group_playback' as const}:{}),
      ...(pendingFor?{pending_for:pendingFor}:{}),
      ...(pendingFor==='category_comparison'&&typeof item.comparison_quote==='string'?{comparison_quote:item.comparison_quote}:{}),
      ...(lines?.length&&question==='teaching_readback'&&pendingFor!=='picture'&&item.corrects_readback===true?{corrects_readback:true as const}:{}),
      ...(lines?.length?{line_id:lineId as string}:{}),
      ...(question==='picture_support'&&Number.isSafeInteger(item.frame_index)&&Number(item.frame_index)>0
        ?{frame_index:Number(item.frame_index)}:{}) };
  });
}

function sentenceChoices(selections: unknown, options: EditLine[]) {
  let selected = Array.isArray(selections) ? selections : [];
  if (selected.some(Array.isArray)) {
    const rows = selected;
    const matchesLines = rows.length === options.length && options.every((line, index) =>
      Array.isArray(rows[index]) && rows[index].length === line.sentences.length);
    selected = matchesLines ? rows.flat() : [];
  }
  return selected;
}

function readEarlierCitations(submitted:Row,boundary:Criterion<string>,options:EditLine[],savedFrames?:ReturnType<typeof earlierPlayback>[string]){
  const invalid = () => Error('creator_review_criteria_invalid');
  const citations=submitted?.earlier_citations;
  if(citations!==undefined){
    if(!Array.isArray(citations))throw invalid();
    boundary.earlier_citations=citations.map(c=>{
      const line=options.find(line=>line.line_id===c?.line_id);
      const menu=line&&savedFrames?[...(line.earlier??[]),...(savedFrames[line.line_id]??[])]:line?.earlier;
      const position=savedFrames?menu?.findIndex(f=>f.source_unit===c.source_unit&&f.frame===c.frame):c?.choice-1;
      const frame=position!==undefined?menu?.[position]:undefined;
      if(savedFrames&&(!frame||!line?.sentences[c?.sentence-1]?.includes(c.quote)))return;
      const sentence=line?.sentences[c?.sentence-1];
      if(!line||!frame||!sentence||!Number.isSafeInteger(c.sentence)||!Number.isSafeInteger(c.choice)
        ||typeof c.quote!=='string'||!c.quote.trim()||!sentence.includes(c.quote)
        ||(c.only_earlier===true&&sentence.trim()!==c.quote.trim()))throw invalid();
      return {line_id:line.line_id,sentence:c.sentence,quote:c.quote,choice:position!+1,frame:frame.frame,...(frame.source_unit?{source_unit:frame.source_unit}:{}),
        ...(c.only_earlier===true?{only_earlier:true as const}:{})};
    }).filter(c=>c!==undefined);
  }
}
function readBoundaryChoices(submitted: Row, boundary: Criterion<string>, options: EditLine[]) {
  const sentences=options.flatMap(line=>line.sentences.map((sentence,index)=>({...line,sentence,ordinal:index+1})));
  const selected = sentenceChoices(submitted.source_choices, options);
  readEarlierCitations(submitted,boundary,options);
  const locations=sentences.map(({line_id,sentence,ordinal,choices,earlier,claimSource},index)=>{
    const choice=selected[index];
    const prior=boundary.earlier_citations?.filter(c=>c.line_id===line_id&&c.sentence===ordinal);
    if(choice===null&&claimSource&&!prior?.length&&sentenceWithoutClaim(submitted.claim_checks,line_id,ordinal))return null;
    if(choice===null&&prior?.length===1&&prior[0].only_earlier){
      const seconds=earlier![prior[0].choice-1].seconds;
      return {line_id,sentence,kind:'picture' as const,range:[seconds,seconds] as const};
    }
    if(!Number.isSafeInteger(choice)||choice<1||choice>choices.length||prior?.some(c=>c.only_earlier))return;
    const {kind,range}=choices[choice-1];
    if(prior?.length&&kind!=='picture')return;
    return {line_id,sentence,kind,range};
  });
  const missing=locations.findIndex(location=>location===undefined);
  if(missing>=0||selected.length!==sentences.length||!sentences.length){
    boundary.status='unresolved';
    if(missing>=0)boundary.line_id=sentences[missing].line_id;
    boundary.answer=missing>=0?'这句口播的原片位置还需核对。'+sentences[missing].sentence.slice(0,400):'这组口播的原片位置还未逐句核实。';
    delete boundary.earlier_citations;
  }else{
    boundary.source_choices=[...selected];
    boundary.source_locations=locations.filter(location=>location!=null);
  }
}

export type SavedBoundaryEvidence = {
  forUnit: (unit: string) => boolean;
  project?: ProjectDoc;
  amendment?: {prior?: CreatorChecks; targets: readonly {unit_id:string;question:string}[]; crossGroup: boolean};
};

// A receipt's menu numbers belong to its original request. Re-resolve its actual
// frames and sentence sources in the current cut before carrying the verdict over.
function restoreCallbackEvidence(saved: Criterion<string>, boundary: Criterion<string>, lines: EditLine[], unit: string, project?: ProjectDoc,
  amendment?: {raw: Row; crossGroup: boolean}) {
  const citations = saved.earlier_citations ?? [];
  // Widening a shot can change its representative thumbnail while the cited frame still plays.
  const absent = citations.filter(ref => !lines.find(line => line.line_id === ref.line_id)?.earlier
    ?.some(frame => frame.source_unit === ref.source_unit && frame.frame === ref.frame));
  const extras = project && absent.length ? earlierPlayback(project, new Set(absent.map(ref => ref.frame)))[unit] : undefined;
  const retained: NonNullable<typeof saved.earlier_citations> = [];
  const locations: NonNullable<typeof saved.source_locations> = [];
  const choices: Array<number | null> = [];
  const previous = [...(saved.source_locations ?? [])];
  const consumed = new Set<typeof citations[number]>();
  let missing: {line: string; sentence: string} | undefined;
  let amended = false;
  const rawChoices = amendment && sentenceChoices(amendment.raw.source_choices, lines);

  for (const line of lines) {
    const menu = extras?.[line.line_id]?.length ? [...(line.earlier ?? []), ...extras[line.line_id]] : line.earlier;
    for (const [index, sentence] of line.sentences.entries()) {
      const matches = citations.filter(ref => ref.line_id === line.line_id && ref.sentence === index + 1);
      const resolved: typeof retained = [];
      for (const ref of matches) {
        consumed.add(ref);
        const position = menu?.findIndex(frame => frame.source_unit === ref.source_unit && frame.frame === ref.frame) ?? -1;
        if (position >= 0 && ref.quote?.trim() && sentence.includes(ref.quote)
          && (!ref.only_earlier || sentence.trim() === ref.quote.trim())) {
          resolved.push({...ref, choice: position + 1});
        }
      }
      const oldChoice = saved.source_choices?.[choices.length];
      if(line.claimSource&&oldChoice===null&&!matches.length&&sentenceWithoutClaim(saved.claim_checks,line.line_id,index+1)){
        choices.push(null);
        continue;
      }
      // Partial receipts keep a null slot for the unverified sentence, even if the next sentence has identical words.
      const hasLocation = oldChoice != null || matches.some(ref => ref.only_earlier);
      const sourceIndex = !hasLocation ? -1 : previous.findIndex(item => item.line_id === line.line_id && item.sentence === sentence);
      const location = sourceIndex < 0 ? undefined : previous.splice(sourceIndex, 1)[0];
      // Only the first open sentence on the named line belongs to this amendment.
      // All other sentences keep their saved sources, even if the reply resubmits the group.
      if (amendment && !hasLocation && !amended && line.line_id === boundary.line_id && boundary.status === 'ok') {
        amended = true;
        const submitted = amendment.raw.earlier_citations;
        if (submitted !== undefined && !Array.isArray(submitted)) throw Error('creator_review_criteria_invalid');
        const cited = (submitted ?? []).filter((ref: Row) => ref?.line_id === line.line_id && ref.sentence === index + 1);
        const fresh = {...boundary};
        readBoundaryChoices({source_choices:[rawChoices![choices.length]], earlier_citations:cited.map((ref: Row)=>({...ref,sentence:1}))},
          fresh, [{...line,sentences:[sentence]}]);
        if (fresh.status === 'ok' && amendment.crossGroup && !fresh.earlier_citations?.some(ref => ref.source_unit)) {
          throw Error('通过跨组回指复核需要选出本句实际引用的前组原片');
        }
        if (fresh.status === 'ok') {
          choices.push(fresh.source_choices![0]);
          locations.push(fresh.source_locations![0]);
          retained.push(...(fresh.earlier_citations ?? []).map(ref=>({...ref,sentence:index+1})));
          continue;
        }
      }
      const retrospective = resolved.length === 1 && resolved[0].only_earlier;
      const sameLocation = (option: BoundarySourceOption | undefined) => !!location && option?.kind === location.kind
        && option.range[0] === location.range[0] && option.range[1] === location.range[1];
      const position = oldChoice && sameLocation(line.choices[oldChoice - 1]) ? oldChoice - 1 : line.choices.findIndex(sameLocation);
      if (!location || resolved.length !== matches.length
        || (!retrospective && (position < 0 || (matches.length > 0 && location.kind !== 'picture')))) {
        missing ??= {line: line.line_id, sentence};
        choices.push(null);
        continue;
      }
      retained.push(...resolved);
      locations.push(location);
      choices.push(retrospective ? null : position + 1);
    }
  }
  if (amendment && !amended && boundary.status === 'ok') throw Error('teaching_evidence_recheck_scope_invalid');
  // A deleted or split sentence must not silently discard its original citation.
  const orphan = citations.find(ref => !consumed.has(ref));
  if (orphan) missing ??= {line: orphan.line_id, sentence: orphan.quote};
  if (missing && boundary.status === 'ok') {
    boundary.status = 'unresolved';
    boundary.line_id = missing.line;
    boundary.answer = '这句口播的原片位置还需核对。' + missing.sentence.slice(0, 400);
  }
  boundary.source_choices = choices;
  boundary.source_locations = locations;
  boundary.earlier_citations = retained;
}

export function readCreatorChecks(value: unknown, input: ReturnType<typeof creatorReviewWorksheet>,
 boundaryOptions?:Array<{unit_id:string;lines:EditLine[]}>,
 selectionAlreadyRejected=false, savedEvidence?: SavedBoundaryEvidence): CreatorChecks {
  const invalid = () => Error('creator_review_criteria_invalid');
  if (!row(value) || !Array.isArray(value.groups) || value.groups.length !== input.groups.length) throw invalid();
  const groups = value.groups;
  const questions=reviewWorksheetQuestions(input);
  // Film-level suggestions are advisory. Keep the first three for this edition while the signed verdict keeps them all.
  const suggestions = input.replayEditing&&Array.isArray(value.suggestions)&&value.suggestions.every(creatorAnswer)
    ?value.suggestions.slice(0,3):value.suggestions;
  if (suggestions !== undefined && (!Array.isArray(suggestions) || suggestions.length > 3 || !suggestions.every(creatorAnswer))) throw invalid();
  return {
    film: readCriteria(value.film, questions.film),
    groups: input.groups.map(({ unit_id, analogy }) => {
      const matches = groups.filter(item => row(item) && item.unit_id === unit_id);
      const item = matches[0];
      if (matches.length !== 1 || !row(item)) throw invalid();
      const copy = input.copy?.find(group => group.unit_id === unit_id);
      let answers = item.checks;
      // Copy-only answers are outside the selection questionnaire. An adverse
      // answer may be set aside only when a bound selection rejection already blocks advancement.
      if (input.layerVersion === 'three-layers-v2' && !input.copy
        && Array.isArray(answers) && answers.length > questions.group.length) {
        const asked = new Set<string>(questions.group);
        const copyQuestions = new Set<string>(copyGroupQuestions);
        const seen = new Set<string>();
        for (const answer of answers) {
          if (!row(answer) || typeof answer.question !== 'string' || seen.has(answer.question)
            || (!asked.has(answer.question) && (!copyQuestions.has(answer.question) || !creatorAnswer(answer.answer)
              || !(answer.status === 'ok' || selectionAlreadyRejected && (answer.status === 'fix' || answer.status === 'unresolved'))))) throw invalid();
          seen.add(answer.question);
        }
        answers = answers.filter(answer => asked.has(answer.question));
      }
      const checks = readCriteria(answers, questions.group,input.threeLayers?copy?.lines:undefined,input.layerVersion==='three-layers-v2');
      const boundary=checks.find(check=>check.question==='evidence_boundary');
      const submitted = Array.isArray(answers) ? answers.find(check => check?.question === 'evidence_boundary') : undefined;
      const amendment = savedEvidence?.amendment;
      const prior = amendment?.targets.some(target => target.unit_id === unit_id && target.question === 'evidence_boundary')
        ? amendment.prior?.groups.find(group=>group.unit_id===unit_id)?.checks.find(check=>check.question==='evidence_boundary') : undefined;
      // Older unresolved receipts have no individually approved sentence to carry forward.
      const partial = prior?.source_locations && prior.source_choices ? prior : undefined;
      const savedCallback = savedEvidence?.forUnit(unit_id) && (!submitted?.claim_checks||Array.isArray(submitted?.source_locations)) && Array.isArray(submitted?.earlier_citations)
        && (submitted.earlier_citations.length > 0 || Array.isArray(submitted.source_locations));
      if (input.layerVersion === 'three-layers-v2' && copy?.lines.length && boundary
        && (boundary.status === 'ok' || savedCallback || partial)) {
        const options = boundaryOptions?.find(group => group.unit_id === unit_id)?.lines;
        if (!options || options.length !== copy.lines.length || options.some((line, index) => line.line_id !== copy.lines[index].id)) throw invalid();
        if (partial) restoreCallbackEvidence(partial, boundary, options, unit_id, savedEvidence?.project,
          {raw:submitted, crossGroup:amendment!.crossGroup});
        else if (savedCallback) restoreCallbackEvidence(submitted, boundary, options, unit_id, savedEvidence?.project);
        else readBoundaryChoices(submitted, boundary, options);
      }
      const claimLines=boundaryOptions?.find(group=>group.unit_id===unit_id)?.lines;
      if(boundary&&claimLines?.some(line=>line.claimSource)){
        const fromArchive=!!savedEvidence?.forUnit(unit_id);
        if(submitted?.earlier_citations&&!boundary.earlier_citations){
          if(!Array.isArray(submitted.earlier_citations))throw invalid();
          const cited=new Set<number>(submitted.earlier_citations.map((c:{frame:number})=>c.frame));
          const extra=fromArchive&&savedEvidence?.project?earlierPlayback(savedEvidence.project,cited)[unit_id]:undefined;
          readEarlierCitations(submitted,boundary,claimLines,fromArchive?(extra??{}):undefined);
        }
        bindBlueprintClaims(submitted?.claim_checks,boundary,claimLines,fromArchive);
      }
      const verdict = item.analogy;
      if (!row(verdict) || !creatorAnswer(verdict.answer)
        || (verdict.status !== 'ok' && verdict.status !== 'fix' && verdict.status !== 'unresolved')
        || (verdict.status === 'ok' && (typeof verdict.evidence_id !== 'string' || !analogy?.evidence_ids.includes(verdict.evidence_id)))
        || (verdict.evidence_id !== undefined && (typeof verdict.evidence_id !== 'string' || !analogy?.evidence_ids.includes(verdict.evidence_id))))
        throw invalid();
      const referenceOnly=input.version==='creator-teaching-v3' && (analogy?.strength==='weak'||analogy?.strength==='writing_control');
    const analogyCheck: CreatorChecks['groups'][number]['analogy'] = { status: verdict.status, answer: verdict.answer,
        ...(referenceOnly?{reference_only:true as const}:{}),
        ...(typeof verdict.evidence_id === 'string' ? { evidence_id: verdict.evidence_id } : {}) };
      const conclusion_line_id = item.conclusion_line_id;
      if (input.layerVersion!=='three-layers-v2'&&copy?.narrated && (referenceOnly||analogyCheck.status === 'ok') && checks.every(check => check.status === 'ok')
        && (!copy.conclusion || conclusion_line_id !== copy.conclusion)) throw invalid();
      if (conclusion_line_id !== undefined && (typeof conclusion_line_id !== 'string'
        || !copy?.lines.some(line => line.id === conclusion_line_id && line.primary))) throw invalid();
      const editLines=input.replayEditing&&copy?.narrated?boundaryOptions?.find(group=>group.unit_id===unit_id)?.lines:undefined;
      const editable=editLines?.some(line=>line.choices.some(choice=>'frame_index' in choice));
      if(input.replayEditing&&!editable&&item.spoken_edits!==undefined
        &&(!Array.isArray(item.spoken_edits)||item.spoken_edits.length))throw invalid();
      return { unit_id, checks, analogy: analogyCheck,
        ...(editable?{spoken_edits:readSpokenEdits(item.spoken_edits,editLines!)}:{}), ...(typeof conclusion_line_id === 'string' ? { conclusion_line_id } : {}) };
    }),
    ...(Array.isArray(suggestions) ? { suggestions } : {}),
  };
}

export function reviewWorksheetQuestions(input:ReturnType<typeof creatorReviewWorksheet>){
  const {group,film}=worksheetQuestions(input.version==='creator-teaching-v3'&&!!input.copy);
  return {group:input.threeLayers?[...teachingLayerOrder]:input.questions.teaching_readback?[...group,readbackQuestion]:group,film:input.questions.ending_speech?[...film,'ending_speech' as const]:film};
}

export function hasBoundCreatorRejection(value: unknown, input: ReturnType<typeof creatorReviewWorksheet>) {
  if (!row(value)) return false;
  const rejected = (item: unknown): item is Row => row(item)
    && (item.status === 'fix' || item.status === 'unresolved') && creatorAnswer(item.answer);
  const namedRejection = (entries: unknown, questions: readonly string[]) => Array.isArray(entries)
    && entries.some(item => rejected(item) && typeof item.question === 'string' && questions.includes(item.question));
  const questions=reviewWorksheetQuestions(input);
  return namedRejection(value.film,questions.film) || (Array.isArray(value.groups) && value.groups.some(item =>
    row(item) && input.groups.some(group => group.unit_id === item.unit_id)
    && (namedRejection(item.checks,questions.group) || (rejected(item.analogy)
      && !input.groups.some(group=>group.unit_id===item.unit_id && (group.analogy?.strength==='weak'||group.analogy?.strength==='writing_control'))))));
}

export function creatorReviewIssues(receipt: CreatorChecks | undefined,copyFormAdvisory=false) {
  if (!receipt) return [];
  const groups = receipt.groups.map(group => ({
    unit_id: group.unit_id, checks: [...group.checks,...(group.analogy.reference_only?[]:[{question:'analogy',...group.analogy}])],
  }));
  return [{ unit_id: 'film', checks: receipt.film }, ...groups].flatMap(group =>
    group.checks.filter(check => check.status !== 'ok'&&(!copyFormAdvisory||check.question!=='copy_form')).map(check =>
      ({ key: group.unit_id + ':' + check.question, reason: check.answer }))).concat(
      receipt.groups.flatMap(group=>(group.spoken_edits??[]).filter(note=>note.kind==='repeat').map(note=>({
        key:spokenEditKey(group.unit_id,note),reason:spokenEditFinding(note),
      }))),
    );
}
