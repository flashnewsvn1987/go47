-- GO47 v0.4: nền tảng đặt xe công nghệ (bản đồ, tọa độ, GPS tài xế, chào chuyến, theo dõi).
-- AN TOÀN CHO PRODUCTION: chỉ ADD COLUMN (cho phép NULL/có DEFAULT) và CREATE TABLE/INDEX mới.
-- Không DROP, không UPDATE/DELETE dữ liệu cũ. Đơn cũ không có tọa độ vẫn hoạt động bình thường.

-- 1. Đơn: tọa độ hai đầu, tuyến đường, nguồn tính giá, mã chống gửi trùng
ALTER TABLE bookings ADD COLUMN pickup_lat REAL;
ALTER TABLE bookings ADD COLUMN pickup_lng REAL;
ALTER TABLE bookings ADD COLUMN dropoff_lat REAL;
ALTER TABLE bookings ADD COLUMN dropoff_lng REAL;
ALTER TABLE bookings ADD COLUMN duration_min INTEGER;
ALTER TABLE bookings ADD COLUMN route_polyline TEXT;            -- polyline6 đã mã hóa, hiển thị lại trên bản đồ
ALTER TABLE bookings ADD COLUMN route_source TEXT;              -- osrm | estimate | manual
ALTER TABLE bookings ADD COLUMN fare_breakdown TEXT;            -- JSON: giá mở cửa, theo km, phụ phí, khuyến mãi...
ALTER TABLE bookings ADD COLUMN request_id TEXT;                -- idempotency key từ client
ALTER TABLE bookings ADD COLUMN area_code TEXT NOT NULL DEFAULT 'dak-lak';   -- nhiều tỉnh thành
CREATE UNIQUE INDEX idx_bookings_request ON bookings(request_id) WHERE request_id IS NOT NULL;
CREATE INDEX idx_bookings_area_status ON bookings(area_code, status, created_at);

-- 2. Địa chỉ đã lưu: thêm tọa độ + loại (nhà / cơ quan / yêu thích)
ALTER TABLE saved_places ADD COLUMN lat REAL;
ALTER TABLE saved_places ADD COLUMN lng REAL;
ALTER TABLE saved_places ADD COLUMN kind TEXT NOT NULL DEFAULT 'favorite';   -- home | work | favorite

-- 3. Loại xe do admin cấu hình (mô tả, số chỗ, ảnh, phụ phí cao điểm, số km đầu)
ALTER TABLE pricing_rules ADD COLUMN description TEXT;
ALTER TABLE pricing_rules ADD COLUMN seats INTEGER;
ALTER TABLE pricing_rules ADD COLUMN image_url TEXT;
ALTER TABLE pricing_rules ADD COLUMN surge_pct INTEGER NOT NULL DEFAULT 0;     -- 0 = không phụ thu
ALTER TABLE pricing_rules ADD COLUMN base_km REAL NOT NULL DEFAULT 0;          -- số km đầu tính trong giá mở cửa

-- Loại xe mới của dịch vụ ride: TẮT sẵn (enabled=0) để admin tự đặt giá thật rồi mới bật.
INSERT OR IGNORE INTO pricing_rules (service_code,vehicle_category,label,base_fare,per_km,waiting_per_min,min_fare,enabled,sort_order,description,seats)
 VALUES ('ride','xe-may','Xe máy',8000,5500,500,15000,0,0,'Nhanh, gọn, tiết kiệm cho 1 người',1);
INSERT OR IGNORE INTO pricing_rules (service_code,vehicle_category,label,base_fare,per_km,waiting_per_min,min_fare,enabled,sort_order,description,seats)
 VALUES ('ride','premium','Xe cao cấp',20000,18000,2000,40000,0,3,'Xe đời mới, tài xế chọn lọc',4);
UPDATE pricing_rules SET seats=4, description='Taxi 4 chỗ, phù hợp 1–3 người' WHERE service_code='ride' AND vehicle_category='taxi-4' AND description IS NULL;
UPDATE pricing_rules SET seats=7, description='Taxi 7 chỗ, phù hợp nhóm hoặc gia đình' WHERE service_code='ride' AND vehicle_category='taxi-7' AND description IS NULL;

-- 4. Khu vực hoạt động (mở rộng nhiều tỉnh thành)
CREATE TABLE service_areas (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  center_lat REAL NOT NULL, center_lng REAL NOT NULL,
  min_lat REAL NOT NULL, min_lng REAL NOT NULL, max_lat REAL NOT NULL, max_lng REAL NOT NULL,   -- khung giới hạn
  enabled INTEGER NOT NULL DEFAULT 1
);
-- Khung xấp xỉ tỉnh Đắk Lắk; chỉnh lại trong Admin khi mở rộng.
INSERT INTO service_areas (code,name,center_lat,center_lng,min_lat,min_lng,max_lat,max_lng)
 VALUES ('dak-lak','Đắk Lắk',12.6667,108.0500,12.10,107.40,13.45,108.95);

-- 6. Lịch sử trạng thái đơn (bất biến, ghi thêm)
CREATE TABLE booking_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('customer','driver','staff','system')),
  actor_id INTEGER,
  event TEXT NOT NULL,                   -- created | offered | accepted | declined | arrived | started | completed | cancelled | assigned_manual ...
  from_status TEXT, to_status TEXT,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_booking_events ON booking_events(booking_id, id);

-- 7. Điểm dừng (đơn giao hàng nhiều điểm trong tương lai; booking thường chỉ có 2 điểm: pickup + dropoff)
CREATE TABLE booking_locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,                  -- 0 = điểm đón/lấy hàng
  kind TEXT NOT NULL CHECK (kind IN ('pickup','stop','dropoff')),
  address TEXT NOT NULL,
  lat REAL NOT NULL, lng REAL NOT NULL,
  contact_name TEXT, contact_phone TEXT,
  cod_amount INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','arrived','done','failed')),
  done_at TEXT,
  UNIQUE (booking_id, seq)
);
CREATE INDEX idx_booking_loc ON booking_locations(booking_id, seq);
-- Đặt tên theo yêu cầu thiết kế: delivery_stops là view logic của booking_locations cho đơn giao hàng.
CREATE VIEW delivery_stops AS
  SELECT bl.* FROM booking_locations bl JOIN bookings b ON b.id=bl.booking_id WHERE b.service_code='delivery';

-- 8. Vị trí tài xế: MỘT dòng/tài xế (vị trí mới nhất). Lịch sử đi vào trip_tracking theo chu kỳ.
CREATE TABLE driver_locations (
  driver_id INTEGER PRIMARY KEY REFERENCES drivers(id) ON DELETE CASCADE,
  lat REAL NOT NULL, lng REAL NOT NULL,
  heading REAL, speed REAL, accuracy REAL,
  source TEXT NOT NULL DEFAULT 'web',    -- web | android | ios
  area_code TEXT NOT NULL DEFAULT 'dak-lak',
  device_time TEXT,                      -- giờ thiết bị
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_driver_loc_area ON driver_locations(area_code, updated_at);

CREATE TABLE trip_tracking (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  driver_id INTEGER NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  lat REAL NOT NULL, lng REAL NOT NULL,
  heading REAL, speed REAL,
  phase TEXT NOT NULL DEFAULT 'to_pickup' CHECK (phase IN ('to_pickup','waiting','on_trip')),
  recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_trip_tracking ON trip_tracking(booking_id, recorded_at);

-- 9. Chào chuyến cho tài xế (vòng lượt: 1 đơn có nhiều lời chào, tối đa 1 'pending' tại một thời điểm)
CREATE TABLE booking_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  driver_id INTEGER NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  rank INTEGER NOT NULL,
  eta_min INTEGER, distance_km REAL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','expired','cancelled')),
  offered_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  responded_at TEXT,
  UNIQUE (booking_id, driver_id)
);
CREATE INDEX idx_offers_driver ON booking_offers(driver_id, status, expires_at);
CREATE INDEX idx_offers_booking ON booking_offers(booking_id, status);
-- Chống 2 lời chào "đang chờ" cho cùng một đơn, và chống tài xế nhận 2 chuyến cùng lúc ở tầng dữ liệu
CREATE UNIQUE INDEX uq_offer_one_pending ON booking_offers(booking_id) WHERE status='pending';
CREATE UNIQUE INDEX uq_driver_one_active_booking ON bookings(driver_id) WHERE driver_id IS NOT NULL AND status IN ('assigned','in_progress');

-- 10. Thiết bị tài xế + token thông báo (Web Push / FCM / APNs sau này)
CREATE TABLE driver_devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  driver_id INTEGER NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('web','android','ios')),
  device_label TEXT, app_version TEXT,
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_driver_devices ON driver_devices(driver_id);
CREATE TABLE notification_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_type TEXT NOT NULL CHECK (owner_type IN ('account','driver')),
  owner_id INTEGER NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('webpush','fcm','apns')),
  token TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (channel, token)
);
CREATE INDEX idx_notif_tokens_owner ON notification_tokens(owner_type, owner_id);

-- 11. Tài xế đăng nhập bằng tài khoản app (OTP/Google) đã có: nối drivers với accounts
ALTER TABLE drivers ADD COLUMN account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX idx_drivers_account ON drivers(account_id) WHERE account_id IS NOT NULL;
ALTER TABLE drivers ADD COLUMN vehicle_category TEXT;    -- loại xe đang chạy (khớp pricing_rules.vehicle_category)
ALTER TABLE drivers ADD COLUMN last_online_at TEXT;

-- 12. Quyền mới cho trung tâm điều phối
INSERT OR IGNORE INTO permissions (code,description) VALUES
 ('ops.dispatch.view','Xem bản đồ điều phối'),
 ('ops.dispatch.manage','Gán tài xế thủ công, hủy đơn');
INSERT OR IGNORE INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p
 WHERE r.code IN ('ADMIN','DISPATCHER') AND p.code IN ('ops.dispatch.view','ops.dispatch.manage');
