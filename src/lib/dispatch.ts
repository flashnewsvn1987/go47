/**
 * Phase 3 – Tự động tìm tài xế và chào chuyến lần lượt.
 *
 * Luồng: đơn ride có tọa độ → startDispatch() đặt dispatch_status='searching' → dispatchTick() chọn tài xế phù hợp nhất
 * (lọc SQL theo hộp bao + loại xe + online + vị trí mới + không bận, rồi xếp theo ETA đường bộ) và chào MỘT tài xế trong OFFER_TTL_S giây.
 * Từ chối/hết hạn → chào người kế tiếp. Chấp nhận = MỘT câu UPDATE có điều kiện nên không thể có hai tài xế cùng nhận một đơn,
 * và chỉ mục uq_driver_one_active_booking bảo đảm một tài xế không nhận hai chuyến.
 *
 * Không dùng Durable Object/cron: dispatchTick() được kích hoạt khi (a) khách đang xem đơn tải lại trạng thái, (b) tài xế gửi vị trí/hỏi chuyến,
 * (c) quản trị mở trang. Mọi hàm nhận `now` để kiểm thử được theo giờ giả.
 */
import { all, first, run } from './db';
import { bboxAround, haversineM, type LatLng } from './geo';
import { getMatrix, type MapEnv } from './map/service';
import { DriverError, parseSqlTime, sqlTime, STALE_SEC, type DriverCtx } from './driver';
import { evStmt, HIST, notifyStmt, type Actor } from './booking-log';

/* ---------- Hằng số quy tắc ---------- */
export const OFFER_TTL_S = 20;          // mỗi tài xế có 20 giây để nhận
export const SEARCH_WINDOW_S = 180;     // tìm tối đa 3 phút rồi báo "chưa có tài xế"
export const MAX_OFFERS = 8;            // tối đa 8 lời chào cho một lượt tìm
export const MAX_CANDIDATES = 10;       // số ứng viên gửi đi tính ETA đường bộ (OSRM)
export const MAX_ETA_MIN = 30;          // tài xế xa hơn 30 phút không được chào
export const MISS_LIMIT = 3;            // bỏ lỡ liên tiếp 3 lời chào → tự chuyển offline
/** Bán kính tìm tăng dần theo thời gian tìm (km). */
export const radiusKm = (elapsedS: number) => (elapsedS < 60 ? 6 : elapsedS < 120 ? 10 : 15);

export interface Candidate { id: number; name: string; rating: number | null; misses: number; etaMin: number; km: number }

/** Thứ tự ưu tiên: ETA ngắn nhất; hòa thì đánh giá cao hơn; hòa nữa thì ít từ chối/bỏ lỡ trong 24 giờ hơn. */
export const byPriority = (a: Candidate, b: Candidate) =>
  a.etaMin - b.etaMin || (b.rating ?? 0) - (a.rating ?? 0) || a.misses - b.misses || a.id - b.id;

/** Tự điều phối bật hay tắt (Admin → Điều phối). Mặc định bật. */
export async function dispatchEnabled(db: D1Database) {
  try { return (await first<{ value: string }>(db, `SELECT value FROM settings WHERE key='dispatch.auto'`))?.value !== '0'; } catch { return true; }
}

/* ---------- Tìm ứng viên ---------- */
export async function findCandidates(db: D1Database, env: MapEnv, pickup: LatLng, category: string, bookingId: number, rKm: number, now: Date): Promise<Candidate[]> {
  const bb = bboxAround(pickup, rKm);
  const fresh = sqlTime(new Date(now.getTime() - STALE_SEC * 1000)), day = sqlTime(new Date(now.getTime() - 24 * 3600_000));
  const rows = await all<any>(db,
    `SELECT d.id,d.name,d.rating,l.lat,l.lng,
        (SELECT COUNT(*) FROM booking_offers m WHERE m.driver_id=d.id AND m.status IN ('declined','expired') AND m.offered_at>=?) misses
     FROM driver_locations l JOIN drivers d ON d.id=l.driver_id
     WHERE d.online=1 AND d.status='verified' AND d.vehicle_category=? AND l.updated_at>=?
       AND l.lat BETWEEN ? AND ? AND l.lng BETWEEN ? AND ?
       AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.driver_id=d.id AND b.status IN ('assigned','in_progress'))
       AND NOT EXISTS (SELECT 1 FROM booking_offers o WHERE o.driver_id=d.id AND (o.status='pending' OR o.booking_id=?))`,
    day, category, fresh, bb.minLat, bb.maxLat, bb.minLng, bb.maxLng, bookingId);
  if (!rows.length) return [];
  const near = rows.map((r) => ({ r, m: haversineM(pickup, r) })).sort((a, b) => a.m - b.m).slice(0, MAX_CANDIDATES).map((x) => x.r);
  const mx = await getMatrix(env, pickup, near.map((r) => ({ lat: r.lat, lng: r.lng })));    // ETA đường bộ; lỗi nhà cung cấp → ước tính
  const out: Candidate[] = [];
  near.forEach((r, i) => {
    const eta = mx.durationsMin[i], km = mx.distancesKm[i];
    if (eta == null || km == null || eta > MAX_ETA_MIN) return;
    out.push({ id: r.id, name: r.name, rating: r.rating ?? null, misses: r.misses ?? 0, etaMin: eta, km });
  });
  return out.sort(byPriority);
}

/* ---------- Bắt đầu / dừng ---------- */
export type StartResult = { started: true; already?: boolean } | { started: false; reason: 'not_found' | 'not_ride' | 'not_open' | 'no_coords' | 'no_category' | 'disabled' | 'scheduled' };

/**
 * Đặt đơn vào chế độ tự tìm tài xế. `force` (quản trị bấm tay) bỏ qua công tắc tự điều phối và đơn hẹn giờ.
 * Đơn có giờ đón hẹn trước (pickup_time) KHÔNG tự điều phối: nhân viên xử lý.
 */
export async function startDispatch(db: D1Database, env: MapEnv, code: string, opts: { force?: boolean; actor?: Actor; actorId?: number | null } = {}, now = new Date()): Promise<StartResult> {
  const b = await first<any>(db, `SELECT id,status,service_code,driver_id,pickup_lat,vehicle_category,pickup_time,dispatch_status FROM bookings WHERE code=?`, code);
  if (!b) return { started: false, reason: 'not_found' };
  if (b.service_code !== 'ride') return { started: false, reason: 'not_ride' };
  if (b.driver_id || !['new', 'confirmed'].includes(b.status)) return { started: false, reason: 'not_open' };
  if (b.pickup_lat == null) return { started: false, reason: 'no_coords' };
  if (!b.vehicle_category) return { started: false, reason: 'no_category' };
  if (!opts.force) {
    if (!(await dispatchEnabled(db))) return { started: false, reason: 'disabled' };
    if (b.pickup_time) return { started: false, reason: 'scheduled' };
  }
  if (b.dispatch_status === 'searching') return { started: true, already: true };
  const ts = sqlTime(now), actor = opts.actor ?? 'system';
  const r = await run(db,
    `UPDATE bookings SET dispatch_status='searching',dispatch_started_at=?,status='confirmed',updated_at=?,${HIST}
     WHERE id=? AND driver_id IS NULL AND status IN ('new','confirmed') AND COALESCE(dispatch_status,'')<>'searching'`,
    ts, ts, now.toISOString(), 'GO47 bắt đầu tìm tài xế gần bạn', b.id);
  if (!r.meta?.changes) return { started: true, already: true };
  await db.batch([
    db.prepare(`DELETE FROM booking_offers WHERE booking_id=? AND status IN ('expired','cancelled')`).bind(b.id),   // cho phép chào lại tài xế đã bỏ lỡ ở lượt trước
    evStmt(db, b.id, actor, opts.actorId ?? null, 'dispatch_started', b.status, 'confirmed', { force: !!opts.force }, ts),
  ]);
  await dispatchTick(db, env, now, b.id);
  return { started: true };
}

/** Dừng tự tìm (nhân viên sẽ xử lý tay). Hủy lời chào đang chờ. */
export async function stopDispatch(db: D1Database, bookingId: number, actor: Actor, actorId: number | null, now = new Date()) {
  const ts = sqlTime(now);
  const r = await run(db, `UPDATE bookings SET dispatch_status='stopped',updated_at=?,${HIST} WHERE id=? AND dispatch_status='searching'`, ts, now.toISOString(), 'Dừng tự tìm tài xế', bookingId);
  if (!r.meta?.changes) return false;
  await db.batch([
    db.prepare(`UPDATE booking_offers SET status='cancelled',responded_at=? WHERE booking_id=? AND status='pending'`).bind(ts, bookingId),
    evStmt(db, bookingId, actor, actorId, 'dispatch_stopped', null, null, null, ts),
  ]);
  return true;
}

/* ---------- Vòng điều phối ---------- */
export interface TickResult { expired: number; offered: number; exhausted: number }

/** Một bước điều phối: hết hạn lời chào cũ, hủy lời chào không còn hợp lệ, chào người kế tiếp cho các đơn đang tìm. An toàn khi gọi đồng thời. */
export async function dispatchTick(db: D1Database, env: MapEnv, now = new Date(), onlyBookingId?: number): Promise<TickResult> {
  const ts = sqlTime(now), res: TickResult = { expired: 0, offered: 0, exhausted: 0 };

  // a) Lời chào quá hạn → expired; ghi nhật ký; bỏ lỡ liên tiếp → offline
  const gone = await all<{ booking_id: number; driver_id: number }>(db,
    `UPDATE booking_offers SET status='expired',responded_at=? WHERE status='pending' AND expires_at<=? RETURNING booking_id,driver_id`, ts, ts);
  if (gone.length) {
    res.expired = gone.length;
    await db.batch(gone.map((g) => evStmt(db, g.booking_id, 'system', g.driver_id, 'offer_expired', null, null, null, ts)));
    for (const id of new Set(gone.map((g) => g.driver_id))) await autoOfflineIfMissing(db, id);
  }

  // b) Lời chào không còn ý nghĩa (đơn không còn tìm / tài xế đã offline hoặc bị khóa) → cancelled
  await run(db,
    `UPDATE booking_offers SET status='cancelled',responded_at=? WHERE status='pending' AND (
       booking_id NOT IN (SELECT id FROM bookings WHERE dispatch_status='searching' AND driver_id IS NULL AND status IN ('new','confirmed'))
       OR NOT EXISTS (SELECT 1 FROM drivers d WHERE d.id=booking_offers.driver_id AND d.online=1 AND d.status='verified'))`, ts);

  // c) Đơn đang tìm mà chưa có lời chào còn hiệu lực
  const todo = await all<any>(db,
    `SELECT b.id,b.code,b.vehicle_category,b.pickup_lat,b.pickup_lng,COALESCE(b.dispatch_started_at,b.created_at) started,
        (SELECT COUNT(*) FROM booking_offers o WHERE o.booking_id=b.id AND o.offered_at>=COALESCE(b.dispatch_started_at,b.created_at)) offers
     FROM bookings b
     WHERE b.dispatch_status='searching' AND b.driver_id IS NULL AND b.status IN ('new','confirmed')
       AND NOT EXISTS (SELECT 1 FROM booking_offers o WHERE o.booking_id=b.id AND o.status='pending')
       ${onlyBookingId ? 'AND b.id=?' : ''} ORDER BY b.id LIMIT 5`, ...(onlyBookingId ? [onlyBookingId] : []));
  for (const b of todo) {
    const out = await offerNext(db, env, b, now);
    if (out === 'offered') res.offered++; else if (out === 'exhausted') res.exhausted++;
  }
  return res;
}

async function autoOfflineIfMissing(db: D1Database, driverId: number) {
  const last = await all<{ status: string }>(db, `SELECT status FROM booking_offers WHERE driver_id=? AND status IN ('accepted','declined','expired') ORDER BY id DESC LIMIT ?`, driverId, MISS_LIMIT);
  if (last.length < MISS_LIMIT || !last.every((x) => x.status === 'expired')) return;
  await db.batch([
    db.prepare(`UPDATE drivers SET online=0 WHERE id=? AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.driver_id=drivers.id AND b.status IN ('assigned','in_progress'))`).bind(driverId),
    db.prepare(`DELETE FROM driver_locations WHERE driver_id=? AND driver_id IN (SELECT id FROM drivers WHERE online=0)`).bind(driverId),
  ]);
}

type Open = { id: number; code: string; vehicle_category: string; pickup_lat: number; pickup_lng: number; started: string; offers: number };
async function offerNext(db: D1Database, env: MapEnv, b: Open, now: Date): Promise<'offered' | 'waiting' | 'exhausted'> {
  const elapsed = Math.max(0, (now.getTime() - parseSqlTime(b.started)) / 1000);
  if (b.offers >= MAX_OFFERS || elapsed > SEARCH_WINDOW_S) { await exhaust(db, b, now); return 'exhausted'; }
  const list = await findCandidates(db, env, { lat: b.pickup_lat, lng: b.pickup_lng }, b.vehicle_category, b.id, radiusKm(elapsed), now);
  if (!list.length) return 'waiting';                        // chưa có ai phù hợp: giữ trạng thái tìm, thử lại ở lần sau (tài xế có thể vừa bật online)
  const c = list[0], ts = sqlTime(now), exp = sqlTime(new Date(now.getTime() + OFFER_TTL_S * 1000));
  try {
    await db.batch([
      db.prepare(`INSERT INTO booking_offers (booking_id,driver_id,rank,eta_min,distance_km,status,offered_at,expires_at) VALUES (?,?,?,?,?,'pending',?,?)`)
        .bind(b.id, c.id, b.offers + 1, c.etaMin, c.km, ts, exp),
      evStmt(db, b.id, 'system', c.id, 'offered', null, null, { rank: b.offers + 1, etaMin: c.etaMin, km: c.km, candidates: list.length }, ts),
    ]);
    return 'offered';
  } catch (e) {
    // Hai bước điều phối chạy đồng thời: chỉ mục uq_offer_one_pending cho một bên thắng; bên thua không làm gì
    if (/UNIQUE/i.test((e as Error).message)) return 'waiting';
    throw e;
  }
}

async function exhaust(db: D1Database, b: { id: number; code: string }, now: Date) {
  const ts = sqlTime(now);
  const r = await run(db, `UPDATE bookings SET dispatch_status='exhausted',updated_at=?,${HIST} WHERE id=? AND dispatch_status='searching' AND driver_id IS NULL`,
    ts, now.toISOString(), 'Chưa tìm được tài xế phù hợp', b.id);
  if (!r.meta?.changes) return;
  await db.batch([
    evStmt(db, b.id, 'system', null, 'dispatch_exhausted', null, null, null, ts),
    notifyStmt(db, `Đơn ${b.code} chưa có tài xế nhận`, 'Hệ thống đã hết tài xế phù hợp. Hãy gán tay hoặc gọi khách.'),
  ]);
}

/** Điều phối tất cả đơn đang tìm (giới hạn 5 đơn/lần). Có bộ hãm trong bộ nhớ để nhiều yêu cầu cùng lúc không chạy lặp. */
let lastTick = 0;
export async function dispatchTickThrottled(db: D1Database, env: MapEnv, minGapMs = 3000, now = new Date()) {
  const t = Date.now();
  if (t - lastTick < minGapMs) return null;
  lastTick = t;
  return dispatchTick(db, env, now);
}

/* ---------- Phía tài xế: xem / nhận / từ chối ---------- */
export interface OfferView {
  id: number; code: string; secondsLeft: number; etaMin: number | null; pickupKm: number | null;
  pickupAddress: string | null; dropoffAddress: string | null; tripKm: number | null; durationMin: number | null; fare: number | null; note: string | null;
  pickup: LatLng | null; dropoff: LatLng | null; polyline?: string | null;
}
/** Lời chào đang chờ của tài xế. `light` = bỏ đường đi (client đã có) để mỗi lần hỏi nhẹ. */
export async function getPendingOffer(db: D1Database, driverId: number, now = new Date(), light = false): Promise<OfferView | null> {
  const r = await first<any>(db,
    `SELECT o.id,o.eta_min,o.distance_km pickup_km,o.expires_at,b.code,b.pickup_address,b.dropoff_address,b.pickup_lat,b.pickup_lng,b.dropoff_lat,b.dropoff_lng,
        b.distance_km trip_km,b.duration_min,b.fare,b.route_polyline,b.note
     FROM booking_offers o JOIN bookings b ON b.id=o.booking_id
     WHERE o.driver_id=? AND o.status='pending' AND o.expires_at>? ORDER BY o.id DESC LIMIT 1`, driverId, sqlTime(now));
  if (!r) return null;
  const left = Math.max(1, Math.ceil((parseSqlTime(r.expires_at) - now.getTime()) / 1000));
  return {
    id: r.id, code: r.code, secondsLeft: left, etaMin: r.eta_min ?? null, pickupKm: r.pickup_km ?? null,
    pickupAddress: r.pickup_address, dropoffAddress: r.dropoff_address, tripKm: r.trip_km ?? null, durationMin: r.duration_min ?? null, fare: r.fare ?? null, note: r.note ?? null,
    pickup: r.pickup_lat != null ? { lat: r.pickup_lat, lng: r.pickup_lng } : null, dropoff: r.dropoff_lat != null ? { lat: r.dropoff_lat, lng: r.dropoff_lng } : null,
    ...(light ? {} : { polyline: r.route_polyline ?? null }),
  };
}

/**
 * Tài xế nhận hoặc từ chối. Nhận = một câu UPDATE có điều kiện (đơn còn trống + lời chào còn hiệu lực + đúng tài xế).
 * Không thành công ⇒ OFFER_GONE (hết hạn, đã giao người khác, hoặc nhân viên đã gán/hủy).
 */
export async function respondOffer(db: D1Database, env: MapEnv, d: DriverCtx, offerId: number, accept: boolean, now = new Date()) {
  if (d.status !== 'verified') throw new DriverError(403, 'NOT_VERIFIED', 'Hồ sơ tài xế chưa được duyệt hoặc đang bị khóa.');
  const o = await first<{ booking_id: number; status: string }>(db, 'SELECT booking_id,status FROM booking_offers WHERE id=? AND driver_id=?', offerId, d.id);
  if (!o) throw new DriverError(404, 'OFFER_GONE', 'Không tìm thấy lời chào chuyến này.');
  const ts = sqlTime(now), iso = now.toISOString();

  if (!accept) {
    const r = await run(db, `UPDATE booking_offers SET status='declined',responded_at=? WHERE id=? AND driver_id=? AND status='pending'`, ts, offerId, d.id);
    if (r.meta?.changes) {
      await run(db, `INSERT INTO booking_events (booking_id,actor_type,actor_id,event,created_at) VALUES (?,'driver',?,'declined',?)`, o.booking_id, d.id, ts);
      await dispatchTick(db, env, now, o.booking_id);        // chào ngay người kế tiếp, khách không phải đợi
    }
    return { accepted: false as const };
  }

  let r;
  try {
    r = await run(db,
      `UPDATE bookings SET driver_id=?,status='assigned',dispatch_status='assigned',arrived_at=NULL,updated_at=?,${HIST}
       WHERE id=? AND driver_id IS NULL AND status IN ('new','confirmed')
         AND EXISTS (SELECT 1 FROM booking_offers o WHERE o.id=? AND o.driver_id=? AND o.booking_id=bookings.id AND o.status='pending' AND o.expires_at>?)`,
      d.id, ts, iso, `Tài xế ${d.name} đã nhận chuyến`, o.booking_id, offerId, d.id, ts);
  } catch (e) {
    if (/UNIQUE/i.test((e as Error).message)) throw new DriverError(409, 'HAS_TRIP', 'Bạn đang có một chuyến khác. Hãy hoàn tất trước khi nhận chuyến mới.');
    throw e;
  }
  if (!r.meta?.changes) throw new DriverError(409, 'OFFER_GONE', 'Chuyến đã hết hạn hoặc đã có người nhận.');
  await db.batch([
    db.prepare(`UPDATE booking_offers SET status='accepted',responded_at=? WHERE id=? AND status='pending'`).bind(ts, offerId),
    evStmt(db, o.booking_id, 'driver', d.id, 'accepted', null, 'assigned', null, ts),
  ]);
  return { accepted: true as const };
}

/* ---------- Phía nhân viên: gán tay ---------- */
/** Gán tài xế thủ công (ghi đè kể cả khi đơn đang được chào). Cùng cơ chế chống trùng chuyến ở tầng dữ liệu. */
export async function assignManual(db: D1Database, bookingId: number, driverId: number, staff: { id: number; name: string }, now = new Date()): Promise<{ ok: true } | { ok: false; message: string }> {
  const dr = await first<{ name: string }>(db, `SELECT name FROM drivers WHERE id=? AND status='verified'`, driverId);
  if (!dr) return { ok: false, message: 'Chỉ gán được tài xế đã xác minh.' };
  const ts = sqlTime(now);
  try {
    const r = await run(db,
      `UPDATE bookings SET driver_id=?,status='assigned',dispatch_status='manual',arrived_at=NULL,updated_at=?,${HIST}
       WHERE id=? AND status IN ('new','confirmed','assigned')`, driverId, ts, now.toISOString(), `${staff.name} gán tài xế ${dr.name}`, bookingId);
    if (!r.meta?.changes) return { ok: false, message: 'Đơn không còn ở trạng thái có thể gán tài xế.' };
  } catch (e) {
    if (/UNIQUE/i.test((e as Error).message)) return { ok: false, message: 'Tài xế này đang có một chuyến khác.' };
    throw e;
  }
  await db.batch([
    db.prepare(`UPDATE booking_offers SET status='cancelled',responded_at=? WHERE booking_id=? AND status='pending'`).bind(ts, bookingId),
    evStmt(db, bookingId, 'staff', staff.id, 'assigned_manual', null, 'assigned', { driverId }, ts),
  ]);
  return { ok: true };
}
