import { first, safe } from './db';

export interface SeoSettings {
  titleSuffix: string; defaultDescription: string; ogImage: string; twitter: string; facebook: string; robotsExtra: string; orgName: string; localBusiness: boolean;
}
export const DEFAULT_SEO: SeoSettings = {
  titleSuffix: 'GO47', defaultDescription: 'GO47 – taxi, giao hàng và vận chuyển hàng hóa tại Đắk Lắk. KẾT NỐI MỌI HÀNH TRÌNH.',
  ogImage: '/og-default.png', twitter: '', facebook: '', robotsExtra: '', orgName: 'GO47', localBusiness: true,
};
export async function getSeo(db: D1Database): Promise<SeoSettings> {
  const row = await safe(() => first<{ value: string }>(db, "SELECT value FROM settings WHERE key='seo'"), null);
  try { return { ...DEFAULT_SEO, ...(row ? JSON.parse(row.value) : {}) }; } catch { return DEFAULT_SEO; }
}
/** Chỉ nhận đường dẫn nội bộ hoặc https. */
export const okUrl = (u: string) => /^(\/[\w\-./]*|https:\/\/[^\s"'<>]+)$/.test(u);
/** Mỗi dòng của robotsExtra phải là chỉ thị hợp lệ: Disallow:/Allow:/Crawl-delay: (chặn chèn nội dung bất kỳ vào robots.txt). */
export function cleanRobotsExtra(s: string): string {
  return s.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^(Disallow|Allow):\s*\/[\w\-./*?=&%$]*$/i.test(l) || /^Crawl-delay:\s*\d{1,3}$/i.test(l)).slice(0, 50).join('\n');
}
