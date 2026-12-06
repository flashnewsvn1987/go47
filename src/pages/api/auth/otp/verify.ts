import type { APIRoute } from 'astro';
import { z } from 'zod';
import { normPhone, phone } from '../../../../lib/booking';
import { json, parse } from '../../../../lib/http';
import { clientIp } from '../../../../lib/rate';
import { checkOtp, consumeOtp } from '../../../../lib/otp';
import { ACC_COOKIE, createAccountSession, createPhoneAccount, findAccountByPhone, linkCustomer, safeNext } from '../../../../lib/account';
import { run } from '../../../../lib/db';

export const prerender = false;
const schema = z.object({
  phone, code: z.string().regex(/^\d{6}$/, 'Mã gồm 6 chữ số'),
  name: z.string().trim().min(2, 'Vui lòng nhập họ tên').max(80).optional(),
  terms: z.boolean().optional(), purpose: z.enum(['login', 'link']).default('login'), next: z.string().optional(),
});

export const POST: APIRoute = async ({ request, locals, cookies, url }) => {
  const env = locals.runtime.env, db = env.DB;
  const p = await parse(request, schema, locals, 'otp-verify', 40);
  if ('error' in p) return p.error;
  const d = p.data, ph = normPhone(d.phone), next = safeNext(d.next, '/tai-khoan');

  const chk = await checkOtp(env, ph, d.code);
  if (!chk.ok) return json({ ok: false, message: chk.message }, chk.status);

  const existing = await findAccountByPhone(db, ph);

  // Gắn số điện thoại vào tài khoản đang đăng nhập (ví dụ tài khoản Google)
  if (d.purpose === 'link') {
    const me = locals.account;
    if (!me) return json({ ok: false, message: 'Bạn cần đăng nhập trước.' }, 401);
    if (existing && existing.id !== me.id) return json({ ok: false, message: 'Số điện thoại này đã gắn với một tài khoản khác.' }, 409);
    await run(db, 'UPDATE accounts SET phone=?, phone_verified=1 WHERE id=?', ph, me.id);
    await linkCustomer(db, me.id, me.name, ph);
    await consumeOtp(env, chk.id);
    return json({ ok: true, next });
  }

  let accountId: number;
  if (existing) {
    if (existing.status !== 'active') return json({ ok: false, message: 'Tài khoản này đang bị khóa. Vui lòng liên hệ GO47.' }, 403);
    accountId = existing.id;
    if (!existing.phone_verified) await run(db, 'UPDATE accounts SET phone_verified=1 WHERE id=?', accountId);
    await linkCustomer(db, accountId, existing.name, ph);
  } else {
    if (!d.name) return json({ ok: true, needName: true }); // mã đúng, cần thêm họ tên (mã chưa bị tiêu hủy)
    if (!d.terms) return json({ ok: false, message: 'Vui lòng đồng ý điều khoản sử dụng để tạo tài khoản.', fields: { terms: 'x' } }, 422);
    accountId = await createPhoneAccount(db, ph, d.name);
  }
  await consumeOtp(env, chk.id);
  const s = await createAccountSession(db, accountId, clientIp(request));
  cookies.set(ACC_COOKIE, s.token, { path: '/', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:', maxAge: s.maxAge });
  return json({ ok: true, next, created: !existing });
};
