import {
  creatorSpokenParts,creatorSpokenSentences,spokenEditRange,type SpokenEdit,
} from './production-spoken-text';
import {bindBlueprintClaims,sentenceWithoutClaim,type BlueprintClaim,type BlueprintClaimLine} from './production-blueprint-claim-review';
import {earlierPlayback} from './production-review-evidence';
import {hasReaderDecision,teachingLayerOrder} from '../../src/clipmentor/teaching-layers';
import { creatorAnswer, creatorFilmQuestions, creatorGroupQuestions } from '../../src/clipmentor/creator-teaching-quality';
import type { ProjectDoc } from '../../src/editor/types';
import type { creatorReviewWorksheet } from './production-creator-quality';

export const copyGroupQuestions = [...creatorGroupQuestions,'evidence_boundary','copy_form','picture_support'] as const;
export const copyFilmQuestions = [...creatorFilmQuestions,'stage_visual'] as const;
type GroupQuestion = typeof copyGroupQuestions[number];
export const readbackQuestion='teaching_readback' as const;
type FilmQuestion = typeof copyFilmQuestions[number]|'ending_speech';
type Row = Record<string, unknown>;
const row = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);
const normalize = (value: string) => value.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

export function worksheetQuestions(expanded: boolean) {
  return {group:expanded?copyGroupQuestions:creatorGroupQuestions,film:expanded?copyFilmQuestions:creatorFilmQuestions};
}

export type BoundarySourceLocation={kind:'picture'|'original_claim';range:readonly [number,number]};
export type BoundarySourceOption=BoundarySourceLocation&({evidence_id:string}|{frame_index:number});
type Criterion<Q> = { question: Q; status: 'ok' | 'fix' | 'unresolved'; answer: string; comparison_quote?:string; claim_checks?:BlueprintClaim[]; pending_claims?:Array<{line_id:string;sentence:number;quote:string}>; earlier_citations?:Array<{line_id:string;sentence:number;quote:string;choice:number;frame:number;source_unit?:string;only_earlier?:true}>; source_choices?:Array<number|null>; source_locations?:Array<BoundarySourceLocation&{line_id:string;sentence:string}>; frame_index?:number; line_id?:string; corrects_readback?:true; pending_for?:'category_comparison'|'picture'; picture_repair?:'group_playback' };
type EditLine = BlueprintClaimLine & {choices:BoundarySourceOption[]};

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
