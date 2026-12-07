/** Giới hạn tần suất bằng KV: tối đa `limit` lần trong `windowSec` giây cho mỗi khóa. */
export async function rateLimit(kv: KVNamespace | undefined, key: string, limit: number, windowSec: number) {
  if (!kv) return true;
  const k = `rl:${key}`;
  const n = Number((await kv.get(k)) ?? 0);
  if (n >= limit) return false;
  await kv.put(k, String(n + 1), { expirationTtl: Math.max(60, windowSec) });
  return true;
}
export const clientIp = (req: Request) => req.headers.get('cf-connecting-ip') ?? 'local';

/**
 * Giới hạn tần suất trong bộ nhớ của isolate (KHÔNG tốn ghi KV) – dùng cho API gọi dày như gợi ý địa chỉ.
 * Chỉ là lớp giảm tải gần đúng (mỗi isolate đếm riêng); chống lạm dụng nghiêm ngặt vẫn dùng rateLimit() bằng KV.
 */
const mem = new Map<string, { n: number; reset: number }>();
export function memLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (mem.size > 5000) for (const [k, v] of mem) if (v.reset < now) mem.delete(k);
  const e = mem.get(key);
  if (!e || e.reset < now) { mem.set(key, { n: 1, reset: now + windowMs }); return true; }
  return ++e.n <= limit;
}
