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
