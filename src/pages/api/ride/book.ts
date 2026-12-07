import type { APIRoute } from 'astro';
import { json, parse } from '../../../lib/http';
import { bookSchema, createRideBooking, RideError } from '../../../lib/ride';
import { startDispatch } from '../../../lib/dispatch';

export const prerender = false;
/**
 * POST /api/ride/book → tạo đơn đặt xe có tọa độ (idempotent theo requestId, giới hạn 10 đơn/giờ/IP) rồi tự tìm tài xế (Phase 3).
 * Tự tìm lỗi không làm hỏng đơn: đơn vẫn được tạo và nhân viên điều phối tay như trước.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  const p = await parse(request, bookSchema, locals, 'ridebook', 10);
  if ('error' in p) return p.error;
  const { env } = locals.runtime;
  try {
    const r = await createRideBooking(env.DB, env, p.data, locals.account);
    let searching = false;
    if (!r.duplicate) {
      try { searching = (await startDispatch(env.DB, env, r.code)).started; }
      catch (e) { console.error('[ride/book] dispatch', (e as Error).message); }       // chưa chạy migration 0006 hoặc lỗi tạm: bỏ qua
    }
    return json({ ok: true, code: r.code, fare: r.fare, duplicate: r.duplicate, searching, message: 'GO47 đã nhận yêu cầu của bạn.' });
  } catch (e) {
    if (e instanceof RideError) return json({ ok: false, message: e.message, ...e.extra }, e.status);
    console.error('[ride/book]', (e as Error).message);
    return json({ ok: false, message: 'Chưa tạo được đơn. Nếu vừa cập nhật hệ thống, hãy chạy migration ở Admin → Hệ thống → Cơ sở dữ liệu.' }, 503);
  }
};
