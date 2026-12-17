// Blueprint triage only. The final cut uses the chosen voice and rendered picture.
export const narrationWordsPerSecond = 2.0;
const extraSeconds = 3.5;
const shortWindowAllowance = 2;

export function needsPicturePlan(speechSeconds: number, supportedSeconds: number): boolean {
  const missingSeconds = speechSeconds - supportedSeconds;
  const tolerance = 1e-6;
  return missingSeconds > extraSeconds + tolerance ||
    (missingSeconds > shortWindowAllowance + tolerance && missingSeconds > speechSeconds / 2 + tolerance);
}

// Invert both limits before rounding to whole words. This is a writing guide only.
export function safeMaxNarrationWords(windowSeconds: number): number {
  const seconds = Math.min(windowSeconds + extraSeconds, Math.max(windowSeconds + shortWindowAllowance, 2 * windowSeconds));
  return Math.floor(seconds * narrationWordsPerSecond + 1e-9);
}
