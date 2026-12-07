# Trang đăng ký DEMO (/demo)
Tạo nhanh tài khoản Khách / Đối tác (tài xế) / Admin để kiểm tra, KHÔNG cần OTP SMS hay Google.

## Bật
1. Cloudflare → Workers & Pages → go47 → Settings → Variables and Secrets → Add → loại **Secret**, tên `DEMO_CODE`, giá trị tự đặt (≥ 8 ký tự) → Deploy.
2. Mở `https://TÊN-MIỀN/demo`.

## Tắt (BẮT BUỘC khi kiểm tra xong)
Xóa biến `DEMO_CODE` rồi Deploy. Khi không có biến này trang /demo không tạo được gì.

## Gợi ý kiểm tra
- Khách: tab Khách hàng → tạo → vào /dat-xe đặt xe.
- Tài xế: tab Đối tác. Bỏ chọn "Duyệt sẵn" để admin duyệt ở Vận hành → Hồ sơ đối tác; chọn "Duyệt sẵn" để mở ngay /tai-xe/app.
- Admin: tab Admin → chọn vai trò (không có Super Admin) → vào /admin.
Mỗi vai trò dùng cookie riêng nên thử được cả ba trên một trình duyệt.
