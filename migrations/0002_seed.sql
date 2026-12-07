INSERT INTO roles (code,name) VALUES
 ('SUPER_ADMIN','Super Admin'),('ADMIN','Admin'),('CONTENT_MANAGER','Content Manager'),
 ('DISPATCHER','Dispatcher'),('ACCOUNTANT','Accountant'),('CUSTOMER_SUPPORT','Customer Support'),('DRIVER_MANAGER','Driver Manager');

INSERT INTO permissions (code,description) VALUES
 ('cms.access','Vào chế độ Quản trị website'),
 ('cms.posts.manage','Bài viết'),('cms.pages.manage','Trang'),('cms.media.manage','Thư viện media'),
 ('cms.homepage.manage','Trang chủ'),('cms.theme.manage','Giao diện'),('cms.settings.manage','Cấu hình website'),
 ('ops.access','Vào chế độ Quản trị vận hành'),
 ('ops.bookings.view','Xem đơn'),('ops.bookings.manage','Xử lý và điều phối đơn'),
 ('ops.customers.view','Xem khách hàng'),('ops.drivers.view','Xem tài xế'),('ops.drivers.manage','Duyệt tài xế'),
 ('ops.vehicles.view','Xem phương tiện'),('ops.partners.manage','Đối tác'),
 ('ops.pricing.manage','Bảng giá'),('ops.revenue.view','Doanh thu và giao dịch'),
 ('system.users.manage','Người dùng và vai trò'),('system.audit.view','Nhật ký hoạt động');

INSERT INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p WHERE r.code='ADMIN' AND p.code<>'system.users.manage';
INSERT INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p WHERE r.code='CONTENT_MANAGER' AND p.code LIKE 'cms.%';
INSERT INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p WHERE r.code='DISPATCHER'
  AND p.code IN ('ops.access','ops.bookings.view','ops.bookings.manage','ops.customers.view','ops.drivers.view','ops.vehicles.view');
INSERT INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p WHERE r.code='ACCOUNTANT'
  AND p.code IN ('ops.access','ops.bookings.view','ops.revenue.view','ops.pricing.manage');
INSERT INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p WHERE r.code='CUSTOMER_SUPPORT'
  AND p.code IN ('ops.access','ops.bookings.view','ops.customers.view','ops.drivers.view');
INSERT INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p WHERE r.code='DRIVER_MANAGER'
  AND p.code IN ('ops.access','ops.drivers.view','ops.drivers.manage','ops.vehicles.view','ops.partners.manage');

INSERT INTO services (code,name,description,href,icon,sort_order) VALUES
 ('ride','Đặt xe','Taxi và xe đưa đón hành khách, đặt nhanh theo điểm đón và điểm đến.','/dat-xe','car',1),
 ('delivery','Giao hàng','Gửi bưu kiện, tài liệu, hàng hóa nhỏ trong ngày.','/giao-hang','box',2),
 ('cargo','Vận chuyển hàng hóa','Xe bán tải, xe tải cho hàng lớn, nhận báo giá theo yêu cầu.','/van-chuyen','truck',3),
 ('rental','Xe hợp đồng','Thuê xe theo ngày, theo chuyến hoặc theo tháng.','/xe-hop-dong','key',4);

-- STARTER VALUES ONLY: edit in Admin > Vận hành > Bảng giá before going live.
INSERT INTO pricing_rules (service_code,vehicle_category,label,base_fare,per_km,waiting_per_min,min_fare,sort_order) VALUES
 ('ride','taxi-4','Xe 4 chỗ',10000,12000,1000,20000,1),
 ('ride','taxi-7','Xe 7 chỗ',12000,15000,1500,25000,2),
 ('delivery','xe-may','Xe máy',8000,5000,0,15000,1),
 ('delivery','xe-ban-tai','Xe bán tải',30000,12000,0,60000,2),
 ('cargo','tai-nho','Xe tải nhỏ',0,0,0,0,1),
 ('cargo','tai-lon','Xe tải lớn',0,0,0,0,2),
 ('rental','taxi-4','Xe 4 chỗ',0,0,0,0,1),
 ('rental','taxi-7','Xe 7 chỗ',0,0,0,0,2);

INSERT INTO menus (location,name) VALUES ('main','Menu chính'),('footer','Menu chân trang');
INSERT INTO menu_items (menu_id,label,href,sort_order) VALUES
 (1,'Đặt xe','/dat-xe',1),(1,'Giao hàng','/giao-hang',2),(1,'Vận chuyển','/van-chuyen',3),
 (1,'Xe hợp đồng','/xe-hop-dong',4),(1,'Tin tức','/tin-tuc',5),(1,'Giới thiệu','/gioi-thieu',6),(1,'Liên hệ','/lien-he',7),
 (2,'Đăng ký tài xế','/dang-ky-tai-xe',1),(2,'Trở thành đối tác','/doi-tac',2),(2,'Tra cứu đơn','/tra-cuu',3),(2,'Liên hệ','/lien-he',4);

INSERT INTO homepage_sections (key,enabled,sort_order) VALUES
 ('hero',1,1),('booking',1,2),('services',1,3),('about',1,4),('how',1,5),
 ('driver',1,6),('partner',1,7),('testimonials',1,8),('news',1,9),('faq',1,10),('contact',1,11);

INSERT INTO settings (key,value) VALUES
 ('site','{"name":"GO47","slogan":"KẾT NỐI MỌI HÀNH TRÌNH","phone":"","zalo":"","email":"","address":"Tân Tiến, Đắk Lắk","footerText":"GO47 – Taxi, giao hàng và vận chuyển tại Đắk Lắk."}'),
 ('theme','{}');

INSERT INTO categories (slug,name) VALUES ('tin-tuc','Tin tức'),('thong-bao','Thông báo');
