-- GO47 v0.3: hoàn thiện CMS (khối nội dung, banner, SEO, người dùng/vai trò, báo cáo)

-- 1. Định dạng nội dung: 'html' (cũ) hoặc 'blocks' (JSON do trình soạn khối tạo ra)
ALTER TABLE posts ADD COLUMN content_format TEXT NOT NULL DEFAULT 'html' CHECK (content_format IN ('html','blocks'));
ALTER TABLE pages ADD COLUMN content_format TEXT NOT NULL DEFAULT 'html' CHECK (content_format IN ('html','blocks'));
ALTER TABLE pages ADD COLUMN noindex INTEGER NOT NULL DEFAULT 0;
ALTER TABLE posts ADD COLUMN noindex INTEGER NOT NULL DEFAULT 0;
ALTER TABLE post_revisions ADD COLUMN content_format TEXT NOT NULL DEFAULT 'html';
ALTER TABLE post_revisions ADD COLUMN note TEXT;

-- 2. Banner: thêm chỉ mục để truy vấn theo vị trí + lịch hiển thị
ALTER TABLE banners ADD COLUMN subtitle TEXT;
ALTER TABLE banners ADD COLUMN alt TEXT;
CREATE INDEX idx_banners_pos ON banners(position, enabled, sort_order);

-- 3. Giao dịch: thêm mã tham chiếu + người ghi nhận
ALTER TABLE transactions ADD COLUMN reference TEXT;
ALTER TABLE transactions ADD COLUMN created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX idx_tx_booking ON transactions(booking_id);

-- 4. Danh mục/thẻ: chỉ mục tìm kiếm
CREATE INDEX idx_post_tags_tag ON post_tags(tag_id);
CREATE INDEX idx_posts_cat ON posts(category_id);
CREATE INDEX idx_media_name ON media(filename);

-- 5. Quyền mới
INSERT OR IGNORE INTO permissions (code,description) VALUES
 ('cms.taxonomy.manage','Chuyên mục và thẻ'),
 ('cms.banners.manage','Banner quảng cáo'),
 ('cms.seo.manage','SEO tập trung'),
 ('cms.portals.manage','Giao diện cổng khách hàng/đối tác'),
 ('ops.transactions.view','Xem giao dịch'),
 ('ops.transactions.manage','Ghi nhận và hoàn tiền giao dịch'),
 ('ops.reports.view','Báo cáo và xuất dữ liệu'),
 ('ops.applications.review','Duyệt hồ sơ đối tác'),
 ('ops.accounts.manage','Quản lý tài khoản app'),
 ('system.roles.manage','Vai trò và phân quyền');

-- 6. Gán quyền cho vai trò
INSERT OR IGNORE INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p
 WHERE r.code='ADMIN' AND p.code NOT IN ('system.users.manage','system.roles.manage');
INSERT OR IGNORE INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p
 WHERE r.code='CONTENT_MANAGER' AND p.code LIKE 'cms.%';
INSERT OR IGNORE INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p
 WHERE r.code='ACCOUNTANT' AND p.code IN ('ops.transactions.view','ops.transactions.manage','ops.reports.view');
INSERT OR IGNORE INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p
 WHERE r.code='CUSTOMER_SUPPORT' AND p.code IN ('ops.accounts.manage');
INSERT OR IGNORE INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p
 WHERE r.code='DRIVER_MANAGER' AND p.code IN ('ops.applications.review');
INSERT OR IGNORE INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p
 WHERE r.code='DISPATCHER' AND p.code IN ('ops.transactions.view');

-- 7. Cấu hình SEO mặc định (chỉnh trong Admin > Website > SEO)
INSERT OR IGNORE INTO settings (key,value) VALUES
 ('seo','{"titleSuffix":"GO47","defaultDescription":"GO47 – taxi, giao hàng và vận chuyển hàng hóa tại Đắk Lắk. KẾT NỐI MỌI HÀNH TRÌNH.","ogImage":"/og-default.png","twitter":"","facebook":"","robotsExtra":"","orgName":"GO47","localBusiness":true}');
