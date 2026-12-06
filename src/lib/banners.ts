import { all, safe } from './db';

export const BANNER_POSITIONS: Record<string, string> = {
  'top-bar': 'Thanh thông báo trên cùng (mọi trang)',
  'home-hero': 'Trang chủ – nền khu vực đầu trang',
  'home-promo': 'Trang chủ – dải khuyến mãi sau mục dịch vụ',
  'news-top': 'Trang Tin tức – đầu trang',
};
export interface Banner {
  id: number; title: string; subtitle: string | null; position: string; image_desktop: string | null; image_mobile: string | null; alt: string | null;
  cta_label: string | null; cta_href: string | null; starts_at: string | null; ends_at: string | null; enabled: number; sort_order: number;
}
/** Banner đang hiển thị: bật, trong khoảng lịch (giờ lưu UTC). */
export const BANNER_LIVE = `enabled=1 AND (starts_at IS NULL OR starts_at<=datetime('now')) AND (ends_at IS NULL OR ends_at>=datetime('now'))`;
export const getBanners = (db: D1Database, position: string, limit = 6) =>
  safe(() => all<Banner>(db, `SELECT * FROM banners WHERE position=? AND ${BANNER_LIVE} ORDER BY sort_order,id LIMIT ?`, position, limit), []);
