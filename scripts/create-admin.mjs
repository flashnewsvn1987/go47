// Dùng: npm run admin:create -- email@go47.vn "Mật khẩu mạnh" "Tên hiển thị" [--remote]
import { webcrypto as crypto, randomBytes } from 'node:crypto';
import { execSync } from 'node:child_process';
import { writeFileSync, unlinkSync } from 'node:fs';

const [email, password, name = 'Super Admin'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const remote = process.argv.includes('--remote');
if (!email || !password || password.length < 10) {
  console.error('Cần email và mật khẩu từ 10 ký tự.'); process.exit(1);
}
const salt = randomBytes(16);
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
const hash = `pbkdf2$100000$${salt.toString('base64')}$${Buffer.from(bits).toString('base64')}`;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const sql = `INSERT INTO users (email,name,password_hash) VALUES (${q(email)},${q(name)},${q(hash)});
INSERT INTO user_roles (user_id,role_id) SELECT u.id,r.id FROM users u,roles r WHERE u.email=${q(email)} AND r.code='SUPER_ADMIN';`;
writeFileSync('.tmp-admin.sql', sql);
try {
  execSync(`npx wrangler d1 execute go47-db ${remote ? '--remote' : '--local'} --file=.tmp-admin.sql`, { stdio: 'inherit' });
  console.log('Đã tạo Super Admin:', email);
} finally { unlinkSync('.tmp-admin.sql'); }
