import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { buildSync } from 'esbuild';

const load = async (entry) => {
  const out = buildSync({ entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'node' });
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
};
function d1() {
  const db = new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys=ON');
  for (const f of readdirSync('migrations').sort()) db.exec(readFileSync('migrations/' + f, 'utf8'));
  const stmt = (sql, p = []) => ({
    bind: (...a) => stmt(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...p) }),
    first: async () => db.prepare(sql).get(...p) ?? null,
    run: async () => { const r = db.prepare(sql).run(...p); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
  });
  return { raw: db, prepare: (s) => stmt(s), batch: async (list) => { db.exec('BEGIN'); try { for (const s of list) await s.run(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
globalThis.fetch = async () => { throw new Error('offline'); };

const D = await load('src/lib/driver.ts');
const R = await load('src/lib/ride.ts');

const A = { lat: 12.6667, lng: 108.05 };
const T0 = new Date('2026-12-05T03:00:00Z');                  // 10:00 giờ Việt Nam
const at = (s) => new Date(T0.getTime() + s * 1000);

function seed() {
  const db = d1(), x = db.raw;
  x.exec(`INSERT INTO accounts (phone,name,phone_verified) VALUES ('0901111111','Tài xế An',1),('0902222222','Khách Bình',1)`);
  x.exec(`INSERT INTO partners (type,name,phone,account_id,status) VALUES ('driver','Tài xế An','0901111111',1,'approved')`);
  x.exec(`INSERT INTO drivers (partner_id,name,phone,status,vehicle_category) VALUES (1,'Tài xế An','0901111111','verified','taxi-4')`);
  x.exec(`INSERT INTO customers (name,phone) VALUES ('Khách Bình','0902222222')`);
  return db;
}
const ctx = async (db, over = {}) => ({ ...(await D.getDriverByAccount(db, 1)), ...over });
const rows = (db, sql, ...p) => db.raw.prepare(sql).all(...p);

test('validateFix: tọa độ lỗi, sai số lớn, nhảy > 150 km/h; điểm trước quá cũ thì không kết luận nhảy', () => {
  const prev = { ...A, atMs: T0.getTime() };
  const far = { lat: A.lat + 0.05, lng: A.lng };                       // ~5,5 km
  assert.deepEqual(D.validateFix(null, { lat: 0, lng: 0 }, 0), { ok: false, reason: 'coord' });
  assert.deepEqual(D.validateFix(null, { lat: 35, lng: 139 }, 0), { ok: false, reason: 'coord' });
  assert.deepEqual(D.validateFix(null, { ...A, accuracy: 101 }, 0), { ok: false, reason: 'accuracy' });
  assert.equal(D.validateFix(null, { ...A, accuracy: 100 }, 0).ok, true);
  assert.deepEqual(D.validateFix(prev, far, T0.getTime() + 10_000), { ok: false, reason: 'jump' });    // 5,5 km / 10 s
  assert.equal(D.validateFix(prev, far, T0.getTime() + 300_000).ok, true);                              // 5 phút: đi được
  assert.equal(D.validateFix(prev, { lat: A.lat + 0.001, lng: A.lng }, T0.getTime() + 10_000).ok, true); // 110 m / 10 s = 40 km/h
});

test('classify + vnDates', () => {
  assert.equal(D.classify(A, { ...A, speed: 0 }, true), 'trip');
  assert.equal(D.classify(A, { ...A, speed: 0.1 }, false), 'still');
  assert.equal(D.classify(A, { ...A, speed: 8 }, false), 'idle');
  assert.equal(D.classify(null, { ...A, speed: 0 }, false), 'idle');
  assert.equal(D.classify(A, { lat: A.lat + 0.001, lng: A.lng, speed: 0.1 }, false), 'idle');           // dịch 110 m
  // 18:30 UTC ngày 30/11 = 01:30 ngày 1/12 giờ VN
  assert.deepEqual(D.vnDates(new Date('2026-11-30T18:30:00Z')), { today: '2026-12-01', weekStart: '2026-11-25', monthStart: '2026-12-01' });
});

test('getDriverByAccount: nối qua hồ sơ đối tác và ghi nhớ vào drivers.account_id; tài khoản lạ không thấy', async () => {
  const db = seed();
  assert.equal(rows(db, 'SELECT account_id FROM drivers')[0].account_id, null);
  const d = await D.getDriverByAccount(db, 1);
  assert.equal(d.name, 'Tài xế An'); assert.equal(d.status, 'verified'); assert.equal(d.vehicleCategory, 'taxi-4'); assert.equal(d.vehicleLabel != null, true);
  assert.equal(rows(db, 'SELECT account_id FROM drivers')[0].account_id, 1);
  assert.equal(await D.getDriverByAccount(db, 2), null);
});

test('setOnline: cần duyệt, loại xe và GPS hợp lệ; tắt bị chặn khi đang có chuyến', async () => {
  const db = seed();
  const bad = async (fn, code) => assert.rejects(fn, (e) => e.code === code);
  await bad(async () => D.setOnline(db, { ...(await ctx(db)), status: 'suspended' }, true, { ...A }, T0), 'NOT_VERIFIED');
  await bad(async () => D.setOnline(db, { ...(await ctx(db)), vehicleCategory: null }, true, { ...A }, T0), 'NO_CATEGORY');
  await bad(async () => D.setOnline(db, await ctx(db), true, null, T0), 'NO_GPS');
  await bad(async () => D.setOnline(db, await ctx(db), true, { ...A, accuracy: 500 }, T0), 'NO_GPS');
  assert.equal(rows(db, 'SELECT online FROM drivers')[0].online, 0);

  const r = await D.setOnline(db, await ctx(db), true, { ...A, accuracy: 12 }, T0);
  assert.equal(r.online, true);
  assert.equal(rows(db, 'SELECT online FROM drivers')[0].online, 1);
  assert.equal(rows(db, 'SELECT area_code,source FROM driver_locations')[0].area_code, 'dak-lak');

  rows(db, `INSERT INTO bookings (code,service_code,customer_id,driver_id,status) VALUES ('GO-T1','ride',1,1,'assigned') RETURNING id`);
  await bad(async () => D.setOnline(db, await ctx(db), false, null, T0), 'HAS_TRIP');
  db.raw.exec(`UPDATE bookings SET status='completed'`);
  assert.equal((await D.setOnline(db, await ctx(db), false, null, T0)).online, false);
  assert.equal(rows(db, 'SELECT * FROM driver_locations').length, 0);
});

test('recordLocation: offline bị từ chối; điểm xấu bỏ qua; giới hạn tần suất; chỉ ghi hành trình khi có chuyến', async () => {
  const db = seed();
  const off = await D.recordLocation(db, await ctx(db), { ...A }, T0);
  assert.equal(off.ok, false); assert.equal(off.code, 'OFFLINE');

  await D.setOnline(db, await ctx(db), true, { ...A, accuracy: 10 }, T0);
  const on = async () => ctx(db);

  // 4 s sau: chưa đủ nhịp ghi (idle ≥ 12 s)
  let r = await D.recordLocation(db, await on(), { lat: A.lat + 0.0002, lng: A.lng, speed: 6 }, at(4));
  assert.deepEqual([r.ok, r.stored, r.skipped, r.mode, r.nextMs], [true, false, 'throttle', 'idle', 15000]);

  // 15 s sau: ghi
  r = await D.recordLocation(db, await on(), { lat: A.lat + 0.0008, lng: A.lng, speed: 6, accuracy: 8 }, at(15));
  assert.equal(r.stored, true);
  assert.equal(rows(db, 'SELECT lat FROM driver_locations')[0].lat, A.lat + 0.0008);
  assert.equal(rows(db, 'SELECT COUNT(*) n FROM trip_tracking')[0].n, 0);                  // chưa có chuyến → không ghi hành trình

  // nhảy 5,5 km sau 10 s: bỏ qua, vị trí cũ giữ nguyên, không báo lỗi
  r = await D.recordLocation(db, await on(), { lat: A.lat + 0.05, lng: A.lng, speed: 6 }, at(25));
  assert.deepEqual([r.ok, r.stored, r.skipped], [true, false, 'jump']);
  assert.equal(rows(db, 'SELECT lat FROM driver_locations')[0].lat, A.lat + 0.0008);

  // sai số 300 m: bỏ qua; tọa độ ngoài Việt Nam: lỗi
  r = await D.recordLocation(db, await on(), { ...A, accuracy: 300 }, at(30));
  assert.equal(r.skipped, 'accuracy');
  r = await D.recordLocation(db, await on(), { lat: 35, lng: 139 }, at(31));
  assert.deepEqual([r.ok, r.code], [false, 'BAD_COORD']);

  // đứng yên: nhịp thưa 40 s, ghi mỗi ≥ 30 s
  r = await D.recordLocation(db, await on(), { lat: A.lat + 0.0008, lng: A.lng, speed: 0 }, at(50));                    // 35 s sau lần ghi cuối (giây 15)
  assert.deepEqual([r.stored, r.mode, r.nextMs], [true, 'still', 40000]);
  r = await D.recordLocation(db, await on(), { lat: A.lat + 0.0008, lng: A.lng, speed: 0 }, at(60));
  assert.deepEqual([r.stored, r.skipped], [false, 'throttle']);
});

test('recordLocation khi có chuyến: ghi hành trình mỗi ≥ 10 s, đúng pha; vẫn nhận điểm khi tài xế đang chạy chuyến dù cờ online=0', async () => {
  const db = seed();
  await D.setOnline(db, await ctx(db), true, { ...A }, T0);
  db.raw.exec(`INSERT INTO bookings (code,service_code,customer_id,driver_id,status) VALUES ('GO-T2','ride',1,1,'assigned')`);
  const on = async () => ctx(db);
  let r = await D.recordLocation(db, await on(), { lat: A.lat + 0.0005, lng: A.lng, speed: 7 }, at(11));
  assert.deepEqual([r.stored, r.mode, r.nextMs, r.trip.code], [true, 'trip', 5000, 'GO-T2']);
  assert.equal(rows(db, 'SELECT phase FROM trip_tracking')[0].phase, 'to_pickup');
  r = await D.recordLocation(db, await on(), { lat: A.lat + 0.0006, lng: A.lng, speed: 7 }, at(15));     // chưa đủ 10 s
  assert.equal(r.stored, false);
  db.raw.exec(`UPDATE bookings SET status='in_progress'`);
  r = await D.recordLocation(db, await on(), { lat: A.lat + 0.0012, lng: A.lng, speed: 7 }, at(22));
  assert.equal(r.stored, true);
  assert.deepEqual(rows(db, 'SELECT phase FROM trip_tracking ORDER BY id').map((x) => x.phase), ['to_pickup', 'on_trip']);

  db.raw.exec(`UPDATE drivers SET online=0`);                                                              // cờ online mất nhưng còn chuyến
  r = await D.recordLocation(db, { ...(await on()) }, { lat: A.lat + 0.0018, lng: A.lng, speed: 7 }, at(34));
  assert.equal(r.ok, true);
});

test('khách thấy tài xế thật gần điểm đón sau khi tài xế gửi vị trí (ETA từ dữ liệu thật, không bịa)', async () => {
  const db = seed();
  const none = await R.nearbyByCategory(db, A);
  assert.deepEqual(none, {});
  await D.setOnline(db, await ctx(db), true, { lat: A.lat + 0.01, lng: A.lng }, new Date());            // ~1,1 km
  const near = await R.nearbyByCategory(db, A);
  assert.equal(near['taxi-4'].count, 1); assert.ok(near['taxi-4'].etaMin >= 1 && near['taxi-4'].etaMin <= 6);
  // đang có chuyến → không được chào thêm
  db.raw.exec(`INSERT INTO bookings (code,service_code,customer_id,driver_id,status) VALUES ('GO-T3','ride',1,1,'assigned')`);
  assert.deepEqual(await R.nearbyByCategory(db, A), {});
});

test('sweepStale: mất tín hiệu > 90 s → offline; không đụng tài xế có chuyến hoặc tài xế bật tay (không có vị trí)', async () => {
  const db = seed();
  db.raw.exec(`INSERT INTO drivers (name,phone,status,online,vehicle_category) VALUES ('Bật tay','0903333333','verified',1,'taxi-4')`);   // id 2, không có dòng vị trí
  await D.setOnline(db, await ctx(db), true, { ...A }, T0);
  assert.equal(await D.sweepStale(db, at(60)), 0);                                                     // 60 s: còn mới
  assert.equal(rows(db, 'SELECT online FROM drivers WHERE id=1')[0].online, 1);

  db.raw.exec(`INSERT INTO bookings (code,service_code,customer_id,driver_id,status) VALUES ('GO-T4','ride',1,1,'in_progress')`);
  assert.equal(await D.sweepStale(db, at(200)), 0);                                                    // có chuyến: giữ online
  db.raw.exec(`UPDATE bookings SET status='completed'`);
  assert.equal(await D.sweepStale(db, at(200)), 1);
  assert.equal(rows(db, 'SELECT online FROM drivers WHERE id=1')[0].online, 0);
  assert.equal(rows(db, 'SELECT online FROM drivers WHERE id=2')[0].online, 1);                        // tài xế bật tay vẫn online
  assert.equal(rows(db, 'SELECT COUNT(*) n FROM driver_locations')[0].n, 0);
});

test('thu nhập: chỉ tính chuyến hoàn tất của tài xế đó, ngày theo giờ Việt Nam; lịch sử không lộ SĐT khách', async () => {
  const db = seed();
  const ins = (code, st, fare, upd, drv = 1) => db.raw.exec(`INSERT INTO bookings (code,service_code,customer_id,driver_id,status,fare,updated_at) VALUES ('${code}','ride',1,${drv},'${st}',${fare},'${upd}')`);
  db.raw.exec(`INSERT INTO drivers (name,phone,status) VALUES ('Khác','0904444444','verified')`);
  ins('E1', 'completed', 100000, '2026-12-05 02:00:00');      // 09:00 VN ngày 5/12 → hôm nay
  ins('E2', 'completed', 50000, '2026-12-04 17:30:00');       // 00:30 VN ngày 5/12 → hôm nay (UTC vẫn là 4/12)
  ins('E3', 'completed', 70000, '2026-12-01 05:00:00');       // trong tuần (từ 29/11), trong tháng
  ins('E4', 'completed', 30000, '2026-11-30 05:00:00');       // tháng trước, nhưng trong 7 ngày
  ins('E5', 'cancelled', 999000, '2026-12-05 02:00:00');      // hủy: không tính
  ins('E6', 'completed', 888000, '2026-12-05 02:00:00', 2);   // tài xế khác
  const e = await D.earnings(db, 1, T0);
  assert.deepEqual(e, { today: { trips: 2, amount: 150000 }, week: { trips: 4, amount: 250000 }, month: { trips: 3, amount: 220000 } });
  const h = await D.tripHistory(db, 1);
  assert.equal(h.length, 5); assert.ok(h.every((x) => !('customer_phone' in x)));
});
