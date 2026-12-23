import {v2ClaimErrors} from './v2-copy-claims';
import {sameStoryboardFrameIds, type V2Storyboard, type V2StoryboardShot} from './v2-storyboard-plan';

/** Keep the code-checked text for recovery without certifying unreviewed storyboard shots. */
export class InterruptedStoryboardReview extends Error {
  readonly draft:import('./v2-blueprint-generator').V2Blueprint;
  constructor(cause:Error, draft:InterruptedStoryboardReview['draft']) {
    super(cause.message,{cause});
    this.draft=draft;
  }
}

export const storyboardShotMaxLength = 200;

export type StoryboardCheck = {
  id: string; frame_ids: string[]; verdict: 'visible' | 'corrected' | 'unsupported'; replacement_ms: string[];
};

export function storyboardCopyIssue(copy: string) {
  if (/\p{Unified_Ideograph}/u.test(copy)) return 'shot_ms_contains_han';
  if (copy.length > storyboardShotMaxLength
    || /bingkai rakaman asal pada|\b(?:menghilangkan|mencegah|menyembuhkan)\b/iu.test(copy)
    || v2ClaimErrors({ms:copy, zh:''}).length) return 'invalid_copy';
}

function reviewedShot(shot: V2StoryboardShot, matches: StoryboardCheck[]): V2StoryboardShot | string {
  if (matches.length !== 1) return 'row_count';
  const [check] = matches;
  if (!sameStoryboardFrameIds(check.frame_ids, shot.frame_ids)) return 'frame_ids';
  if (check.verdict === 'unsupported') return 'unsupported';
  if (check.verdict === 'visible') {
    if (check.replacement_ms.length) return 'unexpected_replacement';
    return storyboardCopyIssue(shot.shot_ms) ?? shot;
  }
  const replacement = check.replacement_ms[0]?.trim();
  if (!replacement || replacement === shot.shot_ms) return 'invalid_replacement';
  const issue = storyboardCopyIssue(replacement);
  if (issue) return issue === 'invalid_copy' ? 'invalid_replacement' : issue;
  return {...shot, shot_ms:replacement};
}

export function applyStoryboardReview(storyboard: V2Storyboard, checks: StoryboardCheck[]) {
  const rejected: StoryboardReviewFailure[] = [];
  const shots = storyboard.shots.map(shot => {
    const matches = checks.filter(check => check.id === shot.id);
    const result = reviewedShot(shot, matches);
    if (typeof result !== 'string') return result;
    const detail = {row:shot.id, reason:result, expected_frame_ids:shot.frame_ids, shot_ms:shot.shot_ms, checks:matches};
    if (!matches.length) {
      const unbound = checks.filter(check => !storyboard.shots.some(expected => expected.id === check.id));
      rejected.push({...detail, unbound_checks:unbound});
    } else rejected.push(detail);
    return shot;
  });
  if (rejected.length) throw new StoryboardReviewError(rejected);
  return shots.every((shot, index) => shot === storyboard.shots[index]) ? storyboard : {...storyboard, shots};
}

export interface StoryboardReviewFailure {
  row: string;
  reason: string;
  expected_frame_ids: string[];
  shot_ms: string;
  checks: StoryboardCheck[];
  unbound_checks?: StoryboardCheck[];
}

export class StoryboardReviewError extends Error {
  readonly failures: StoryboardReviewFailure[];
  constructor(failures: StoryboardReviewFailure[]) {
    super('blueprint_storyboard_review_unverified:' + failures.map(item => item.row + ':' + item.reason).join(','));
    this.failures = failures;
  }
}
