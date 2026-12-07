import type { APIRoute } from 'astro';
import { json } from '../../../lib/http';
import { currentTrip, requireDriver, sweepStale } from '../../../lib/driver';

export const prerender = false;
/** GET /api/driver/me → hồ sơ + trạng thái + chuyến hiện tại (mọi trạng thái hồ sơ đều xem được để biết vì sao chưa nhận chuyến). */
export const GET: APIRoute = async ({ locals }) => {
  const g = await requireDriver(locals, { verified: false });
  if ('error' in g) return g.error;
  const db = locals.runtime.env.DB, d = g.driver;
  await sweepStale(db).catch(() => 0);
  const trip = d.status === 'verified' ? await currentTrip(db, d.id) : null;
  return json({ ok: true, driver: { name: d.name, phone: d.phone, status: d.status, online: d.online, vehicleCategory: d.vehicleCategory, vehicleLabel: d.vehicleLabel, rating: d.rating }, trip });
};
