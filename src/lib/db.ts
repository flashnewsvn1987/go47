export const getDB = (locals: App.Locals): D1Database => locals.runtime.env.DB;

export async function all<T = any>(db: D1Database, sql: string, ...p: unknown[]): Promise<T[]> {
  const r = await db.prepare(sql).bind(...p).all<T>();
  return r.results ?? [];
}
export async function first<T = any>(db: D1Database, sql: string, ...p: unknown[]): Promise<T | null> {
  return (await db.prepare(sql).bind(...p).first<T>()) ?? null;
}
export async function run(db: D1Database, sql: string, ...p: unknown[]) {
  return db.prepare(sql).bind(...p).run();
}
/** Chạy truy vấn nhưng không làm sập trang nếu DB chưa có bảng (lần đầu cài đặt). */
export async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try { return await fn(); } catch (e) { console.error('[db]', (e as Error).message); return fallback; }
}
export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export const vnd = (n: number | null | undefined) =>
  n == null ? '—' : new Intl.NumberFormat('vi-VN').format(n) + ' đ';
