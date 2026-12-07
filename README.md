# GO47 – Website và hệ thống quản trị (v0.6.0 – Phase 3–4: tự điều phối + theo dõi chuyến trực tiếp)

Astro 5 + Tailwind 4 + Cloudflare Workers (D1, R2, KV). Chạy trên Cloudflare, không cần máy chủ riêng.

## 1. Cài đặt máy dev
```bash
npm install
npx wrangler login
npm run db:migrate:local
npm run admin:create -- admin@go47.vn "MatKhauManh_2026" "Tên bạn"
npm run dev            # http://localhost:4321  (admin: /admin)
```
Kiểm thử gần production (Worker thật, D1/R2 cục bộ): `npm run preview`.

## 2. Tạo tài nguyên Cloudflare (production)
```bash
npx wrangler d1 create go47-db            # copy database_id vào wrangler.jsonc
npx wrangler r2 bucket create go47-media
npx wrangler kv namespace create KV       # copy id vào wrangler.jsonc
npm run db:migrate:remote
npm run admin:create -- admin@go47.vn "MatKhauManh_2026" "Tên bạn" --remote
```
Môi trường dev: làm tương tự với `go47-db-dev`, `go47-media-dev`, KV riêng rồi `npm run deploy:dev`.

## 3. Triển khai bằng GitHub + Workers Builds
1. Đẩy mã lên GitHub.
2. Cloudflare Dashboard → Workers & Pages → Create → Import a repository.
3. Build command: `npm run build` · Deploy command: `npx wrangler deploy`.
4. Mỗi lần push lên nhánh chính, Cloudflare tự build và triển khai.
5. Tên miền riêng: Worker → Settings → Domains & Routes → Add custom domain (nhớ đổi `site` trong `astro.config.mjs`).

## 4. Rollback
- Dashboard → Worker `go47` → **Deployments** → chọn bản trước → **Rollback**.
- Hoặc `npx wrangler rollback`.
- Migration D1 chỉ tiến lên: trước khi chạy migration mới, xuất bản sao lưu `npx wrangler d1 export go47-db --remote --output=backup.sql`.

## 5. Phân quyền
Hai chế độ trong một Admin: `/admin/cms/*` (quyền `cms.*`) và `/admin/ops/*` (quyền `ops.*`).
Middleware chặn theo đường dẫn, từng trang kiểm tra lại quyền chi tiết ở máy chủ. Vai trò và quyền nằm trong `migrations/0002_seed.sql`.

## 6. Cần làm trước khi mở bán
- Đặt **giá thật** ở Admin → Vận hành → Bảng giá (số ban đầu chỉ là giá khởi tạo).
- Điền điện thoại, Zalo, email ở Admin → Website → Cấu hình (để trống thì không hiện).
- Ước tính quãng đường dùng dịch vụ công cộng OpenStreetMap Nominatim/OSRM (phù hợp lưu lượng thấp). Khi lượng khách tăng, đổi sang nhà cung cấp bản đồ có khóa API trong `src/scripts/estimate.ts`.

## 7. Chưa có trong bản này (Phase sau)
API công khai có khóa cho ứng dụng di động (JWT/API key), thông báo SMS/email khi hồ sơ đổi trạng thái, thanh toán trực tuyến (MoMo/ZaloPay/VNPay), bản đồ có khóa API thay cho Nominatim/OSRM, WAF/CSP nghiêm ngặt cho trang công khai.

## 8. Tài khoản khách hàng và đối tác (v0.2)
Một tài khoản dùng chung cho khách và đối tác, đăng nhập bằng **số điện thoại (OTP SMS)** hoặc **Google/Gmail**. Phiên tách biệt với phiên nhân viên.

| Trang | Mục đích |
|---|---|
| `/dang-nhap`, `/dang-ky` | Đăng nhập/đăng ký khách hàng |
| `/tai-khoan`, `/tai-khoan/chuyen-di`, `/tai-khoan/ho-so` | Trang chủ, lịch sử chuyến, hồ sơ + địa chỉ đã lưu + xác minh SĐT |
| `/doi-tac` | Trang giới thiệu đối tác (đọc từ cấu hình) |
| `/doi-tac/dang-ky` | Biểu mẫu 5 bước, lưu nháp, tải giấy tờ |
| `/doi-tac/ho-so` | Theo dõi trạng thái, giấy tờ cần bổ sung |

### Cấu hình bắt buộc để đăng nhập chạy thật
```bash
npm run db:migrate:remote                       # áp dụng migration 0003
npx wrangler secret put OTP_SECRET              # chuỗi ngẫu nhiên dài
# Google (tùy chọn nhưng nên có)
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
# SMS: chọn 1 trong 2
npx wrangler secret put SMS_PROVIDER            # speedsms | webhook
npx wrangler secret put SPEEDSMS_TOKEN          # nếu dùng speedsms (tùy chọn SPEEDSMS_TYPE, SMS_SENDER)
npx wrangler secret put SMS_WEBHOOK_URL         # nếu dùng webhook (POST JSON {to,text}); SMS_WEBHOOK_SECRET tùy chọn
```
- **Google Cloud Console** → Credentials → OAuth client (Web). Authorized redirect URI: `https://TÊN-MIỀN/api/auth/google/callback` (thêm `http://localhost:4321/api/auth/google/callback` khi dev).
- Dev cục bộ: không đặt `SMS_PROVIDER` thì mã OTP **in ra terminal** `npm run dev` (chỉ hoạt động ở localhost). Trên production thiếu cấu hình, API trả lỗi 503 thay vì im lặng.
- Phần gửi SMS qua SpeedSMS viết theo tài liệu công khai nhưng **chưa thử với tài khoản thật**; hãy gửi thử một số trước khi mở. Nếu dùng nhà cung cấp khác (eSMS, ZNS…), dùng chế độ `webhook`.

### Admin chỉnh giao diện cổng
- **Website → Cổng khách hàng**: bật/tắt SĐT/Google, tiêu đề, lợi ích, lối tắt dịch vụ (đổi tên, link, biểu tượng, thứ tự), banner khuyến mãi, dòng hỗ trợ.
- **Website → Cổng đối tác**: loại hình, dịch vụ, nội dung trang giới thiệu (lợi ích/quy trình/FAQ), bật-tắt và bắt buộc từng trường biểu mẫu, danh mục giấy tờ (thêm/sửa/xóa, theo loại hình), thông báo từng trạng thái. Nút “Khôi phục mặc định” có ở cả hai trang.
- Quyền: `cms.portals.manage` (ADMIN, CONTENT_MANAGER, SUPER_ADMIN).
- **Vận hành → Hồ sơ đối tác** (`ops.applications.review`): xem hồ sơ, mở giấy tờ, đánh dấu đạt/không đạt từng tệp, duyệt / yêu cầu bổ sung / từ chối kèm ghi chú. Duyệt sẽ tự cập nhật bảng Đối tác và Tài xế hiện có. Mở giấy tờ được ghi vào nhật ký.
- **Vận hành → Tài khoản app** (`ops.accounts.manage`): tìm, khóa/mở khóa (khóa là đăng xuất ngay).
- Màu, font, logo vẫn chỉnh ở **Giao diện** và áp dụng cho cả hai cổng.

### Bảo mật
OTP băm HMAC, hết hạn 5 phút, tối đa 5 lần nhập sai, giới hạn gửi theo số và theo IP, chờ 60 giây giữa hai lần gửi. Google dùng state + nonce, kiểm aud/iss/exp. Cookie HttpOnly, SameSite=Lax. Giấy tờ đối tác lưu R2 dưới `private/`, không có đường công khai; chỉ chủ hồ sơ và nhân viên có quyền xem. Tệp kiểm tra theo nội dung thật (JPG/PNG/WebP/PDF, tối đa 8 MB).

## 9. Bổ sung v0.3 – hoàn thiện CMS và vận hành
Chạy `npm run db:migrate:local` (và `:remote`) để áp dụng `migrations/0004_cms_complete.sql`.

| Mô-đun | Đường dẫn | Quyền |
|---|---|---|
| Trình soạn khối (12 loại: tiêu đề, đoạn văn, ảnh, thư viện, video, nút, cột, trích dẫn, danh sách, bảng, khoảng trống, HTML) – kéo thả, xem trước trực tiếp, chọn ảnh từ thư viện | `/admin/cms/posts/edit`, `/admin/cms/pages/edit` | `cms.posts.manage`, `cms.pages.manage` |
| Bài viết: thẻ, hẹn giờ, 30 bản lưu + khôi phục, xem trước bản nháp, chuyển bài HTML cũ sang khối | `/admin/cms/posts` | `cms.posts.manage` |
| Chuyên mục và thẻ | `/admin/cms/taxonomy` | `cms.taxonomy.manage` |
| Banner (ảnh máy tính/điện thoại, nút, vị trí, lịch tự bật-tắt) | `/admin/cms/banners` | `cms.banners.manage` |
| SEO tập trung + kiểm tra nội dung thiếu mô tả | `/admin/cms/seo` | `cms.seo.manage` |
| Người dùng, vai trò, ma trận quyền | `/admin/system/users`, `/admin/system/roles` | `system.users.manage`, `system.roles.manage` |
| Giao dịch (thu, hoàn tiền, chi trả) | `/admin/ops/transactions` | `ops.transactions.view/manage` |
| Báo cáo 6 loại + xuất CSV (mở được bằng Excel, chống chèn công thức) | `/admin/ops/reports` | `ops.reports.view` |
| Thông báo, tìm kiếm toàn hệ thống, nhật ký có lọc | `/admin/notifications`, `/admin/search`, `/admin/audit` | theo từng nhóm |

**Sửa lỗi quan trọng:** bài *hẹn giờ* ở v0.2 không bao giờ hiện ra website vì truy vấn chỉ nhận trạng thái `published`. Nay bài hẹn giờ tự công khai khi tới giờ (không cần cron), kể cả trong sitemap.

**Bảo mật thêm:** khối nội dung được làm sạch ở máy chủ và escape khi hiển thị; liên kết chỉ nhận `/`, `https`, `tel`, `mailto`; video chỉ YouTube/Vimeo/tệp `.mp4`; JSON-LD chặn `</script>`; chống leo thang đặc quyền (chỉ Super Admin cấp Super Admin hoặc quyền `system.*`, luôn còn ≥ 1 Super Admin, khóa/đặt lại mật khẩu sẽ đăng xuất ngay); xuất báo cáo được ghi nhật ký; giao dịch đã chốt không sửa được.

## 10. Kiểm thử
```bash
npm test          # 48 kiểm thử trên SQLite thật: khối nội dung, XSS, múi giờ, CSV, báo cáo, migration, đặt xe, GPS tài xế, điều phối, vòng đời chuyến
npm run check     # astro check + test
```

## 11. Cài bằng điện thoại, không cần terminal, không cần R2 (v0.3.1)
Xem `HUONG-DAN-DIEN-THOAI.md`. Tóm tắt thay đổi:
- **Không cần R2/thẻ thanh toán:** ảnh và giấy tờ tự lưu vào Workers KV khi chưa gắn R2 (`src/lib/storage.ts`). Khi đã bật R2, bỏ comment dòng `r2_buckets` trong `wrangler.jsonc`, tệp mới sẽ lưu vào R2.
- **Không cần terminal:** trang `/admin/setup` tạo bảng dữ liệu và tài khoản Super Admin đầu tiên (cần secret `SETUP_CODE`); trang `/admin/system/database` chạy migration mới sau mỗi lần cập nhật mã.
- Migration chạy ngay trên Worker, mỗi tệp nguyên tử (lỗi thì hoàn tác), có kiểm thử.

## 12. v0.4.0 – Phase 1: Đặt xe trên bản đồ
**THỨ TỰ BẮT BUỘC khi nâng cấp production:** (1) sao lưu `npx wrangler d1 export go47-db --remote --output=backup.sql`; (2) `npm install` (thêm `leaflet`); (3) triển khai mã; (4) chạy migration `0005_mobility_foundation.sql` ở **Admin → Hệ thống → Cơ sở dữ liệu** (hoặc `npm run db:migrate:remote`). Migration chỉ THÊM cột/bảng, không sửa hay xóa dữ liệu cũ. Trang `/dat-xe` mới cần migration; nếu chưa chạy, API trả 503 và có liên kết dùng biểu mẫu cũ `/dat-xe?mode=form` (giữ nguyên chức năng cũ, `/api/bookings` không đổi).

| Thành phần | Tệp |
|---|---|
| Trang đặt xe bản đồ (mobile-first) | `src/pages/dat-xe/index.astro`, `src/scripts/ride-app.ts`, CSS `.rd-*` |
| Map Service (geocode, reverse, route, matrix, cache, dự phòng) | `src/lib/map/*`, API `/api/map/search`, `/api/map/reverse` |
| Báo giá + tạo đơn có tọa độ (giá do máy chủ tính) | `src/lib/ride.ts`, `src/lib/pricing.ts`, API `/api/ride/quote`, `/api/ride/book` |
| Địa chỉ nhà/cơ quan/yêu thích có tọa độ | `/api/account/places` (GET + POST) |
| Bảng nền cho Phase 2–6 | `driver_locations`, `booking_offers`, `booking_events`, `booking_locations`, `trip_tracking`, `driver_devices`, `notification_tokens`, `service_areas` |

**Quy tắc an toàn đã cài ở tầng dữ liệu:** một tài xế chỉ có tối đa 1 chuyến `assigned/in_progress` (chỉ mục duy nhất), một đơn chỉ có 1 lời chào `pending`. Đây là nền để chống nhận trùng ở Phase 3.

**Cấu hình bản đồ (tùy chọn, `wrangler secret put` hoặc `vars`):** `MAP_CONTACT` (email/URL liên hệ gửi kèm User-Agent theo chính sách OSM), `MAP_TILE_URL` (nền bản đồ riêng, mặc định tile OSM), `PHOTON_URL`, `NOMINATIM_URL`, `OSRM_URL` (khi tự host).
**Lưu ý vận hành:** Photon/Nominatim/OSRM/tile công khai chỉ phù hợp lưu lượng thấp. Trước khi chạy quảng cáo hoặc có hàng trăm khách/ngày, hãy tự host hoặc thêm một nhà cung cấp trả phí (Mapbox/Goong/Google) bằng cách viết thêm một `MapProvider` – không phải sửa giao diện.
**Khu vực phục vụ:** bảng `service_areas` (mặc định khung xấp xỉ Đắk Lắk). Điểm đón ngoài khung bị từ chối; xóa hết dòng đang bật thì cho phép toàn Việt Nam. Chưa có trang Admin cho bảng này (Phase 6).
**Giá:** Admin → Vận hành → Bảng giá. Xe máy và Xe cao cấp được thêm ở trạng thái TẮT; đặt giá thật rồi bật.

## 13. v0.5.0 – Phase 2: GPS tài xế + ứng dụng tài xế
**Không có migration mới** (dùng bảng của 0005: cần đã chạy 0005). Nâng cấp: triển khai mã, không thêm gói nào.

**Dùng thử:** (1) Admin → Vận hành → Tài xế: tài xế đã *Đã xác minh* thì chọn **Loại xe** rồi Lưu (bắt buộc, để biết tài xế chạy loại nào); (2) tài xế mở `/tai-xe/app` bằng **đúng tài khoản** đã nộp hồ sơ, bấm *Bật nhận chuyến*, cho phép định vị; (3) khách mở `/dat-xe` sẽ thấy số xe và ETA thật quanh điểm đón (trước đó luôn là 0); (4) điều phối viên gán chuyến như cũ ở Admin → Đơn hàng, tài xế thấy chuyến, bấm gọi khách / chỉ đường.

| Việc | Cách làm |
|---|---|
| Liên kết tài khoản ↔ hồ sơ tài xế | `drivers.account_id`; nếu trống thì nối qua `partners.account_id` của hồ sơ đã duyệt và tự ghi nhớ ở lần đầu |
| Gửi vị trí | `POST /api/driver/location` (HTTP). Server trả `nextMs` để chỉnh nhịp: chạy chuyến 5 s, rảnh 15 s, đứng yên 40 s |
| Lọc điểm xấu | Bỏ điểm sai số > 100 m hoặc "nhảy" > 150 km/h; tọa độ ngoài Việt Nam bị từ chối |
| Ghi D1 | `driver_locations` mỗi ≥ 10–30 s/tài xế (theo chế độ); `trip_tracking` mỗi ≥ 10 s và **chỉ khi có chuyến** |
| Mất tín hiệu | > 90 s không có điểm và không có chuyến → tự offline. Tài xế bật online thủ công bởi admin (chưa dùng app) không bị đụng tới |
| Bật/tắt | `POST /api/driver/online`. Bật cần GPS hợp lệ + đã gán loại xe. Tắt bị chặn khi đang có chuyến |
| Xem chuyến/thu nhập | `GET /api/driver/trips`: chuyến hiện tại, lịch sử, thu nhập hôm nay/7 ngày/tháng (ngày theo giờ Việt Nam) |

**Giới hạn đã biết:** (a) PWA không giữ GPS khi tắt màn hình – app giữ màn hình sáng (Wake Lock) và cảnh báo; muốn chạy nền cần app Android/iOS. (b) ~~Tài xế chưa tự bấm Đã đến / Bắt đầu / Hoàn thành~~ → đã xong ở v0.6.0. (c) Thu nhập là doanh thu cước, chưa trừ hoa hồng (hệ thống chưa có cấu hình hoa hồng) và tính theo `bookings.updated_at` của đơn hoàn tất. (d) ~~Chưa có chào chuyến tự động~~ → đã xong ở v0.6.0; vẫn chưa có thông báo đẩy.


## 14. v0.6.0 – Phase 3 (tự tìm tài xế) + Phase 4 (vòng đời chuyến, theo dõi trực tiếp)
**THỨ TỰ BẮT BUỘC khi nâng cấp:** (1) sao lưu D1; (2) triển khai mã (không thêm gói mới); (3) chạy migration **`0006_dispatch_trip_lifecycle.sql`** ở *Admin → Hệ thống → Cơ sở dữ liệu*. Migration chỉ THÊM cột/chỉ mục + 1 dòng cài đặt, không sửa/xóa dữ liệu cũ. Chưa chạy 0006 thì đặt xe vẫn tạo đơn (không tự tìm) và trang Đơn báo cần cập nhật CSDL.

### Phase 3 – Điều phối tự động (`src/lib/dispatch.ts`)
| Việc | Quy tắc |
|---|---|
| Khi nào tự tìm | Đơn Đặt xe có tọa độ + loại xe, **không hẹn giờ** (`pickup_time` trống) và công tắc *Admin → Điều phối tự động* đang bật |
| Chọn tài xế | SQL lọc: đúng loại xe, online, đã duyệt, vị trí ≤ 90 s, trong hộp bao 6 → 10 → 15 km (tăng theo thời gian), không có chuyến, chưa được chào đơn này. Lấy tối đa 10 người gần nhất, tính ETA đường bộ (OSRM `getMatrix`; lỗi thì ước tính). Loại ETA > 30 phút |
| Thứ tự | ETA ngắn nhất → đánh giá cao hơn → ít từ chối/bỏ lỡ 24 giờ gần nhất |
| Chào chuyến | Lần lượt từng người, **20 giây/người**, tối đa 8 lời chào hoặc 3 phút. Từ chối/hết hạn → người kế tiếp ngay |
| Nhận chuyến | MỘT câu `UPDATE` có điều kiện (đơn còn trống + lời chào còn hạn + đúng tài xế). Hai tài xế không thể cùng nhận; một tài xế không thể nhận 2 chuyến (chỉ mục `uq_driver_one_active_booking`) |
| Hết tài xế | `dispatch_status='exhausted'`, chuông thông báo cho điều phối viên, khách bấm **Tìm lại** hoặc nhân viên gán tay |
| Bỏ lỡ | 3 lời chào hết hạn liên tiếp → tài xế tự offline |
| Gán tay | Nhân viên gán ở trang Đơn: hủy lời chào đang chờ, cùng cơ chế chống trùng chuyến |

**Không dùng Durable Object/cron** (không thử được `wrangler dev` ở môi trường phát triển, và DO cần đổi entry của Worker). Bước điều phối `dispatchTick()` chạy khi: khách đang xem chuyến (4 s/lần), tài xế hỏi chuyến/gửi vị trí, hoặc nhân viên mở trang Đơn/Điều phối. Có bộ hãm 2,5–3 giây nên không chạy dồn. An toàn khi chạy đồng thời nhờ chỉ mục `uq_offer_one_pending`. Hệ quả: nếu không còn ai mở trang (khách đóng tab và không tài xế nào online) thì đơn đứng yên cho đến khi có người mở – chấp nhận được vì không có tài xế thì cũng không ai để chào.

### Phase 4 – Vòng đời chuyến + theo dõi (`src/lib/trip.ts`)
`assigned → (Đã đến) → in_progress → completed`; hủy bởi khách/tài xế/nhân viên.
- **Tài xế** (`POST /api/driver/trip`): *Đã đến* chỉ khi cách điểm đón ≤ 300 m; *Bắt đầu* cần đã đến; *Hoàn thành* nếu còn cách điểm đến > 800 m thì hỏi xác nhận (ghi nhận `forced`); hoàn thành tự ghi thu tiền mặt vào `transactions` (đúng một lần). *Hủy* chỉ trước khi bắt đầu: đơn quay lại tìm tài xế khác, không chào lại người vừa hủy.
- **Khách** (`/theo-doi`): bản đồ trực tiếp, xe chạy mượt, ETA ước tính, thông tin tài xế, nút Gọi/Hủy/Tìm lại. Hỏi `POST /api/ride/track` theo nhịp server chỉ định (4–15 s), dừng khi chuyến xong. Chỉ chủ đơn (mã + SĐT) xem được; **vị trí tài xế chỉ trả khi chuyến đang diễn ra**, SĐT tài xế ẩn sau khi hoàn thành. SĐT lưu trong trình duyệt, không nằm trên URL.
- **Nhân viên**: trang Đơn có nút Tìm tài xế tự động / Dừng tự tìm, hiển thị lời chào và nhật ký bất biến (`booking_events`) của từng đơn; đổi trạng thái đi qua cùng lõi (ghi mốc thời gian, nhật ký, hủy lời chào, thu tiền).
- **Trang mới Admin → Điều phối tự động:** công tắc bật/tắt, đơn đang tìm/cần xử lý, tài xế online, lời chào gần đây.

| API mới | Dùng cho |
|---|---|
| `GET /api/driver/poll?seen=` | tài xế: lời chào + chuyến hiện tại (2/4/10 s) |
| `POST /api/driver/offer` | nhận / từ chối lời chào |
| `POST /api/driver/trip` | Đã đến / Bắt đầu / Hoàn thành / Hủy |
| `POST /api/ride/track` · `cancel` · `retry` | khách theo dõi / hủy / tìm lại |

**Giới hạn đã biết:** (a) Realtime là **polling** HTTP (độ trễ 2–5 s), chưa WebSocket/Durable Object; với hàng trăm tài xế đồng thời nên chuyển sang DO (giao thức và luật nghiệp vụ đã tách khỏi kênh truyền). Chi phí D1: mỗi tài xế online ≈ 1 lượt hỏi/4 s; gói Free của D1 (5 triệu dòng đọc/ngày) đủ cho vài tài xế chạy cả ngày, nhiều hơn thì dùng gói trả phí. (b) PWA không chạy nền: tài xế phải mở app và giữ màn hình sáng để nhận chuyến; chưa có thông báo đẩy (Web Push/FCM) – cần app Android/iOS. (c) ETA khách thấy là ước tính theo đường chim bay × 1,35 ÷ 25 km/h. (d) Thu nhập vẫn là doanh thu cước, chưa trừ hoa hồng. (e) Khách chưa chấm điểm tài xế; `drivers.rating` do admin nhập. (f) Chưa có bản đồ điều phối trực tiếp cho nhân viên (Phase 6).
