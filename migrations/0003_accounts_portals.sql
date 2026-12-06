-- GO47 v0.2: tài khoản khách hàng/đối tác (SĐT + Google), hồ sơ đối tác nhiều bước, cấu hình cổng

CREATE TABLE accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT UNIQUE,
  email TEXT UNIQUE,
  google_sub TEXT UNIQUE,
  name TEXT NOT NULL,
  avatar_url TEXT,
  phone_verified INTEGER NOT NULL DEFAULT 0,
  email_verified INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked')),
  terms_accepted_at TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE account_sessions (
  id TEXT PRIMARY KEY,                       -- SHA-256 của token
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_acc_sessions_acc ON account_sessions(account_id);
CREATE INDEX idx_acc_sessions_exp ON account_sessions(expires_at);

CREATE TABLE otp_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_otp_phone ON otp_codes(phone, created_at);

CREATE TABLE saved_places (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  address TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_places_acc ON saved_places(account_id);

ALTER TABLE customers ADD COLUMN account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL;
ALTER TABLE partners  ADD COLUMN account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL;
CREATE INDEX idx_customers_account ON customers(account_id);

-- Hồ sơ đối tác nhiều bước (lưu nháp, yêu cầu bổ sung, duyệt)
CREATE TABLE partner_applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('driver','vehicle','company')),
  services TEXT NOT NULL DEFAULT '[]',        -- ["ride","delivery","cargo"]
  data TEXT NOT NULL DEFAULT '{}',            -- JSON các trường đã nhập
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','need_info','approved','rejected')),
  review_note TEXT,
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  submitted_at TEXT,
  partner_id INTEGER REFERENCES partners(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX idx_app_account ON partner_applications(account_id);   -- mỗi tài khoản một hồ sơ
CREATE INDEX idx_app_status ON partner_applications(status, submitted_at);

CREATE TABLE application_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL REFERENCES partner_applications(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL,
  r2_key TEXT NOT NULL,                       -- private/..., KHÔNG phục vụ công khai
  filename TEXT,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected')),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_appdoc_app ON application_documents(application_id, doc_type);

-- Quyền mới: chỉnh giao diện cổng khách hàng/đối tác, duyệt hồ sơ, quản lý tài khoản
INSERT INTO permissions (code,description) VALUES
 ('cms.portals.manage','Giao diện cổng khách hàng và đối tác'),
 ('ops.applications.review','Duyệt hồ sơ đối tác'),
 ('ops.accounts.manage','Tài khoản người dùng ứng dụng');

INSERT INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p
  WHERE r.code IN ('ADMIN','CONTENT_MANAGER') AND p.code='cms.portals.manage';
INSERT INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p
  WHERE r.code IN ('ADMIN','DRIVER_MANAGER') AND p.code='ops.applications.review';
INSERT INTO role_permissions SELECT r.id,p.id FROM roles r,permissions p
  WHERE r.code IN ('ADMIN','CUSTOMER_SUPPORT') AND p.code='ops.accounts.manage';
