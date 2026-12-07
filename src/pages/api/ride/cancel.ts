import type { APIRoute } from 'astro';
import { z } from 'zod';
import { json, parse } from '../../../lib/http';
import { normPhone } from '../../../lib/booking';
import { DriverError } from '../../../lib/driver';
import { customerCancel, trackSchema } from '../../../lib/trip';

export const prerender = false;
const schema = trackSchema.extend({ reason: z.string().trim().max(200).optional() });
/** POST /api/ride/cancel {code, phone, reason?} → khách hủy chuyến (chỉ trước khi bắt đầu). */
export const POST: APIRoute = async ({ request, locals }) => {
  const p = await parse(request, schema, locals, 'ridecancel', 20);
  if ('error' in p) return p.error;
  try {
    const r = await customerCancel(locals.runtime.env.DB, p.data.code, normPhone(p.data.phone), p.data.reason);
    return json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof DriverError) return json({ ok: false, code: e.code, message: e.message }, e.status);
    console.error('[ride/cancel]', (e as Error).message);
    return json({ ok: false, message: 'Chưa hủy được. Vui lòng thử lại hoặc gọi GO47.' }, 503);
  }
};
