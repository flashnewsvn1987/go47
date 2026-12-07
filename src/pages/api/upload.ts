import type { APIRoute } from 'astro';
import { json } from '../../lib/http';
import { storeImage } from '../../lib/media';
import { clientIp, rateLimit } from '../../lib/rate';

export const prerender = false;
/** Tải ảnh hàng hóa từ trang giao hàng (công khai, giới hạn tần suất). */
export const POST: APIRoute = async ({ request, locals }) => {
  const env = locals.runtime.env;
  if (!(await rateLimit(env.KV, `upload:${clientIp(request)}`, 15, 3600)))
    return json({ ok: false, message: 'Bạn tải ảnh quá nhiều. Vui lòng thử lại sau.' }, 429);
  const f = (await request.formData()).get('file');
  if (!(f instanceof File)) return json({ ok: false, message: 'Chưa chọn ảnh' }, 400);
  try { return json({ ok: true, ...(await storeImage(env, f, 'delivery', null)) }); }
  catch (e) { return json({ ok: false, message: (e as Error).message }, 422); }
};
