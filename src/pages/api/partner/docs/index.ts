import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { first, run } from '../../../../lib/db';
import { rateLimit } from '../../../../lib/rate';
import { storePrivateDoc } from '../../../../lib/media';
import { getPartnerPortal } from '../../../../lib/portal';
import { editable, getApplication } from '../../../../lib/application';

export const prerender = false;
const MAX_PER_TYPE = 3;
export const POST: APIRoute = async ({ request, locals }) => {
  const env = locals.runtime.env, me = locals.account;
  if (!me) return json({ ok: false, message: 'Bạn cần đăng nhập.' }, 401);
  if (!(await rateLimit(env.KV, `pdoc:${me.id}`, 80, 3600))) return json({ ok: false, message: 'Bạn tải tệp quá nhiều. Vui lòng thử lại sau.' }, 429);

  const app = await getApplication(env.DB, me.id);
  if (!app) return json({ ok: false, message: 'Hãy hoàn tất bước thông tin trước khi tải giấy tờ.' }, 409);
  if (!editable(app)) return json({ ok: false, message: 'Hồ sơ đang được xét duyệt, chưa thể tải thêm.' }, 409);

  const fd = await request.formData();
  const docType = String(fd.get('docType') ?? ''), f = fd.get('file');
  const portal = await getPartnerPortal(env.DB);
  if (!portal.documents.some((d) => d.code === docType && d.enabled)) return json({ ok: false, message: 'Loại giấy tờ không hợp lệ.' }, 422);
  if (!(f instanceof File)) return json({ ok: false, message: 'Chưa chọn tệp.' }, 400);

  const n = await first<{ n: number }>(env.DB, "SELECT COUNT(*) n FROM application_documents WHERE application_id=? AND doc_type=? AND status<>'rejected'", app.id, docType);
  if ((n?.n ?? 0) >= MAX_PER_TYPE) return json({ ok: false, message: `Mỗi loại giấy tờ tối đa ${MAX_PER_TYPE} tệp.` }, 422);
  try {
    const s = await storePrivateDoc(env, f, `partner/${app.id}`);
    const r = await run(env.DB, 'INSERT INTO application_documents (application_id,doc_type,r2_key,filename,mime,size) VALUES (?,?,?,?,?,?)',
      app.id, docType, s.key, f.name.slice(0, 120), s.mime, s.size);
    return json({ ok: true, doc: { id: Number(r.meta.last_row_id), docType, filename: f.name.slice(0, 120), mime: s.mime, status: 'pending' } });
  } catch (e) { return json({ ok: false, message: (e as Error).message }, 422); }
};
