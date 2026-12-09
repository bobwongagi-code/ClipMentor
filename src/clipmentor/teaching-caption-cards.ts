const lineLimit = 22;
const wordsPerCard = 10;
const size = (text: string) => Array.from(text).length;

/** Keep the exact spoken words and punctuation. Newlines are display breaks. */
export function teachingCaptionLines(narration: string): string[] {
  const phrases = narration.match(/(?<!\S)\d[\d.,]*[kKmM]?\s+(?:unit|tontonan|ringgit)\b[^\s]*|\S+/giu) ?? [];
  const pages: string[] = [];
  let lines: string[] = [];
  let words = 0;
  const flush = () => {
    pages.push(lines.join('\n'));
    lines = [];
    words = 0;
  };
  for (const phrase of phrases) {
    const chunk = phrase.replace(/\s+/gu, ' ');
    const count = chunk.split(' ').length;
    if (words + count > wordsPerCard) flush();
    const last = lines.at(-1);
    if (last && size(last + ' ' + chunk) <= lineLimit) lines[lines.length - 1] = last + ' ' + chunk;
    else {
      if (lines.length === 2 || size(chunk) > lineLimit && lines.length) flush();
      lines.push(chunk);
    }
    words += count;
    if (size(chunk) > lineLimit || words >= 5 && /[.!?;][”’"']?$/u.test(chunk)) flush();
  }
  if (lines.length) flush();
  return pages;
}
