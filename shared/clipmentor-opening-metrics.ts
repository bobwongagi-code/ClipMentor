export type OpeningMetric = 'views' | 'orders' | 'units' | 'revenue';
export type OpeningEvidenceImages = Partial<Record<OpeningMetric | 'elapsed', string>>;
export type OpeningElapsed = {days: number; relation: 'within' | 'less_than'};
export type OpeningPerformanceResults = Partial<Record<OpeningMetric, string>> & {elapsed?: OpeningElapsed};

export const VIEWS_VIRAL_MIN = 1_000_000;
export const VOLUME_STRONG_MIN = 1_000;
export const GMV_LOW_HIDE_RM = 10_000;
export const openingMetricKeys = ['views', 'orders', 'units', 'revenue'] as const;

export function readOpeningAmount(raw: string, metric: OpeningMetric) {
  const match = /^(RM|MYR)?\s*(\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?: \d{3})+)(\.\d+)?\s*([kmb]|ribu|juta|bilion|万|亿)?\s*(RM|MYR)?$/iu.exec(raw.normalize('NFKC').trim());
  if (!match) return;
  const ringgit = !!(match[1] || match[5]);
  if ((ringgit && metric !== 'revenue') || (match[1] && match[5])) return;
  const unit = match[4]?.toLowerCase();
  const powers = {k:3, ribu:3, 万:4, m:6, juta:6, 亿:8, b:9, bilion:9} as const;
  const power = unit ? powers[unit as keyof typeof powers] : 0;
  const value = Number(`${match[2].replace(/[ ,]/g, '')}${match[3] ?? ''}e${power}`);
  if (!Number.isFinite(value) || value > Number.MAX_SAFE_INTEGER
    || (metric !== 'revenue' && (!Number.isSafeInteger(Math.round(value)) || Math.abs(value - Math.round(value)) > 1e-6))) return;
  return {value: metric === 'revenue' ? value : Math.round(value), ringgit};
}

export function openingPerformanceShape(value: unknown): value is OpeningPerformanceResults {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.some(([key]) => openingMetricKeys.some(metric => metric === key)) && entries.every(([key, raw]) => {
    if (key === 'elapsed') {
      return !!raw && typeof raw === 'object' && Object.keys(raw).length === 2
        && Number.isSafeInteger(raw.days) && raw.days > 0 && raw.days <= 3650
        && ['within', 'less_than'].includes(raw.relation);
    }
    const metric = openingMetricKeys.find(item => item === key);
    return !!metric && typeof raw === 'string' && raw.length <= 40 && !!readOpeningAmount(raw, metric);
  });
}

const labels = {
  views: {ms:'tontonan', actionZh:'拿到', unitZh:'次播放'},
  orders: {ms:'pesanan', actionZh:'拿到', unitZh:'笔订单'},
  units: {ms:'unit terjual', actionZh:'卖出', unitZh:'件商品'},
} as const;
const numeral = new Intl.NumberFormat('en-US', {maximumFractionDigits: 2});
const digits = (value: number) => numeral.format(value);
function floorSpokenAmount(value: number) {
  // Shift the decimal representation so an exact cent such as 0.57
  // does not become 56.999... before flooring.
  const [mantissa, exponent] = value.toExponential().split('e');
  const place = Math.max(-2, Number(exponent) - 2);
  const shifted = Number(`${mantissa}e${Number(exponent) - place}`);
  return Number(`${Math.floor(shifted)}e${place}`);
}
function speak(metric: OpeningMetric, amount: NonNullable<ReturnType<typeof readOpeningAmount>>) {
  const {value, ringgit} = amount;
  const landmark = [1_000_000, 10_000, 1_000].find(n => value > n && value <= n * 1.05);
  const near = [1_000_000, 10_000, 1_000].find(n => value < n && value >= n * 0.95);
  const base = landmark ?? near ?? floorSpokenAmount(value);
  const count = metric === 'views' && base >= 1_000_000 ? digits(base / 1_000_000) + ' juta' : digits(base);
  const msCount = (landmark ? 'lebih daripada ' : near ? 'hampir ' : '') + count;
  const zhCount = (landmark ? '超过 ' : near ? '接近 ' : '') + digits(base);
  if (metric === 'revenue') {
    const amount = msCount + (ringgit ? ' Ringgit' : '');
    const ms = 'hasil jualan ' + amount;
    return {metric, ms, headline: ringgit ? amount : ms,
      zh: '做到 ' + zhCount + (ringgit ? ' 林吉特' : '') + '的销售额'};
  }
  const ms = msCount + ' ' + labels[metric].ms;
  return {metric, ms, headline: ms, zh: labels[metric].actionZh + ' ' + zhCount + ' ' + labels[metric].unitZh};
}

export function selectOpeningPerformance(results?: OpeningPerformanceResults | null) {
  if (!results) return [];
  const {views, orders, units, revenue} = results;
  const v = views && readOpeningAmount(views, 'views');
  const o = orders && readOpeningAmount(orders, 'orders');
  const u = units && readOpeningAmount(units, 'units');
  const r = revenue && readOpeningAmount(revenue, 'revenue');
  const volume = o ? speak('orders', o) : u ? speak('units', u) : undefined;
  const strongOrder = o && o.value >= VOLUME_STRONG_MIN ? speak('orders', o) : undefined;
  const strongUnits = u && u.value >= VOLUME_STRONG_MIN ? speak('units', u) : undefined;
  const sales = r ? speak('revenue', r) : undefined;
  if (v && v.value >= VIEWS_VIRAL_MIN) {
    const lead = speak('views', v);
    const strong = strongOrder ?? strongUnits;
    const second = strong && (!r || r.ringgit && r.value < GMV_LOW_HIDE_RM) ? strong : sales;
    return second ? [lead, second] : [lead];
  }
  const strong = strongOrder ?? (!o ? strongUnits : undefined);
  if (strong) return r && r.ringgit && r.value >= GMV_LOW_HIDE_RM ? [strong, sales!] : [strong];
  const single = sales ?? volume;
  return single ? [single] : [];
}
