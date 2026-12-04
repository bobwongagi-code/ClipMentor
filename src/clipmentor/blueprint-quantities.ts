const malayNumbers: Record<string, number> = { kosong: 0, satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, lapan: 8, sembilan: 9, sepuluh: 10, sebelas: 11, seratus: 100, seribu: 1000 };
/** Literal quantities only. Matching them cannot establish equal promise scope. */
export function quantityKeys(text: string): string[] {
  // Keep punctuation boundaries. A list such as "dua, tiga" is two quantities,
  // not a malformed Malay phrase that can be added into five.
  const tokens = text.toLowerCase().match(/\d+(?:[.,]\d+)*|[a-z]+|[^\s]/gu) ?? [];
  const value = (t: string) => Object.hasOwn(malayNumbers, t) ? malayNumbers[t] : null;
  const belowHundred = (i: number): { n: number; end: number } | null => {
    const n = value(tokens[i]); if (n === null || n > 11) return null;
    if (n < 10 && tokens[i + 1] === 'belas') return { n: n + 10, end: i + 2 };
    if (n < 10 && tokens[i + 1] === 'puluh') {
      const ones = value(tokens[i + 2]);
      return { n: n * 10 + (ones !== null && ones < 10 ? ones : 0), end: i + (ones !== null && ones < 10 ? 3 : 2) };
    }
    return { n, end: i + 1 };
  };
  const chunk = (i: number): { n: number; end: number } | null => {
    const token = tokens[i] ?? '';
    if (/^\d/.test(token)) {
      const raw = /^\d+,\d{1,2}$/.test(token) ? token.replace(',', '.') : token.replace(/,(?=\d{3}(?:\D|$))/g, '');
      const n = Number(raw); return Number.isFinite(n) ? { n, end: i + 1 } : null;
    }
    const n = value(token); if (n === null) return null;
    if (n === 100 || n < 10 && tokens[i + 1] === 'ratus') {
      const end = i + (n === 100 ? 1 : 2), tail = belowHundred(end);
      return { n: (n === 100 ? 100 : n * 100) + (tail?.n ?? 0), end: tail?.end ?? end };
    }
    if (n === 1000) {
      const tail = value(tokens[i + 1]) === 1000 ? null : chunk(i + 1);
      return tail && tail.n < 1000 ? { n: n + tail.n, end: tail.end } : { n, end: i + 1 };
    }
    return belowHundred(i);
  };
  const result: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const first = chunk(i); if (!first) continue;
    let n = first.n, j = first.end;
    if (tokens[j] === 'perpuluhan') {
      const decimalStart = ++j; let fraction = '';
      while (value(tokens[j]) !== null && value(tokens[j])! < 10) fraction += value(tokens[j++]);
      if (j > decimalStart) n += Number(`0.${fraction}`);
    }
    let total = 0, lastScale = Infinity;
    while (['juta', 'ribu', 'k'].includes(tokens[j])) {
      const scale = tokens[j] === 'juta' ? 1e6 : 1000;
      if (scale >= lastScale) break;
      total += n * scale; lastScale = scale; j++;
      const tail = chunk(j);
      if (!tail) { n = 0; break; }
      n = tail.n; j = tail.end;
    }
    n += total;
    const currencies: Record<string, string> = { rm: 'RM', myr: 'RM', ringgit: 'RM', usd: 'USD', '$': 'USD', '€': 'EUR', '£': 'GBP' };
    const unit = currencies[tokens[i - 1]] ?? currencies[tokens[j]] ?? (tokens[j] === '%' || tokens[j] === 'peratus' ? '%' : '');
    result.push(`${Math.round(n * 1e6) / 1e6}${unit}`); i = Math.max(i, j - 1);
  }
  return result;
}
