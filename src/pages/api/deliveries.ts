import type { APIRoute } from 'astro';
import { computeFare, createBooking, deliverySchema } from '../../lib/booking';
import { json, parse } from '../../lib/http';

export const prerender = false;
export const POST: APIRoute = async ({ request, locals }) => {
  const p = await parse(request, deliverySchema, locals, 'delivery');
  if ('error' in p) return p.error;
  const d = p.data, db = locals.runtime.env.DB;
  const f = await computeFare(db, 'delivery', d.vehicle, d.distanceKm);
  if (!f.ok) return json({ ok: false, message: 'Loại xe không hợp lệ' }, 422);
  const code = await createBooking(db, { service: 'delivery', name: d.senderName, phone: d.senderPhone, pickup: d.pickup,
    dropoff: d.dropoff, vehicle: d.vehicle, km: d.distanceKm, fare: f.fare, note: d.note }, { delivery: d });
  return json({ ok: true, code, fare: f.fare, message: 'GO47 đã nhận yêu cầu giao hàng.' });
};
