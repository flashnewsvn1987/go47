import type { APIRoute } from 'astro';
import { z } from 'zod';
import { json, parse } from '../../../lib/http';
import { DriverError, driverFail, fixSchema, requireDriver, setOnline } from '../../../lib/driver';

export const prerender = false;
const schema = z.object({ online: z.boolean(), fix: fixSchema.nullable().optional() });
/** POST /api/driver/online {online, fix?} → bật/tắt nhận chuyến. Bật cần điểm GPS hợp lệ. */
export const POST: APIRoute = async ({ request, locals }) => {
  const g = await requireDriver(locals);
  if ('error' in g) return g.error;
  const p = await parse(request, schema, locals, 'drvonline', 0);
  if ('error' in p) return p.error;
  try {
    const r = await setOnline(locals.runtime.env.DB, g.driver, p.data.online, p.data.fix ?? null);
    return json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof DriverError) return driverFail(e.status, e.code, e.message, e.extra);
    console.error('[driver/online]', (e as Error).message);
    return driverFail(503, 'SERVER', 'Chưa cập nhật được trạng thái. Vui lòng thử lại.');
  }
};
