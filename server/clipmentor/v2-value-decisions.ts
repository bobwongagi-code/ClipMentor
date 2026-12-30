import type {V2Group} from './v2-blueprint-generator';
import type {ValueCandidate} from './v2-viewing-notes';
import type {V2Sentence} from './v2-source-sentences';
import {valueCoverage} from './v2-viewing-evidence';

const decisions = ['faithful','corrected','restored','dropped'] as const;
const placements = ['merge','compact','separate'] as const;
const omissions = ['duplicate','unsupported','irrelevant','budget_tradeoff','secondary'] as const;
const reasons = [...placements,...omissions];
export const valueReasonGuide = `decision 为 faithful/corrected/restored 时，reason 只能用 ${placements.join('/')}，corrected 也不能用 unsupported 或 irrelevant。`
  + `仅 decision 为 dropped 时，reason 只能用 ${omissions.join('/')}。`;
const excerpts = {type:'ARRAY',items:{type:'STRING'},minItems:0,maxItems:3};
const quoteSource = (field:string) => `非 dropped 或重复项 duplicate 时，必须逐字摘自最终 blueprint 第 target_group 组的 ${field} 连续子串（1–3 条），严禁抄原片 ASR/转写原声。`;
const fields = {
  candidate_id:{type:'STRING'}, explanation:{type:'STRING'}, decision:{type:'STRING',enum:[...decisions]}, target_group:{type:'INTEGER'},
  reason:{type:'STRING',enum:reasons,description:valueReasonGuide},
  evidence:{...excerpts,description:quoteSource('narration_zh')+'dropped 且非 duplicate 时仅填源锚点。'},
  evidence_ms:{...excerpts,description:quoteSource('narration_ms')+'dropped 且非 duplicate 时留空。'},
};

export function decisionSchema(count:number) {
  if (!count) return {};
  return {value_decisions:{type:'ARRAY', minItems:count,maxItems:count,
    items:{type:'OBJECT',properties:fields,required:Object.keys(fields),propertyOrdering:Object.keys(fields)}}};
}

export type ValueDecision = {
  candidate_id:string;
  decision:typeof decisions[number];
  target_group:number;
  reason:typeof reasons[number];
  evidence:string[];
  evidence_ms:string[];
  explanation:string;
};

function isExcerpts(value:unknown):value is string[] {
  return Array.isArray(value) && value.length<=3 && value.every(t=>typeof t==='string' && !!t.trim());
}

function isDecision(row:unknown):row is ValueDecision {
  return !!row && typeof row === 'object'
    && 'candidate_id' in row && typeof row.candidate_id === 'string'
    && 'decision' in row && decisions.some(value => value === row.decision)
    && 'target_group' in row && Number.isSafeInteger(row.target_group)
    && 'reason' in row && (row.decision === 'dropped' ? omissions : placements).some(value => value === row.reason)
    && 'evidence' in row && isExcerpts(row.evidence)
    && 'evidence_ms' in row && isExcerpts(row.evidence_ms)
    && 'explanation' in row && typeof row.explanation === 'string' && !!row.explanation.trim();
}

// Missing or disputed value decisions go to the human, independently of the storyboard checks.
export function splitValueDecisions(result:unknown, count:number) {
  if (!count || !result || typeof result !== 'object' || !('value_decisions' in result)) {
    return {copy:result, decisions:[], targetRows:[]};
  }
  const {value_decisions, ...copy} = result;
  // Check group references even when the count or other evidence fields fail the decision contract.
  const targetRows:unknown[] = Array.isArray(value_decisions) ? value_decisions : [];
  const decisions = targetRows.length === count ? targetRows.filter(isDecision) : [];
  return {copy,decisions,targetRows};
}

export function valueGroupErrors(rows:readonly unknown[], groups:readonly V2Group[], turns:readonly ValueCandidate[]) {
  const primary = new Set(turns.filter(t=>t.priority==='A').map(t=>t.candidate_id));
  if (!rows.length || !primary.size) return [];
  const choices = rows.filter(isDecision);
  const covered = new Set<number>();
  for (const id of primary) {
    const matches = choices.filter(row=>row.candidate_id===id);
    if (matches.length!==1 || matches[0].decision==='dropped') continue;
    const group = matches[0].target_group;
    if (Number.isInteger(group) && group>=1 && group<=groups.length) covered.add(group);
  }
  // 提示词仍要求有 A 必留 A，这里只为单 A 蓝图的两组下限兜底。
  if (primary.size===1 && groups.length===2 && groups[1].stage!=='advanced_cta' && covered.size===1) return [];
  return groups.flatMap(({stage},i)=>{
    if (covered.has(i+1) || (i===groups.length-1 && stage==='advanced_cta')) return [];
    return [`value_decisions 第 ${i+1} 组缺少保留的 A 级候选，B/C 级补充项请并入相邻 A 级组或用 dropped + secondary 舍弃`];
  });
}

export function reviewStructureErrors(rows:readonly unknown[], groups:readonly V2Group[], note:string, hadCraftedCta:boolean,
  turns:readonly ValueCandidate[] = []) {
  const errors = valueGroupErrors(rows,groups,turns);
  for (const [i,row] of rows.entries()) {
    if (!row || typeof row !== 'object' || !('target_group' in row) || typeof row.target_group !== 'number') continue;
    const dropped = 'decision' in row && row.decision === 'dropped' && !('reason' in row && row.reason === 'duplicate');
    if (row.target_group < (dropped ? 0 : 1) || row.target_group > groups.length) {
      errors.push(`value_decisions 第 ${i+1} 项 target_group=${row.target_group} 超出终稿组号范围`);
    }
  }
  if (hadCraftedCta && !groups.some(g => g.stage === 'advanced_cta')) {
    const reason = /(?<!非|不是|不算|没有)干喊|(?:无(?!需|须)|未见|没有|缺少)[^，。；！？\n]*(?:购买入口|承接)/u;
    const removed = /(?<!不|未|没有)(?:删去|删除|舍弃|移除)了?该?(?:促单末组|末组促单|advanced_cta)/iu;
    const retained = /(?<!不|未|没有)保留[^，。；！？\n]*(?:促单|购买入口|小黄车|advanced_cta)|(?:促单|购买入口|小黄车|advanced_cta)(?:末组|组)?(?:已|仍)?保留/iu;
    if ((!reason.test(note) && !removed.test(note)) || retained.test(note)) {
      errors.push('终审移除促单末组须说明理由，且不得同时声称保留');
    }
  }
  return errors;
}

type Check = 'accepted'|'decision_missing'|'evidence_missing'|'disputed_loss'|'no_contribution'|'budget_unproven'|'unverified_drop';
type Coverage = ReturnType<typeof valueCoverage>[number];
type Windows = {coverage:Coverage; compact:Coverage};
type Entry = Windows & {turn:ValueCandidate; choice?:ValueDecision};

function requiredWindow(windows:Windows, choice:ValueDecision) {
  return choice.reason === 'compact' ? windows.compact : windows.coverage;
}

function quotesGroup(choice:ValueDecision, group:V2Group|undefined) {
  const matches = (quotes:string[], line:string) => {
    const excerpts = quotes.map(q=>q.trim());
    return excerpts.length >= 1 && excerpts.length <= 3 && new Set(excerpts).size === excerpts.length
      && excerpts.every(q=>q.length >= 2 && line.includes(q));
  };
  return !!group && matches(choice.evidence,group.narration_zh) && matches(choice.evidence_ms,group.narration_ms);
}

function conveyed(entry:Entry, groups:V2Group[]) {
  const {choice} = entry;
  if (!choice || choice.decision === 'dropped' || !quotesGroup(choice,groups[choice.target_group-1])) return false;
  return requiredWindow(entry,choice).complete_groups.includes(choice.target_group);
}

function citesTurn(choice:ValueDecision, turn:ValueCandidate) {
  const anchors = [turn.setup_anchor,turn.turn_anchor,turn.payoff_anchor];
  if (!choice.evidence.length || choice.evidence.length > 3 || choice.evidence_ms.length) return false;
  return choice.evidence.every(item => {
    const cited = item.trim().split(/\s*[-–—]\s*/u);
    if (cited.length === 1) return anchors.includes(cited[0]);
    return cited.length === 2 && cited[0] === turn.setup_anchor && cited[1] === turn.payoff_anchor;
  });
}

function check(entry:Entry, entries:Entry[], groups:V2Group[], required:boolean, draft?:V2Group[], prior?:Windows):Check {
  const {choice,turn} = entry;
  if (!choice) return 'decision_missing';
  if (choice.decision !== 'dropped') {
    if (choice.decision === 'restored') {
      if (!draft || !prior) return 'evidence_missing';
      const complete = requiredWindow(prior,choice).complete_groups;
      if (complete.some(group => quotesGroup(choice,draft[group-1]))) return 'evidence_missing';
    }
    if (turn.priority === 'C' && choice.decision !== 'corrected') return 'no_contribution';
    return conveyed(entry,groups) ? 'accepted' : 'evidence_missing';
  }
  if (choice.reason === 'duplicate') {
    const prior = entries[turn.buyer_delta.equivalent_to-1];
    return prior && conveyed(prior,groups) && prior.choice?.target_group === choice.target_group
      && quotesGroup(choice,groups[choice.target_group-1]) ? 'accepted' : 'evidence_missing';
  }
  if (required || turn.priority === 'A') return 'disputed_loss';
  if (choice.reason === 'budget_tradeoff') return 'budget_unproven';
  if (choice.target_group !== 0 || !citesTurn(choice,turn)) return 'unverified_drop';
  return 'accepted';
}

export function adjudicateValues(turns:ValueCandidate[], decisions:ValueDecision[], groups:V2Group[],
  words:V2Sentence[], sentences:V2Sentence[], required:readonly string[], draft?:V2Group[]) {
  const compactTurns = turns.map(turn => ({
    ...turn,setup_anchor:turn.turn_anchor,window:[turn.pivot_seconds,turn.window[1]] as const,
  }));
  const coverageFor = (copy:V2Group[]) => {
    const full = valueCoverage(copy,words,sentences,turns);
    const compact = valueCoverage(copy,words,sentences,compactTurns);
    return full.map((coverage,i)=>({coverage,compact:compact[i]}));
  };
  const current = coverageFor(groups);
  const prior = draft && coverageFor(draft);
  const entries:Entry[] = turns.map((turn,i) => {
    const matches = decisions.filter(row => row.candidate_id === turn.candidate_id);
    return {turn,choice:matches.length === 1 ? matches[0] : undefined,...current[i]};
  });
  return entries.map((entry,i) => {
    const {turn,choice,coverage} = entry;
    const planned = required.includes(turn.candidate_id);
    const result = check(entry,entries,groups,planned,draft,prior?.[i]);
    return {candidate_id:turn.candidate_id, planned, priority:turn.priority, buyer_delta:turn.buyer_delta,
      window:turn.window,coverage,choice,result};
  });
}

export type ValueRecord = ReturnType<typeof adjudicateValues>[number];

export function missingValues(records:ValueRecord[]) {
  return records.filter(r=>r.planned && r.result !== 'accepted').map(r=>r.candidate_id);
}

// Compare whole, valid copies only. A factual objection must never be undone by a coverage preference.
export function protectsDraft(draft:ValueRecord[], proposal:ValueRecord[]) {
  return missingValues(draft).length === 0 && missingValues(proposal).length > 0
    && proposal.every(r => r.choice && !['unsupported','irrelevant'].includes(r.choice.reason)
      && !(['corrected','restored'].includes(r.choice.decision) && r.result === 'accepted'));
}

const questionReason = {
  accepted:'已核对', no_contribution:'未找到这一段新增的商品信息', budget_unproven:'时长取舍依据不足', evidence_missing:'回放或讲解依据未对上',
  decision_missing:'缺少取舍依据', disputed_loss:'删去可能漏掉关键信息', unverified_drop:'未找到足够的舍弃依据',
};

export function valueQuestions(records:ValueRecord[]) {
  return records.filter(record => record.result !== 'accepted').map(({window:[start,end],buyer_delta,result}) => {
    const why = questionReason[result];
    return '原片 '+start.toFixed(2)+'–'+end.toFixed(2)+' 秒，'+why+'。请对照原片判断是否成立、是否保留。候选说法为「'+buyer_delta.essentials.join('、')+'」';
  });
}
