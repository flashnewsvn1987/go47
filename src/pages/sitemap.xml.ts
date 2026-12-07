import type { APIRoute } from 'astro';
import { all, safe } from '../lib/db';
import { POST_LIVE } from '../lib/cms';

export const prerender = false;
const x = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!));
export const GET: APIRoute = async ({ url, locals }) => {
  const base = url.origin, db = locals.runtime.env.DB;
  const fixed = ['/', '/dat-xe', '/giao-hang', '/van-chuyen', '/xe-hop-dong', '/dang-ky-tai-xe', '/doi-tac', '/tin-tuc', '/gioi-thieu', '/lien-he', '/tra-cuu'];
  const [posts, pages] = await Promise.all([
    safe(() => all<{ slug: string; updated_at: string }>(db, `SELECT slug,updated_at FROM posts WHERE ${POST_LIVE} AND noindex=0 ORDER BY updated_at DESC LIMIT 5000`), []),
    safe(() => all<{ slug: string; updated_at: string }>(db, "SELECT slug,updated_at FROM pages WHERE status='published' AND noindex=0 AND slug<>'gioi-thieu' LIMIT 1000"), []),
  ]);
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">` +
    fixed.map((p) => `<url><loc>${x(base + p)}</loc></url>`).join('') +
    pages.map((p) => `<url><loc>${x(`${base}/p/${p.slug}`)}</loc><lastmod>${p.updated_at.slice(0, 10)}</lastmod></url>`).join('') +
    posts.map((p) => `<url><loc>${x(`${base}/tin-tuc/${p.slug}`)}</loc><lastmod>${p.updated_at.slice(0, 10)}</lastmod></url>`).join('') + `</urlset>`;
  return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
};
