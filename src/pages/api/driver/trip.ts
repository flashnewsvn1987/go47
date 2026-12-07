import type { APIRoute } from 'astro';
import { z } from 'zod';
import { json, parse } from '../../../lib/http';
import { DriverError, driverFail, fixSchema, requireDriver } from '../../../lib/driver';
import { driverTripAction } from '../../../lib/trip';

export const prerender = false;
const schema = z.object({
  action: z.enum(['arrive', 'start', 'complete', 'cancel']),
  fix: fixSchema.nullable().optional(), force: z.boolean().optional(), reason: z.string().max(200).optional(),
});
/** POST /api/driver/trip {action, fix?, force?, reason?} → Đã đến / Bắt đầu / Hoàn thành / Hủy. Chỉ tài xế của đơn, đúng thứ tự. */
export const POST: APIRoute = async ({ request, locals }) => {
  const g = await requireDriver(locals);
  if ('error' in g) return g.error;
  const p = await parse(request, schema, locals, 'drvtrip', 0);
  if ('error' in p) return p.error;
  const { env } = locals.runtime;
  try {
    const r = await driverTripAction(env.DB, env, g.driver, p.data.action, { fix: p.data.fix ?? null, force: p.data.force, reason: p.data.reason });
    return json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof DriverError) return driverFail(e.status, e.code, e.message, e.extra);
    console.error('[driver/trip]', (e as Error).message);
    return driverFail(503, 'SERVER', 'Chưa cập nhật được chuyến. Vui lòng thử lại.');
  }
};
