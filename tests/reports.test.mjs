import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { buildSync } from 'esbuild';

const load = async (entry) => {
  const out = buildSync({ entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'node' });
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
};
/** Shim tối thiểu của D1: prepare().bind().all()/first()/run() trên SQLite thật + batch(). */
function d1() {
  const db = new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys=ON');
  for (const f of readdirSync('migrations').sort()) db.exec(readFileSync('migrations/' + f, 'utf8'));
  const stmt = (sql, p = []) => ({
    bind: (...a) => stmt(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...p) }),
    first: async () => db.prepare(sql).get(...p) ?? null,
    run: async () => { const r = db.prepare(sql).run(...p); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
  });
  return { raw: db, prepare: (s) => stmt(s), batch: async (list) => { for (const s of list) await s.run(); } };
}
const { runReport, isReportKey, REPORTS } = await load('src/lib/reports.ts');
const db = d1();
db.raw.exec(`
INSERT INTO customers (name,phone) VALUES ('An','0901'),('Bình','0902');
INSERT INTO drivers (name,phone,status,rating) VALUES ('Tài A','0911','verified',4.8);
INSERT INTO bookings (code,service_code,customer_id,driver_id,status,fare,created_at) VALUES
 ('B1','ride',1,1,'completed',50000,'2026-12-03 03:00:00'),
 ('B2','delivery',2,1,'completed',30000,'2026-12-03 04:00:00'),
 ('B3','ride',1,NULL,'cancelled',20000,'2026-12-03 05:00:00'),
 ('B4','ride',1,NULL,'completed',99999,'2025-01-01 00:00:00');
INSERT INTO transactions (booking_id,type,amount,method,status,reference) VALUES (1,'payment',50000,'cash','paid','=CMD');`);
const F = '2026-12-02 17:00:00', T = '2026-12-03 17:00:00';

test('mọi loại báo cáo chạy được trên schema thật', async () => {
  for (const k of Object.keys(REPORTS)) {
    const r = await runReport(db, k, F, T);
    assert.ok(r.header.length > 0, k);
    for (const row of r.rows) assert.equal(row.length, r.header.length, k);
  }
});
test('doanh thu chỉ tính đơn hoàn tất trong kỳ', async () => {
  const r = await runReport(db, 'revenue_daily', F, T);
  assert.equal(r.rows.length, 1);
  assert.deepEqual(r.rows[0], ['2026-12-03', 3, 2, 1, 80000]);
  const s = await runReport(db, 'revenue_service', F, T);
  assert.equal(s.rows[0][0], 'Đặt xe'); assert.equal(s.rows[0][4], 50000);
});
test('báo cáo tài xế và khách hàng', async () => {
  const d = await runReport(db, 'drivers', F, T);
  assert.deepEqual(d.rows[0].slice(3), [2, 2, 80000]);
  const c = await runReport(db, 'customers', F, T);
  assert.equal(c.rows[0][0], 'An'); assert.equal(c.rows[0][4], 50000);
});
test('kỳ rỗng trả về bảng rỗng, khóa lạ bị từ chối', async () => {
  assert.equal((await runReport(db, 'bookings', '2030-01-01 00:00:00', '2030-01-02 00:00:00')).rows.length, 0);
  assert.equal(isReportKey('drop table'), false);
});
test('schema: khóa ngoại và ràng buộc CHECK hoạt động', () => {
  assert.throws(() => db.raw.exec("INSERT INTO bookings (code,service_code,customer_id,status) VALUES ('X','ride',999,'new')"));
  assert.throws(() => db.raw.exec("INSERT INTO bookings (code,service_code,customer_id,status) VALUES ('Y','bike',1,'new')"));
  assert.throws(() => db.raw.exec("INSERT INTO transactions (type,amount) VALUES ('gift',1)"));
});

const M = await load('src/lib/migrate.ts');
test('splitSql: không cắt nhầm ; trong chuỗi, bỏ chú thích và PRAGMA', () => {
  const r = M.splitSql("-- chú thích; có dấu chấm phẩy\nPRAGMA foreign_keys = ON;\nINSERT INTO t VALUES ('a;b','it''s');\nSELECT 1;  ");
  assert.deepEqual(r, ["INSERT INTO t VALUES ('a;b','it''s')", 'SELECT 1']);
});
test('applyMigrations: chạy toàn bộ migration thật trong Worker-style, chạy lần 2 thì bỏ qua', async () => {
  const raw = new DatabaseSync(':memory:'); raw.exec('PRAGMA foreign_keys=ON');
  const stmt = (sql, p = []) => ({ bind: (...a) => stmt(sql, a), run: async () => { raw.prepare(sql).run(...p); return {}; }, all: async () => ({ results: raw.prepare(sql).all(...p) }) });
  const shim = { prepare: (s) => stmt(s), batch: async (l) => { raw.exec('BEGIN'); try { for (const s of l) await s.run(); raw.exec('COMMIT'); } catch (e) { raw.exec('ROLLBACK'); throw e; } } };
  const files = Object.fromEntries(readdirSync('migrations').map((f) => [f, readFileSync('migrations/' + f, 'utf8')]));
  const a = await M.applyMigrations(shim, files);
  assert.equal(a.applied.length, 6);
  assert.equal(raw.prepare('SELECT COUNT(*) n FROM permissions').get().n, 31);
  assert.equal(raw.prepare('SELECT COUNT(*) n FROM roles').get().n, 7);
  const b = await M.applyMigrations(shim, files);
  assert.equal(b.applied.length, 0); assert.equal(b.skipped.length, 6);
  // migration lỗi bị hoàn tác trọn vẹn và không được ghi nhận
  await assert.rejects(M.applyMigrations(shim, { ...files, '0007_bad.sql': 'CREATE TABLE ok_t(x); INSERT INTO khong_ton_tai VALUES (1);' }));
  assert.equal(raw.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='ok_t'").get().n, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) n FROM app_migrations WHERE name='0007_bad.sql'").get().n, 0);
});
