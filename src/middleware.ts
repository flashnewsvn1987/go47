import { defineMiddleware } from 'astro:middleware';
import { getSessionUser, SESSION_COOKIE } from './lib/auth';
import { ACC_COOKIE, getAccountBySession } from './lib/account';

export const onRequest = defineMiddleware(async (ctx, next) => {
  const { request, url, cookies, locals, redirect } = ctx;
  locals.user = null;
  locals.account = null;

  // Chặn CSRF cho mọi yêu cầu ghi: Origin phải trùng host
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && (url.pathname.startsWith('/api') || url.pathname.startsWith('/admin'))) {
    const origin = request.headers.get('origin');
    if (!origin || new URL(origin).host !== url.host) return new Response('Forbidden', { status: 403 });
  }

  const isAdmin = url.pathname.startsWith('/admin');
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (token && (isAdmin || url.pathname.startsWith('/api/admin'))) {
    locals.user = await getSessionUser(locals.runtime.env.DB, token).catch(() => null);
  }

  // Tài khoản khách hàng/đối tác (tách biệt hoàn toàn với phiên nhân viên)
  const acc = cookies.get(ACC_COOKIE)?.value;
  if (acc && !isAdmin && !url.pathname.startsWith('/media')) locals.account = await getAccountBySession(locals.runtime.env.DB, acc).catch(() => null);

  if (isAdmin && url.pathname !== '/admin/login' && url.pathname !== '/admin/setup') {
    if (!locals.user) return redirect('/admin/login');
    const needs = url.pathname.startsWith('/admin/cms') ? 'cms.access' : url.pathname.startsWith('/admin/ops') ? 'ops.access' : null;
    if (needs && !locals.user.permissions.includes(needs)) return new Response('Bạn không có quyền vào khu vực này.', { status: 403 });
  }

  const res = await next();
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (/^\/(tai-khoan|dang-nhap|dang-ky|doi-tac\/(ho-so|dang-ky)|tai-xe|api\/(auth|account|partner|driver))/.test(url.pathname)) res.headers.set('Cache-Control', 'private, no-store');
  if (isAdmin) { res.headers.set('X-Frame-Options', 'DENY'); res.headers.set('Cache-Control', 'no-store'); }
  return res;
});
