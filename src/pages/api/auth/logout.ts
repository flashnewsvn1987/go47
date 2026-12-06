import type { APIRoute } from 'astro';
import { ACC_COOKIE, destroyAccountSession } from '../../../lib/account';

export const prerender = false;
export const POST: APIRoute = async ({ cookies, locals, redirect }) => {
  const t = cookies.get(ACC_COOKIE)?.value;
  if (t) await destroyAccountSession(locals.runtime.env.DB, t).catch(() => {});
  cookies.delete(ACC_COOKIE, { path: '/' });
  return redirect('/', 303);
};
