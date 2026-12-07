# GO47 Mobility – Lộ trình Phase 2–6 (Phase 2 ở v0.5.0; Phase 3–4 ở v0.6.0; Phase 5–6 thiết kế đã chốt, chưa cài)

## Ràng buộc kỹ thuật phải xử lý trước
1. **Durable Objects với Astro adapter**: lớp DO phải được export từ entry của Worker. `@astrojs/cloudflare` sinh `dist/_worker.js/index.js` không export lớp tùy ý → tạo `src/worker.ts` bọc: `import astro from '../dist/_worker.js/index.js'; export { TripHub } from './do/trip-hub'; export default { fetch: astro.fetch, scheduled }`, đổi `main` trong `wrangler.jsonc`, thêm `durable_objects.bindings` + `migrations: [{tag:'v1', new_sqlite_classes:['TripHub']}]`. Cần thử `wrangler dev` + `wrangler deploy --dry-run` trước khi nhập.
2. **Đăng nhập tài xế**: dùng lại `accounts` (OTP/Google). `drivers.account_id` (đã có ở 0005) nối tài khoản với hồ sơ đã duyệt (`partner_applications.status='approved'`). Phiên tài xế = phiên account + kiểm tra `drivers.status='verified'`. Tách API: `/api/driver/*` (cần driver), `/api/ride/*` (khách), `/api/admin/*` (nhân viên).
3. **GPS nền**: PWA không giữ GPS khi tắt màn hình. Giao thức gửi vị trí (JSON: lat,lng,heading,speed,accuracy,deviceTime,seq) giữ độc lập kênh truyền (WebSocket/HTTP) để app Android/iOS dùng lại; bảng `driver_devices` đã sẵn.

## Phase 2 – GPS tài xế + Driver Portal  ✅ ĐÃ CÀI (v0.5.0)
**Khác thiết kế ban đầu:** kênh truyền là **HTTP + D1**, chưa dùng Durable Objects/WebSocket. Lý do: DO cần bọc entry của Worker và đổi `wrangler.jsonc` – không thử được `wrangler dev` ở môi trường phát triển hiện tại, và HTTP đủ cho tải vài chục tài xế. Giao thức `Fix` và `recordLocation()` giữ độc lập kênh nên chuyển sang DO ở Phase 4 (khách xem xe chạy realtime) không phải viết lại luật. Báo thức DO 30 s được thay bằng `sweepStale()` chạy khi có người mở trang (ngưỡng 90 s). Nhật ký sự kiện "tự offline" chưa ghi.
Thiết kế gốc (để tham chiếu):
- DO `TripHub` (1 instance/khu vực `area_code` cho bản đồ điều phối; 1 instance/đơn cho khách theo dõi).
- Tài xế gửi vị trí qua WebSocket: 3–5 s khi đang chạy chuyến, 10–15 s khi rảnh, 30–60 s khi đứng yên (>30 s speed≈0). Bỏ qua điểm accuracy > 100 m hoặc nhảy > 150 km/h.
- Ghi D1: `driver_locations` (UPSERT) tối đa mỗi 15 s/tài xế; `trip_tracking` mỗi 10–15 s **chỉ khi có chuyến**. Không ghi mỗi điểm.
- Mất tín hiệu: DO alarm mỗi 30 s; > 90 s không có điểm → `drivers.online=0` + sự kiện; WebSocket client tự nối lại (backoff 1→15 s) và gửi điểm mới nhất.
- Trang: `/tai-xe` (đăng nhập), `/tai-xe/app` (online/offline, bản đồ, chuyến đến, lịch sử, thu nhập, hồ sơ, xe).

## Phase 3 – Tìm tài xế  ✅ ĐÃ CÀI (v0.6.0) – xem README mục 14
**Khác thiết kế:** điều phối chạy theo yêu cầu (`dispatchTick`) thay cho báo thức Durable Object; hết hạn lời chào xử lý khi khách/tài xế/nhân viên hỏi.
1. Lọc SQL bằng `bboxAround` (đã có) trên `driver_locations` + `drivers.vehicle_category` + `online=1 AND status='verified'` + không có chuyến.
2. `getMatrix()` (đã có) lấy ETA đường bộ cho ≤ 10 ứng viên → sắp xếp theo ETA (hòa: rating, ít chuyến từ chối).
3. Chào chuyến lần lượt (`booking_offers`, 15–20 s mỗi người); chấp nhận bằng **một câu UPDATE có điều kiện** (`UPDATE bookings SET driver_id=?,status='assigned' WHERE id=? AND driver_id IS NULL AND status IN ('new','confirmed')`) – chỉ mục `uq_driver_one_active_booking` bảo đảm tài xế không nhận 2 chuyến.
4. Hết hạn: DO alarm đánh dấu `expired` và chuyển người kế tiếp. Hết danh sách → báo khách thử lại.

## Phase 4 – Theo dõi chuyến realtime  ✅ ĐÃ CÀI (v0.6.0) – xem README mục 14
**Khác thiết kế:** khách theo dõi bằng polling `POST /api/ride/track` (mã đơn + SĐT, không dùng token HMAC/WebSocket); 'arrived' là cột `arrived_at` chứ không phải trạng thái mới. Chuyển sang DO/WebSocket khi tải tăng.
- Khách mở WebSocket tới DO của đơn bằng token ký (HMAC) cấp bởi `/api/ride/track-token` (chỉ chủ đơn: so khớp account/SĐT đã xác minh). Không có đơn hợp lệ ⇒ không nhận GPS.
- Trạng thái: assigned → arrived → in_progress → completed, mỗi bước ghi `booking_events` + `history`, chỉ tài xế của đơn được đổi, kiểm tra thứ tự hợp lệ.

## Phase 5 – Giao hàng
- Form gửi hàng dùng lại `ride-app.ts` (2 điểm + thông tin người gửi/nhận, COD, ảnh qua `/api/upload`). `booking_locations` đã hỗ trợ nhiều điểm giao (`seq`, `kind='stop'`, `cod_amount`).
- Xác nhận giao: ảnh/mã OTP người nhận; đối soát COD vào `transactions`.

## Phase 6 – Admin điều phối
- `/admin/ops/dispatch` (quyền `ops.dispatch.view/manage` đã seed): Leaflet + DO feed theo khu vực; gán tài xế thủ công qua cùng câu UPDATE có điều kiện; hủy đơn có audit log. Trang quản lý khu vực `service_areas`.
- Thông báo: Web Push (VAPID) + SMS qua `src/lib/otp.ts` provider hiện có; `notification_tokens` đã sẵn.
