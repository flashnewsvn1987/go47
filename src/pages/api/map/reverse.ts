import type { APIRoute } from 'astro';
import { json } from '../../../lib/http';
import { memLimit, clientIp } from '../../../lib/rate';
import { reverseGeocode } from '../../../lib/map/service';
import { inVietnam, isCoord } from '../../../lib/geo';

export const prerender = false;
/** GET /api/map/reverse?lat=..&lng=.. → địa chỉ hiển thị của một tọa độ. */
export const GET: APIRoute = async ({ url, request, locals }) => {
  if (!memLimit(`mr:${clientIp(request)}`, 30, 60_000)) return json({ ok: false, message: 'Vui lòng đợi giây lát.' }, 429);
  const p = { lat: Number(url.searchParams.get('lat')), lng: Number(url.searchParams.get('lng')) };
  if (!isCoord(p) || !inVietnam(p)) return json({ ok: false, message: 'Vị trí không hợp lệ.' }, 422);
  const place = await reverseGeocode(locals.runtime.env, p);
  return json({ ok: true, place });
};
