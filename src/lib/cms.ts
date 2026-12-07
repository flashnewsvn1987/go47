import { slugify } from './sanitize';

/** Điều kiện SQL cho bài đang hiển thị công khai: đã đăng, hoặc hẹn giờ và đã tới giờ. */
export const POST_LIVE = `(status='published' OR (status='scheduled' AND publish_at IS NOT NULL AND publish_at<=datetime('now')))`;

/** "2026-12-04T09:30" (giờ Việt Nam) -> "2026-12-04 02:30:00" (UTC, định dạng lưu trong D1). Trả null nếu không hợp lệ. */
export function vnLocalToUtc(v: string | null | undefined): string | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const t = Date.parse(v + ':00+07:00');
  return Number.isNaN(t) ? null : new Date(t).toISOString().replace('T', ' ').slice(0, 19);
}
/** Ngược lại: UTC trong D1 -> giá trị cho <input type="datetime-local"> theo giờ Việt Nam. */
export function utcToVnLocal(v: string | null | undefined): string {
  if (!v) return '';
  const t = Date.parse(v.replace(' ', 'T') + 'Z');
  return Number.isNaN(t) ? '' : new Date(t + 7 * 3600e3).toISOString().slice(0, 16);
}
/** "a, B c,, a" -> [{slug,name}] tối đa 10 thẻ, không trùng. */
export function parseTags(csv: string | null | undefined) {
  const seen = new Set<string>(), out: { slug: string; name: string }[] = [];
  for (const raw of String(csv ?? '').split(',')) {
    const name = raw.trim().slice(0, 40); if (!name) continue;
    const slug = slugify(name).slice(0, 40); if (seen.has(slug)) continue;
    seen.add(slug); out.push({ slug, name }); if (out.length >= 10) break;
  }
  return out;
}
/** Đồng bộ thẻ của bài viết trong một batch (nguyên tử). */
export async function syncTags(db: D1Database, postId: number, csv: string) {
  const tags = parseTags(csv);
  const stmts = [db.prepare('DELETE FROM post_tags WHERE post_id=?').bind(postId)];
  for (const t of tags) {
    stmts.push(db.prepare('INSERT INTO tags (slug,name) VALUES (?,?) ON CONFLICT(slug) DO NOTHING').bind(t.slug, t.name));
    stmts.push(db.prepare('INSERT OR IGNORE INTO post_tags (post_id,tag_id) SELECT ?,id FROM tags WHERE slug=?').bind(postId, t.slug));
  }
  await db.batch(stmts);
}
export const isHttpsOrMedia = (u: string | null | undefined) => !!u && /^(\/media\/[\w\-./]+|https:\/\/[^\s"'<>]+)$/.test(u);
