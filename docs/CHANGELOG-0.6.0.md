# v0.6.0
Mới: `migrations/0006_dispatch_trip_lifecycle.sql`; `src/lib/{dispatch,trip,booking-log}.ts`; API `/api/driver/{poll,offer,trip}`, `/api/ride/{track,cancel,retry}`; trang `/theo-doi`, `/admin/ops/dispatch`; `tests/dispatch.test.mjs` (13 test).
Đổi: `ride/book` tự tìm tài xế; `driver-app.ts` viết lại (chào chuyến, nút chuyến); trang Đơn (gán tay/dừng tự tìm/nhật ký); `driver.ts` (pha waiting, thu nhập theo completed_at); `ride-app.ts` chuyển sang theo dõi; `tra-cuu` có liên kết bản đồ.

## 0.6.1 – Bản đồ
- Nền bản đồ vector OpenFreeMap (MapLibre GL qua cầu nối Leaflet), tự rơi về raster nếu không có WebGL.
- Nhà cung cấp Goong (tùy chọn, `GOONG_KEY`) cho tìm địa chỉ/tuyến đường/ETA, OSM làm dự phòng.
- `estimate.ts` không còn gọi Nominatim/OSRM trực tiếp: dùng `/api/map/search` và `/api/map/route`.
- Gợi ý địa chỉ khi gõ (`src/scripts/address-suggest.ts`) cho giao hàng, vận chuyển, xe hợp đồng, đặt xe biểu mẫu, trang chủ và sổ địa chỉ; prop `suggest` trong `Field.astro`; `estimate.ts` dùng tọa độ đã chọn.
- Tiết kiệm hạn mức Goong: tìm địa chỉ 1 lượt, lấy tọa độ (`/api/map/place`) chỉ khi khách bấm chọn; ô gợi ý chờ 400 ms sau khi ngừng gõ.
