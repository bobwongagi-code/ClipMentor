import type {V2Group} from './v2-blueprint-generator';
import type {V2SourceFrame} from './v2-source-dossier';

// The teaching insert is measured independently of the longer original-sound replay.
// Still comparisons can legitimately use frames more than six seconds apart.
export function teachingMotionPlan(group: V2Group, frames: readonly V2SourceFrame[]) {
  const {technique,detail} = group.visual_emphasis;
  if (technique !== 'action_steps' || !/连播|连续(?:回看|动态|播放|问答过程)|动态(?:回看|回放|示范)/u.test(detail)) return;

  const ranges: [number,number][] = [];
  for (const match of detail.matchAll(/(F\d+)\s*(?:至|到|[-–—→])\s*(F\d+)/gu)) {
    const start = frames.find(frame => frame.id === match[1]);
    const end = frames.find(frame => frame.id === match[2]);
    if (!start || !end) return {error:'连续回看的帧号须来自本组原片'};
    ranges.push([start.seconds,end.seconds]);
  }
  for (const match of detail.matchAll(/(\d+(?:\.\d+)?)\s*(?:秒|s)?\s*(?:至|到|[-–—→])\s*(\d+(?:\.\d+)?)\s*(?:秒|s)/gu)) {
    ranges.push([Number(match[1]),Number(match[2])]);
  }
  if (!ranges.length) return {error:'请写明本组连续回看的实际起止秒，如“连播 1–4 秒”'};
  const [from,to] = ranges[0];
  if (ranges.some(([start,end]) => start !== from || end !== to)) {
    return {error:'每组只指定一段连续回看；原声回放窗已单独登记'};
  }
  if (to <= from || to - from > 6 + 1e-9) return {error:'连续回看须大于 0 且不超过 6 秒'};
  if (from < group.replay_window[0] || to > group.replay_window[1]) return {error:'连续回看须落在本组原声回放窗内'};
  return {error:null};
}
