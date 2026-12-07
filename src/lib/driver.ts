/**
 * Phase 2 – Tài xế gửi vị trí (GPS) + Driver Portal.
 * Giao thức vị trí độc lập kênh truyền: hôm nay là HTTP POST /api/driver/location; app Android/iOS hay WebSocket (Phase 4) dùng lại đúng
 * `Fix` và `recordLocation()` bên dưới. Mọi quy tắc (lọc điểm xấu, tần suất, ghi D1) nằm ở máy chủ, KHÔNG tin client.
 */
import { z } from 'zod';
import { all, first, run } from './db';
import { haversineM, inVietnam, isCoord, type LatLng } from './geo';
import { findArea } from './ride';
import { json } from './http';

export class DriverError extends Error {
  constructor(public status: number, public code: string, message: string, public extra: Record<string, unknown> = {}) { super(message); }
}

export interface DriverCtx {
  id: number; accountId: number | null; name: string; phone: string;
  status: 'pending' | 'verified' | 'rejected' | 'suspended'; online: boolean;
  vehicleCategory: string | null; vehicleLabel: string | null; rating: number | null;
}

/** Một điểm GPS do thiết bị gửi lên (giao thức dùng chung cho web/Android/iOS). */
export interface Fix {
  lat: number; lng: number;
  heading?: number | null; speed?: number | null;      // speed: m/s (chuẩn Geolocation API)
  accuracy?: number | null;                            // mét
  deviceTime?: string | null;                          // ISO giờ thiết bị (chỉ để tham khảo, KHÔNG dùng để quyết định)
}

/** Lược đồ kiểm tra dữ liệu từ client (dùng chung cho /location và /online). */
export const fixSchema = z.object({
  lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
  heading: z.number().nullable().optional(), speed: z.number().nullable().optional(), accuracy: z.number().nullable().optional(),
  deviceTime: z.string().max(40).nullable().optional(), seq: z.number().int().nonnegative().optional(),
});

/* ---------- Hằng số quy tắc ---------- */
export const MAX_ACCURACY_M = 100;      // bỏ điểm sai số > 100 m
export const MAX_SPEED_KMH = 150;       // bỏ điểm "nhảy" nhanh hơn 150 km/h
export const JUMP_WINDOW_S = 60;        // chỉ kiểm tra nhảy khi điểm trước còn mới (≤ 60 s); điểm cũ hơn thì không đủ căn cứ
export const STALE_SEC = 90;            // > 90 s không có điểm → coi là mất tín hiệu → offline (khớp FRESH_SEC của tìm tài xế)
export const TRACK_GAP_MS = 10_000;     // lịch sử hành trình (trip_tracking): tối đa 1 điểm/10 s và chỉ khi có chuyến
const STILL_SPEED = 0.8, STILL_MOVE_M = 25;

/** Chế độ gửi: server quyết định nhịp cho client (nextMs) và nhịp ghi D1 tối thiểu (gapMs). */
export const PLAN = {
  trip: { nextMs: 5_000, gapMs: 10_000 },      // đang chạy chuyến: 3–5 s phía client, ghi D1 mỗi ≥ 10 s
  idle: { nextMs: 15_000, gapMs: 12_000 },     // rảnh, đang di chuyển
  still: { nextMs: 40_000, gapMs: 30_000 },    // đứng yên: thưa nhất nhưng vẫn < STALE_SEC
} as const;
export type Mode = keyof typeof PLAN;

/* ---------- Hàm thuần (kiểm thử trực tiếp) ---------- */
export const sqlTime = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');
export const parseSqlTime = (s: string | null | undefined) => (s ? Date.parse(s.replace(' ', 'T') + 'Z') : NaN);
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

export type FixCheck = { ok: true } | { ok: false; reason: 'coord' | 'accuracy' | 'jump' };
/** Một điểm có đáng tin để ghi không? `prev` là điểm đã lưu trước đó (nếu có). */
export function validateFix(prev: { lat: number; lng: number; atMs: number } | null, fix: Fix, nowMs: number): FixCheck {
  if (!isCoord(fix) || !inVietnam(fix)) return { ok: false, reason: 'coord' };
  if (typeof fix.accuracy === 'number' && Number.isFinite(fix.accuracy) && fix.accuracy > MAX_ACCURACY_M) return { ok: false, reason: 'accuracy' };
  if (prev && Number.isFinite(prev.atMs)) {
    const dt = (nowMs - prev.atMs) / 1000;
    if (dt >= 1 && dt <= JUMP_WINDOW_S) {
      const kmh = (haversineM(prev, fix) / dt) * 3.6;
      if (kmh > MAX_SPEED_KMH) return { ok: false, reason: 'jump' };
    }
  }
  return { ok: true };
}

/** Đang chạy chuyến → trip; đứng yên (không chuyến, tốc độ ~0 và gần như không dịch chuyển) → still; còn lại idle. */
export function classify(prev: LatLng | null, fix: Fix, onTrip: boolean): Mode {
  if (onTrip) return 'trip';
  const moved = prev ? haversineM(prev, fix) : Infinity;
  return (fix.speed ?? 0) < STILL_SPEED && moved < STILL_MOVE_M ? 'still' : 'idle';
}

/** Ngày/tháng theo giờ Việt Nam (UTC+7) từ một thời điểm. */
export function vnDates(now: Date) {
  const vn = new Date(now.getTime() + 7 * 3600_000).toISOString();
  const today = vn.slice(0, 10), monthStart = vn.slice(0, 8) + '01';
  const weekStart = new Date(Date.parse(today + 'T00:00:00Z') - 6 * 86400_000).toISOString().slice(0, 10);
  return { today, weekStart, monthStart };
}

/* ---------- Truy cập dữ liệu ---------- */
/**
 * Hồ sơ tài xế của một tài khoản. Nối theo drivers.account_id; nếu chưa có thì nối qua partners.account_id (hồ sơ đăng ký đã duyệt)
 * và GHI NHỚ liên kết đó vào drivers.account_id ở lần đầu. Ném lỗi nếu DB chưa chạy migration 0005.
 */
export async function getDriverByAccount(db: D1Database, accountId: number): Promise<DriverCtx | null> {
  const r = await first<any>(db,
    `SELECT d.id,d.account_id,d.name,d.phone,d.status,d.online,d.vehicle_category,d.rating,
       (SELECT pr.label FROM pricing_rules pr WHERE pr.service_code='ride' AND pr.vehicle_category=d.vehicle_category LIMIT 1) vehicle_label
     FROM drivers d LEFT JOIN partners p ON p.id=d.partner_id
     WHERE d.account_id=?1 OR p.account_id=?1 ORDER BY (d.account_id=?1) DESC, d.id DESC LIMIT 1`, accountId);
  if (!r) return null;
  if (r.account_id == null) {
    try { await run(db, 'UPDATE drivers SET account_id=? WHERE id=? AND account_id IS NULL', accountId, r.id); r.account_id = accountId; }
    catch { /* tài khoản đã nối với tài xế khác: giữ nguyên, không ghi đè */ }
  }
  return { id: r.id, accountId: r.account_id ?? null, name: r.name, phone: r.phone, status: r.status, online: !!r.online,
    vehicleCategory: r.vehicle_category ?? null, vehicleLabel: r.vehicle_label ?? null, rating: r.rating ?? null };
}

export const activeTrip = (db: D1Database, driverId: number) =>
  first<{ id: number; code: string; status: 'assigned' | 'in_progress'; arrived_at: string | null }>(db,
    `SELECT id,code,status,arrived_at FROM bookings WHERE driver_id=? AND status IN ('assigned','in_progress') ORDER BY id DESC LIMIT 1`, driverId);

/** Câu UPSERT vị trí mới nhất (một dòng/tài xế). */
const upsertLoc = (db: D1Database, driverId: number, f: Fix, area: string, ts: string) =>
  db.prepare(
    `INSERT INTO driver_locations (driver_id,lat,lng,heading,speed,accuracy,source,area_code,device_time,updated_at) VALUES (?,?,?,?,?,?,'web',?,?,?)
     ON CONFLICT(driver_id) DO UPDATE SET lat=excluded.lat,lng=excluded.lng,heading=excluded.heading,speed=excluded.speed,accuracy=excluded.accuracy,
       source=excluded.source,area_code=excluded.area_code,device_time=excluded.device_time,updated_at=excluded.updated_at`)
    .bind(driverId, f.lat, f.lng, num(f.heading, 0, 360), num(f.speed, 0, 100), num(f.accuracy, 0, 100000), area, f.deviceTime?.slice(0, 40) ?? null, ts);

async function areaOf(db: D1Database, p: LatLng): Promise<string> {
  try { const a = await findArea(db, p); return a && a !== 'any' ? a.code : 'dak-lak'; } catch { return 'dak-lak'; }
}

export type LocResult =
  | { ok: true; stored: boolean; mode: Mode; nextMs: number; trip: { code: string; status: string; arrived: boolean } | null; skipped?: 'accuracy' | 'jump' | 'throttle' }
  | { ok: false; code: 'OFFLINE' | 'NOT_VERIFIED' | 'BAD_COORD'; message: string };

/** Nhận một điểm GPS: lọc, giới hạn tần suất, ghi vị trí mới nhất, và ghi hành trình khi có chuyến. */
export async function recordLocation(db: D1Database, d: DriverCtx, fix: Fix, now = new Date()): Promise<LocResult> {
  if (d.status !== 'verified') return { ok: false, code: 'NOT_VERIFIED', message: 'Hồ sơ tài xế đang bị khóa hoặc chưa được duyệt.' };
  const trip = await activeTrip(db, d.id);
  if (!d.online && !trip) return { ok: false, code: 'OFFLINE', message: 'Bạn đang ở trạng thái offline. Bật nhận chuyến để gửi vị trí.' };

  const nowMs = now.getTime();
  const prevRow = await first<{ lat: number; lng: number; updated_at: string }>(db, 'SELECT lat,lng,updated_at FROM driver_locations WHERE driver_id=?', d.id);
  const prev = prevRow ? { lat: prevRow.lat, lng: prevRow.lng, atMs: parseSqlTime(prevRow.updated_at) } : null;
  const mode = classify(prev, fix, !!trip);
  const out = { mode, nextMs: PLAN[mode].nextMs, trip: trip ? { code: trip.code, status: trip.status, arrived: !!trip.arrived_at } : null };

  const v = validateFix(prev, fix, nowMs);
  if (!v.ok) {
    if (v.reason === 'coord') return { ok: false, code: 'BAD_COORD', message: 'Tọa độ không hợp lệ.' };
    return { ok: true, stored: false, skipped: v.reason, ...out };       // điểm xấu: bỏ qua, KHÔNG báo lỗi (client cứ gửi tiếp)
  }
  if (prev && Number.isFinite(prev.atMs) && nowMs - prev.atMs < PLAN[mode].gapMs) return { ok: true, stored: false, skipped: 'throttle', ...out };

  const ts = sqlTime(now);
  const stmts = [upsertLoc(db, d.id, fix, await areaOf(db, fix), ts), db.prepare('UPDATE drivers SET last_online_at=? WHERE id=?').bind(ts, d.id)];
  if (trip) {
    const last = await first<{ recorded_at: string }>(db, 'SELECT recorded_at FROM trip_tracking WHERE booking_id=? ORDER BY id DESC LIMIT 1', trip.id);
    if (!last || nowMs - parseSqlTime(last.recorded_at) >= TRACK_GAP_MS)
      stmts.push(db.prepare('INSERT INTO trip_tracking (booking_id,driver_id,lat,lng,heading,speed,phase,recorded_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(trip.id, d.id, fix.lat, fix.lng, num(fix.heading, 0, 360), num(fix.speed, 0, 100), trip.status === 'in_progress' ? 'on_trip' : trip.arrived_at ? 'waiting' : 'to_pickup', ts));
  }
  await db.batch(stmts);
  return { ok: true, stored: true, ...out };
}

/** Bật/tắt nhận chuyến. Bật cần điểm GPS hợp lệ để xuất hiện trên bản đồ ngay. */
export async function setOnline(db: D1Database, d: DriverCtx, want: boolean, fix: Fix | null, now = new Date()) {
  if (d.status !== 'verified') throw new DriverError(403, 'NOT_VERIFIED', 'Hồ sơ tài xế chưa được duyệt hoặc đang bị khóa.');
  if (!want) {
    if (await activeTrip(db, d.id)) throw new DriverError(409, 'HAS_TRIP', 'Bạn đang có chuyến. Hãy hoàn tất chuyến trước khi tắt nhận chuyến.');
    await db.batch([db.prepare('UPDATE drivers SET online=0 WHERE id=?').bind(d.id), db.prepare('DELETE FROM driver_locations WHERE driver_id=?').bind(d.id),
      db.prepare(`UPDATE booking_offers SET status='cancelled',responded_at=? WHERE driver_id=? AND status='pending'`).bind(sqlTime(now), d.id)]);
    return { online: false as const };
  }
  if (!d.vehicleCategory) throw new DriverError(409, 'NO_CATEGORY', 'GO47 chưa gán loại xe cho bạn. Vui lòng liên hệ điều phối viên.');
  const v = fix ? validateFix(null, fix, now.getTime()) : ({ ok: false, reason: 'coord' } as const);
  if (!v.ok) throw new DriverError(422, 'NO_GPS', v.reason === 'accuracy'
    ? 'Tín hiệu GPS đang yếu. Hãy ra nơi thoáng hơn rồi thử lại.' : 'Chưa lấy được vị trí. Hãy bật định vị cho trình duyệt và thử lại.');
  const ts = sqlTime(now);
  await db.batch([db.prepare('UPDATE drivers SET online=1,last_online_at=? WHERE id=?').bind(ts, d.id), upsertLoc(db, d.id, fix!, await areaOf(db, fix!), ts)]);
  return { online: true as const, mode: 'idle' as Mode, nextMs: PLAN.idle.nextMs };
}

/**
 * Dọn tài xế mất tín hiệu: online nhưng điểm cuối cùng cũ hơn 90 s và không có chuyến → offline.
 * CHỈ đụng tài xế đã từng gửi vị trí (có dòng driver_locations); tài xế do điều phối viên bật online thủ công (không có app) giữ nguyên.
 * Chạy theo yêu cầu (khi tài xế/quản trị mở trang) thay cho báo thức Durable Object.
 */
export async function sweepStale(db: D1Database, now = new Date()) {
  const cutoff = sqlTime(new Date(now.getTime() - STALE_SEC * 1000));
  const noTrip = `NOT EXISTS (SELECT 1 FROM bookings b WHERE b.driver_id=drivers.id AND b.status IN ('assigned','in_progress'))`;
  const r = await run(db,
    `UPDATE drivers SET online=0 WHERE online=1 AND ${noTrip}
       AND EXISTS (SELECT 1 FROM driver_locations l WHERE l.driver_id=drivers.id AND l.updated_at < ?)`, cutoff);
  await run(db, `DELETE FROM driver_locations WHERE updated_at < ? AND driver_id IN (SELECT id FROM drivers WHERE online=0)`, cutoff);
  return r.meta?.changes ?? 0;
}

/* ---------- Chuyến + thu nhập ---------- */
export async function currentTrip(db: D1Database, driverId: number) {
  return first<any>(db,
    `SELECT b.code,b.status,b.service_code,b.pickup_address,b.dropoff_address,b.pickup_lat,b.pickup_lng,b.dropoff_lat,b.dropoff_lng,
            b.distance_km,b.duration_min,b.fare,b.route_polyline,b.pickup_time,b.note,b.arrived_at,b.started_at,c.name customer_name,c.phone customer_phone
     FROM bookings b JOIN customers c ON c.id=b.customer_id
     WHERE b.driver_id=? AND b.status IN ('assigned','in_progress') ORDER BY b.id DESC LIMIT 1`, driverId);
}
export const tripHistory = (db: D1Database, driverId: number, limit = 30) =>
  all<any>(db,
    `SELECT code,status,service_code,pickup_address,dropoff_address,distance_km,fare,updated_at FROM bookings
     WHERE driver_id=? AND status IN ('completed','cancelled') ORDER BY id DESC LIMIT ?`, driverId, limit);

/** Doanh thu cước của chuyến đã hoàn tất (chưa trừ hoa hồng – hệ thống chưa có cấu hình hoa hồng). Ngày tính theo giờ Việt Nam. */
export async function earnings(db: D1Database, driverId: number, now = new Date()) {
  const { today, weekStart, monthStart } = vnDates(now);
  const lower = weekStart < monthStart ? weekStart : monthStart;
  const r = await first<any>(db,
    `SELECT COALESCE(SUM(CASE WHEN d=?1 THEN 1 END),0) tn, COALESCE(SUM(CASE WHEN d=?1 THEN f END),0) ts,
            COALESCE(SUM(CASE WHEN d>=?2 THEN 1 END),0) wn, COALESCE(SUM(CASE WHEN d>=?2 THEN f END),0) ws,
            COALESCE(SUM(CASE WHEN d>=?3 THEN 1 END),0) mn, COALESCE(SUM(CASE WHEN d>=?3 THEN f END),0) ms
     FROM (SELECT date(COALESCE(completed_at,updated_at),'+7 hours') d, COALESCE(fare,0) f FROM bookings WHERE driver_id=?4 AND status='completed') WHERE d>=?5 AND d<=?1`,
    today, weekStart, monthStart, driverId, lower);
  return { today: { trips: r.tn, amount: r.ts }, week: { trips: r.wn, amount: r.ws }, month: { trips: r.mn, amount: r.ms } };
}

/* ---------- Cổng vào API ---------- */
const fail = (status: number, code: string, message: string, extra: object = {}) => json({ ok: false, code, message, ...extra }, status);
/** Dùng đầu mỗi API tài xế. Trả về hồ sơ tài xế hoặc Response lỗi sẵn sàng trả về. */
export async function requireDriver(locals: App.Locals, opts: { verified?: boolean } = {}): Promise<{ driver: DriverCtx } | { error: Response }> {
  if (!locals.account) return { error: fail(401, 'LOGIN', 'Vui lòng đăng nhập để dùng ứng dụng tài xế.') };
  let driver: DriverCtx | null;
  try { driver = await getDriverByAccount(locals.runtime.env.DB, locals.account.id); }
  catch (e) {
    console.error('[driver]', (e as Error).message);
    return { error: fail(503, 'SCHEMA', 'Hệ thống chưa cập nhật cơ sở dữ liệu. Hãy chạy migration ở Admin → Hệ thống → Cơ sở dữ liệu.') };
  }
  if (!driver) return { error: fail(403, 'NO_DRIVER', 'Tài khoản này chưa có hồ sơ tài xế. Hãy đăng ký đối tác tài xế.') };
  if (opts.verified !== false && driver.status !== 'verified')
    return { error: fail(403, 'NOT_VERIFIED', driver.status === 'pending' ? 'Hồ sơ tài xế đang chờ duyệt.' : 'Hồ sơ tài xế không được phép hoạt động.', { status: driver.status }) };
  return { driver };
}
export { fail as driverFail };
