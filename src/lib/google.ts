import type { GoogleProfile } from './account';

export const googleReady = (env: Env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
export const GOOGLE_STATE_COOKIE = 'go47_oauth';

export const googleAuthUrl = (env: Env, origin: string, state: string, nonce: string) =>
  'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!, redirect_uri: `${origin}/api/auth/google/callback`, response_type: 'code',
    scope: 'openid email profile', state, nonce, prompt: 'select_account',
  });

/** Đổi `code` lấy id_token trực tiếp từ Google qua TLS (không cần kiểm chữ ký theo hướng dẫn của Google), rồi kiểm aud/iss/exp/nonce. */
export async function exchangeGoogleCode(env: Env, origin: string, code: string, nonce: string): Promise<GoogleProfile> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, redirect_uri: `${origin}/api/auth/google/callback`, grant_type: 'authorization_code' }),
  });
  if (!res.ok) throw new Error('Google từ chối mã đăng nhập');
  const { id_token } = (await res.json()) as { id_token?: string };
  if (!id_token) throw new Error('Thiếu id_token');
  const part = id_token.split('.')[1];
  const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));
  if (payload.aud !== env.GOOGLE_CLIENT_ID) throw new Error('Sai aud');
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(payload.iss)) throw new Error('Sai iss');
  if (payload.exp * 1000 < Date.now()) throw new Error('Token hết hạn');
  if (payload.nonce !== nonce) throw new Error('Sai nonce');
  return { sub: String(payload.sub), email: String(payload.email ?? ''), emailVerified: payload.email_verified === true, name: String(payload.name ?? ''), picture: payload.picture };
}
