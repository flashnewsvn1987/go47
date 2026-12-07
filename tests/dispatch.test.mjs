import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { buildSync } from 'esbuild';

const out = buildSync({
  stdin: { contents: "export * from './src/lib/driver.ts'; export * from './src/lib/dispatch.ts'; export * from './src/lib/trip.ts';", resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node',
});
const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
globalThis.fetch = async () => { throw new Error('offline'); };       // bản đồ ngoại tuyến → ETA ước tính, kết quả xác định

function d1() {
  const db = new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys=ON');
  for (const f of readdirSync('migrations').sort()) db.exec(readFileSync('migrations/' + f, 'utf8'));
  const stmt = (sql, p = []) => ({
    bind: (...a) => stmt(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...p) }),
    first: async () => db.prepare(sql).get(...p) ?? null,
    run: async () => { const r = db.prepare(sql).run(...p); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
  });
  return { raw: db, prepare: (s) => stmt(s),
    batch: async (list) => { db.exec('BEGIN'); try { const res = []; for (const s of list) res.push(await s.run()); db.exec('COMMIT'); return res; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}

const P = { lat: 12.6667, lng: 108.05 };                       // điểm đón
const DROP = { lat: 12.70, lng: 108.08 };
const T0 = new Date('2026-12-05T03:00:00Z');
const at = (s) => new Date(T0.getTime() + s * 1000);
const sql = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
const env = {};

/** 6 tài xế: 1 gần nhất, 2 xa hơn, 3 khác loại xe, 4 vị trí cũ, 5 đang bận, 6 chưa online. Một đơn ride đang chờ. */
function seed() {
  const db = d1(), x = db.raw;
  x.exec(`INSERT INTO customers (name,phone) VALUES ('Khách Bình','0902222222')`);
  const mk = (n, cat, online, lat, rating = 4.5) => {
    x.prepare(`INSERT INTO drivers (name,phone,status,online,vehicle_category,rating) VALUES (?,?,?,?,?,?)`).run(`TX${n}`, `09100000${n}${n}`, 'verified', online, cat, rating);
    if (lat != null) x.prepare(`INSERT INTO driver_locations (driver_id,lat,lng,updated_at) VALUES (?,?,?,?)`).run(n, lat, P.lng, sql(T0));
  };
  mk(1, 'taxi-4', 1, P.lat + 0.005); mk(2, 'taxi-4', 1, P.lat + 0.02); mk(3, 'taxi-7', 1, P.lat + 0.001);
  mk(4, 'taxi-4', 1, P.lat + 0.003); x.exec(`UPDATE driver_locations SET updated_at='2026-12-05 02:50:00' WHERE driver_id=4`);   // 10 phút trước
  mk(5, 'taxi-4', 1, P.lat + 0.002); mk(6, 'taxi-4', 0, null);
  x.exec(`INSERT INTO bookings (code,service_code,customer_id,driver_id,status) VALUES ('GO-BUSY','ride',1,5,'in_progress')`);
  x.prepare(`INSERT INTO bookings (code,service_code,customer_id,vehicle_category,status,pickup_address,dropoff_address,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,distance_km,duration_min,fare,created_at)
    VALUES ('GO-A','ride',1,'taxi-4','new','Điểm đón','Điểm đến',?,?,?,?,6.2,14,90000,?)`).run(P.lat, P.lng, DROP.lat, DROP.lng, sql(T0));
  return db;
}
const rows = (db, q, ...p) => db.raw.prepare(q).all(...p).map((r) => ({ ...r }));       // bỏ null-prototype để so sánh sâu
const one = (db, q, ...p) => { const r = db.raw.prepare(q).get(...p); return r ? { ...r } : r; };
const ctx = async (db, id) => {
  const r = one(db, 'SELECT * FROM drivers WHERE id=?', id);
  return { id, accountId: null, name: r.name, phone: r.phone, status: r.status, online: !!r.online, vehicleCategory: r.vehicle_category, vehicleLabel: null, rating: r.rating };
};
const restamp = (db, now) => db.raw.prepare(`UPDATE driver_locations SET updated_at=? WHERE driver_id<>4`).run(sql(now));   // giữ vị trí tài xế luôn "mới"
const offers = (db) => rows(db, `SELECT driver_id,status,rank FROM booking_offers ORDER BY id`);
const bk = (db, code = 'GO-A') => one(db, 'SELECT * FROM bookings WHERE code=?', code);
const rej = (fn, code) => assert.rejects(fn, (e) => e.code === code, `kỳ vọng lỗi ${code}`);

test('startDispatch: chỉ đơn ride có tọa độ/loại xe; đơn hẹn giờ và công tắc tắt thì không tự tìm; gọi lại không nhân đôi', async () => {
  const db = seed();
  assert.deepEqual(await M.startDispatch(db, env, 'KHONG-CO', {}, T0), { started: false, reason: 'not_found' });
  db.raw.exec(`INSERT INTO bookings (code,service_code,customer_id,status) VALUES ('GO-CARGO','cargo',1,'new')`);
  assert.equal((await M.startDispatch(db, env, 'GO-CARGO', {}, T0)).reason, 'not_ride');
  db.raw.exec(`INSERT INTO bookings (code,service_code,customer_id,vehicle_category,status) VALUES ('GO-OLD','ride',1,'taxi-4','new')`);
  assert.equal((await M.startDispatch(db, env, 'GO-OLD', {}, T0)).reason, 'no_coords');

  db.raw.exec(`UPDATE bookings SET pickup_time='18:00' WHERE code='GO-A'`);
  assert.equal((await M.startDispatch(db, env, 'GO-A', {}, T0)).reason, 'scheduled');
  db.raw.exec(`UPDATE settings SET value='0' WHERE key='dispatch.auto'`);
  db.raw.exec(`UPDATE bookings SET pickup_time=NULL WHERE code='GO-A'`);
  assert.equal((await M.startDispatch(db, env, 'GO-A', {}, T0)).reason, 'disabled');
  assert.equal(bk(db).dispatch_status, null);
  assert.equal((await M.startDispatch(db, env, 'GO-A', { force: true, actor: 'staff', actorId: 1 }, T0)).started, true);   // nhân viên bấm tay bỏ qua công tắc

  const b = bk(db);
  assert.deepEqual([b.dispatch_status, b.status], ['searching', 'confirmed']);
  assert.equal((await M.startDispatch(db, env, 'GO-A', { force: true }, T0)).already, true);
  assert.equal(rows(db, `SELECT * FROM booking_events WHERE event='dispatch_started'`).length, 1);
  assert.equal(JSON.parse(b.history).length, 1);
});

test('chọn tài xế: đúng loại xe, online, vị trí mới, không bận; gần nhất trước; chỉ MỘT lời chào chờ; từ chối → người kế tiếp ngay', async () => {
  const db = seed();
  await M.startDispatch(db, env, 'GO-A', {}, T0);
  // Chỉ TX1 (gần nhất) và TX2 hợp lệ: TX3 khác loại, TX4 vị trí cũ, TX5 bận, TX6 offline
  assert.deepEqual(offers(db), [{ driver_id: 1, status: 'pending', rank: 1 }]);
  const o1 = await M.getPendingOffer(db, 1, at(5));
  assert.equal(o1.code, 'GO-A'); assert.equal(o1.secondsLeft, 15); assert.equal(o1.fare, 90000);
  assert.equal(await M.getPendingOffer(db, 2, at(5)), null);                      // TX2 chưa được chào
  assert.equal((await M.getPendingOffer(db, 1, at(5), true)).polyline, undefined);

  // tick lặp không tạo thêm lời chào
  await M.dispatchTick(db, env, at(6)); await M.dispatchTick(db, env, at(7));
  assert.equal(offers(db).length, 1);

  // TX1 từ chối → TX2 được chào ngay
  await M.respondOffer(db, env, await ctx(db, 1), o1.id, false, at(8));
  assert.deepEqual(offers(db), [{ driver_id: 1, status: 'declined', rank: 1 }, { driver_id: 2, status: 'pending', rank: 2 }]);
  assert.equal(rows(db, `SELECT * FROM booking_events WHERE event='declined'`).length, 1);
});

test('ưu tiên khi hòa ETA: đánh giá cao hơn, rồi ít từ chối hơn', () => {
  const c = (id, eta, rating, misses) => ({ id, name: '', etaMin: eta, rating, misses, km: 1 });
  const sorted = [c(1, 5, 4.0, 0), c(2, 3, 4.0, 5), c(3, 3, 4.9, 2), c(4, 3, 4.9, 0)].sort(M.byPriority).map((x) => x.id);
  assert.deepEqual(sorted, [4, 3, 2, 1]);
});

test('hết hạn → chào người kế tiếp; hết người → tiếp tục chờ; có tài xế mới online thì chào; quá 3 phút → exhausted + thông báo; khách Tìm lại', async () => {
  const db = seed();
  await M.startDispatch(db, env, 'GO-A', {}, T0);
  restamp(db, at(21)); await M.dispatchTick(db, env, at(21));                     // TX1 hết hạn → TX2
  assert.deepEqual(offers(db).map((o) => [o.driver_id, o.status]), [[1, 'expired'], [2, 'pending']]);
  restamp(db, at(42)); await M.dispatchTick(db, env, at(42));                     // TX2 hết hạn → không còn ai
  assert.deepEqual(offers(db).map((o) => [o.driver_id, o.status]), [[1, 'expired'], [2, 'expired']]);
  assert.equal(bk(db).dispatch_status, 'searching');

  db.raw.exec(`UPDATE drivers SET online=1 WHERE id=6`);
  db.raw.prepare(`INSERT INTO driver_locations (driver_id,lat,lng,updated_at) VALUES (6,?,?,?)`).run(P.lat + 0.01, P.lng, sql(at(50)));
  restamp(db, at(50)); await M.dispatchTick(db, env, at(50));                     // TX6 vừa online
  assert.equal(offers(db).at(-1).driver_id, 6);

  restamp(db, at(200)); const r = await M.dispatchTick(db, env, at(200));          // TX6 hết hạn; đã quá 180 s
  assert.equal(r.exhausted, 1);
  assert.equal(bk(db).dispatch_status, 'exhausted');
  assert.equal(rows(db, `SELECT * FROM notifications WHERE title LIKE '%GO-A%'`).length, 1);
  await M.dispatchTick(db, env, at(210));                                          // không báo lặp
  assert.equal(rows(db, `SELECT * FROM notifications WHERE title LIKE '%GO-A%'`).length, 1);

  restamp(db, at(300));
  assert.equal((await M.customerRetry(db, env, 'GO-A', '0902222222', at(300))).already, false);
  assert.equal(bk(db).dispatch_status, 'searching');
  assert.equal(rows(db, `SELECT * FROM booking_offers WHERE status='pending'`).length, 1);          // chào lại ngay
  await rej(() => M.customerRetry(db, env, 'GO-A', '0999999999', at(300)), 'NOT_FOUND');
});

test('nhận chuyến: một câu UPDATE có điều kiện; nhận lại/nhận muộn/đơn đã gán đều bị từ chối; tài xế bận bị chặn bởi chỉ mục', async () => {
  const db = seed();
  await M.startDispatch(db, env, 'GO-A', {}, T0);
  const o = await M.getPendingOffer(db, 1, at(3));
  await M.respondOffer(db, env, await ctx(db, 1), o.id, true, at(3));
  const b = bk(db);
  assert.deepEqual([b.driver_id, b.status, b.dispatch_status], [1, 'assigned', 'assigned']);
  assert.equal(one(db, `SELECT status FROM booking_offers WHERE id=?`, o.id).status, 'accepted');
  assert.ok(JSON.parse(b.history).some((h) => h.event.includes('đã nhận chuyến')));
  assert.equal(rows(db, `SELECT * FROM booking_events WHERE event='accepted'`).length, 1);
  await rej(async () => M.respondOffer(db, env, await ctx(db, 1), o.id, true, at(4)), 'OFFER_GONE');          // nhận lần hai
  await rej(async () => M.respondOffer(db, env, await ctx(db, 2), o.id, true, at(4)), 'OFFER_GONE');          // lời chào của người khác

  // nhận muộn sau khi hết hạn (chưa kịp quét)
  const db2 = seed(); await M.startDispatch(db2, env, 'GO-A', {}, T0);
  const o2 = await M.getPendingOffer(db2, 1, at(1));
  await rej(async () => M.respondOffer(db2, env, await ctx(db2, 1), o2.id, true, at(25)), 'OFFER_GONE');
  assert.equal(bk(db2).driver_id, null);

  // nhân viên đã gán tay trong lúc đang chào → lời chào bị hủy, tài xế nhận trễ thất bại
  const db3 = seed(); await M.startDispatch(db3, env, 'GO-A', {}, T0);
  const o3 = await M.getPendingOffer(db3, 1, at(1));
  db3.raw.exec(`INSERT INTO users (email,name,password_hash) VALUES ('s@x.vn','NV','x')`);
  assert.deepEqual(await M.assignManual(db3, bk(db3).id, 2, { id: 1, name: 'NV' }, at(2)), { ok: true });
  assert.equal(one(db3, 'SELECT status FROM booking_offers WHERE id=?', o3.id).status, 'cancelled');
  await rej(async () => M.respondOffer(db3, env, await ctx(db3, 1), o3.id, true, at(3)), 'OFFER_GONE');
  assert.deepEqual([bk(db3).driver_id, bk(db3).dispatch_status], [2, 'manual']);
  const busy = await M.assignManual(db3, bk(db3).id, 5, { id: 1, name: 'NV' }, at(4));                          // TX5 đang chạy chuyến khác
  assert.equal(busy.ok, false); assert.equal(bk(db3).driver_id, 2);

  // tài xế bận nhận chuyến: chỉ mục uq_driver_one_active_booking chặn
  const db4 = seed();
  db4.raw.exec(`UPDATE bookings SET status='confirmed',dispatch_status='searching' WHERE code='GO-A'`);
  db4.raw.prepare(`INSERT INTO booking_offers (booking_id,driver_id,rank,status,offered_at,expires_at) VALUES (?,5,1,'pending',?,?)`).run(bk(db4).id, sql(T0), sql(at(20)));
  await rej(async () => M.respondOffer(db4, env, await ctx(db4, 5), 1, true, at(2)), 'HAS_TRIP');
});

test('bỏ lỡ liên tiếp 3 lời chào → tự offline; từ chối không bị tính là bỏ lỡ; tắt nhận chuyến hủy lời chào đang chờ', async () => {
  const db = seed();
  db.raw.exec(`UPDATE drivers SET online=0 WHERE id IN (2,6)`);                     // chỉ còn TX1
  for (let i = 0; i < 3; i++) {
    const code = `GO-M${i}`;
    db.raw.prepare(`INSERT INTO bookings (code,service_code,customer_id,vehicle_category,status,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,created_at) VALUES (?,?,1,'taxi-4','new',?,?,?,?,?)`)
      .run(code, 'ride', P.lat, P.lng, DROP.lat, DROP.lng, sql(at(i * 100)));
    const t = at(i * 100);
    restamp(db, t); await M.startDispatch(db, env, code, {}, t);
    restamp(db, at(i * 100 + 25)); await M.dispatchTick(db, env, at(i * 100 + 25));
  }
  assert.equal(one(db, 'SELECT online FROM drivers WHERE id=1').online, 0);
  assert.equal(rows(db, 'SELECT * FROM driver_locations WHERE driver_id=1').length, 0);

  // TX1 từ chối thì không bị tính là bỏ lỡ
  const db2 = seed(); db2.raw.exec(`UPDATE drivers SET online=0 WHERE id IN (2,6)`);
  db2.raw.prepare(`INSERT INTO booking_offers (booking_id,driver_id,rank,status,offered_at,expires_at) SELECT id,1,1,'expired',?,? FROM bookings WHERE code='GO-BUSY'`).run(sql(T0), sql(T0));
  await M.startDispatch(db2, env, 'GO-A', {}, T0);
  const o = await M.getPendingOffer(db2, 1, at(1));
  await M.respondOffer(db2, env, await ctx(db2, 1), o.id, false, at(2));
  assert.equal(one(db2, 'SELECT online FROM drivers WHERE id=1').online, 1);

  // tắt nhận chuyến → lời chào đang chờ bị hủy
  const db3 = seed(); await M.startDispatch(db3, env, 'GO-A', {}, T0);
  await M.setOnline(db3, await ctx(db3, 1), false, null, at(2));
  assert.equal(one(db3, 'SELECT status FROM booking_offers WHERE driver_id=1').status, 'cancelled');
});

/** Một chuyến đã gán cho TX1 sẵn sàng đi. */
async function assigned() {
  const db = seed();
  await M.startDispatch(db, env, 'GO-A', {}, T0);
  const o = await M.getPendingOffer(db, 1, at(1));
  await M.respondOffer(db, env, await ctx(db, 1), o.id, true, at(2));
  return db;
}
const act = async (db, a, opts, t) => M.driverTripAction(db, env, await ctx(db, 1), a, opts, t);

test('vòng đời: Đã đến cần ở gần điểm đón; Bắt đầu cần đã đến; Hoàn thành hỏi xác nhận khi còn xa; thu tiền ghi đúng một lần', async () => {
  const db = await assigned();
  db.raw.exec(`DELETE FROM driver_locations WHERE driver_id=1`);
  await rej(() => act(db, 'arrive', {}, at(10)), 'NO_GPS');                                              // không có GPS
  const far = { lat: P.lat + 0.01, lng: P.lng };                                                         // ~1,1 km
  await rej(() => act(db, 'arrive', { fix: far }, at(10)), 'TOO_FAR');
  await rej(() => act(db, 'start', {}, at(10)), 'NOT_ARRIVED');
  await rej(() => act(db, 'complete', {}, at(10)), 'NOT_STARTED');

  const near = { lat: P.lat + 0.001, lng: P.lng, accuracy: 10 };
  assert.deepEqual(await act(db, 'arrive', { fix: near }, at(60)), { status: 'assigned', arrived: true });
  assert.equal((await act(db, 'arrive', { fix: near }, at(61))).already, true);                          // bấm lặp: không lỗi
  assert.equal(rows(db, `SELECT * FROM booking_events WHERE event='arrived'`).length, 1);
  assert.equal(bk(db).arrived_at, sql(at(60)));

  assert.equal((await act(db, 'start', {}, at(90))).status, 'in_progress');
  assert.equal((await act(db, 'start', {}, at(91))).already, true);
  assert.equal(bk(db).started_at, sql(at(90)));

  const midway = { lat: P.lat + 0.01, lng: P.lng };                                                      // còn xa điểm đến
  await rej(() => act(db, 'complete', { fix: midway }, at(200)), 'FAR_FROM_DROPOFF');
  assert.equal(bk(db).status, 'in_progress');
  const end = { lat: DROP.lat, lng: DROP.lng };
  const done = await act(db, 'complete', { fix: end }, at(900));
  assert.deepEqual([done.status, done.fare], ['completed', 90000]);
  const b = bk(db);
  assert.deepEqual([b.status, b.completed_at], ['completed', sql(at(900))]);
  const pay = rows(db, `SELECT amount,method,status FROM transactions WHERE booking_id=?`, b.id);
  assert.deepEqual(pay, [{ amount: 90000, method: 'cash', status: 'paid' }]);
  await rej(() => act(db, 'complete', { fix: end }, at(901)), 'NO_TRIP');                                // đã xong: không còn chuyến
  assert.equal(rows(db, `SELECT * FROM transactions`).length, 1);
  assert.equal(rows(db, `SELECT * FROM booking_events WHERE event='completed'`).length, 1);
  assert.equal(rows(db, `SELECT event FROM booking_events WHERE booking_id=? ORDER BY id`, b.id).map((e) => e.event).join(','), 'dispatch_started,offered,accepted,arrived,started,completed');
  // tài xế rảnh trở lại: nhận được chuyến mới
  assert.equal((await M.activeTrip(db, 1)), null);

  // kết thúc sớm có force: được, và ghi nhận là forced
  const db2 = await assigned();
  await act(db2, 'arrive', { fix: near }, at(60)); await act(db2, 'start', {}, at(90));
  await act(db2, 'complete', { fix: midway, force: true }, at(300));
  assert.equal(JSON.parse(one(db2, `SELECT detail FROM booking_events WHERE event='completed'`).detail).forced, true);
  const e = await M.earnings(db2, 1, at(400));
  assert.deepEqual(e.today, { trips: 1, amount: 90000 });
});

test('pha GPS khi có chuyến: to_pickup → waiting (đã đến) → on_trip', async () => {
  const db = await assigned();
  const rec = async (lat, t) => { restamp(db, T0); return M.recordLocation(db, await ctx(db, 1), { lat, lng: P.lng, speed: 5 }, t); };
  await rec(P.lat + 0.004, at(20));
  await act(db, 'arrive', { fix: { lat: P.lat + 0.001, lng: P.lng } }, at(40));
  await rec(P.lat + 0.001, at(60));
  await act(db, 'start', {}, at(70));
  await rec(P.lat + 0.01, at(95));
  assert.deepEqual(rows(db, 'SELECT phase FROM trip_tracking ORDER BY id').map((x) => x.phase), ['to_pickup', 'waiting', 'on_trip']);
});

test('tài xế hủy trước khi bắt đầu: đơn quay lại tìm tài xế khác, không chào lại người vừa hủy; đang chạy thì không hủy được', async () => {
  const db = await assigned();
  await act(db, 'arrive', { fix: { lat: P.lat + 0.001, lng: P.lng } }, at(30));
  restamp(db, at(40));
  assert.equal((await act(db, 'cancel', { reason: 'Xe hỏng' }, at(40))).status, 'released');
  const b = bk(db);
  assert.deepEqual([b.driver_id, b.status, b.dispatch_status, b.arrived_at], [null, 'confirmed', 'searching', null]);
  const last = offers(db).at(-1);
  assert.deepEqual([last.driver_id, last.status], [2, 'pending']);                                       // TX1 đã nhận trước đó nên không bị chào lại
  assert.equal(rows(db, `SELECT * FROM notifications WHERE title LIKE 'Tài xế hủy%'`).length, 1);
  assert.ok(JSON.parse(rows(db, `SELECT detail FROM booking_events WHERE event='driver_cancelled'`)[0].detail).reason === 'Xe hỏng');

  const db2 = await assigned();
  await act(db2, 'arrive', { fix: { lat: P.lat + 0.001, lng: P.lng } }, at(30)); await act(db2, 'start', {}, at(40));
  await rej(() => act(db2, 'cancel', {}, at(50)), 'IN_PROGRESS');
  // tài xế không phải của đơn không thao tác được
  await rej(() => M.driverTripAction(db2, env, ({ ...(( ) => ({}))(), ...{ id: 2, name: 'TX2', status: 'verified' } }), 'complete', {}, at(60)), 'NO_TRIP');
});

test('khách hủy: được trước khi bắt đầu (dừng tìm, hủy lời chào, giải phóng tài xế), không hủy khi đang chạy, sai SĐT bị từ chối', async () => {
  const db = seed(); await M.startDispatch(db, env, 'GO-A', {}, T0);
  await rej(() => M.customerCancel(db, 'GO-A', '0909999999', '', at(5)), 'NOT_FOUND');
  assert.equal((await M.customerCancel(db, 'GO-A', '0902222222', 'Đổi kế hoạch', at(5))).already, false);
  const b = bk(db);
  assert.deepEqual([b.status, b.cancelled_by, b.dispatch_status, b.cancel_reason], ['cancelled', 'customer', 'stopped', 'Đổi kế hoạch']);
  assert.equal(one(db, `SELECT status FROM booking_offers`).status, 'cancelled');
  assert.equal((await M.customerCancel(db, 'GO-A', '0902222222', '', at(6))).already, true);
  await M.dispatchTick(db, env, at(30));                                                                  // không chào lại đơn đã hủy
  assert.equal(offers(db).length, 1);

  const db2 = await assigned();                                                                           // đã gán → hủy được, tài xế rảnh
  await M.customerCancel(db2, 'GO-A', '0902222222', '', at(10));
  assert.equal(await M.activeTrip(db2, 1), null);
  const db3 = await assigned();
  await act(db3, 'arrive', { fix: { lat: P.lat + 0.001, lng: P.lng } }, at(30)); await act(db3, 'start', {}, at(40));
  await rej(() => M.customerCancel(db3, 'GO-A', '0902222222', '', at(50)), 'IN_PROGRESS');
});

test('theo dõi: đúng chủ đơn mới xem; GPS tài xế chỉ lộ khi chuyến đang diễn ra; ETA và các giai đoạn', async () => {
  const db = seed();
  assert.equal(await M.trackSnapshot(db, 'GO-A', '0909999999', T0), null);
  let s = await M.trackSnapshot(db, 'GO-A', '0902222222', T0);
  assert.deepEqual([s.stage, s.driver, s.location, s.pollMs], ['processing', null, null, 8000]);

  await M.startDispatch(db, env, 'GO-A', {}, T0);
  s = await M.trackSnapshot(db, 'GO-A', '0902222222', at(5));
  assert.equal(s.stage, 'searching'); assert.equal(s.searching.contacted, 1); assert.equal(s.location, null); assert.equal(s.driver, null);

  const o = await M.getPendingOffer(db, 1, at(5));
  await M.respondOffer(db, env, await ctx(db, 1), o.id, true, at(6));
  restamp(db, at(10));
  s = await M.trackSnapshot(db, 'GO-A', '0902222222', at(12));
  assert.equal(s.stage, 'assigned'); assert.equal(s.driver.name, 'TX1'); assert.ok(s.driver.phone);
  assert.deepEqual([s.location.lat, s.location.stale, s.location.ageS], [P.lat + 0.005, false, 2]);
  assert.ok(s.etaMin >= 1); assert.equal(s.polyline, null);                                             // đơn thử nghiệm không có tuyến

  await act(db, 'arrive', { fix: { lat: P.lat + 0.001, lng: P.lng } }, at(40));
  s = await M.trackSnapshot(db, 'GO-A', '0902222222', at(41));
  assert.deepEqual([s.stage, s.etaMin], ['arrived', 0]);
  await act(db, 'start', {}, at(50));
  restamp(db, at(60)); s = await M.trackSnapshot(db, 'GO-A', '0902222222', at(61));
  assert.equal(s.stage, 'in_progress');
  await act(db, 'complete', { fix: DROP }, at(900));
  s = await M.trackSnapshot(db, 'GO-A', '0902222222', at(901));
  assert.equal(s.stage, 'completed'); assert.equal(s.location, null); assert.equal(s.driver.phone, null); assert.equal(s.pollMs, 0);   // xong: không lộ GPS/SĐT
});

test('nhân viên đổi trạng thái: mốc thời gian, nhật ký, hủy lời chào, thu tiền một lần; không nhảy bước', async () => {
  const db = seed(); const staff = { id: 1, name: 'NV' };
  db.raw.exec(`INSERT INTO users (email,name,password_hash) VALUES ('s@x.vn','NV','x')`);
  await M.startDispatch(db, env, 'GO-A', {}, T0);
  const id = bk(db).id;
  assert.equal((await M.staffTransition(db, id, 'completed', staff, 'Hoàn tất', at(5))).ok, false);        // confirmed → completed: không hợp lệ
  assert.equal((await M.staffTransition(db, id, 'cancelled', staff, 'Đã hủy', at(6))).ok, true);
  const b = bk(db);
  assert.deepEqual([b.status, b.cancelled_by, b.dispatch_status], ['cancelled', 'staff', 'stopped']);
  assert.equal(one(db, 'SELECT status FROM booking_offers').status, 'cancelled');

  const db2 = await assigned(); const id2 = bk(db2).id;
  db2.raw.exec(`INSERT INTO users (email,name,password_hash) VALUES ('s@x.vn','NV','x')`);
  assert.equal((await M.staffTransition(db2, id2, 'in_progress', staff, 'Đang chạy', at(10))).ok, true);
  assert.equal((await M.staffTransition(db2, id2, 'completed', staff, 'Hoàn tất', at(20))).ok, true);
  assert.equal(rows(db2, `SELECT * FROM transactions`).length, 1);
  assert.equal(bk(db2).completed_at, sql(at(20)));
});

test('schema 0006: cột mới tồn tại và đơn cũ không bị đổi', () => {
  const db = seed();
  const cols = rows(db, `PRAGMA table_info(bookings)`).map((c) => c.name);
  for (const c of ['dispatch_status', 'dispatch_started_at', 'arrived_at', 'started_at', 'completed_at', 'cancelled_by', 'cancel_reason']) assert.ok(cols.includes(c), c);
  assert.equal(bk(db, 'GO-BUSY').dispatch_status, null);
  assert.equal(one(db, `SELECT value FROM settings WHERE key='dispatch.auto'`).value, '1');
});
