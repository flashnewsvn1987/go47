# Bản đồ GO47 – cấu hình không cần VPS/R2

| Lớp | Mặc định (miễn phí) | Nâng cấp |
|---|---|---|
| Nền bản đồ | OpenFreeMap (vector, không khóa) qua MapLibre GL | `MAP_TILE_URL` = nền raster riêng |
| Tìm địa chỉ / ngược địa chỉ | Photon, Nominatim (OSM) | `GOONG_KEY` → Goong ưu tiên, OSM dự phòng |
| Tuyến đường / ETA tài xế | OSRM demo (chỉ dùng thử) | `GOONG_KEY` hoặc `OSRM_URL` tự host |

## Bật Goong (khuyên dùng trước khi chạy thật)
1. Đăng ký tại goong.io, tạo **API Key** (loại REST).
2. `npx wrangler secret put GOONG_KEY` rồi dán khóa. Khóa chỉ nằm ở máy chủ, trình duyệt không thấy.
3. Triển khai lại. Không có khóa thì hệ thống vẫn chạy bằng OSM như cũ.

## Cài thư viện mới
`npm install` (đã thêm `maplibre-gl`, `@maplibre/maplibre-gl-leaflet`), rồi `npm run check`.

## Ghi nhớ
- Nền OpenFreeMap miễn phí do cộng đồng tài trợ: nên quyên góp khi dùng thật. Hiển thị ghi công OSM đã có sẵn.
- Goong tính theo lượt gọi. Tìm địa chỉ tốn 1 lượt (Autocomplete); chỉ khi khách bấm chọn một địa chỉ mới tốn thêm 1 lượt (Place/Detail, `/api/map/place`, cache 24 giờ). Kết quả tìm được cache 6 giờ.
- Tuyến đường Goong tính theo `vehicle=car`; chưa tách xe máy.

## Bật VietMap (thay thế hoặc chạy song song với Goong)
1. Đăng ký tại https://maps.vietmap.vn/console-v2/register, tạo **services key** (KHÔNG dùng tilemap key, dùng nhầm sẽ báo lỗi 423).
2. `npx wrangler secret put VIETMAP_KEY` rồi dán khóa (hoặc Cloudflare → Worker → Settings → Variables and Secrets → thêm secret `VIETMAP_KEY`).
3. Thứ tự ưu tiên: **VietMap → Goong → OSM**. Chỉ đặt khóa nào bạn muốn dùng; đặt cả hai thì khóa trước lỗi/hết hạn mức sẽ tự chuyển sang khóa sau.
4. Lượt gọi: tìm địa chỉ 1 lượt (Autocomplete v4); bấm chọn thêm 1 lượt (Place v4); tuyến đường 1 lượt (Route v4, 2 điểm); tìm tài xế gần nhất tốn 1 lượt cho mỗi tài xế (Matrix v4: n×m).
5. Mã lỗi hay gặp: 401 = sai khóa; 423 = hết hạn mức, chưa bật API cho khóa, hoặc dùng nhầm tilemap key; 429 = gọi quá nhanh.
