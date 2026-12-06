import type { APIRoute } from 'astro';
import { z } from 'zod';
import { createBooking, phone } from '../../lib/booking';
import { first } from '../../lib/db';
import { json, parse } from '../../lib/http';

export const prerender = false;
const schema = z.object({
  name: z.string().trim().min(2).max(80), phone,
  pickup: z.string().trim().min(2).max(200), dropoff: z.string().trim().min(2).max(200),
  vehicle: z.string().trim().min(1).max(40), need: z.string().trim().min(2).max(300),
  pickupTime: z.string().trim().max(40).optional(),
});
export const POST: APIRoute = async ({ request, locals }) => {
  const p = await parse(request, schema, locals, 'rental');
  if ('error' in p) return p.error;
  const d = p.data, db = locals.runtime.env.DB;
  if (!(await first(db, "SELECT 1 FROM pricing_rules WHERE service_code='rental' AND vehicle_category=? AND enabled=1", d.vehicle)))
    return json({ ok: false, message: 'Loại xe không hợp lệ' }, 422);
  const code = await createBooking(db, { service: 'rental', name: d.name, phone: d.phone, pickup: d.pickup, dropoff: d.dropoff,
    vehicle: d.vehicle, fare: null, pickupTime: d.pickupTime, note: d.need });
  return json({ ok: true, code, message: 'GO47 đã nhận nhu cầu thuê xe và sẽ liên hệ bạn.' });
};
