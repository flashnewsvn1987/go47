import type { APIRoute } from 'astro';
import { json } from '../../../lib/http';
import { memLimit, clientIp } from '../../../lib/rate';
import { searchPlaces } from '../../../lib/map/service';
import { isCoord } from '../../../lib/geo';

export const prerender = false;
/** GET /api/map/search?q=...&lat=..&lng=.. → gợi ý địa chỉ (có cache, giới hạn tần suất). */
export const GET: APIRoute = async ({ url, request, locals }) => {
  if (!memLimit(`ms:${clientIp(request)}`, 40, 60_000)) return json({ ok: false, message: 'Bạn gõ quá nhanh, vui lòng đợi giây lát.' }, 429);
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 120);
  if (q.length < 2) return json({ ok: true, places: [] });
  const near = { lat: Number(url.searchParams.get('lat')), lng: Number(url.searchParams.get('lng')) };
  const places = await searchPlaces(locals.runtime.env, q, isCoord(near) ? near : null);
  return json({ ok: true, places });
};
