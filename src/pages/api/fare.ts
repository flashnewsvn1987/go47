import type { APIRoute } from 'astro';
import { computeFare } from '../../lib/booking';
import { json } from '../../lib/http';

export const prerender = false;
export const GET: APIRoute = async ({ url, locals }) => {
  const service = url.searchParams.get('service') ?? 'ride';
  const vehicle = url.searchParams.get('vehicle') ?? '';
  const km = Number(url.searchParams.get('km'));
  if (!['ride', 'delivery'].includes(service) || !vehicle || !Number.isFinite(km) || km < 0 || km > 1500)
    return json({ ok: false, message: 'Tham số không hợp lệ' }, 400);
  const r = await computeFare(locals.runtime.env.DB, service, vehicle, km);
  return json({ ok: r.ok, fare: r.fare });
};
