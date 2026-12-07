const VN = 7 * 3600e3, DAY = 864e5;
export const RANGES: [string, string][] = [['today', 'Hôm nay'], ['yesterday', 'Hôm qua'], ['7d', '7 ngày'], ['30d', '30 ngày'], ['month', 'Tháng này']];
export interface Range { key: string; from: number; to: number; f: string; t: string }
const sod = (t: number) => Math.floor((t + VN) / DAY) * DAY - VN;
const iso = (ms: number) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
/** Khoảng thời gian theo giờ Việt Nam; f/t là chuỗi UTC dùng trực tiếp trong SQL (created_at >= f AND created_at < t). */
export function parseRange(params: URLSearchParams, now = Date.now()): Range {
  const today = sod(now);
  const key = params.get('range') ?? '7d';
  let from = today - 6 * DAY, to = today + DAY, k = key;
  if (key === 'today') from = today;
  else if (key === 'yesterday') { from = today - DAY; to = today; }
  else if (key === '30d') from = today - 29 * DAY;
  else if (key === 'month') { const d = new Date(now + VN); from = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - VN; }
  else if (key === 'custom') {
    const a = Date.parse((params.get('from') ?? '') + 'T00:00:00+07:00'), b = Date.parse((params.get('to') ?? '') + 'T00:00:00+07:00');
    if (!isNaN(a) && !isNaN(b) && b >= a && b - a < 366 * DAY) { from = a; to = b + DAY; } else k = '7d';
  } else if (key !== '7d') k = '7d';
  return { key: k, from, to, f: iso(from), t: iso(to) };
}
