import { applyMigrations as run } from './migrate';
import { MIGRATION_FILES } from './migrations-data';
export const applyMigrations = (db: D1Database) => run(db, MIGRATION_FILES);
export const pendingMigrations = async (db: D1Database) => {
  const done = new Set<string>();
  try { for (const r of (await db.prepare('SELECT name FROM app_migrations').all<{ name: string }>()).results ?? []) done.add(r.name); } catch { /* chưa có bảng */ }
  return Object.keys(MIGRATION_FILES).sort().map((name) => ({ name, applied: done.has(name) }));
};
