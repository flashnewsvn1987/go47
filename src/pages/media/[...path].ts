import type { APIRoute } from 'astro';
import { getFile } from '../../lib/storage';

export const prerender = false;
export const GET: APIRoute = async ({ params, locals }) => {
  const key = params.path ?? '';
  if (!/^(site|uploads)\/[\w\-./]+$/.test(key) || key.includes('..')) return new Response('Not found', { status: 404 });
  const f = await getFile(locals.runtime.env, key);
  if (!f) return new Response('Not found', { status: 404 });
  return new Response(f.body, { headers: { 'content-type': f.contentType, 'cache-control': 'public, max-age=31536000, immutable', 'content-disposition': 'inline', 'x-content-type-options': 'nosniff' } });
};
