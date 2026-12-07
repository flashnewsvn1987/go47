import { rateLimit, clientIp } from './rate';
import type { ZodTypeAny } from 'zod';

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

/** Đọc + kiểm tra body JSON; trả về lỗi thân thiện bằng tiếng Việt. */
export async function parse<T extends ZodTypeAny>(request: Request, schema: T, locals: App.Locals, bucket: string, limit = 8) {
  if (limit > 0 && !(await rateLimit(locals.runtime.env.KV, `${bucket}:${clientIp(request)}`, limit, 3600)))
    return { error: json({ ok: false, message: 'Bạn gửi quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.' }, 429) } as const;
  let body: unknown;
  try { body = await request.json(); } catch { return { error: json({ ok: false, message: 'Dữ liệu không hợp lệ' }, 400) } as const; }
  if (body && typeof body === 'object' && (body as any).website) // ô bẫy bot
    return { error: json({ ok: true, code: 'OK' }) } as const;
  const r = schema.safeParse(body);
  if (!r.success) {
    const fields: Record<string, string> = {};
    for (const i of r.error.issues) fields[String(i.path[0] ?? '_')] = i.message;
    return { error: json({ ok: false, message: Object.values(fields)[0] ?? 'Thông tin chưa hợp lệ', fields }, 422) } as const;
  }
  return { data: r.data as import('zod').infer<T> } as const;
}
