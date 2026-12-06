-- GO47 v0.6: Phase 3 (tự tìm tài xế, chào chuyến lần lượt) + Phase 4 (vòng đời chuyến, theo dõi trực tiếp).
-- AN TOÀN CHO PRODUCTION: chỉ ADD COLUMN (cho phép NULL) và CREATE INDEX mới. Không DROP/UPDATE/DELETE dữ liệu cũ.

-- Trạng thái điều phối tự động của đơn: NULL (đơn cũ/không tự điều) | searching | assigned | exhausted | manual | stopped
ALTER TABLE bookings ADD COLUMN dispatch_status TEXT;
ALTER TABLE bookings ADD COLUMN dispatch_started_at TEXT;

-- Mốc thời gian của chuyến (status giữ nguyên enum cũ; "đã đến điểm đón" = arrived_at khác NULL khi status='assigned')
ALTER TABLE bookings ADD COLUMN arrived_at TEXT;
ALTER TABLE bookings ADD COLUMN started_at TEXT;
ALTER TABLE bookings ADD COLUMN completed_at TEXT;
ALTER TABLE bookings ADD COLUMN cancelled_by TEXT;       -- customer | driver | staff | system
ALTER TABLE bookings ADD COLUMN cancel_reason TEXT;

-- Chỉ mục một phần: quét đơn đang tìm tài xế và lời chào còn hiệu lực chỉ chạm vài dòng, dù bảng lớn đến đâu.
CREATE INDEX idx_bookings_searching ON bookings(id) WHERE dispatch_status='searching';
CREATE INDEX idx_offers_pending_exp ON booking_offers(expires_at) WHERE status='pending';

-- Cài đặt mặc định (INSERT OR IGNORE: không ghi đè nếu quản trị viên đã chỉnh)
INSERT OR IGNORE INTO settings (key,value) VALUES ('dispatch.auto','1');
