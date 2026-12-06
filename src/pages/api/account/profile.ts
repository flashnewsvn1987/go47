import type { APIRoute } from 'astro';
import { z } from 'zod';
import { json, parse } from '../../../lib/http';
import { run } from '../../../lib/db';

export const prerender = false;
export const POST: APIRoute = async ({ request, locals }) => {
  const me = locals.account;
  if (!me) return json({ ok: false, message: 'Bạn cần đăng nhập.' }, 401);
  const p = await parse(request, z.object({ name: z.string().trim().min(2, 'Vui lòng nhập họ tên').max(80) }), locals, 'profile', 30);
  if ('error' in p) return p.error;
  await run(locals.runtime.env.DB, 'UPDATE accounts SET name=? WHERE id=?', p.data.name, me.id);
  await run(locals.runtime.env.DB, 'UPDATE customers SET name=? WHERE account_id=?', p.data.name, me.id);
  return json({ ok: true, message: 'Đã lưu hồ sơ.' });
};
