import type { OpeningComparisonCriterion } from '../../shared/clipmentor-handoff';

type Results = NonNullable<OpeningComparisonCriterion['results']>;

const digits = ['kosong', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'lapan', 'sembilan'] as const;
const scales = {
  k: { power: 3, word: 'ribu' },
  m: { power: 6, word: 'juta' },
  b: { power: 9, word: 'bilion' },
};

function wholeNumber(value: bigint): string {
  if (value < 10n) return digits[Number(value)];
  if (value === 10n) return 'sepuluh';
  if (value === 11n) return 'sebelas';
  if (value < 20n) return `${wholeNumber(value - 10n)} belas`;
  const places = [
    [1_000_000_000_000n, 'trilion'], [1_000_000_000n, 'bilion'], [1_000_000n, 'juta'],
    [1_000n, 'ribu', 'seribu'], [100n, 'ratus', 'seratus'], [10n, 'puluh'],
  ] as const;
  for (const [place, word, singular] of places) {
    if (value < place) continue;
    const count = value / place;
    const remainder = value % place;
    const first = count === 1n && singular ? singular : `${wholeNumber(count)} ${word}`;
    return remainder === 0n ? first : `${first} ${wholeNumber(remainder)}`;
  }
  throw new RangeError('Expected a non-negative whole number');
}

export {digits as malayDigits, wholeNumber as malayWholeNumber};

function spokenDecimal(whole: bigint, fraction: string) {
  const value = fraction.replace(/0+$/, '');
  return value ? `${wholeNumber(whole)} perpuluhan ${[...value].map(digit => digits[Number(digit)]).join(' ')}`
    : wholeNumber(whole);
}

function readAmount(value: string) {
  const match = /^(?:(RM|MYR)\s*)?([0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.([0-9]+))?\s*([kmb])?$/i.exec(value.trim());
  if (!match) return;
  const [, currency, whole, fraction = '', suffix] = match;
  const scale = suffix ? scales[suffix.toLowerCase() as keyof typeof scales] : undefined;
  const places = scale?.power ?? 0;
  const integer = BigInt(whole.replaceAll(',', '') + fraction.slice(0, places).padEnd(places, '0'));
  return { currency, whole: BigInt(whole.replaceAll(',', '')), fraction, scale, integer, remainder: fraction.slice(places) };
}

/** Derive spoken Malay from the screenshot totals without changing the displayed figures. */
export function openingSpokenMetrics(results: Results) {
  if (!results.views || !results.units || !results.revenue) return;
  const views = readAmount(results.views);
  const units = readAmount(results.units);
  const revenue = readAmount(results.revenue);
  if (!views || views.currency || !units || units.currency || !revenue) return;
  const viewsValue = spokenDecimal(views.whole, views.fraction) + (views.scale ? ` ${views.scale.word}` : '');
  const unitsValue = spokenDecimal(units.integer, units.remainder);
  const revenueValue = spokenDecimal(revenue.integer, revenue.remainder);
  const cents = revenue.remainder.replace(/0+$/, '');
  const ringgit = cents.length === 2 || cents.length === 1
    ? `${wholeNumber(revenue.integer)} ringgit ${wholeNumber(BigInt(cents.padEnd(2, '0')))} sen`
    : `${revenueValue} ringgit`;
  return {
    views: `${viewsValue} tontonan`,
    units: `${unitsValue} unit terjual`,
    revenue: revenue.currency ? `hasil jualan ${ringgit}` : `Revenue ${revenueValue}`,
  };
}

export function containsOpeningMetric(line: string, phrase: string) {
  const literal = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp('(?:^|[^\\p{L}\\p{N}.,])' + literal + '(?![\\p{L}\\p{N}]|[.,]\\p{N})', 'iu').test(line);
}
