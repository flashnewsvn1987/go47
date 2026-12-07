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
// Không gọi mạng thật: nhà cung cấp lỗi → Map Service phải tự rơi về ước tính
globalThis.fetch = async () => { throw new Error('offline'); };

const G = await load('src/lib/geo.ts');
const P = await load('src/lib/pricing.ts');
const R = await load('src/lib/ride.ts');
const S = await load('src/lib/map/service.ts');

test('geo: haversine, bbox, polyline6 khứ hồi, tọa độ lỗi', () => {
  const a = { lat: 12.6667, lng: 108.05 }, b = { lat: 12.7, lng: 108.05 };
  assert.ok(Math.abs(G.haversineM(a, b) - 3706) < 30);
  const bb = G.bboxAround(a, 5); assert.ok(G.inBounds(a, bb) && !G.inBounds(b, G.bboxAround(a, 1)));
  const pts = [[12.6667, 108.05], [12.67123, 108.0612], [12.7, 108.07]];
  const back = G.decodePolyline(G.encodePolyline(pts, 6), 6);
  back.forEach((p, i) => { assert.ok(Math.abs(p[0] - pts[i][0]) < 1e-6 && Math.abs(p[1] - pts[i][1]) < 1e-6); });
  assert.equal(G.isCoord({ lat: 0, lng: 0 }), false); assert.equal(G.isCoord({ lat: NaN, lng: 1 }), false); assert.equal(G.isCoord({ lat: 91, lng: 1 }), false);
  assert.equal(G.inVietnam({ lat: 35, lng: 139 }), false);
});

test('giá: trùng công thức cũ khi chưa có phụ thu/km đầu; tổng dòng = tổng tiền', () => {
  const r = { base_fare: 10000, per_km: 12000, waiting_per_min: 1000, min_fare: 20000, extra_fee: 0 };
  assert.equal(P.calcFare(r, 5).total, 70000);                               // 10000 + 12000*5
  assert.equal(P.calcFare(r, 0.5).total, 20000);                             // chạm giá tối thiểu
  assert.equal(P.calcFare({ ...r, base_fare: 0, per_km: 0 }, 5), null);      // báo giá
  for (let i = 0; i < 300; i++) {
    const rule = { base_fare: 1000 * (1 + (i % 9)), per_km: 500 * (i % 40), waiting_per_min: 500, min_fare: 1000 * (i % 30), extra_fee: 500 * (i % 4), surge_pct: i % 3 ? 0 : 20, base_km: i % 5 ? 0 : 2 };
    const km = (i * 7) % 90 / 3, f = P.calcFare(rule, km, i % 4);
    if (!f) continue;
    assert.equal(f.lines.reduce((s, l) => s + l.amount, 0), f.total, JSON.stringify([rule, km]));
    assert.equal(f.total % 1000, 0); assert.ok(f.total >= rule.min_fare);
  }
  const s = P.calcFare({ ...r, surge_pct: 20 }, 5); assert.equal(s.total, 84000);   // 70000 * 1.2
  const k = P.calcFare({ ...r, base_km: 2 }, 5); assert.equal(k.total, 46000);      // 10000 + 12000*3
});

const A = { lat: 12.6667, lng: 108.05 }, B = { lat: 12.70, lng: 108.07 };
const base = (o = {}) => ({ name: 'An', phone: '0901234567', vehicle: 'taxi-4', pickup: { ...A, address: 'Chợ Tân Tiến' }, dropoff: { ...B, address: 'Bến xe' }, quotedFare: null, requestId: 'req-aaaaaaaaaaaaaaaa-1', ...o });

test('Map Service: nhà cung cấp lỗi → tuyến ước tính, gắn nhãn estimate', async () => {
  const r = await S.getRoute({}, A, B);
  assert.equal(r.source, 'estimate'); assert.ok(r.distanceKm > 3 && r.distanceKm < 12);
  assert.deepEqual(await S.searchPlaces({}, 'chợ', null), []);
  assert.equal(await S.reverseGeocode({}, A), null);
});

test('báo giá: chỉ loại xe đang bật; ETA/xe gần chỉ lấy từ tài xế thật còn mới', async () => {
  const db = d1();
  const { route } = await R.planTrip(db, {}, A, B);
  let q = await R.quoteVehicles(db, route, A);
  assert.deepEqual(q.map((x) => x.vehicle).sort(), ['taxi-4', 'taxi-7']);          // xe-may/premium tắt sẵn
  assert.ok(q.every((x) => x.near === null && x.fare > 0));                          // chưa có tài xế → không bịa ETA
  db.raw.exec(`INSERT INTO drivers (name,phone,status,online,vehicle_category) VALUES ('T1','0911','verified',1,'taxi-4'),('T2','0912','verified',1,'taxi-4'),('T3','0913','verified',0,'taxi-4'),('T4','0914','verified',1,'taxi-4');
    INSERT INTO driver_locations (driver_id,lat,lng) VALUES (1,12.668,108.051),(2,12.9,108.4),(3,12.668,108.051);
    INSERT INTO driver_locations (driver_id,lat,lng,updated_at) VALUES (4,12.668,108.051,datetime('now','-10 minutes'));`);
  q = await R.quoteVehicles(db, route, A);
  const t4 = q.find((x) => x.vehicle === 'taxi-4');
  assert.equal(t4.near.count, 1);                // T1 gần+online; T2 xa; T3 offline; T4 vị trí cũ
  assert.ok(t4.near.etaMin >= 1);
  db.raw.exec(`INSERT INTO customers (name,phone) VALUES ('K','0900000001'); INSERT INTO bookings (code,service_code,customer_id,driver_id,status) VALUES ('Z','ride',1,1,'assigned');`);
  assert.equal((await R.quoteVehicles(db, route, A)).find((x) => x.vehicle === 'taxi-4').near, null);   // T1 đang có chuyến
});

test('đặt xe: tạo đơn + 2 điểm + sự kiện; giá do máy chủ tính; chống gửi trùng', async () => {
  const db = d1();
  const r1 = await R.createRideBooking(db, {}, base(), null);
  assert.equal(r1.duplicate, false); assert.match(r1.code, /^GO/);
  const b = db.raw.prepare('SELECT * FROM bookings WHERE code=?').get(r1.code);
  assert.equal(b.pickup_lat, A.lat); assert.equal(b.route_source, 'estimate'); assert.equal(b.fare, r1.fare); assert.ok(b.fare >= 20000);
  assert.equal(b.area_code, 'dak-lak'); assert.ok(JSON.parse(b.fare_breakdown).length >= 2);
  assert.equal(db.raw.prepare('SELECT COUNT(*) n FROM booking_locations WHERE booking_id=?').get(b.id).n, 2);
  assert.equal(db.raw.prepare("SELECT COUNT(*) n FROM booking_events WHERE booking_id=? AND event='created'").get(b.id).n, 1);
  const r2 = await R.createRideBooking(db, {}, base(), null);              // cùng requestId (bấm đúp / thử lại)
  assert.equal(r2.duplicate, true); assert.equal(r2.code, r1.code);
  assert.equal(db.raw.prepare('SELECT COUNT(*) n FROM bookings').get().n, 1);
});

test('đặt xe: từ chối giá lệch, loại xe tắt, ngoài khu vực, quá gần, quá nhiều đơn dở', async () => {
  const db = d1();
  await assert.rejects(R.createRideBooking(db, {}, base({ quotedFare: 1000 }), null), (e) => e.status === 409 && e.extra.code === 'FARE_CHANGED');
  await assert.rejects(R.createRideBooking(db, {}, base({ vehicle: 'premium' }), null), (e) => e.status === 422);       // enabled=0
  await assert.rejects(R.createRideBooking(db, {}, base({ pickup: { lat: 10.78, lng: 106.7, address: 'Sài Gòn' } }), null), (e) => e.status === 422);   // chưa phục vụ
  await assert.rejects(R.createRideBooking(db, {}, base({ dropoff: { ...A, address: 'Cùng chỗ' } }), null), (e) => e.status === 422);
  for (let i = 0; i < 3; i++) await R.createRideBooking(db, {}, base({ requestId: `req-bbbbbbbbbbbbbbbb-${i}` }), null);
  await assert.rejects(R.createRideBooking(db, {}, base({ requestId: 'req-cccccccccccccccc-9' }), null), (e) => e.status === 429);
  // tài khoản đã xác minh SĐT: dùng đúng số của tài khoản, không dùng số khách nhập
  const db2 = d1(); db2.raw.exec("INSERT INTO accounts (id,phone,name) VALUES (1,'0902222222','Chủ TK')");
  const r = await R.createRideBooking(db2, {}, base({ phone: '0999999999' }), { id: 1, name: 'Chủ TK', phone: '0902222222', phoneVerified: true }).catch((e) => e);
  assert.equal(r.duplicate, false);
  const row = db2.raw.prepare('SELECT c.phone,c.name FROM bookings b JOIN customers c ON c.id=b.customer_id WHERE b.code=?').get(r.code);
  assert.deepEqual({ ...row }, { phone: '0902222222', name: 'Chủ TK' });
});

test('schema: khóa lịch sử chống 2 chuyến đang chạy/1 tài xế và 2 lời chào chờ/1 đơn', () => {
  const db = d1();
  db.raw.exec(`INSERT INTO customers (name,phone) VALUES ('K','0900000001'); INSERT INTO drivers (name,phone,status) VALUES ('T','0911','verified'),('U','0912','verified');
    INSERT INTO bookings (code,service_code,customer_id,driver_id,status) VALUES ('A','ride',1,1,'assigned'),('B','ride',1,NULL,'new');`);
  assert.throws(() => db.raw.exec("INSERT INTO bookings (code,service_code,customer_id,driver_id,status) VALUES ('C','ride',1,1,'in_progress')"));
  db.raw.exec("INSERT INTO booking_offers (booking_id,driver_id,rank,expires_at) VALUES (2,1,1,datetime('now','+20 seconds'))");
  assert.throws(() => db.raw.exec("INSERT INTO booking_offers (booking_id,driver_id,rank,expires_at) VALUES (2,2,2,datetime('now','+20 seconds'))"));
  db.raw.exec("UPDATE booking_offers SET status='declined' WHERE booking_id=2 AND driver_id=1; INSERT INTO booking_offers (booking_id,driver_id,rank,expires_at) VALUES (2,2,2,datetime('now','+20 seconds'))");
});
