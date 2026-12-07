import { all, first, safe, vnd } from './db';
import { can } from './auth';

type Point = { label: string; value: number };

const VN_OFFSET = 7 * 3600 * 1000;
const DAY = 24 * 3600 * 1000;
const SERVICE_LABEL: Record<string, string> = { ride: 'Đặt xe', delivery: 'Giao hàng', cargo: 'Vận chuyển', rental: 'Xe HĐ' };

export const RANGES: { key: string; label: string }[] = [
  { key: 'today', label: 'Hôm nay' },
  { key: 'yesterday', label: 'Hôm qua' },
  { key: '7d', label: '7 ngày' },
  { key: '30d', label: '30 ngày' },
  { key: 'month', label: 'Tháng này' },
];

/** 00:00 giờ Việt Nam (tính bằng ms UTC) của ngày chứa mốc thời gian t. */
function startOfDayVN(t: number): number {
  return Math.floor((t + VN_OFFSET) / DAY) * DAY - VN_OFFSET;
}

function toSql(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
}

export async function loadDashboard(db: D1Database, user: any, params: URLSearchParams) {
  const now = Date.now();
  const today = startOfDayVN(now);
  const rangeKey = params.get('range') ?? '7d';

  let from = today - 6 * DAY;
  let to = today + DAY;
  if (rangeKey === 'today') {
    from = today;
  } else if (rangeKey === 'yesterday') {
    from = today - DAY;
    to = today;
  } else if (rangeKey === '30d') {
    from = today - 29 * DAY;
  } else if (rangeKey === 'month') {
    const d = new Date(now + VN_OFFSET);
    from = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - VN_OFFSET;
  } else if (rangeKey === 'custom') {
    const a = Date.parse((params.get('from') ?? '') + 'T00:00:00+07:00');
    const b = Date.parse((params.get('to') ?? '') + 'T00:00:00+07:00');
    if (!isNaN(a) && !isNaN(b) && b >= a && b - a < 366 * DAY) {
      from = a;
      to = b + DAY;
    }
  }
  const f = toSql(from);
  const t = toSql(to);

  const one = (sql: string, ...p: unknown[]) =>
    safe(async () => (await first<{ n: number }>(db, sql, ...p))?.n ?? 0, 0);

  const [customers, drivers, activeDrivers, vehicles, total, done, cancelled, revenue, deliveries, cargo] = await Promise.all([
    one('SELECT COUNT(*) n FROM customers'),
    one('SELECT COUNT(*) n FROM drivers'),
    one("SELECT COUNT(*) n FROM drivers WHERE status='verified' AND online=1"),
    one('SELECT COUNT(*) n FROM vehicles'),
    one('SELECT COUNT(*) n FROM bookings WHERE created_at>=? AND created_at<?', f, t),
    one("SELECT COUNT(*) n FROM bookings WHERE status='completed' AND created_at>=? AND created_at<?", f, t),
    one("SELECT COUNT(*) n FROM bookings WHERE status='cancelled' AND created_at>=? AND created_at<?", f, t),
    one("SELECT COALESCE(SUM(fare),0) n FROM bookings WHERE status='completed' AND created_at>=? AND created_at<?", f, t),
    one("SELECT COUNT(*) n FROM bookings WHERE service_code='delivery' AND created_at>=? AND created_at<?", f, t),
    one("SELECT COUNT(*) n FROM bookings WHERE service_code='cargo' AND created_at>=? AND created_at<?", f, t),
  ]);

  const daily = async (sql: string): Promise<Point[]> => {
    const rows = await safe(() => all<{ d: string; n: number }>(db, sql, f, t), [] as { d: string; n: number }[]);
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.d, r.n);
    const out: Point[] = [];
    for (let ms = from; ms < to && out.length < 366; ms += DAY) {
      const d = new Date(ms + VN_OFFSET).toISOString().slice(0, 10);
      out.push({ label: d.slice(8) + '/' + d.slice(5, 7), value: m.get(d) ?? 0 });
    }
    return out;
  };

  const [bookingTrend, revenueTrend, customerGrowth, driverGrowth, byService] = await Promise.all([
    daily("SELECT date(created_at,'+7 hours') d,COUNT(*) n FROM bookings WHERE created_at>=? AND created_at<? GROUP BY d"),
    daily("SELECT date(created_at,'+7 hours') d,COALESCE(SUM(fare),0) n FROM bookings WHERE status='completed' AND created_at>=? AND created_at<? GROUP BY d"),
    daily("SELECT date(created_at,'+7 hours') d,COUNT(*) n FROM customers WHERE created_at>=? AND created_at<? GROUP BY d"),
    daily("SELECT date(created_at,'+7 hours') d,COUNT(*) n FROM drivers WHERE created_at>=? AND created_at<? GROUP BY d"),
    safe(
      () => all<{ service_code: string; n: number }>(db, 'SELECT service_code,COUNT(*) n FROM bookings WHERE created_at>=? AND created_at<? GROUP BY service_code', f, t),
      [] as { service_code: string; n: number }[],
    ),
  ]);

  const serviceMix: Point[] = byService.map((r) => ({ label: SERVICE_LABEL[r.service_code] ?? r.service_code, value: r.n }));
  const showMoney = can(user, 'ops.revenue.view');

  const cards: { label: string; value: string | number }[] = [
    { label: 'Khách hàng', value: customers },
    { label: 'Tài xế', value: drivers },
    { label: 'Tài xế đang online', value: activeDrivers },
    { label: 'Phương tiện', value: vehicles },
    { label: 'Đơn trong kỳ', value: total },
    { label: 'Đơn hoàn tất', value: done },
    { label: 'Đơn đã hủy', value: cancelled },
  ];
  if (showMoney) cards.push({ label: 'Doanh thu (đơn hoàn tất)', value: vnd(revenue) });
  cards.push({ label: 'Đơn giao hàng', value: deliveries });
  cards.push({ label: 'Đơn vận chuyển', value: cargo });

  return { rangeKey, showMoney, cards, bookingTrend, revenueTrend, customerGrowth, driverGrowth, serviceMix };
}
