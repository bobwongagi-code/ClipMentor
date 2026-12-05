// Blueprint triage only. The final cut uses the chosen voice and rendered picture.
export function needsPicturePlan(speechSeconds: number, supportedSeconds: number): boolean {
  const missingSeconds = speechSeconds - supportedSeconds;
  const tolerance = 1e-6;
  return missingSeconds > 3.5 + tolerance ||
    (missingSeconds > 2 + tolerance && missingSeconds > speechSeconds / 2 + tolerance);
}
