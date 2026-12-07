import type { APIRoute } from 'astro';
import { json } from '../../../lib/http';
import { currentTrip, earnings, requireDriver, tripHistory } from '../../../lib/driver';

export const prerender = false;
/** GET /api/driver/trips → chuyến hiện tại, lịch sử gần đây, thu nhập hôm nay/7 ngày/tháng (giờ Việt Nam). */
export const GET: APIRoute = async ({ locals }) => {
  const g = await requireDriver(locals);
  if ('error' in g) return g.error;
  const db = locals.runtime.env.DB, id = g.driver.id;
  const [current, history, income] = await Promise.all([currentTrip(db, id), tripHistory(db, id), earnings(db, id)]);
  return json({ ok: true, current, history, earnings: income });
};
