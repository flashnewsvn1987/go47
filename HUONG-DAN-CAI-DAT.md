# GO47 v0.6.0 – Hướng dẫn cài đặt và nghiệm thu (Phase 3 + 4)

Có hai trường hợp. Chọn đúng một.

- **A. Nâng cấp từ v0.5.0 (đã chạy được Phase 2)** → làm mục A.
- **B. Cài mới hoàn toàn** → làm mục B, rồi sang mục C để nghiệm thu.

---
## A. Nâng cấp từ v0.5.0

**Bạn KHÔNG cần cài thêm gói nào, KHÔNG đổi `wrangler.jsonc`.** Chỉ có 1 migration mới.

### A1. Sao lưu dữ liệu (2 phút, nên làm)
Có terminal:
```bash
npx wrangler d1 export go47-db --remote --output=backup-truoc-v060.sql
```
Không có terminal (làm bằng điện thoại/web): Cloudflare Dashboard → Storage & databases → D1 → `go47-db` → **Export** (nếu có) và lưu file lại.

### A2. Đưa mã mới lên
**Cách 1 – GitHub + Workers Builds (như bạn đã cài ở v0.5.0):**
1. Giải nén `go47-v0_6_0-phase3-4.zip`. Thư mục `go47/` là toàn bộ mã.
2. Vào repo GitHub của bạn → tải lên **ghi đè** các file/thư mục sau (giữ nguyên `wrangler.jsonc` của bạn, vì trong đó đã có ID D1/KV thật):
   - `src/` (cả thư mục), `migrations/` (có thêm `0006_dispatch_trip_lifecycle.sql`), `tests/`, `docs/`
   - `package.json`, `README.md`, `HUONG-DAN-CAI-DAT.md`
   - **Không ghi đè** `wrangler.jsonc` (nếu lỡ ghi đè, dán lại 2 ID `database_id` và KV `id` của bạn).
3. Commit lên nhánh chính. Cloudflare tự build và triển khai (đợi 2–4 phút, xem tab *Deployments*).

**Cách 2 – Có terminal:**
```bash
cd go47
npm install
npm run check        # kiểm tra kiểu + 48 test
npm run deploy
```

### A3. Chạy migration 0006 (BẮT BUỘC, sau khi triển khai xong)
1. Mở `https://TÊN-MIỀN-CỦA-BẠN/admin` → đăng nhập.
2. **Hệ thống → Cơ sở dữ liệu**. Bạn sẽ thấy `0006_dispatch_trip_lifecycle.sql` ở trạng thái *chưa chạy*.
3. Bấm **Cập nhật**. Kết quả đúng: “Đã cập nhật: 0006_dispatch_trip_lifecycle.sql”.
   (Có terminal: `npm run db:migrate:remote`.)

Migration chỉ thêm cột/chỉ mục và 1 dòng cài đặt `dispatch.auto=1`; không đụng dữ liệu cũ. Nếu bạn triển khai mã mà chưa chạy 0006: khách vẫn đặt xe được (đơn không tự tìm tài xế), trang Đơn sẽ báo “cần cập nhật CSDL”. Chạy 0006 là hết.

### A4. Kiểm tra phiên bản
Admin → **Điều phối tự động** (mục mới trong menu Vận hành) mở được là thành công.

---
## B. Cài mới hoàn toàn
Làm theo `HUONG-DAN-DIEN-THOAI.md` (cài bằng điện thoại, không terminal) **hoặc** `README.md` mục 1–3 (có terminal). Khi chạy migration (`/admin/setup` hoặc `/admin/system/database`) hệ thống tự chạy cả 6 file `0001…0006`. Sau đó làm mục C.

Cần thêm cho bản đồ (tùy chọn): biến `MAP_CONTACT` = email của bạn (chính sách OpenStreetMap yêu cầu có liên hệ). Dashboard → Worker → Settings → Variables and Secrets → Add.

---
## C. Nghiệm thu từng bước (bắt buộc làm một lần, ~15 phút)
Cần: 1 máy/điện thoại làm **tài xế**, 1 máy khác làm **khách**, 1 máy tính mở **Admin**. (Có thể dùng 2 trình duyệt khác nhau trên cùng máy, nhưng GPS tài xế phải là điện thoại thật.)

**C1. Chuẩn bị dữ liệu (Admin)**
1. **Bảng giá**: bật loại xe *taxi-4* (hoặc loại bạn dùng), đặt giá thật.
2. **Hồ sơ đối tác**: duyệt hồ sơ tài xế (tài khoản tài xế đã nộp hồ sơ bằng SĐT/Google).
3. **Tài xế**: dòng tài xế đã *Đã xác minh* → chọn **Loại xe** (cùng loại ở bước 1) → **Lưu**. Không gán loại xe thì tài xế không bật nhận chuyến được.
4. **Điều phối tự động**: xác nhận đang *ĐANG BẬT*.

**C2. Tài xế bật nhận chuyến**
Điện thoại tài xế mở `/tai-xe/app` bằng đúng tài khoản đã nộp hồ sơ → **Bật nhận chuyến** → cho phép vị trí → bấm vào màn hình một lần (để trình duyệt cho phát âm báo). Giữ màn hình sáng. Admin → Điều phối tự động: thấy tài xế *Sẵn sàng*, GPS “vài giây trước”.

**C3. Khách đặt xe**
Máy khách mở `/dat-xe` → ghim điểm đón gần tài xế (trong ~6 km) → điểm đến → chọn loại xe → **Đặt**. Trang tự chuyển sang `/theo-doi` hiện “Đang tìm tài xế gần bạn…”.

**C4. Chào chuyến**
Trong vài giây, điện thoại tài xế hiện bảng **Chuyến mới** có âm báo, đếm ngược 20 giây, cước, điểm đón/đến. Thử 2 lần:
- Lần 1: bấm **Bỏ qua** → Admin → Đơn → mở “Chào chuyến và nhật ký” thấy *Từ chối*; (nếu chỉ có 1 tài xế, khách sẽ thấy tiếp tục tìm rồi “Chưa có tài xế nhận” sau 3 phút → bấm **Tìm tài xế lại**).
- Lần 2: bấm **Nhận chuyến** → khách thấy “Tài xế đang đến đón bạn” + tên/biển số + xe chạy trên bản đồ.

**C5. Vòng đời chuyến**
Trên điện thoại tài xế, tab **Chuyến**:
1. Đi/đứng gần điểm đón (≤ 300 m) → **Đã đến điểm đón** (khách thấy “Tài xế đã đến”). Đứng xa sẽ bị từ chối kèm khoảng cách – đúng thiết kế.
2. **Bắt đầu chuyến** → khách thấy “Đang trên đường”.
3. Đến gần điểm đến → **Hoàn thành chuyến**. Nếu còn xa > 800 m app hỏi xác nhận.
4. Khách thấy “Chuyến đi hoàn tất”; tab **Thu nhập** của tài xế tăng; Admin → **Giao dịch** có 1 dòng thanh toán tiền mặt.
*Thử thêm:* khách bấm **Hủy chuyến** khi chưa bắt đầu → tài xế thấy chuyến biến mất; tài xế bấm **Hủy chuyến** khi mới nhận → đơn quay lại tìm tài xế khác.

**C6. Kiểm tra quản trị**
Admin → Đơn: đơn vừa chạy có nhật ký đầy đủ (Khách đặt → Bắt đầu tìm → Chào chuyến → Tài xế nhận → Đã đến → Bắt đầu → Hoàn thành).

---
## D. Điều chỉnh khi vận hành
| Muốn | Làm |
|---|---|
| Tạm tắt tự tìm tài xế (nhân viên gán tay) | Admin → Điều phối tự động → **Tắt tự động** |
| Đổi thời gian chào 20 giây, tối đa 8 lời chào, 3 phút, bán kính | Sửa hằng số đầu file `src/lib/dispatch.ts` (`OFFER_TTL_S`, `MAX_OFFERS`, `SEARCH_WINDOW_S`, `radiusKm`) rồi triển khai lại |
| Đổi bán kính “Đã đến” 300 m / “kết thúc xa” 800 m | `src/lib/trip.ts` (`ARRIVE_RADIUS_M`, `COMPLETE_FAR_M`) |
| Một đơn bị kẹt “Đang tìm” | Admin → Đơn → **Dừng tự tìm** rồi gán tay |
| Tài xế không nhận được chào chuyến | Kiểm tra: đã gán Loại xe cùng loại khách chọn; đang *Đang nhận chuyến*; GPS “vài giây trước” trên trang Điều phối; màn hình điện thoại đang sáng |

## E. Xử lý sự cố
| Hiện tượng | Nguyên nhân thường gặp |
|---|---|
| Admin báo “Cơ sở dữ liệu chưa được cập nhật” | Chưa chạy migration 0006 (mục A3) |
| Khách đặt xong chỉ thấy “GO47 đang xử lý yêu cầu”, không tìm tài xế | Tự động đang tắt, hoặc đơn có *giờ đón hẹn trước*, hoặc đơn cũ không có tọa độ → Admin bấm **Tìm tài xế tự động** |
| “Chưa có tài xế nhận chuyến” ngay | Không tài xế nào đúng loại xe, online, GPS mới (≤ 90 s), trong 6–15 km. Xem trang Điều phối tự động |
| Tài xế tự offline | Mất tín hiệu > 90 s (tắt màn hình) hoặc bỏ lỡ 3 lời chào liên tiếp |
| “Bạn còn cách điểm đón …” | Đúng thiết kế: phải ở trong 300 m. GPS yếu thì ra nơi thoáng |
| Bản đồ trắng | Mạng chặn tile OpenStreetMap; đặt `MAP_TILE_URL` riêng |

## F. Quay lui (rollback) nếu cần
Triển khai lại bản mã v0.5.0 là đủ: các cột mới của 0006 chỉ là cột thêm (cho phép NULL), v0.5.0 bỏ qua chúng nên không hỏng. Không cần xóa migration.
