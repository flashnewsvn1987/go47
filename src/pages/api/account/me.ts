import type { APIRoute } from 'astro';
import { json } from '../../../lib/http';

export const prerender = false;
/** Dùng để tự điền họ tên/số điện thoại vào biểu mẫu đặt xe khi khách đã đăng nhập. */
export const GET: APIRoute = ({ locals }) => {
  const a = locals.account;
  return json({ ok: true, account: a ? { name: a.name, phone: a.phoneVerified ? a.phone : null } : null });
};
