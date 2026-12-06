import type { APIRoute } from 'astro';
import { first } from '../../../../lib/db';
import { can, audit } from '../../../../lib/auth';
import { streamPrivateDoc } from '../../../../lib/media';
import { clientIp } from '../../../../lib/rate';

export const prerender = false;
/** Nhân viên có quyền duyệt hồ sơ xem giấy tờ riêng tư của đối tác (có ghi nhật ký). */
export const GET: APIRoute = async ({ params, locals, request }) => {
  const u = locals.user, env = locals.runtime.env;
  if (!can(u, 'ops.applications.review')) return new Response('Bạn không có quyền xem giấy tờ.', { status: 403 });
  const doc = await first<any>(env.DB, 'SELECT id,r2_key,filename FROM application_documents WHERE id=?', Number(params.id));
  if (!doc) return new Response('Not found', { status: 404 });
  await audit(env.DB, u, 'ops', 'document.view', 'application_document', doc.id, undefined, clientIp(request));
  return streamPrivateDoc(env, doc.r2_key, doc.filename);
};
