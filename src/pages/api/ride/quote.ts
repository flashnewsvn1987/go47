import type { APIRoute } from 'astro';
import { json, parse } from '../../../lib/http';
import { memLimit, clientIp } from '../../../lib/rate';
import { planTrip, quoteSchema, quoteVehicles, RideError } from '../../../lib/ride';

export const prerender = false;
/** POST /api/ride/quote {pickup:{lat,lng}, dropoff:{lat,lng}} → tuyến đường thật + giá từng loại xe. */
export const POST: APIRoute = async ({ request, locals }) => {
  if (!memLimit(`rq:${clientIp(request)}`, 30, 60_000)) return json({ ok: false, message: 'Bạn thao tác quá nhanh, vui lòng đợi giây lát.' }, 429);
  const p = await parse(request, quoteSchema, locals, 'quote', 0);
  if ('error' in p) return p.error;
  const { env } = locals.runtime, db = env.DB;
  try {
    const { route } = await planTrip(db, env, p.data.pickup, p.data.dropoff);
    const options = await quoteVehicles(db, route, p.data.pickup);
    return json({ ok: true, route, options });
  } catch (e) {
    if (e instanceof RideError) return json({ ok: false, message: e.message, ...e.extra }, e.status);
    console.error('[ride/quote]', (e as Error).message);
    return json({ ok: false, message: 'Chưa tính được giá lúc này. Vui lòng thử lại.' }, 503);
  }
};
