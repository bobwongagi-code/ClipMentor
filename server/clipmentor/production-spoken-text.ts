const malaySentences = new Intl.Segmenter('ms', { granularity: 'sentence' });

function splitSpoken(narration: string, continues: (previous: string, next: string) => boolean) {
  const sentences: string[] = [];
  for (const { segment } of malaySentences.segment(narration)) {
    if (sentences.length && continues(sentences[sentences.length - 1], segment)) sentences[sentences.length - 1] += segment;
    else sentences.push(segment);
  }
  return sentences.map(sentence => sentence.trim()).filter(sentence => /[\p{L}\p{N}]/u.test(sentence));
}

// Saved editor marks address a sentence by index and character range. Keep their original boundaries.
export function creatorSpokenSentences(narration: string) {
  return splitSpoken(narration, previous => /\bDr\.\s*$/iu.test(previous));
}

// The first-draft budget counts grammatical sentences, independent of stored review coordinates.
export const bridgeCopyMaxSentences = 1;
export function firstCopySpokenSentences(narration: string) {
  return splitSpoken(narration, (previous, next) =>
    /\b(?:Dr|En|Pn|Prof)\.\s*$/iu.test(previous) && /^\p{Lu}/u.test(next.trimStart())
    || /\bSdn\.\s*$/iu.test(previous) && /^Bhd\./iu.test(next.trimStart())
    || /[!?][”’"]\s*$/u.test(previous) && /^\p{Ll}/u.test(next.trimStart()));
}

// Keep the display text verbatim, including punctuation inside numbers and product names.
export function creatorSpokenParts(sentence: string): string[] {
  return sentence.split(/(?<=[,;:，；：])\s+/u);
}

export type SpokenEdit = {
  line: number; sentence: number; part?: number; words?: [number, number];
  kind: 'notice' | 'repeat' | 'listen'; reason: string; line_id: string; quote: string;
};

// The editor selects words by position. The saved transcript owns their spelling and punctuation.
export function spokenEditRange(sentence: string, selection: { part?: number; words?: readonly [number, number] }): [number, number] {
  const invalid = () => Error('creator_review_criteria_invalid');
  if (selection.words !== undefined) {
    if (selection.part !== undefined || !Array.isArray(selection.words) || selection.words.length !== 2) throw invalid();
    const [first, last] = selection.words;
    const words = [...sentence.matchAll(/\S+/gu)];
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 1 || last < first || last > words.length) throw invalid();
    return [words[first - 1].index, words[last - 1].index + words[last - 1][0].length];
  }
  if (selection.part === undefined) return [0, sentence.length];
  const parts = creatorSpokenParts(sentence);
  if (!Number.isSafeInteger(selection.part) || selection.part < 1 || selection.part > parts.length) throw invalid();
  let end = 0;
  for (let i = 0; i < selection.part; i++) end = sentence.indexOf(parts[i], end) + parts[i].length;
  return [end - parts[selection.part - 1].length, end];
}

export function spokenEditKey(unitId: string, note: SpokenEdit) {
  return [unitId, 'spoken_edit', note.line_id, note.sentence, note.words?.join('-') ?? note.part ?? 0].join(':');
}

export function spokenEditFinding(note: SpokenEdit) {
  return '「' + note.quote + '」' + note.reason;
}

type CheckEntry = { question: string; status: 'ok' | 'fix' | 'unresolved'; answer: string };
type ReviewReceiptShape = {
  film: CheckEntry[];
  groups: {
    unit_id: string;
    spoken_edits?: SpokenEdit[];
    checks: CheckEntry[];
    analogy: { status: 'ok' | 'fix' | 'unresolved'; answer: string; reference_only?: true };
  }[];
};

export function creatorReviewIssues(receipt: ReviewReceiptShape | undefined, copyFormAdvisory = false) {
  if (!receipt) return [];
  const groups = receipt.groups.map(group => ({
    unit_id: group.unit_id,
    checks: [...group.checks, ...(group.analogy.reference_only ? [] : [{ question: 'analogy', ...group.analogy }])],
  }));
  return [{ unit_id: 'film', checks: receipt.film }, ...groups].flatMap(group =>
    group.checks.filter(check => check.status !== 'ok' && (!copyFormAdvisory || check.question !== 'copy_form')).map(check =>
      ({ key: group.unit_id + ':' + check.question, reason: check.answer }))).concat(
    receipt.groups.flatMap(group => (group.spoken_edits ?? []).filter(note => note.kind === 'repeat').map(note => ({
      key: spokenEditKey(group.unit_id, note), reason: spokenEditFinding(note),
    }))),
  );
}
