import type { APIRoute } from 'astro';
import { first, run } from '../../../../lib/db';
import { need, log } from '../../../../lib/admin';
export const prerender = false;
/** POST (chống CSRF qua kiểm tra Origin ở middleware). Chuyển bài viết HTML cũ sang định dạng khối: toàn bộ HTML nằm trong một khối "Mã HTML". Có lưu bản revision trước. */
export const POST: APIRoute = async (Astro) => {
  const d = need(Astro as any, 'cms.posts.manage'); if (d) return d;
  const db = Astro.locals.runtime.env.DB, id = Number(Astro.url.searchParams.get('id'));
  const p = await first<any>(db, 'SELECT id,title,content,content_format FROM posts WHERE id=?', id);
  if (!p) return Astro.redirect('/admin/cms/posts');
  if (p.content_format !== 'blocks') {
    await db.batch([
      db.prepare('INSERT INTO post_revisions (post_id,title,content,content_format,author_id,note) VALUES (?,?,?,?,?,?)').bind(p.id, p.title, p.content, 'html', Astro.locals.user!.id, 'Trước khi chuyển sang khối'),
      db.prepare("UPDATE posts SET content=?,content_format='blocks',updated_at=datetime('now') WHERE id=?").bind(JSON.stringify([{ type: 'html', code: p.content }]), id),
    ]);
    await log(Astro as any, 'cms', 'post.convert', 'post', id);
  }
  return Astro.redirect(`/admin/cms/posts/edit?id=${id}&saved=1`);
};
