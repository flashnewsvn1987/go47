import { all, first, run } from './db';

export interface SessionUser {
  id: number; email: string; name: string; roles: string[]; permissions: string[];
}
export const SESSION_COOKIE = 'go47_session';
const SESSION_DAYS = 7;
const ITER = 100_000; // giới hạn của Workers cho PBKDF2

const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pbkdf2(password: string, salt: Uint8Array, iter: number) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
}
export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITER}$${b64(salt)}$${b64(await pbkdf2(password, salt, ITER))}`;
}
export async function verifyPassword(password: string, stored: string) {
  const [alg, iter, salt, hash] = stored.split('$');
  if (alg !== 'pbkdf2') return false;
  const got = new Uint8Array(await pbkdf2(password, unb64(salt), Number(iter)));
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}
export async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createSession(db: D1Database, userId: number, ip: string | null) {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const exp = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  await run(db, 'INSERT INTO sessions (id,user_id,expires_at,ip) VALUES (?,?,?,?)', await sha256(token), userId, exp, ip);
  await run(db, "UPDATE users SET last_login_at=datetime('now') WHERE id=?", userId);
  await run(db, "DELETE FROM sessions WHERE expires_at < datetime('now')");
  return { token, maxAge: SESSION_DAYS * 86400 };
}
export async function destroySession(db: D1Database, token: string) {
  await run(db, 'DELETE FROM sessions WHERE id=?', await sha256(token));
}
export async function getSessionUser(db: D1Database, token: string): Promise<SessionUser | null> {
  const row = await first<{ id: number; email: string; name: string }>(
    db,
    `SELECT u.id,u.email,u.name FROM sessions s JOIN users u ON u.id=s.user_id
     WHERE s.id=? AND s.expires_at > ? AND u.status='active'`,
    await sha256(token), new Date().toISOString(),
  );
  if (!row) return null;
  const roles = (await all<{ code: string }>(db, 'SELECT r.code FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=?', row.id)).map((r) => r.code);
  let permissions: string[];
  if (roles.includes('SUPER_ADMIN')) {
    permissions = (await all<{ code: string }>(db, 'SELECT code FROM permissions')).map((p) => p.code);
  } else {
    permissions = (await all<{ code: string }>(db,
      `SELECT DISTINCT p.code FROM user_roles ur
       JOIN role_permissions rp ON rp.role_id=ur.role_id JOIN permissions p ON p.id=rp.permission_id
       WHERE ur.user_id=?`, row.id)).map((p) => p.code);
  }
  return { ...row, roles, permissions };
}
export const can = (u: SessionUser | null | undefined, perm: string) => !!u && u.permissions.includes(perm);

export async function audit(db: D1Database, u: SessionUser | null, domain: 'cms' | 'ops' | 'auth' | 'system',
  action: string, entity?: string, entityId?: string | number, detail?: string, ip?: string | null) {
  await run(db, 'INSERT INTO audit_logs (user_id,domain,action,entity,entity_id,detail,ip) VALUES (?,?,?,?,?,?,?)',
    u?.id ?? null, domain, action, entity ?? null, entityId != null ? String(entityId) : null, detail ?? null, ip ?? null);
}
