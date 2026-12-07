import { can, audit } from './auth';
import { clientIp } from './rate';

type Ctx = { locals: App.Locals; request: Request; redirect: (p: string) => Response };

/** Kiểm tra quyền ở phía máy chủ. Trả về Response (403) nếu thiếu quyền. */
export function need(Astro: Ctx, perm: string): Response | null {
  return can(Astro.locals.user, perm) ? null : new Response('Bạn không có quyền thực hiện thao tác này.', { status: 403 });
}
export async function body(request: Request) {
  const fd = await request.formData();
  const o: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === 'string') o[k] = v.trim();
  return { o, fd };
}
export const log = (Astro: Ctx, domain: 'cms' | 'ops' | 'auth' | 'system', action: string, entity?: string, id?: string | number, detail?: string) =>
  audit(Astro.locals.runtime.env.DB, Astro.locals.user, domain, action, entity, id, detail, clientIp(Astro.request));

export const STATUS_LABEL: Record<string, string> = { new: 'Mới', confirmed: 'Đã xác nhận', assigned: 'Đã gán tài xế', in_progress: 'Đang chạy', completed: 'Hoàn tất', cancelled: 'Đã hủy' };
export const SERVICE_LABEL: Record<string, string> = { ride: 'Đặt xe', delivery: 'Giao hàng', cargo: 'Vận chuyển', rental: 'Xe hợp đồng' };
export const fmtDate = (s: string | null | undefined) =>
  s ? new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z').toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }) : '—';

/* ---- Điều phối (Phase 3–4) ---- */
export const DISPATCH_LABEL: Record<string, string> = { searching: 'Đang tìm tài xế', assigned: 'Tài xế đã nhận', exhausted: 'Hết tài xế – cần xử lý', manual: 'Gán tay', stopped: 'Đã dừng tự tìm' };
export const OFFER_LABEL: Record<string, string> = { pending: 'Đang chờ', accepted: 'Đã nhận', declined: 'Từ chối', expired: 'Bỏ lỡ', cancelled: 'Đã hủy' };
export const EVENT_LABEL: Record<string, string> = {
  created: 'Khách đặt xe', dispatch_started: 'Bắt đầu tìm tài xế', offered: 'Chào chuyến', accepted: 'Tài xế nhận', declined: 'Tài xế từ chối', offer_expired: 'Lời chào hết hạn',
  arrived: 'Đã đến điểm đón', started: 'Bắt đầu chuyến', completed: 'Hoàn thành', cancelled: 'Hủy', driver_cancelled: 'Tài xế hủy nhận', assigned_manual: 'Nhân viên gán tài xế',
  dispatch_exhausted: 'Hết tài xế phù hợp', dispatch_stopped: 'Dừng tự tìm', status_changed: 'Đổi trạng thái',
};
export const ACTOR_LABEL: Record<string, string> = { customer: 'Khách', driver: 'Tài xế', staff: 'Nhân viên', system: 'Hệ thống' };
