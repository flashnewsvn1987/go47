/**
 * Phase 4 – Vòng đời chuyến + theo dõi trực tiếp.
 *
 *   assigned ──(tài xế: Đã đến, arrived_at)──► assigned+arrived ──(Bắt đầu)──► in_progress ──(Hoàn thành)──► completed
 *   Hủy: khách (trước khi bắt đầu) · tài xế (trước khi bắt đầu → đơn quay lại tìm tài xế khác) · nhân viên (mọi lúc)
 *
 * Mọi chuyển trạng thái là MỘT câu UPDATE có điều kiện (đúng tài xế + đúng trạng thái trước đó) nên thao tác trùng/đua nhau không làm hỏng dữ liệu,
 * và chỉ tài xế của đơn mới đổi được. Máy chủ kiểm tra vị trí (GPS) cho "Đã đến" và "Hoàn thành" để tránh bấm nhầm hoặc gian lận.
 */
import { z } from 'zod';
import { all, first, run } from './db';
import { haversineM, inVietnam, isCoord, type LatLng } from './geo';
import { DriverError, parseSqlTime, sqlTime, type DriverCtx, type Fix } from './driver';
import { dispatchEnabled, dispatchTick, SEARCH_WINDOW_S, startDispatch } from './dispatch';
import { evStmt, HIST, notifyStmt } from './booking-log';
import type { MapEnv } from './map/service';

export const ARRIVE_RADIUS_M = 300;     // chỉ bấm "Đã đến" khi cách điểm đón ≤ 300 m
export const COMPLETE_FAR_M = 800;      // kết thúc khi còn cách điểm đến > 800 m cần xác nhận thêm (force)
export const LOC_FRESH_S = 120;         // vị trí lưu trên máy chủ chỉ tin nếu mới trong 2 phút
const AVG_KMH = 25, DETOUR = 1.35;

export type TripAction = 'arrive' | 'start' | 'complete' | 'cancel';

/** Khóa tra đơn của khách: mã đơn + số điện thoại đã dùng khi đặt. */
export const trackSchema = z.object({ code: z.string().trim().toUpperCase().min(6).max(20), phone: z.string().trim().min(9).max(16) });

interface TripRow { id: number; code: string; status: 'assigned' | 'in_progress'; arrived_at: string | null; pickup_lat: number | null; pickup_lng: number | null; dropoff_lat: number | null; dropoff_lng: number | null; fare: number | null }
const tripOf = (db: D1Database, driverId: number) =>
  first<TripRow>(db, `SELECT id,code,status,arrived_at,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,fare FROM bookings WHERE driver_id=? AND status IN ('assigned','in_progress') ORDER BY id DESC LIMIT 1`, driverId);

/** Vị trí tài xế dùng để kiểm tra: ưu tiên điểm GPS client gửi kèm (hợp lệ), nếu không thì điểm lưu gần nhất (còn mới). */
async function whereIs(db: D1Database, driverId: number, fix: Fix | null | undefined, now: Date): Promise<LatLng | null> {
  if (fix && isCoord(fix) && inVietnam(fix) && !(typeof fix.accuracy === 'number' && fix.accuracy > 200)) return { lat: fix.lat, lng: fix.lng };
  const l = await first<{ lat: number; lng: number; updated_at: string }>(db, 'SELECT lat,lng,updated_at FROM driver_locations WHERE driver_id=?', driverId);
  return l && now.getTime() - parseSqlTime(l.updated_at) <= LOC_FRESH_S * 1000 ? { lat: l.lat, lng: l.lng } : null;
}

export interface ActionOpts { fix?: Fix | null; force?: boolean; reason?: string }

/** Tài xế bấm Đã đến / Bắt đầu / Hoàn thành / Hủy. Lặp lại thao tác đã xong trả về `already: true` thay vì lỗi. */
export async function driverTripAction(db: D1Database, env: MapEnv, d: DriverCtx, action: TripAction, opts: ActionOpts = {}, now = new Date()) {
  if (d.status !== 'verified') throw new DriverError(403, 'NOT_VERIFIED', 'Hồ sơ tài xế chưa được duyệt hoặc đang bị khóa.');
  const t = await tripOf(db, d.id);
  if (!t) throw new DriverError(404, 'NO_TRIP', 'Bạn không có chuyến nào đang thực hiện.');
  const ts = sqlTime(now), iso = now.toISOString();
  const stale = () => new DriverError(409, 'BAD_STATE', 'Trạng thái chuyến đã thay đổi. Hãy tải lại.');

  if (action === 'arrive') {
    if (t.status === 'in_progress' || t.arrived_at) return { status: t.status, arrived: true, already: true };
    if (t.pickup_lat != null && t.pickup_lng != null) {
      const p = await whereIs(db, d.id, opts.fix, now);
      if (!p) throw new DriverError(422, 'NO_GPS', 'Chưa lấy được vị trí GPS mới. Hãy bật định vị rồi thử lại.');
      const m = Math.round(haversineM(p, { lat: t.pickup_lat, lng: t.pickup_lng }));
      if (m > ARRIVE_RADIUS_M) throw new DriverError(422, 'TOO_FAR', `Bạn còn cách điểm đón khoảng ${m >= 1000 ? (m / 1000).toFixed(1) + ' km' : m + ' m'}. Hãy đến gần hơn rồi bấm lại.`, { distanceM: m });
    }
    const r = await run(db, `UPDATE bookings SET arrived_at=?,updated_at=?,${HIST} WHERE id=? AND driver_id=? AND status='assigned' AND arrived_at IS NULL`, ts, ts, iso, 'Tài xế đã đến điểm đón', t.id, d.id);
    if (!r.meta?.changes) throw stale();
    await evStmt(db, t.id, 'driver', d.id, 'arrived', 'assigned', 'assigned', null, ts).run();
    return { status: 'assigned' as const, arrived: true };
  }

  if (action === 'start') {
    if (t.status === 'in_progress') return { status: 'in_progress' as const, already: true };
    if (!t.arrived_at) throw new DriverError(409, 'NOT_ARRIVED', 'Hãy bấm “Đã đến điểm đón” trước khi bắt đầu chuyến.');
    const r = await run(db, `UPDATE bookings SET status='in_progress',started_at=?,updated_at=?,${HIST} WHERE id=? AND driver_id=? AND status='assigned' AND arrived_at IS NOT NULL`,
      ts, ts, iso, 'Chuyến bắt đầu', t.id, d.id);
    if (!r.meta?.changes) throw stale();
    await evStmt(db, t.id, 'driver', d.id, 'started', 'assigned', 'in_progress', null, ts).run();
    return { status: 'in_progress' as const };
  }

  if (action === 'complete') {
    if (t.status !== 'in_progress') throw new DriverError(409, 'NOT_STARTED', 'Chuyến chưa bắt đầu nên chưa thể hoàn thành.');
    let remainM: number | null = null;
    if (t.dropoff_lat != null && t.dropoff_lng != null) {
      const p = await whereIs(db, d.id, opts.fix, now);
      if (p) remainM = Math.round(haversineM(p, { lat: t.dropoff_lat, lng: t.dropoff_lng }));
      if (remainM != null && remainM > COMPLETE_FAR_M && !opts.force)
        throw new DriverError(409, 'FAR_FROM_DROPOFF', `Bạn còn cách điểm đến khoảng ${(remainM / 1000).toFixed(1)} km. Xác nhận kết thúc chuyến sớm?`, { distanceM: remainM });
    }
    // Hoàn thành + ghi nhận thu tiền mặt + nhật ký trong MỘT batch nguyên tử; các câu sau chỉ có hiệu lực nếu câu đầu đã thắng.
    const res = await db.batch([
      db.prepare(`UPDATE bookings SET status='completed',completed_at=?,updated_at=?,${HIST} WHERE id=? AND driver_id=? AND status='in_progress'`).bind(ts, ts, iso, 'Chuyến hoàn thành', t.id, d.id),
      db.prepare(`INSERT INTO transactions (booking_id,type,amount,method,status) SELECT id,'payment',COALESCE(fare,0),'cash','paid' FROM bookings
        WHERE id=? AND driver_id=? AND status='completed' AND completed_at=? AND fare IS NOT NULL AND NOT EXISTS (SELECT 1 FROM transactions WHERE booking_id=bookings.id AND type='payment')`).bind(t.id, d.id, ts),
      db.prepare(`INSERT INTO booking_events (booking_id,actor_type,actor_id,event,from_status,to_status,detail,created_at)
        SELECT ?,'driver',?,'completed','in_progress','completed',?,? WHERE EXISTS (SELECT 1 FROM bookings WHERE id=? AND status='completed' AND completed_at=?)
        AND NOT EXISTS (SELECT 1 FROM booking_events WHERE booking_id=? AND event='completed')`)
        .bind(t.id, d.id, JSON.stringify({ remainM, forced: !!opts.force && remainM != null && remainM > COMPLETE_FAR_M }), ts, t.id, ts, t.id),
    ]);
    if (!(res as any)?.[0]?.meta?.changes) throw stale();
    return { status: 'completed' as const, fare: t.fare };
  }

  // cancel (tài xế): chỉ trước khi bắt đầu chở khách; đơn quay lại hàng chờ để tìm tài xế khác
  if (t.status !== 'assigned') throw new DriverError(409, 'IN_PROGRESS', 'Chuyến đang chạy nên không thể hủy trên ứng dụng. Hãy liên hệ điều phối viên.');
  const auto = await dispatchEnabled(db), reason = (opts.reason ?? '').trim().slice(0, 200) || null;
  const r = await run(db,
    `UPDATE bookings SET driver_id=NULL,status='confirmed',arrived_at=NULL,dispatch_status=?,dispatch_started_at=?,updated_at=?,${HIST}
     WHERE id=? AND driver_id=? AND status='assigned'`, auto ? 'searching' : 'exhausted', ts, ts, iso, `Tài xế ${d.name} hủy nhận chuyến${reason ? `: ${reason}` : ''}`, t.id, d.id);
  if (!r.meta?.changes) throw stale();
  await db.batch([
    evStmt(db, t.id, 'driver', d.id, 'driver_cancelled', 'assigned', 'confirmed', { reason }, ts),
    notifyStmt(db, `Tài xế hủy chuyến ${t.code}`, auto ? 'Hệ thống đang tìm tài xế khác cho khách.' : 'Tự điều phối đang tắt: hãy gán tài xế khác.'),
  ]);
  if (auto) await dispatchTick(db, env, now, t.id);
  return { status: 'released' as const };
}

/* ---------- Khách ---------- */
const ownBooking = (db: D1Database, code: string, phone: string) =>
  first<{ id: number; status: string; service_code: string; dispatch_status: string | null }>(db,
    `SELECT b.id,b.status,b.service_code,b.dispatch_status FROM bookings b JOIN customers c ON c.id=b.customer_id WHERE b.code=? AND c.phone=?`, code, phone);

/** Khách hủy chuyến. Chỉ trước khi bắt đầu. Tài xế đang được gán sẽ thấy chuyến biến mất ở lần hỏi kế tiếp. */
export async function customerCancel(db: D1Database, code: string, phone: string, reason?: string, now = new Date()) {
  const b = await ownBooking(db, code, phone);
  if (!b) throw new DriverError(404, 'NOT_FOUND', 'Không tìm thấy đơn. Hãy kiểm tra mã đơn và số điện thoại.');
  if (b.status === 'cancelled') return { already: true };
  if (b.status === 'completed') throw new DriverError(409, 'DONE', 'Chuyến đã hoàn thành.');
  if (b.status === 'in_progress') throw new DriverError(409, 'IN_PROGRESS', 'Chuyến đang chạy nên không thể hủy trên ứng dụng. Vui lòng trao đổi với tài xế hoặc gọi GO47.');
  const ts = sqlTime(now), why = (reason ?? '').trim().slice(0, 200) || null;
  const r = await run(db,
    `UPDATE bookings SET status='cancelled',cancelled_by='customer',cancel_reason=?,dispatch_status=CASE WHEN dispatch_status='searching' THEN 'stopped' ELSE dispatch_status END,updated_at=?,${HIST}
     WHERE id=? AND status IN ('new','confirmed','assigned')`, why, ts, now.toISOString(), `Khách hủy chuyến${why ? `: ${why}` : ''}`, b.id);
  if (!r.meta?.changes) throw new DriverError(409, 'BAD_STATE', 'Trạng thái đơn đã thay đổi. Hãy tải lại.');
  await db.batch([
    db.prepare(`UPDATE booking_offers SET status='cancelled',responded_at=? WHERE booking_id=? AND status='pending'`).bind(ts, b.id),
    evStmt(db, b.id, 'customer', null, 'cancelled', b.status, 'cancelled', { reason: why }, ts),
    notifyStmt(db, `Khách hủy đơn ${code}`, why ?? 'Không nêu lý do'),
  ]);
  return { already: false };
}

/** Khách bấm "Tìm lại" khi hệ thống báo chưa có tài xế. Chỉ áp dụng cho đơn đang ở trạng thái exhausted. */
export async function customerRetry(db: D1Database, env: MapEnv, code: string, phone: string, now = new Date()) {
  const b = await ownBooking(db, code, phone);
  if (!b) throw new DriverError(404, 'NOT_FOUND', 'Không tìm thấy đơn. Hãy kiểm tra mã đơn và số điện thoại.');
  if (b.dispatch_status === 'searching') return { already: true };
  if (b.dispatch_status !== 'exhausted' || !['new', 'confirmed'].includes(b.status))
    throw new DriverError(409, 'BAD_STATE', 'Đơn này hiện không thể tìm lại. Vui lòng gọi GO47.');
  const r = await startDispatch(db, env, code, { actor: 'customer' }, now);
  if (!r.started) throw new DriverError(409, 'NOT_STARTED', r.reason === 'disabled' ? 'Hệ thống tự tìm tài xế đang tạm tắt. Vui lòng gọi GO47.' : 'Chưa thể tìm lại lúc này. Vui lòng gọi GO47.');
  return { already: false };
}

/* ---------- Nhân viên (trang Đơn và điều phối) ---------- */
export const STAFF_FLOW: Record<string, string[]> = { new: ['confirmed', 'cancelled'], confirmed: ['assigned', 'cancelled'], assigned: ['in_progress', 'cancelled'], in_progress: ['completed', 'cancelled'], completed: [], cancelled: [] };

/** Nhân viên đổi trạng thái đơn: cùng quy tắc cũ, thêm mốc thời gian, nhật ký bất biến, hủy lời chào đang chờ và ghi thu tiền mặt khi hoàn tất. */
export async function staffTransition(db: D1Database, bookingId: number, to: string, staff: { id: number; name: string }, label: string, now = new Date()): Promise<{ ok: true } | { ok: false; message: string }> {
  const b = await first<{ status: string }>(db, 'SELECT status FROM bookings WHERE id=?', bookingId);
  if (!b) return { ok: false, message: 'Không tìm thấy đơn.' };
  if (!STAFF_FLOW[b.status]?.includes(to)) return { ok: false, message: 'Không thể chuyển đơn sang trạng thái này.' };
  const ts = sqlTime(now);
  const extra = to === 'in_progress' ? ',started_at=COALESCE(started_at,?)' : to === 'completed' ? ',completed_at=?' : to === 'cancelled' ? ",cancelled_by='staff',cancel_reason=?" : '';
  const extraBind = to === 'in_progress' || to === 'completed' ? [ts] : to === 'cancelled' ? ['Nhân viên hủy'] : [];
  const stmts = [
    db.prepare(`UPDATE bookings SET status=?,updated_at=?,dispatch_status=CASE WHEN dispatch_status='searching' THEN 'stopped' ELSE dispatch_status END${extra},${HIST} WHERE id=? AND status=?`)
      .bind(to, ts, ...extraBind, now.toISOString(), `${staff.name} chuyển sang “${label}”`, bookingId, b.status),
    db.prepare(`UPDATE booking_offers SET status='cancelled',responded_at=? WHERE booking_id=? AND status='pending'`).bind(ts, bookingId),
    evStmt(db, bookingId, 'staff', staff.id, to === 'cancelled' ? 'cancelled' : to === 'completed' ? 'completed' : to === 'in_progress' ? 'started' : 'status_changed', b.status, to, null, ts),
  ];
  if (to === 'completed')
    stmts.push(db.prepare(`INSERT INTO transactions (booking_id,type,amount,method,status) SELECT id,'payment',COALESCE(fare,0),'cash','paid' FROM bookings WHERE id=? AND status='completed' AND fare IS NOT NULL AND NOT EXISTS (SELECT 1 FROM transactions WHERE booking_id=bookings.id AND type='payment')`).bind(bookingId));
  const res = await db.batch(stmts);
  if (res && !(res as any)[0]?.meta?.changes) return { ok: false, message: 'Trạng thái đơn vừa thay đổi. Hãy tải lại trang.' };
  return { ok: true };
}

/* ---------- Theo dõi trực tiếp (khách) ---------- */
export type Stage = 'processing' | 'searching' | 'no_driver' | 'assigned' | 'arrived' | 'in_progress' | 'completed' | 'cancelled';
export const POLL_MS: Record<Stage, number> = { processing: 8000, searching: 4000, no_driver: 15000, assigned: 5000, arrived: 5000, in_progress: 5000, completed: 0, cancelled: 0 };

export const stageOf = (b: { status: string; dispatch_status: string | null; arrived_at: string | null }): Stage =>
  b.status === 'cancelled' ? 'cancelled' : b.status === 'completed' ? 'completed' : b.status === 'in_progress' ? 'in_progress'
    : b.status === 'assigned' ? (b.arrived_at ? 'arrived' : 'assigned')
      : b.dispatch_status === 'searching' ? 'searching' : b.dispatch_status === 'exhausted' ? 'no_driver' : 'processing';

/** ETA thô theo đường chim bay × hệ số đường vòng ÷ tốc độ trung bình – luôn ghi rõ là ước tính. */
export const roughEtaMin = (a: LatLng, b: LatLng) => Math.max(1, Math.round(((haversineM(a, b) * DETOUR) / 1000 / AVG_KMH) * 60));

/**
 * Ảnh chụp trạng thái đơn cho khách. Chỉ chủ đơn (mã đơn + số điện thoại khớp) xem được.
 * Vị trí tài xế CHỈ được trả khi chuyến đang diễn ra (đã gán hoặc đang chạy): trước đó và sau đó không lộ GPS.
 */
export async function trackSnapshot(db: D1Database, code: string, phone: string, now = new Date()) {
  const b = await first<any>(db,
    `SELECT b.id,b.code,b.status,b.service_code,b.dispatch_status,b.driver_id,b.vehicle_category,b.fare,b.distance_km,b.duration_min,b.route_polyline,
        b.pickup_address,b.dropoff_address,b.pickup_lat,b.pickup_lng,b.dropoff_lat,b.dropoff_lng,b.arrived_at,b.started_at,b.completed_at,b.cancelled_by,b.cancel_reason,
        COALESCE(b.dispatch_started_at,b.created_at) started,
        (SELECT label FROM pricing_rules p WHERE p.service_code=b.service_code AND p.vehicle_category=b.vehicle_category LIMIT 1) vehicle_label
     FROM bookings b JOIN customers c ON c.id=b.customer_id WHERE b.code=? AND c.phone=?`, code, phone);
  if (!b) return null;
  const stage = stageOf(b), live = stage === 'assigned' || stage === 'arrived' || stage === 'in_progress';
  let driver: any = null, location: any = null, etaMin: number | null = null;

  if (b.driver_id && (live || stage === 'completed')) {
    const d = await first<any>(db, 'SELECT name,phone,rating FROM drivers WHERE id=?', b.driver_id);
    const plate = await first<{ plate: string }>(db, 'SELECT plate FROM vehicles WHERE owner_driver_id=? ORDER BY id DESC LIMIT 1', b.driver_id).catch(() => null);
    if (d) driver = { name: d.name, phone: live ? d.phone : null, rating: d.rating ?? null, plate: plate?.plate ?? null };
  }
  if (driver && live) {
    const l = await first<any>(db, 'SELECT lat,lng,heading,updated_at FROM driver_locations WHERE driver_id=?', b.driver_id);
    if (l) {
      const age = Math.max(0, Math.round((now.getTime() - parseSqlTime(l.updated_at)) / 1000));
      location = { lat: l.lat, lng: l.lng, heading: l.heading ?? null, ageS: age, stale: age > 30 };
      const target = stage === 'in_progress' ? (b.dropoff_lat != null ? { lat: b.dropoff_lat, lng: b.dropoff_lng } : null) : stage === 'assigned' && b.pickup_lat != null ? { lat: b.pickup_lat, lng: b.pickup_lng } : null;
      etaMin = stage === 'arrived' ? 0 : target ? roughEtaMin(l, target) : null;
    }
  }
  let searching: any = null;
  if (stage === 'searching' || stage === 'no_driver') {
    const n = await first<{ n: number }>(db, 'SELECT COUNT(*) n FROM booking_offers WHERE booking_id=? AND offered_at>=?', b.id, b.started);
    searching = { contacted: n?.n ?? 0, elapsedS: Math.max(0, Math.round((now.getTime() - parseSqlTime(b.started)) / 1000)), windowS: SEARCH_WINDOW_S };
  }
  return {
    code: b.code, stage, status: b.status, serviceCode: b.service_code, vehicleLabel: b.vehicle_label ?? null,
    fare: b.fare ?? null, distanceKm: b.distance_km ?? null, durationMin: b.duration_min ?? null, polyline: b.route_polyline ?? null,
    pickup: { address: b.pickup_address, lat: b.pickup_lat ?? null, lng: b.pickup_lng ?? null },
    dropoff: { address: b.dropoff_address, lat: b.dropoff_lat ?? null, lng: b.dropoff_lng ?? null },
    driver, location, etaMin, searching, cancelledBy: b.cancelled_by ?? null, cancelReason: b.cancel_reason ?? null,
    completedAt: b.completed_at ?? null, pollMs: POLL_MS[stage], at: now.toISOString(),
  };
}

/** Lịch sử sự kiện của một đơn (trang quản trị). */
export const bookingEvents = (db: D1Database, bookingId: number) =>
  all<any>(db, `SELECT actor_type,event,from_status,to_status,detail,created_at FROM booking_events WHERE booking_id=? ORDER BY id`, bookingId);
