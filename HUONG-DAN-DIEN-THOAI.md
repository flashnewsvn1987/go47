# Cài GO47 bằng điện thoại (không terminal, không R2)
Xem hướng dẫn đầy đủ trong tin nhắn trò chuyện; các bước chính:
1. Tạo repo GitHub, tải go47.zip lên, tạo file .github/workflows/giai-nen.yml rồi chạy Actions "Giai nen go47.zip".
2. Cloudflare: tạo D1 (go47-db) và KV (go47-kv), chép 2 ID.
3. Sửa wrangler.jsonc trên GitHub: dán 2 ID.
4. Cloudflare: Workers & Pages -> Import a repository -> Build `npm run build`, Deploy `npx wrangler deploy`.
5. Thêm secret SETUP_CODE, mở /admin/setup để tạo dữ liệu và tài khoản admin.
