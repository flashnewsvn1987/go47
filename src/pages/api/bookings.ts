import type { APIRoute } from 'astro';
import { computeFare, createBooking, rideSchema } from '../../lib/booking';
import { json, parse } from '../../lib/http';

export const prerender = false;
export const POST: APIRoute = async ({ request, locals }) => {
  const p = await parse(request, rideSchema, locals, 'ride');
  if ('error' in p) return p.error;
  const d = p.data, db = locals.runtime.env.DB;
  const f = await computeFare(db, 'ride', d.vehicle, d.distanceKm);
  if (!f.ok) return json({ ok: false, message: 'Loại xe không hợp lệ' }, 422);
  const code = await createBooking(db, { service: 'ride', name: d.name, phone: d.phone, pickup: d.pickup, dropoff: d.dropoff,
    vehicle: d.vehicle, km: d.distanceKm, fare: f.fare, pickupTime: d.pickupTime, note: d.note });
  return json({ ok: true, code, fare: f.fare, message: 'GO47 đã nhận yêu cầu của bạn.' });
};
