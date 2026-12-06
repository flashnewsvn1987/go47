import type { APIRoute } from 'astro';
import { json, parse } from '../../../lib/http';
import { memLimit } from '../../../lib/rate';
import { driverFail, fixSchema, recordLocation, requireDriver } from '../../../lib/driver';
import { dispatchTickThrottled } from '../../../lib/dispatch';

export const prerender = false;
/**
 * POST /api/driver/location → một điểm GPS. Server quyết định nhịp tiếp theo (nextMs) và có ghi D1 hay không.
 * Giới hạn bằng bộ nhớ isolate (không tốn ghi KV): tối đa 40 lần/phút/tài xế.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  const g = await requireDriver(locals);
  if ('error' in g) return g.error;
  if (!memLimit(`drvloc:${g.driver.id}`, 40, 60_000)) return driverFail(429, 'RATE', 'Gửi vị trí quá dày.', { nextMs: 10_000 });
  const p = await parse(request, fixSchema, locals, 'drvloc', 0);
  if ('error' in p) return p.error;
  try {
    const { env } = locals.runtime;
    const r = await recordLocation(env.DB, g.driver, p.data);
    if (!r.ok) return driverFail(r.code === 'BAD_COORD' ? 422 : 409, r.code, r.message);
    if (r.stored) await dispatchTickThrottled(env.DB, env).catch((e) => console.error('[tick]', (e as Error).message));   // vị trí mới có thể làm đơn đang tìm có người phù hợp
    return json(r);
  } catch (e) {
    console.error('[driver/location]', (e as Error).message);
    return driverFail(503, 'SERVER', 'Chưa lưu được vị trí.', { nextMs: 10_000 });
  }
};
