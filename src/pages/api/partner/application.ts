import type { APIRoute } from 'astro';
import { z } from 'zod';
import { json, parse } from '../../../lib/http';
import { first, run } from '../../../lib/db';
import { getPartnerPortal, PTYPES, SERVICE_CODES } from '../../../lib/portal';
import { cleanData, editable, type AppRow, getApplication, getDocs, syncPartner, validServices, validateSubmit } from '../../../lib/application';

export const prerender = false;
const schema = z.object({
  action: z.enum(['save', 'submit']),
  type: z.enum(PTYPES as [string, ...string[]]),
  services: z.array(z.enum(SERVICE_CODES)).max(3).default([]),
  data: z.record(z.string(), z.any()).default({}),
});

export const POST: APIRoute = async ({ request, locals }) => {
  const me = locals.account, db = locals.runtime.env.DB;
  if (!me) return json({ ok: false, message: 'Bạn cần đăng nhập để tiếp tục.' }, 401);
  const p = await parse(request, schema, locals, 'partner-app', 120);
  if ('error' in p) return p.error;
  const d = p.data, type = d.type as 'driver' | 'vehicle' | 'company';

  const portal = await getPartnerPortal(db);
  if (!portal.types.find((t) => t.code === type && t.enabled)) return json({ ok: false, message: 'Loại hình này hiện chưa nhận đăng ký.' }, 422);

  let app = await getApplication(db, me.id);
  if (app && !editable(app)) return json({ ok: false, message: 'Hồ sơ đang được xét duyệt hoặc đã có kết quả, không thể sửa.' }, 409);

  const { data } = cleanData(portal, type, d.data);
  const services = validServices(portal, d.services);
  if (!app) {
    const r = await run(db, 'INSERT INTO partner_applications (account_id,type,services,data) VALUES (?,?,?,?)', me.id, type, JSON.stringify(services), JSON.stringify(data));
    app = (await first<AppRow>(db, 'SELECT * FROM partner_applications WHERE id=?', Number(r.meta.last_row_id)))!;
  } else {
    await run(db, "UPDATE partner_applications SET type=?,services=?,data=?,updated_at=datetime('now') WHERE id=?", type, JSON.stringify(services), JSON.stringify(data), app.id);
    app = { ...app, type, services: JSON.stringify(services), data: JSON.stringify(data) };
  }

  if (d.action === 'save') return json({ ok: true, message: 'Đã lưu nháp.' });

  const docs = await getDocs(db, app.id);
  const err = validateSubmit(portal, type, services, data, docs);
  if (err) return json({ ok: false, message: err }, 422);

  const resubmit = app.status === 'need_info';
  const partnerId = await syncPartner(db, app, type, data, services, me.email);
  await run(db, "UPDATE partner_applications SET status='submitted',submitted_at=datetime('now'),partner_id=?,review_note=NULL,updated_at=datetime('now') WHERE id=?", partnerId, app.id);
  await run(db, `INSERT INTO notifications (type,title,body,href) VALUES ('partner',?,?,?)`,
    resubmit ? `Hồ sơ đối tác bổ sung: ${data.companyName || data.fullName}` : `Hồ sơ đối tác mới: ${data.companyName || data.fullName}`,
    `${type} · ${data.contactPhone}`, '/admin/ops/applications');
  return json({ ok: true, message: portal.review.submittedMessage, next: '/doi-tac/ho-so' });
};
