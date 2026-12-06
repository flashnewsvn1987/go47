import type { APIRoute } from 'astro';
import { z } from 'zod';
import { normPhone, phone } from '../../../../lib/booking';
import { json, parse } from '../../../../lib/http';
import { rateLimit, clientIp } from '../../../../lib/rate';
import { newOtp, sendSms, storeOtp } from '../../../../lib/otp';
import { maskPhone } from '../../../../lib/account';
import { run } from '../../../../lib/db';

export const prerender = false;
export const POST: APIRoute = async ({ request, locals, url }) => {
  const env = locals.runtime.env;
  const p = await parse(request, z.object({ phone }), locals, 'otp-ip', 12);
  if ('error' in p) return p.error;
  const ph = normPhone(p.data.phone);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (!local && !env.OTP_SECRET) return json({ ok: false, message: 'Hệ thống đăng nhập bằng SMS chưa được cấu hình.' }, 503);

  if (await env.KV?.get(`otpcd:${ph}`)) return json({ ok: false, message: 'Vui lòng đợi khoảng 1 phút để nhận mã mới.' }, 429);
  if (!(await rateLimit(env.KV, `otp-phone:${ph}`, 5, 3600)))
    return json({ ok: false, message: 'Số này đã nhận quá nhiều mã. Vui lòng thử lại sau 1 giờ.' }, 429);

  const code = newOtp();
  await storeOtp(env, ph, code, clientIp(request));
  const sent = await sendSms(env, ph, `${code} là mã xác thực GO47 của bạn. Có hiệu lực 5 phút. Không chia sẻ mã này với bất kỳ ai.`, url.hostname);
  if (!sent.ok) {
    console.error('[sms]', sent.error);
    await run(env.DB, "UPDATE otp_codes SET used_at=datetime('now') WHERE phone=? AND used_at IS NULL", ph);
    return json({ ok: false, message: 'Chưa gửi được tin nhắn. Vui lòng thử lại sau hoặc đăng nhập bằng Google.' }, 502);
  }
  await env.KV?.put(`otpcd:${ph}`, '1', { expirationTtl: 60 });
  return json({ ok: true, message: `Đã gửi mã đến ${maskPhone(ph)}`, resendIn: 60 });
};
