import type { APIRoute } from 'astro';
import { json } from '../../../lib/http';
import { memLimit, clientIp } from '../../../lib/rate';
import { getRoute } from '../../../lib/map/service';
import { inVietnam, isCoord } from '../../../lib/geo';

export const prerender = false;
/** GET /api/map/route?alat=..&alng=..&blat=..&blng=.. → quãng đường/thời gian (dùng cho form ước tính phí). */
export const GET: APIRoute = async ({ url, request, locals }) => {
  if (!memLimit(`mrt:${clientIp(request)}`, 20, 60_000)) return json({ ok: false, message: 'Vui lòng đợi giây lát.' }, 429);
  const n = (k: string) => Number(url.searchParams.get(k));
  const a = { lat: n('alat'), lng: n('alng') }, b = { lat: n('blat'), lng: n('blng') };
  if (!isCoord(a) || !isCoord(b) || !inVietnam(a) || !inVietnam(b)) return json({ ok: false, message: 'Vị trí không hợp lệ.' }, 422);
  const r = await getRoute(locals.runtime.env, a, b);
  return json({ ok: true, distanceKm: r.distanceKm, durationMin: r.durationMin, source: r.source });
};
