import type { APIRoute } from 'astro';
import { destroySession, SESSION_COOKIE } from '../../lib/auth';
export const prerender = false;
export const POST: APIRoute = async ({ cookies, locals, redirect }) => {
  const t = cookies.get(SESSION_COOKIE)?.value;
  if (t) await destroySession(locals.runtime.env.DB, t);
  cookies.delete(SESSION_COOKIE, { path: '/' });
  return redirect('/admin/login');
};
