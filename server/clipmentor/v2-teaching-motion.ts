import type {V2Group} from './v2-blueprint-generator';
import type {V2SourceFrame} from './v2-source-dossier';

const oneWindow = '每组只指定一段连续回看；原声回放窗已单独登记';
const declareMode = '动作帧以“定格”开头；连续回看以“连播 起点–终点 秒”或“连播 F起–F止”开头，最多 6 秒';
const motionWindow = /^连播\s*(?:(F\d+)\s*[-–—至到→]\s*(F\d+)|(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*[-–—至到→]\s*(\d+(?:\.\d+)?)\s*(?:秒|s))(?=$|[\s，,。；;：:])/u;

// The leading instruction declares the teaching insert. Other times in the description
// may identify an original replay or an individual still, not a second moving shot.
export function teachingMotionPlan(group: Pick<V2Group,'visual_emphasis'|'replay_window'>, frames: readonly Pick<V2SourceFrame,'id'|'seconds'>[]) {
  const {technique,detail} = group.visual_emphasis;
  if (technique !== 'action_steps') return;
  const instruction = detail.trim();
  const timedDirectives = instruction.match(/连播\s*(?=F\d|\d)/gu) ?? [];
  if (/^(?:依次|并排|分别)?定格/u.test(instruction)) {
    return timedDirectives.length ? {error:'定格与连续回看须选定一种教学方式'} : undefined;
  }
  const range = motionWindow.exec(instruction);
  if (!range) return {error:declareMode};
  if (timedDirectives.length > 1) return {error:oneWindow};
  const [,first,last,start,end] = range;
  const from = first ? frames.find(frame => frame.id === first)?.seconds : Number(start);
  const to = last ? frames.find(frame => frame.id === last)?.seconds : Number(end);
  if (from === undefined || to === undefined) return {error:'连续回看的帧号须来自本组原片'};
  if (to <= from || to - from > 6 + 1e-9) return {error:'连续回看须大于 0 且不超过 6 秒'};
  if (from < group.replay_window[0] || to > group.replay_window[1]) return {error:'连续回看须落在本组原声回放窗内'};
  return {error:null, from, to};
}
