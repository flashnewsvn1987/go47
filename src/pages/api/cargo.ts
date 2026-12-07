import type { APIRoute } from 'astro';
import { cargoSchema, createBooking } from '../../lib/booking';
import { first } from '../../lib/db';
import { json, parse } from '../../lib/http';

export const prerender = false;
export const POST: APIRoute = async ({ request, locals }) => {
  const p = await parse(request, cargoSchema, locals, 'cargo');
  if ('error' in p) return p.error;
  const d = p.data, db = locals.runtime.env.DB;
  if (!(await first(db, "SELECT 1 FROM pricing_rules WHERE service_code='cargo' AND vehicle_category=? AND enabled=1", d.vehicle)))
    return json({ ok: false, message: 'Loại xe không hợp lệ' }, 422);
  const code = await createBooking(db, { service: 'cargo', name: d.name, phone: d.phone, pickup: d.pickup, dropoff: d.dropoff,
    vehicle: d.vehicle, fare: null, pickupTime: d.pickupTime, note: d.note }, { cargo: d });
  return json({ ok: true, code, message: 'GO47 đã nhận yêu cầu báo giá và sẽ liên hệ bạn.' });
};
