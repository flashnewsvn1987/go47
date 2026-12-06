import { first, run } from './db';
import { normPhone } from './booking';

const enc = new TextEncoder();
async function hmac(secret: string, msg: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(msg)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const eq = (a: string, b: string) => { // so sánh thời gian không đổi
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};
const OTP_TTL_MIN = 5, MAX_ATTEMPTS = 5;

export const newOtp = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');

export async function storeOtp(env: Env, phone: string, code: string, ip: string | null) {
  const ph = normPhone(phone);
  await run(env.DB, "UPDATE otp_codes SET used_at=datetime('now') WHERE phone=? AND used_at IS NULL", ph);
  await run(env.DB, 'INSERT INTO otp_codes (phone,code_hash,expires_at,ip) VALUES (?,?,?,?)',
    ph, await hmac(env.OTP_SECRET || 'go47-dev-secret', `${ph}:${code}`), new Date(Date.now() + OTP_TTL_MIN * 60000).toISOString(), ip);
  await run(env.DB, "DELETE FROM otp_codes WHERE created_at < datetime('now','-1 day')");
}

export type OtpCheck = { ok: true; id: number } | { ok: false; status: number; message: string };
/** Kiểm tra mã. Không đánh dấu đã dùng (gọi consumeOtp khi hoàn tất), để bước nhập tên không buộc gửi lại mã. */
export async function checkOtp(env: Env, phone: string, code: string): Promise<OtpCheck> {
  const ph = normPhone(phone);
  const row = await first<any>(env.DB,
    'SELECT * FROM otp_codes WHERE phone=? AND used_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1', ph, new Date().toISOString());
  if (!row) return { ok: false, status: 400, message: 'Mã đã hết hạn. Vui lòng gửi lại mã mới.' };
  if (row.attempts >= MAX_ATTEMPTS) return { ok: false, status: 429, message: 'Bạn nhập sai quá nhiều lần. Vui lòng gửi lại mã mới.' };
  const want = await hmac(env.OTP_SECRET || 'go47-dev-secret', `${ph}:${code}`);
  if (!eq(want, row.code_hash)) {
    await run(env.DB, 'UPDATE otp_codes SET attempts=attempts+1 WHERE id=?', row.id);
    return { ok: false, status: 400, message: 'Mã chưa đúng. Vui lòng kiểm tra lại.' };
  }
  return { ok: true, id: row.id };
}
export const consumeOtp = (env: Env, id: number) => run(env.DB, "UPDATE otp_codes SET used_at=datetime('now') WHERE id=?", id);

/** Gửi SMS qua nhà cung cấp cấu hình bằng biến môi trường. */
export async function sendSms(env: Env, phone: string, text: string, host: string): Promise<{ ok: boolean; error?: string }> {
  const to = '84' + normPhone(phone).slice(1);
  try {
    if (env.SMS_PROVIDER === 'speedsms') {
      if (!env.SPEEDSMS_TOKEN) return { ok: false, error: 'Thiếu SPEEDSMS_TOKEN' };
      const res = await fetch('https://api.speedsms.vn/index.php/sms/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Basic ' + btoa(env.SPEEDSMS_TOKEN + ':x') },
        body: JSON.stringify({ to: [to], content: text, sms_type: Number(env.SPEEDSMS_TYPE || 2), sender: env.SMS_SENDER || '' }),
      });
      const j: any = await res.json().catch(() => ({}));
      return j?.status === 'success' ? { ok: true } : { ok: false, error: `SpeedSMS: ${j?.message ?? res.status}` };
    }
    if (env.SMS_PROVIDER === 'webhook') {
      if (!env.SMS_WEBHOOK_URL) return { ok: false, error: 'Thiếu SMS_WEBHOOK_URL' };
      const res = await fetch(env.SMS_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(env.SMS_WEBHOOK_SECRET ? { authorization: `Bearer ${env.SMS_WEBHOOK_SECRET}` } : {}) },
        body: JSON.stringify({ to, text }),
      });
      return res.ok ? { ok: true } : { ok: false, error: `Webhook: HTTP ${res.status}` };
    }
    if (!env.SMS_PROVIDER && (host === 'localhost' || host === '127.0.0.1')) {
      console.log(`[OTP DEV] ${phone}: ${text}`); // chỉ in ra terminal khi chạy máy dev
      return { ok: true };
    }
    return { ok: false, error: 'Chưa cấu hình nhà cung cấp SMS' };
  } catch (e) { return { ok: false, error: (e as Error).message }; }
}
