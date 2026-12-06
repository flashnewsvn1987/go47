import type { APIRoute } from 'astro';
import { normPhone, partnerSchema } from '../../lib/booking';
import { json, parse } from '../../lib/http';

export const prerender = false;
export const POST: APIRoute = async ({ request, locals }) => {
  const p = await parse(request, partnerSchema, locals, 'partner', 5);
  if ('error' in p) return p.error;
  const d = p.data, db = locals.runtime.env.DB, ph = normPhone(d.phone);
  const details = JSON.stringify({ licenseNo: d.licenseNo, licenseClass: d.licenseClass, area: d.area, vehicleType: d.vehicleType,
    plate: d.plate, seats: d.seats, capacityKg: d.capacityKg, note: d.note });
  const stmts = [db.prepare(`INSERT INTO partners (type,name,contact_name,phone,email,tax_code,address,details) VALUES (?,?,?,?,?,?,?,?)`)
    .bind(d.type, d.name, d.contactName || null, ph, d.email || null, d.taxCode || null, d.address || null, details)];
  if (d.type === 'driver')
    stmts.push(db.prepare(`INSERT INTO drivers (partner_id,name,phone,email,license_no,license_class,area)
      VALUES ((SELECT MAX(id) FROM partners WHERE phone=?),?,?,?,?,?,?) ON CONFLICT(phone) DO NOTHING`)
      .bind(ph, d.name, ph, d.email || null, d.licenseNo || null, d.licenseClass || null, d.area || null));
  stmts.push(db.prepare(`INSERT INTO notifications (type,title,body,href) VALUES ('partner',?,?,?)`)
    .bind(`Hồ sơ đối tác mới: ${d.name}`, `${d.type} · ${ph}`, d.type === 'driver' ? '/admin/ops/drivers' : '/admin/ops/partners'));
  await db.batch(stmts);
  return json({ ok: true, message: 'GO47 đã nhận hồ sơ. Chúng tôi sẽ liên hệ để xác minh.' });
};
