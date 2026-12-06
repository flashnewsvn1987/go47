import type { APIRoute } from 'astro';
import { z } from 'zod';
import { json, parse } from '../../../lib/http';
import { DriverError, driverFail, requireDriver } from '../../../lib/driver';
import { respondOffer } from '../../../lib/dispatch';

export const prerender = false;
const schema = z.object({ offerId: z.number().int().positive(), accept: z.boolean() });
/** POST /api/driver/offer {offerId, accept} → nhận hoặc từ chối lời chào chuyến. Nhận là thao tác nguyên tử, chỉ một tài xế thắng. */
export const POST: APIRoute = async ({ request, locals }) => {
  const g = await requireDriver(locals);
  if ('error' in g) return g.error;
  const p = await parse(request, schema, locals, 'drvoffer', 0);
  if ('error' in p) return p.error;
  const { env } = locals.runtime;
  try {
    const r = await respondOffer(env.DB, env, g.driver, p.data.offerId, p.data.accept);
    return json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof DriverError) return driverFail(e.status, e.code, e.message, e.extra);
    console.error('[driver/offer]', (e as Error).message);
    return driverFail(503, 'SERVER', 'Chưa xử lý được. Vui lòng thử lại.');
  }
};
