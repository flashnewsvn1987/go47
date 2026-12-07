/** Ghi nhật ký đơn dùng chung cho điều phối (Phase 3) và vòng đời chuyến (Phase 4). Chỉ tạo câu lệnh; người gọi quyết định chạy trong batch nào. */

export type Actor = 'customer' | 'driver' | 'staff' | 'system';

/**
 * Mảnh SQL nối thêm một dòng vào bookings.history (mảng JSON) NGAY TRONG câu UPDATE – không đọc-rồi-ghi nên hai thao tác đồng thời không ghi đè nhau.
 * Cần bind đúng thứ tự 2 tham số: (giờ ISO, nội dung). Đặt mảnh này trong mệnh đề SET.
 */
export const HIST = `history=json_insert(COALESCE(history,'[]'),'$[#]',json_object('at',?,'event',?))`;

/** Dòng nhật ký bất biến (booking_events). */
export const evStmt = (db: D1Database, bookingId: number, actor: Actor, actorId: number | null, event: string,
  from: string | null, to: string | null, detail: unknown, ts: string) =>
  db.prepare(`INSERT INTO booking_events (booking_id,actor_type,actor_id,event,from_status,to_status,detail,created_at) VALUES (?,?,?,?,?,?,?,?)`)
    .bind(bookingId, actor, actorId, event, from, to, detail == null ? null : JSON.stringify(detail), ts);

/** Thông báo cho điều phối viên (chuông ở trang quản trị). */
export const notifyStmt = (db: D1Database, title: string, body: string, href = '/admin/ops/bookings') =>
  db.prepare(`INSERT INTO notifications (type,title,body,href) VALUES ('booking',?,?,?)`).bind(title, body, href);
