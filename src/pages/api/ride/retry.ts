import type { APIRoute } from 'astro';
import { json, parse } from '../../../lib/http';
import { normPhone } from '../../../lib/booking';
import { DriverError } from '../../../lib/driver';
import { customerRetry, trackSchema } from '../../../lib/trip';

export const prerender = false;
/** POST /api/ride/retry {code, phone} → khách bấm "Tìm lại" khi hệ thống báo chưa có tài xế. */
export const POST: APIRoute = async ({ request, locals }) => {
  const p = await parse(request, trackSchema, locals, 'rideretry', 20);
  if ('error' in p) return p.error;
  const { env } = locals.runtime;
  try {
    const r = await customerRetry(env.DB, env, p.data.code, normPhone(p.data.phone));
    return json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof DriverError) return json({ ok: false, code: e.code, message: e.message }, e.status);
    console.error('[ride/retry]', (e as Error).message);
    return json({ ok: false, message: 'Chưa tìm lại được. Vui lòng thử lại hoặc gọi GO47.' }, 503);
  }
};
