import { all, first, safe } from './db';

export interface SiteSettings {
  name: string; slogan: string; phone: string; zalo: string; email: string; address: string; footerText: string;
}
export const DEFAULT_SITE: SiteSettings = {
  name: 'GO47', slogan: 'KẾT NỐI MỌI HÀNH TRÌNH', phone: '', zalo: '', email: '',
  address: 'Tân Tiến, Đắk Lắk', footerText: 'GO47 – Taxi, giao hàng và vận chuyển tại Đắk Lắk.',
};
export async function getSite(db: D1Database): Promise<SiteSettings> {
  const row = await safe(() => first<{ value: string }>(db, "SELECT value FROM settings WHERE key='site'"), null);
  try { return { ...DEFAULT_SITE, ...(row ? JSON.parse(row.value) : {}) }; } catch { return DEFAULT_SITE; }
}
export interface MenuItem { id: number; parent_id: number | null; label: string; href: string }
export async function getMenu(db: D1Database, location: 'main' | 'footer'): Promise<MenuItem[]> {
  return safe(() => all<MenuItem>(db,
    `SELECT i.id,i.parent_id,i.label,i.href FROM menu_items i JOIN menus m ON m.id=i.menu_id
     WHERE m.location=? AND i.enabled=1 ORDER BY i.sort_order,i.id`, location), []);
}
export async function getServices(db: D1Database) {
  return safe(() => all<{ code: string; name: string; description: string; href: string; icon: string }>(db,
    'SELECT code,name,description,href,icon FROM services WHERE enabled=1 ORDER BY sort_order'), []);
}
