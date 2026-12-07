/** Lõi đặt xe công nghệ (Phase 1): khu vực phục vụ, báo giá theo tuyến thật, tạo đơn có tọa độ. Giá và quãng đường LUÔN do máy chủ tính. */
import { z } from 'zod';
import { all, first } from './db';
import { calcFare, type FareLine } from './pricing';
import { bboxAround, haversineM, inBounds, inVietnam, isCoord, type LatLng } from './geo';
import { getRoute, type MapEnv } from './map/service';
import { normPhone, newCode, phone } from './booking';
import type { RouteResult } from './map/types';

const coord = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
const place = coord.extend({ address: z.string().trim().min(3, 'Vui lòng chọn địa chỉ').max(200) });

export const quoteSchema = z.object({ pickup: coord, dropoff: coord });
export const bookSchema = z.object({
  name: z.string().trim().min(2, 'Vui lòng nhập họ tên').max(80), phone,
  pickup: place, dropoff: place, vehicle: z.string().trim().min(1).max(40),
  quotedFare: z.number().int().nonnegative().nullable().optional(),
  requestId: z.string().regex(/^[\w-]{16,64}$/, 'Mã yêu cầu không hợp lệ'),
  pickupTime: z.string().trim().max(40).optional(), note: z.string().trim().max(500).optional(),
});

export interface Area { code: string; name: string }
/** Điểm đón phải nằm trong một khu vực đang bật. Chưa cấu hình khu vực nào thì cho phép toàn Việt Nam. */
export async function findArea(db: D1Database, p: LatLng): Promise<Area | null | 'any'> {
  const rows = await all<any>(db, 'SELECT code,name,min_lat,min_lng,max_lat,max_lng FROM service_areas WHERE enabled=1');
  if (rows.length === 0) return 'any';
  const hit = rows.find((r) => inBounds(p, { minLat: r.min_lat, minLng: r.min_lng, maxLat: r.max_lat, maxLng: r.max_lng }));
  return hit ? { code: hit.code, name: hit.name } : null;
}

export class RideError extends Error { constructor(public status: number, message: string, public extra: Record<string, unknown> = {}) { super(message); } }

/** Kiểm tra hai điểm + tính tuyến đường thật. */
export async function planTrip(db: D1Database, env: MapEnv, a: LatLng, b: LatLng) {
  if (!isCoord(a) || !isCoord(b) || !inVietnam(a) || !inVietnam(b)) throw new RideError(422, 'Vị trí không hợp lệ.');
  const area = await findArea(db, a);
  if (!area) throw new RideError(422, 'GO47 chưa phục vụ khu vực điểm đón này.');
  if (haversineM(a, b) < 80) throw new RideError(422, 'Điểm đến quá gần điểm đón. Vui lòng chọn lại.');
  const route = await getRoute(env, a, b);
  if (route.distanceKm > 300) throw new RideError(422, 'Quãng đường quá dài cho dịch vụ đặt xe. Vui lòng dùng dịch vụ Xe hợp đồng.');
  return { area: area === 'any' ? { code: 'dak-lak', name: '' } : area, route };
}

export interface NearInfo { count: number; etaMin: number | null }
const FRESH_SEC = 90, NEAR_KM = 6;
/** Tài xế thật đang online quanh điểm đón (vị trí mới trong 90 giây). Chưa có dữ liệu thì trả count=0 – KHÔNG bịa ETA. ETA ở đây là ước tính thô; Phase 3 thay bằng ETA đường bộ. */
export async function nearbyByCategory(db: D1Database, pickup: LatLng): Promise<Record<string, NearInfo>> {
  try {
    const bb = bboxAround(pickup, NEAR_KM);
    const rows = await all<any>(db,
      `SELECT d.vehicle_category AS cat, l.lat, l.lng FROM driver_locations l JOIN drivers d ON d.id=l.driver_id
       WHERE d.online=1 AND d.status='verified' AND l.updated_at >= datetime('now', ?)
         AND l.lat BETWEEN ? AND ? AND l.lng BETWEEN ? AND ?
         AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.driver_id=d.id AND b.status IN ('assigned','in_progress'))`,
      `-${FRESH_SEC} seconds`, bb.minLat, bb.maxLat, bb.minLng, bb.maxLng);
    const out: Record<string, NearInfo> = {};
    for (const r of rows) {
      const cat = r.cat ?? '';
      const km = (haversineM(pickup, r) * 1.35) / 1000, eta = Math.max(1, Math.round((km / 25) * 60));
      const o = (out[cat] ??= { count: 0, etaMin: null });
      o.count++; o.etaMin = o.etaMin == null ? eta : Math.min(o.etaMin, eta);
    }
    return out;
  } catch { return {}; }   // chưa migrate hoặc lỗi DB: không làm hỏng báo giá
}

export interface VehicleQuote {
  vehicle: string; label: string; description: string | null; seats: number | null; image: string | null;
  fare: number | null; lines: FareLine[]; near: NearInfo | null;
}
export async function quoteVehicles(db: D1Database, route: RouteResult, pickup: LatLng): Promise<VehicleQuote[]> {
  const rules = await all<any>(db, `SELECT * FROM pricing_rules WHERE service_code='ride' AND enabled=1 ORDER BY sort_order,id`);
  const near = await nearbyByCategory(db, pickup);
  return rules.map((r) => {
    const f = calcFare(r, route.distanceKm);
    return { vehicle: r.vehicle_category, label: r.label, description: r.description ?? null, seats: r.seats ?? null, image: r.image_url ?? null,
      fare: f?.total ?? null, lines: f?.lines ?? [], near: near[r.vehicle_category] ?? null };
  });
}

const ACTIVE = `('new','confirmed','assigned','in_progress')`;
const MAX_ACTIVE = 3;

export interface BookInput extends z.infer<typeof bookSchema> {}
/** Tạo đơn đặt xe có tọa độ. Idempotent theo requestId. Giá/quãng đường tính lại ở máy chủ. */
export async function createRideBooking(db: D1Database, env: MapEnv, d: BookInput, account: { id: number; name: string; phone: string | null; phoneVerified: boolean } | null) {
  const dup = await first<{ code: string; fare: number | null }>(db, 'SELECT code,fare FROM bookings WHERE request_id=?', d.requestId);
  if (dup) return { code: dup.code, fare: dup.fare, duplicate: true };

  const a = { lat: d.pickup.lat, lng: d.pickup.lng }, b = { lat: d.dropoff.lat, lng: d.dropoff.lng };
  const { area, route } = await planTrip(db, env, a, b);
  const rule = await first<any>(db, `SELECT * FROM pricing_rules WHERE service_code='ride' AND vehicle_category=? AND enabled=1`, d.vehicle);
  if (!rule) throw new RideError(422, 'Loại xe này hiện không khả dụng.');
  const fare = calcFare(rule, route.distanceKm);
  if (d.quotedFare != null && (fare?.total ?? null) !== d.quotedFare)
    throw new RideError(409, 'Giá cước đã thay đổi. Vui lòng xem lại giá trước khi đặt.', { code: 'FARE_CHANGED', fare: fare?.total ?? null });

  // Khách đã đăng nhập và xác minh SĐT: dùng đúng số đã xác minh (không cho đặt hộ bằng số khác dưới tài khoản này)
  const ph = normPhone(account?.phoneVerified && account.phone ? account.phone : d.phone);
  const name = account?.name || d.name;
  const act = await first<{ n: number }>(db,
    `SELECT COUNT(*) n FROM bookings b JOIN customers c ON c.id=b.customer_id WHERE c.phone=? AND b.status IN ${ACTIVE}`, ph);
  if ((act?.n ?? 0) >= MAX_ACTIVE) throw new RideError(429, `Bạn đang có ${MAX_ACTIVE} chuyến chưa hoàn tất. Vui lòng hoàn tất hoặc hủy bớt trước khi đặt thêm.`);

  const code = newCode(), now = new Date().toISOString();
  const bid = '(SELECT id FROM bookings WHERE code=?)';
  const hist = JSON.stringify([{ at: now, event: 'Khách đặt xe trên bản đồ' }]);
  try {
    await db.batch([
      db.prepare(`INSERT INTO customers (name,phone) VALUES (?,?) ON CONFLICT(phone) DO UPDATE SET name=excluded.name`).bind(name, ph),
      db.prepare(`INSERT INTO bookings (code,service_code,customer_id,vehicle_category,pickup_address,dropoff_address,distance_km,fare,pickup_time,note,history,
          pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,duration_min,route_polyline,route_source,fare_breakdown,request_id,area_code)
        VALUES (?,'ride',(SELECT id FROM customers WHERE phone=?),?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(code, ph, d.vehicle, d.pickup.address, d.dropoff.address, route.distanceKm, fare?.total ?? null, d.pickupTime || null, d.note || null, hist,
          a.lat, a.lng, b.lat, b.lng, route.durationMin, route.polyline, route.source, fare ? JSON.stringify(fare.lines) : null, d.requestId, area.code),
      db.prepare(`INSERT INTO booking_locations (booking_id,seq,kind,address,lat,lng) VALUES (${bid},0,'pickup',?,?,?)`).bind(code, d.pickup.address, a.lat, a.lng),
      db.prepare(`INSERT INTO booking_locations (booking_id,seq,kind,address,lat,lng) VALUES (${bid},1,'dropoff',?,?,?)`).bind(code, d.dropoff.address, b.lat, b.lng),
      db.prepare(`INSERT INTO booking_events (booking_id,actor_type,event,to_status,detail) VALUES (${bid},'customer','created','new',?)`)
        .bind(code, JSON.stringify({ km: route.distanceKm, min: route.durationMin, src: route.source })),
      db.prepare(`INSERT INTO notifications (type,title,body,href) VALUES ('booking',?,?,?)`)
        .bind(`Đơn mới ${code}`, `${name} · ${d.pickup.address} → ${d.dropoff.address}`, '/admin/ops/bookings'),
      ...(account ? [db.prepare(`UPDATE customers SET account_id=COALESCE(account_id,?) WHERE phone=?`).bind(account.id, ph)] : []),
    ]);
  } catch (e) {
    // Hai yêu cầu cùng requestId đua nhau: chỉ một cái thắng, cái còn lại trả đơn đã có
    const again = await first<{ code: string; fare: number | null }>(db, 'SELECT code,fare FROM bookings WHERE request_id=?', d.requestId);
    if (again) return { code: again.code, fare: again.fare, duplicate: true };
    throw e;
  }
  return { code, fare: fare?.total ?? null, duplicate: false, route };
}
