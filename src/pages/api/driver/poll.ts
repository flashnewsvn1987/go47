import type { APIRoute } from 'astro';
import { json } from '../../../lib/http';
import { memLimit } from '../../../lib/rate';
import { activeTrip, driverFail, requireDriver } from '../../../lib/driver';
import { dispatchTickThrottled, getPendingOffer } from '../../../lib/dispatch';

export const prerender = false;
/**
 * GET /api/driver/poll?seen=<offerId> → lời chào chuyến đang chờ + chuyến hiện tại + trạng thái online (nhẹ: 3 truy vấn).
 * `seen` = id lời chào client đã có; khi trùng thì không gửi lại đường đi. Server chỉ định nhịp hỏi tiếp theo (pollMs).
 * Lượt hỏi của tài xế cũng "đánh thức" điều phối (có bộ hãm 3 giây/isolate) nên chào chuyến kế tiếp không phụ thuộc khách còn mở trang.
 */
export const GET: APIRoute = async ({ locals, url }) => {
  const g = await requireDriver(locals);
  if ('error' in g) return g.error;
  const d = g.driver;
  if (!memLimit(`drvpoll:${d.id}`, 60, 60_000)) return driverFail(429, 'RATE', 'Hỏi chuyến quá dày.', { pollMs: 8000 });
  const { env } = locals.runtime, db = env.DB;
  try {
    if (d.online) await dispatchTickThrottled(db, env).catch((e) => console.error('[tick]', (e as Error).message));
    const seen = Number(url.searchParams.get('seen')) || 0, now = new Date();
    let offer = d.online ? await getPendingOffer(db, d.id, now, true) : null;
    if (offer && offer.id !== seen) offer = await getPendingOffer(db, d.id, now, false);
    const t = await activeTrip(db, d.id);
    return json({ ok: true, online: d.online, offer, trip: t ? { code: t.code, status: t.status, arrived: !!t.arrived_at } : null,
      pollMs: offer ? 2000 : t ? 10_000 : d.online ? 4000 : 15_000 });
  } catch (e) {
    console.error('[driver/poll]', (e as Error).message);
    return driverFail(503, 'SERVER', 'Chưa lấy được chuyến.', { pollMs: 8000 });
  }
};
