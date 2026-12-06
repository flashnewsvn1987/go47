import type { APIRoute } from 'astro';
import { getSeo, cleanRobotsExtra } from '../lib/seo';
export const prerender = false;
export const GET: APIRoute = async ({ url, locals }) => {
  const seo = await getSeo(locals.runtime.env.DB);
  const extra = cleanRobotsExtra(seo.robotsExtra);
  const body = `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api\nDisallow: /tai-khoan\nDisallow: /doi-tac/ho-so\nDisallow: /dang-nhap\nDisallow: /dang-ky\n${extra ? extra + '\n' : ''}\nSitemap: ${url.origin}/sitemap.xml\n`;
  return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
};
