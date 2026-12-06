import type { APIRoute } from 'astro';
import { json, parse } from '../../../lib/http';
import { clientIp, memLimit, rateLimit } from '../../../lib/rate';
import { normPhone } from '../../../lib/booking';
import { dispatchTickThrottled } from '../../../lib/dispatch';
import { trackSchema, trackSnapshot } from '../../../lib/trip';

export const prerender = false;
/**
 * POST /api/ride/track {code, phone} → trạng thái chuyến + vị trí tài xế (chỉ khi chuyến đang diễn ra). Dùng POST để SĐT không nằm trong URL/nhật ký.
 * Chỉ chủ đơn (mã + SĐT khớp). Hỏi dày hợp lệ (4–5 s/lần) dùng bộ đếm bộ nhớ; chỉ lần tra sai mới tốn KV để chặn dò mã.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  const ip = clientIp(request);
  if (!memLimit(`trk:${ip}`, 60, 60_000)) return json({ ok: false, message: 'Bạn thao tác quá nhanh, vui lòng đợi giây lát.', pollMs: 10_000 }, 429);
  const p = await parse(request, trackSchema, locals, 'track', 0);
  if ('error' in p) return p.error;
  const { env } = locals.runtime, db = env.DB, phone = normPhone(p.data.phone);
  try {
    let snap = await trackSnapshot(db, p.data.code, phone);
    if (!snap) {
      if (!(await rateLimit(env.KV, `trkfail:${ip}`, 20, 3600))) return json({ ok: false, message: 'Bạn tra cứu sai quá nhiều lần. Vui lòng thử lại sau.' }, 429);
      return json({ ok: false, code: 'NOT_FOUND', message: 'Không tìm thấy đơn. Hãy kiểm tra lại mã đơn và số điện thoại.' }, 404);
    }
    if (snap.stage === 'searching') {          // khách đang xem → đẩy điều phối tiến lên (hết hạn/chào người kế tiếp)
      const r = await dispatchTickThrottled(db, env, 2500).catch((e) => { console.error('[tick]', (e as Error).message); return null; });
      if (r && (r.offered || r.expired || r.exhausted)) snap = (await trackSnapshot(db, p.data.code, phone)) ?? snap;
    }
    return json({ ok: true, track: snap });
  } catch (e) {
    console.error('[ride/track]', (e as Error).message);
    return json({ ok: false, message: 'Chưa lấy được trạng thái chuyến.', pollMs: 10_000 }, 503);
  }
};
