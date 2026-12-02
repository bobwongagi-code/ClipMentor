import type {SourceBreakdown} from './source-breakdown';

/** The ordered editorial questions used by author, independent reader and review board. */
export const teachingLayerQuestions = {
  picture_support: '原片为什么有效？和同类常见做法相比，哪处可见差别让人看懂了哪项产品特性？指出实际画面或窗口。品类对照缺依据时，该层待核。若只是缺品类参照，指出本片已能核实的画面，另判达人能否照做。不把推断写成销量原因。',
  teaching_readback: '听完马来语，达人在自己的片场下一条最值得先改哪一个拍摄决定？用自己的话复述，指出原句中教这个选择的措辞和当时所见。听到人物做了什么，不能仅凭结果帧补成镜头怎么选。关系讲到了、决定没教到就退回。',
  evidence_boundary: '逐句核对这支拆解获准说什么。原片哪一处支持这句？指不出的事实删去，定位到该句。口播说到动作过程时指出能证实这个过程的画面，只见起止姿态就只能讲结果构图。',
} as const;
export const teachingLayerOrder = ['picture_support','teaching_readback','evidence_boundary'] as const;

/** Moving windows are half-open; a still denotes one exact instant on either side. */
export function teachingWindowIntersection(first:readonly [number,number],second:readonly [number,number]):[number,number]|undefined {
  const [a,b]=first,[c,d]=second;
  if(a===b&&c===d)return a===c?[a,a]:undefined;
  if(a===b)return c<=a&&a<d?[a,a]:undefined;
  if(c===d)return a<=c&&c<b?[c,c]:undefined;
  const from=Math.max(a,c),to=Math.min(b,d);
  if(from<to)return [from,to];
}

/** Source windows and limits are read from the selected point, never re-entered by the author. */
export function groupTeachingLayers(baseline:SourceBreakdown,unit:SourceBreakdown['units'][number],
  visible?:ReadonlyMap<string,readonly [number,number]>, forPicturePlan=false){
  const selected=new Set(unit.coverage.filter(item=>item.treatment!=='omit').map(item=>item.point_id));
  const points=baseline.points.filter(point=>selected.has(point.point_id));
  const differences=points.flatMap(point=>{
    const basis=point.teaching_basis;
    if(!basis?.method||!basis.selling_point||!basis.connection||!basis.evidence_ids?.length)return [];
    const segments=baseline.segments.filter(segment=>point.segment_ids.includes(segment.segment_id));
    const windows:Array<[number,number]>=[];
    for(const segment of segments){
      if(!visible){
        // Existing v1 review receipts bind the original segment-level projection.
        if([...segment.visible_evidence_ids,...segment.claim_evidence_ids].some(id=>basis.evidence_ids.includes(id)))windows.push(segment.source_range_seconds);
        continue;
      }
      for(const id of segment.visible_evidence_ids){
        const range=visible.get(id);
        if(!range||!basis.evidence_ids.includes(id))continue;
        const overlap=teachingWindowIntersection(range,segment.source_range_seconds);
        if(overlap&&!windows.some(([a,b])=>a===overlap[0]&&b===overlap[1]))windows.push(overlap);
      }
    }
    return [{...(forPicturePlan?{point_id:point.point_id,mustCapture:basis.must_capture,claimLimit:basis.claim_limit}:{}),method:basis.method,comparison:basis.category_comparison,product:basis.selling_point,
      effect:basis.connection,windows}];
  });
  const segmentIds=new Set([...unit.original_segment_ids,...unit.explanation_segment_ids]);
  const boundaries=[...new Set([
    ...points.flatMap(point=>point.teaching_basis?.claim_limit?[point.teaching_basis.claim_limit]:[]),
    ...baseline.segments.filter(segment=>segmentIds.has(segment.segment_id)).flatMap(segment=>segment.unknowns),
  ])];
  return {differences,decision:unit.teaching_selection?.decision,boundaries};
}

/** A bare approval contains no reader decision; more specific wording remains the reader's judgment. */
export function hasReaderDecision(answer:string){
  return !['能理解','能听懂','听懂了','能看懂','可以理解','通过','ok'].includes(answer.trim().replace(/[。.!！]+$/u,'').toLowerCase());
}
