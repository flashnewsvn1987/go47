/** Chạy migration ngay trên Worker (không cần terminal). Mỗi tệp chạy trong một batch nguyên tử và được ghi vào app_migrations. */

/** Tách câu lệnh SQL theo dấu ';' nhưng bỏ qua ';' trong chuỗi '…' và chú thích (-- …). Bỏ PRAGMA. */
export function splitSql(sql: string): string[] {
  const out: string[] = []; let cur = '', q = false;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (q) { cur += c; if (c === "'") { if (sql[i + 1] === "'") { cur += "'"; i++; } else q = false; } continue; }
    if (c === "'") { q = true; cur += c; continue; }
    if (c === '-' && sql[i + 1] === '-') { while (i < sql.length && sql[i] !== '\n') i++; cur += '\n'; continue; }
    if (c === ';') { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter((s) => s && !/^PRAGMA\b/i.test(s));
}

export interface MigrateResult { applied: string[]; skipped: string[] }
/** files: { '0001_init.sql': '...' }. Chạy theo thứ tự tên, bỏ qua tệp đã chạy. Lỗi ở tệp nào thì dừng tại đó (tệp đó không được ghi nhận). */
export async function applyMigrations(db: D1Database, files: Record<string, string>): Promise<MigrateResult> {
  await db.prepare('CREATE TABLE IF NOT EXISTS app_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime(\'now\')))').run();
  const done = new Set(((await db.prepare('SELECT name FROM app_migrations').all<{ name: string }>()).results ?? []).map((r) => r.name));
  const res: MigrateResult = { applied: [], skipped: [] };
  for (const name of Object.keys(files).sort()) {
    if (done.has(name)) { res.skipped.push(name); continue; }
    const stmts = splitSql(files[name]).map((s) => db.prepare(s));
    stmts.push(db.prepare('INSERT INTO app_migrations (name) VALUES (?)').bind(name));
    try { await db.batch(stmts); } catch (e) { throw new Error(`${name}: ${(e as Error).message}`); }
    res.applied.push(name);
  }
  return res;
}
