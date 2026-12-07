import type { APIRoute } from 'astro';
import { json } from '../../../lib/http';
import { memLimit, clientIp } from '../../../lib/rate';
import { resolvePlace } from '../../../lib/map/service';

export const prerender = false;
/** GET /api/map/place?ref=goong:... | vietmap:... → tọa độ của gợi ý khách vừa chọn (mỗi lần chọn tốn 1 lượt gọi nhà cung cấp, có cache 24 giờ). */
export const GET: APIRoute = async ({ url, request, locals }) => {
  if (!memLimit(`mp:${clientIp(request)}`, 30, 60_000)) return json({ ok: false, message: 'Vui lòng đợi giây lát.' }, 429);
  const place = await resolvePlace(locals.runtime.env, (url.searchParams.get('ref') ?? '').slice(0, 720));
  return place ? json({ ok: true, place }) : json({ ok: false, message: 'Chưa lấy được vị trí của địa chỉ này. Hãy chọn địa chỉ khác hoặc ghim trên bản đồ.' }, 404);
};
