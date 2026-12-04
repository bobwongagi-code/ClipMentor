import type {ProjectDoc} from '../../src/editor/types';
import {readBlueprint} from '../../src/clipmentor/blueprint-lint';
import {copyLineSourceBinding} from '../../src/clipmentor/source-breakdown';
import {picturePhaseLineIds} from '../../src/clipmentor/blueprint-picture-notices';
import {teachingSourceEvidence,teachingVisualWindows} from '../../src/clipmentor/teaching-source-evidence';
import {teachingWindowIntersection} from '../../src/clipmentor/teaching-layers';

export const comparisonInstruction='先核本片画面是否支撑当句。只有实际口播明确拿本片与同品类视频比较，或交付要求明确要求这种比较时，才核外部参照。片内前后、同款成绩提问、产品之间比较、分析登记里的待核和禁止比较的要求均不构成该义务。确有义务却缺样本时，picture_support 填 unresolved、pending_for="category_comparison"，并用 comparison_quote 引用触发比较的口播或交付要求原文。无需品类比较且实配画面清楚时判 ok，具体说明本片画面。真实错窗或缺图独立判。';
export const earlierInstruction='source_choices 仍逐句选本行 choices，当前动作只用当前实配画面。若句中明确回指本版先前已播内容，可另交 earlier_citations:[{line_id,sentence,quote,choice}]，sentence 和 choice 从 1 开始，quote 只取回指部分的马来语原文，choice 从该行 earlier 选。标有 source_unit 的前组原片只支持 quote 明确指回的画面；列出某帧并不表示口播回指了它。前镜不能替代当前动作或证明连续过程。若一整句只回顾之前画面且没有当前动作，可选 null 并对整句原文提交 only_earlier:true。混合句只引回指短语，同时给出当前实配画面的选项。';

export type PlayedReference={evidence_id:string;frame:number;seconds:number;description:string;source_unit?:string};
export type PlayedLines=Record<string,Record<string,PlayedReference[]>>;
export function earlierPlayback(doc:ProjectDoc, requestedFrames?:ReadonlySet<number>):PlayedLines {
 const analysis=doc.clipMentorAnalysis;
 const breakdown=analysis?.source_breakdown;
 if(!analysis||!breakdown)return {};
 const visible=teachingSourceEvidence(analysis).filter(item=>item.kind==='visible_action');
 const byId=new Map(analysis.evidence.map(item=>[item.evidence_id,item]));
 const frames=requestedFrames?undefined:teachingVisualWindows(analysis,visible);
 const segments=new Map(breakdown.segments.map(s=>[s.segment_id,s]));
 const blueprint=readBlueprint(doc);
 const spoken=new Map(blueprint.lines.map(line=>[line.id,line.raw]));
 const result:PlayedLines={};
 const priorUnits:PlayedReference[]=[];
 for(const {unit,resolved} of blueprint.selectedPlans){
  const registered=breakdown.units.find(item=>item.unit_id===unit.unit_id);
  if(!registered||!resolved)continue;
  const seen=new Map<string,PlayedReference>();
  const originals=new Map<string,PlayedReference>();
  const lines:Record<string,PlayedReference[]>={};
  for(const phase of resolved.phases){
   const ids=picturePhaseLineIds(phase);
   const original=phase.mode==='original';
   // Take the snapshot before this sentence first plays, in edit order rather than source order.
   if(!original)for(const id of ids){
    // Keep historical same-group choice numbers; append only frames played by completed earlier groups.
    lines[id]??=[...seen.values(),...priorUnits];
   }
   const span=phase.source_range_seconds??phase.source_seconds;
   if(!Array.isArray(span)||span.length!==2||!span.every(Number.isFinite)
    ||(phase.source_asset_id!==undefined&&phase.source_asset_id!==analysis.source.asset_id))continue;
   const envelope=span as [number,number];
   const slices=original
    ?(Array.isArray(phase.segment_ids)?phase.segment_ids:[]).flatMap(id=>{
      const segment=segments.get(id);
      return segment?[{segment_id:segment.segment_id,source_range_seconds:segment.source_range_seconds}]:[];
     })
    :ids.flatMap(id=>{
      const line=spoken.get(id);
      const binding=line&&copyLineSourceBinding(breakdown,registered,line,resolved.operational);
      return binding?[...binding.evidence_source_ranges,...binding.context_source_ranges]:[];
     });
   for(const slice of slices){
    const segment=segments.get(slice.segment_id);
    const shown=teachingWindowIntersection(envelope,slice.source_range_seconds);
    if(!segment||!shown)continue;
    const displayed=(seconds:number)=>seconds>=shown[0]&&(shown[0]===shown[1]?seconds===shown[1]:seconds<shown[1]);
    for(const item of visible){
     if(!segment.visible_evidence_ids.includes(item.id))continue;
     let candidates: Iterable<number>;
     if(requestedFrames) {
      candidates=requestedFrames;
     } else {
      const overlap=teachingWindowIntersection(shown,item.range);
      const supporting=byId.get(item.id)?.supporting_evidence_ids??[];
      const times=supporting.flatMap(id=>{
       const range=frames?.get(id);
       return byId.get(id)?.kind==='source_frame'&&range&&displayed(range[0])
        &&range[0]>=item.range[0]&&range[0]<=item.range[1]?[range[0]]:[];
      });
      const cue=times.length?Math.min(...times):overlap?.[0];
      if(cue===undefined)continue;
      candidates=[Math.max(0,Math.ceil(cue*analysis.source.fps-1e-8))];
     }
     for(const frame of candidates){
      const seconds=frame/analysis.source.fps;
      if(!displayed(seconds)||seconds<item.range[0]||seconds>item.range[1])continue;
      const key=item.id+':'+frame;
      const ref={evidence_id:item.id,frame,seconds,description:item.text};
      seen.set(key,ref);
      if(original&&registered.original_segment_ids.includes(segment.segment_id))originals.set(key,{...ref,source_unit:registered.unit_id});
     }
    }
   }
  }
  result[registered.unit_id]=lines;
  priorUnits.push(...originals.values());
 }
 return result;
}

// Reconstruct the original menu exactly to verify the signed same-group receipt.
export function sameGroupPlayback(played:PlayedLines):PlayedLines {
 return Object.fromEntries(Object.entries(played).map(([unit,lines])=>[unit,
  Object.fromEntries(Object.entries(lines).map(([line,refs])=>[line,refs.filter(ref=>!ref.source_unit)]))]));
}

type PendingCheck={question:string;status:string;pending_for?:string;line_id?:string};
type PendingReview={creator_checks?:{groups:{unit_id:string;checks:PendingCheck[]}[]}};
export function evidenceRecheckTargets(review:PendingReview,prior:PlayedLines){
 return (review.creator_checks?.groups??[]).flatMap(group=>group.checks.flatMap(check=>
  check.status==='unresolved'&&((check.question==='picture_support'&&check.pending_for==='category_comparison')||
   (check.question==='evidence_boundary'&&check.line_id&&prior[group.unit_id]?.[check.line_id]?.length))
   ?[{unit_id:group.unit_id,question:check.question,line_id:check.line_id}]:[]));
}

export function mergeEvidenceRecheck<T extends PendingReview>(base:T,targets:ReturnType<typeof evidenceRecheckTargets>,raw:unknown,conclusions?:ReadonlyMap<string,string|undefined>,crossGroupMenu?:PlayedLines){
 const invalid=()=>Error('teaching_evidence_recheck_scope_invalid');
 if(!raw||typeof raw!=='object'||!('items' in raw)||!Array.isArray(raw.items)||raw.items.length!==targets.length)throw invalid();
 const copy=structuredClone(base);
 for(const target of targets){
  const rows=raw.items.filter(r=>r?.unit_id===target.unit_id&&r?.question===target.question);
  const result=rows[0];
  if(rows.length!==1||result.line_id!==target.line_id||!['ok','fix','unresolved'].includes(result.status)||!result.answer?.trim())throw invalid();
  const group=copy.creator_checks!.groups.find(g=>g.unit_id===target.unit_id)!;
  const index=group.checks.findIndex(c=>c.question===target.question);
  if(crossGroupMenu&&target.line_id&&result.status==='ok'&&target.question==='evidence_boundary'){
   const menu=crossGroupMenu[target.unit_id]?.[target.line_id];
   const cited=Array.isArray(result.earlier_citations)&&result.earlier_citations.some((citation:Record<string,unknown>)=>
    citation?.line_id===target.line_id&&typeof citation.choice==='number'&&Number.isSafeInteger(citation.choice)&&menu?.[citation.choice-1]?.source_unit);
   // The only new evidence in this amendment is a previously played group.
   if(!cited)throw Error('通过跨组回指复核需要选出本句实际引用的前组原片');
  }
  const {unit_id:_,conclusion_line_id,...check}=result;
  group.checks[index]=check;
  const bound=conclusions?.get(target.unit_id);
  if(bound&&conclusion_line_id!==undefined&&conclusion_line_id!==bound)throw invalid();
  if(group.checks.every(check=>check.status==='ok')&&(bound||conclusion_line_id))Object.assign(group,{conclusion_line_id:bound??conclusion_line_id});
 }
 return copy;
}
