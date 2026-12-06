import type { APIRoute } from 'astro';
import { GOOGLE_STATE_COOKIE, exchangeGoogleCode, googleReady } from '../../../../lib/google';
import { ACC_COOKIE, createAccountSession, safeNext, upsertGoogleAccount } from '../../../../lib/account';
import { clientIp } from '../../../../lib/rate';

export const prerender = false;
export const GET: APIRoute = async ({ locals, cookies, url, request, redirect }) => {
  const env = locals.runtime.env;
  const raw = cookies.get(GOOGLE_STATE_COOKIE)?.value;
  cookies.delete(GOOGLE_STATE_COOKIE, { path: '/api/auth/google' });
  let saved: { state: string; nonce: string; next: string } | null = null;
  try { saved = raw ? JSON.parse(raw) : null; } catch { /* bỏ qua */ }
  const fail = (e: string) => redirect(`/dang-nhap?error=${e}`);

  if (!googleReady(env) || !saved) return fail('google_fail');
  if (url.searchParams.get('error')) return fail('google_cancel');
  const code = url.searchParams.get('code');
  if (!code || url.searchParams.get('state') !== saved.state) return fail('google_fail');
  try {
    const profile = await exchangeGoogleCode(env, url.origin, code, saved.nonce);
    const acc = await upsertGoogleAccount(env.DB, profile);
    if (acc.blocked) return fail('blocked');
    const s = await createAccountSession(env.DB, acc.id, clientIp(request));
    cookies.set(ACC_COOKIE, s.token, { path: '/', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:', maxAge: s.maxAge });
    return redirect(safeNext(saved.next, '/tai-khoan'));
  } catch (e) {
    console.error('[google]', (e as Error).message);
    return fail('google_fail');
  }
};
