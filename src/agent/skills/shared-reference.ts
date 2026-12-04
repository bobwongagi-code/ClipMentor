// Both shipped skill addresses predate the shared selection rubric.
export const selectionReference = 'references/short-form-selection.md';
export const selectionSource = 'long-video-to-shorts';
export const selectionAlias = 'multi-clips-to-reels';

export function referenceSource(skill: string, file: string) {
  return skill === selectionAlias && file === selectionReference ? selectionSource : skill;
}
