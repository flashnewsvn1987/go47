import { deleteFile } from '../../../../lib/storage';
import type { APIRoute } from 'astro';
import { z } from 'zod';
import { json, parse } from '../../../../lib/http';
import { first, run } from '../../../../lib/db';
import { editable, getApplication } from '../../../../lib/application';

export const prerender = false;
export const POST: APIRoute = async ({ request, locals }) => {
  const env = locals.runtime.env, me = locals.account;
  if (!me) return json({ ok: false, message: 'Bạn cần đăng nhập.' }, 401);
  const p = await parse(request, z.object({ id: z.coerce.number().int().positive() }), locals, 'pdoc-del', 80);
  if ('error' in p) return p.error;
  const app = await getApplication(env.DB, me.id);
  if (!app || !editable(app)) return json({ ok: false, message: 'Không thể xóa lúc này.' }, 409);
  const doc = await first<any>(env.DB, 'SELECT id,r2_key FROM application_documents WHERE id=? AND application_id=?', p.data.id, app.id);
  if (!doc) return json({ ok: false, message: 'Không tìm thấy tệp.' }, 404);
  await deleteFile(env, doc.r2_key);
  await run(env.DB, 'DELETE FROM application_documents WHERE id=?', doc.id);
  return json({ ok: true });
};
