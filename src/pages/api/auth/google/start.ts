import type { APIRoute } from 'astro';
import { GOOGLE_STATE_COOKIE, googleAuthUrl, googleReady } from '../../../../lib/google';
import { safeNext } from '../../../../lib/account';

export const prerender = false;
export const GET: APIRoute = async ({ locals, cookies, url, redirect }) => {
  const env = locals.runtime.env;
  const next = safeNext(url.searchParams.get('next'), '/tai-khoan');
  if (!googleReady(env)) return redirect(`/dang-nhap?error=google_off&next=${encodeURIComponent(next)}`);
  const rnd = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const state = rnd(), nonce = rnd();
  cookies.set(GOOGLE_STATE_COOKIE, JSON.stringify({ state, nonce, next }), { path: '/api/auth/google', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:', maxAge: 600 });
  return redirect(googleAuthUrl(env, url.origin, state, nonce));
};
