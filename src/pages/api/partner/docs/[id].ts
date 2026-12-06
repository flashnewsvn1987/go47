import type { APIRoute } from 'astro';
import { first } from '../../../../lib/db';
import { streamPrivateDoc } from '../../../../lib/media';

export const prerender = false;
/** Chủ hồ sơ xem lại giấy tờ của chính mình. */
export const GET: APIRoute = async ({ params, locals }) => {
  const me = locals.account, env = locals.runtime.env;
  if (!me) return new Response('Unauthorized', { status: 401 });
  const doc = await first<any>(env.DB,
    `SELECT d.r2_key,d.filename FROM application_documents d JOIN partner_applications a ON a.id=d.application_id WHERE d.id=? AND a.account_id=?`, Number(params.id), me.id);
  return doc ? streamPrivateDoc(env, doc.r2_key, doc.filename) : new Response('Not found', { status: 404 });
};
