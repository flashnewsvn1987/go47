import type { APIRoute } from 'astro';
import { z } from 'zod';
import { json, parse } from '../../../lib/http';
import { all, first, run } from '../../../lib/db';
import { inVietnam, isCoord } from '../../../lib/geo';

export const prerender = false;
const schema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('add'), label: z.string().trim().min(1, 'Nhập tên địa chỉ').max(30), address: z.string().trim().min(5, 'Nhập địa chỉ').max(200),
    // Tùy chọn để tương thích biểu mẫu cũ ở trang Hồ sơ; bản đồ luôn gửi kèm tọa độ
    lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional(),
    kind: z.enum(['home', 'work', 'favorite']).optional(),
  }),
  z.object({ action: z.literal('delete'), id: z.coerce.number().int().positive() }),
]);

/** GET: danh sách địa chỉ đã lưu của chính khách (kèm tọa độ nếu có). */
export const GET: APIRoute = async ({ locals }) => {
  const me = locals.account;
  if (!me) return json({ ok: false, message: 'Bạn cần đăng nhập.' }, 401);
  try {
    const places = await all(locals.runtime.env.DB, 'SELECT id,label,address,lat,lng,kind FROM saved_places WHERE account_id=? ORDER BY kind=\'home\' DESC, kind=\'work\' DESC, id DESC LIMIT 20', me.id);
    return json({ ok: true, places });
  } catch {   // chưa chạy migration 0005: trả danh sách cũ không tọa độ
    const places = await all(locals.runtime.env.DB, 'SELECT id,label,address FROM saved_places WHERE account_id=? ORDER BY id DESC LIMIT 20', me.id);
    return json({ ok: true, places });
  }
};

export const POST: APIRoute = async ({ request, locals }) => {
  const me = locals.account, db = locals.runtime.env.DB;
  if (!me) return json({ ok: false, message: 'Bạn cần đăng nhập.' }, 401);
  const p = await parse(request, schema, locals, 'places', 60);
  if ('error' in p) return p.error;
  const d = p.data;
  if (d.action === 'add') {
    const hasGeo = d.lat != null && d.lng != null;
    if (hasGeo && (!isCoord({ lat: d.lat, lng: d.lng }) || !inVietnam({ lat: d.lat!, lng: d.lng! }))) return json({ ok: false, message: 'Vị trí không hợp lệ.' }, 422);
    const n = await first<{ n: number }>(db, 'SELECT COUNT(*) n FROM saved_places WHERE account_id=?', me.id);
    if ((n?.n ?? 0) >= 10) return json({ ok: false, message: 'Bạn chỉ lưu được tối đa 10 địa chỉ.' }, 422);
    if (!hasGeo) await run(db, 'INSERT INTO saved_places (account_id,label,address) VALUES (?,?,?)', me.id, d.label, d.address);
    else {
      const kind = d.kind ?? 'favorite';
      // Nhà / Cơ quan chỉ có một: thay thế địa chỉ cũ
      if (kind !== 'favorite') await run(db, 'DELETE FROM saved_places WHERE account_id=? AND kind=?', me.id, kind);
      await run(db, 'INSERT INTO saved_places (account_id,label,address,lat,lng,kind) VALUES (?,?,?,?,?,?)', me.id, d.label, d.address, d.lat, d.lng, kind);
    }
  } else await run(db, 'DELETE FROM saved_places WHERE id=? AND account_id=?', d.id, me.id);
  return json({ ok: true });
};
