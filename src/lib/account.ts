import { all, first, run } from './db';
import { sha256 } from './auth';
import { normPhone } from './booking';

export const ACC_COOKIE = 'go47_acc';
const DAYS = 30;

export interface Account {
  id: number; phone: string | null; email: string | null; name: string; avatarUrl: string | null; phoneVerified: boolean; hasGoogle: boolean;
}
const rowToAccount = (r: any): Account => ({
  id: r.id, phone: r.phone, email: r.email, name: r.name, avatarUrl: r.avatar_url, phoneVerified: !!r.phone_verified, hasGoogle: !!r.google_sub,
});

export async function createAccountSession(db: D1Database, accountId: number, ip: string | null) {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const exp = new Date(Date.now() + DAYS * 864e5).toISOString();
  await run(db, 'INSERT INTO account_sessions (id,account_id,expires_at,ip) VALUES (?,?,?,?)', await sha256(token), accountId, exp, ip);
  await run(db, "UPDATE accounts SET last_login_at=datetime('now') WHERE id=?", accountId);
  await run(db, "DELETE FROM account_sessions WHERE expires_at < ?", new Date().toISOString());
  return { token, maxAge: DAYS * 86400 };
}
export async function destroyAccountSession(db: D1Database, token: string) {
  await run(db, 'DELETE FROM account_sessions WHERE id=?', await sha256(token));
}
export async function getAccountBySession(db: D1Database, token: string): Promise<Account | null> {
  const r = await first<any>(db,
    `SELECT a.* FROM account_sessions s JOIN accounts a ON a.id=s.account_id
     WHERE s.id=? AND s.expires_at > ? AND a.status='active'`, await sha256(token), new Date().toISOString());
  return r ? rowToAccount(r) : null;
}
export const findAccountByPhone = (db: D1Database, phone: string) =>
  first<any>(db, 'SELECT * FROM accounts WHERE phone=?', normPhone(phone));

/** Gắn tài khoản với hồ sơ khách hàng cùng số điện thoại (số đã xác minh bằng OTP) để thấy lịch sử đơn. */
export async function linkCustomer(db: D1Database, accountId: number, name: string, phone: string) {
  await run(db,
    `INSERT INTO customers (name,phone,account_id) VALUES (?,?,?)
     ON CONFLICT(phone) DO UPDATE SET account_id=COALESCE(customers.account_id, excluded.account_id)`, name, phone, accountId);
}

export async function createPhoneAccount(db: D1Database, phone: string, name: string) {
  const ph = normPhone(phone);
  const r = await run(db,
    `INSERT INTO accounts (phone,name,phone_verified,terms_accepted_at) VALUES (?,?,1,datetime('now'))`, ph, name);
  const id = Number(r.meta.last_row_id);
  await linkCustomer(db, id, name, ph);
  return id;
}

export interface GoogleProfile { sub: string; email: string; emailVerified: boolean; name: string; picture?: string }
/** Đăng nhập/đăng ký bằng Google. Chỉ nối vào tài khoản có sẵn khi email đã được Google xác minh. */
export async function upsertGoogleAccount(db: D1Database, g: GoogleProfile): Promise<{ id: number; blocked: boolean }> {
  const bySub = await first<any>(db, 'SELECT id,status FROM accounts WHERE google_sub=?', g.sub);
  if (bySub) return { id: bySub.id, blocked: bySub.status !== 'active' };
  if (!g.emailVerified) throw new Error('Email Google chưa được xác minh');
  const byEmail = await first<any>(db, 'SELECT id,status FROM accounts WHERE email=? AND email_verified=1', g.email.toLowerCase());
  if (byEmail) {
    await run(db, 'UPDATE accounts SET google_sub=?, avatar_url=COALESCE(avatar_url,?) WHERE id=?', g.sub, g.picture ?? null, byEmail.id);
    return { id: byEmail.id, blocked: byEmail.status !== 'active' };
  }
  const r = await run(db,
    `INSERT INTO accounts (email,google_sub,name,avatar_url,email_verified,terms_accepted_at) VALUES (?,?,?,?,1,datetime('now'))`,
    g.email.toLowerCase(), g.sub, g.name || g.email.split('@')[0], g.picture ?? null);
  return { id: Number(r.meta.last_row_id), blocked: false };
}

export const recentBookings = (db: D1Database, accountId: number, limit = 5) =>
  all<any>(db,
    `SELECT b.code,b.service_code,b.status,b.pickup_address,b.dropoff_address,b.fare,b.created_at
     FROM bookings b JOIN customers c ON c.id=b.customer_id WHERE c.account_id=? ORDER BY b.id DESC LIMIT ?`, accountId, limit);

/** Chỉ cho phép chuyển hướng về đường dẫn nội bộ (chống open redirect). */
export const safeNext = (n: unknown, fallback: string) =>
  typeof n === 'string' && /^\/(?![/\\])[\w\-./?=&#%]*$/.test(n) ? n : fallback;

export const maskPhone = (p: string) => p.slice(0, 3) + '****' + p.slice(-3);
