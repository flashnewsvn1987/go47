import { putFile, getFile } from './storage';
const SIGS: [string, number[], string][] = [
  ['image/jpeg', [0xff, 0xd8, 0xff], 'jpg'],
  ['image/png', [0x89, 0x50, 0x4e, 0x47], 'png'],
  ['image/webp', [0x52, 0x49, 0x46, 0x46], 'webp'],
];
export const MAX_IMAGE = 5 * 1024 * 1024;
/** Xác định loại ảnh theo nội dung thực (không tin tên file / Content-Type của client). */
export function sniffImage(buf: ArrayBuffer) {
  const u = new Uint8Array(buf.slice(0, 12));
  for (const [mime, sig, ext] of SIGS) {
    if (sig.every((b, i) => u[i] === b)) {
      if (mime === 'image/webp' && String.fromCharCode(...u.slice(8, 12)) !== 'WEBP') continue;
      return { mime, ext };
    }
  }
  return null;
}
export async function storeImage(env: Env, file: File, folder: string, uploadedBy: number | null) {
  if (file.size > MAX_IMAGE) throw new Error('Ảnh tối đa 5 MB');
  const buf = await file.arrayBuffer();
  const t = sniffImage(buf);
  if (!t) throw new Error('Chỉ nhận ảnh JPG, PNG hoặc WebP');
  const d = new Date();
  const key = `${folder === 'site' ? 'site' : 'uploads'}/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}.${t.ext}`;
  await putFile(env, key, buf, t.mime, 'public, max-age=31536000, immutable');
  await env.DB.prepare('INSERT INTO media (key,filename,mime,size,folder,uploaded_by) VALUES (?,?,?,?,?,?)')
    .bind(key, file.name.slice(0, 120), t.mime, file.size, folder, uploadedBy).run();
  return { key, url: `/media/${key}` };
}

/* ---------- Giấy tờ đối tác: lưu riêng tư, không phục vụ công khai ---------- */
export const MAX_DOC = 8 * 1024 * 1024;
export function sniffDoc(buf: ArrayBuffer) {
  const img = sniffImage(buf);
  if (img) return img;
  const u = new Uint8Array(buf.slice(0, 5));
  if (String.fromCharCode(...u) === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}
export async function storePrivateDoc(env: Env, file: File, prefix: string) {
  if (file.size > MAX_DOC) throw new Error('Tệp tối đa 8 MB');
  const buf = await file.arrayBuffer();
  const t = sniffDoc(buf);
  if (!t) throw new Error('Chỉ nhận ảnh JPG, PNG, WebP hoặc tệp PDF');
  const key = `private/${prefix}/${crypto.randomUUID()}.${t.ext}`;
  await putFile(env, key, buf, t.mime, 'private, no-store');
  return { key, mime: t.mime, size: file.size };
}
/** Trả về nội dung giấy tờ riêng tư (dùng cho trang của chủ hồ sơ và của admin). */
export async function streamPrivateDoc(env: Env, key: string, filename: string | null) {
  if (!key.startsWith('private/')) return new Response('Not found', { status: 404 });
  const obj = await getFile(env, key);
  if (!obj) return new Response('Not found', { status: 404 });
  const h = new Headers();
  h.set('content-type', obj.contentType);
  h.set('cache-control', 'private, no-store');
  h.set('x-content-type-options', 'nosniff');
  h.set('content-disposition', `inline; filename="${(filename ?? 'tai-lieu').replace(/[^\w.\-]/g, '_')}"`);
  return new Response(obj.body, { headers: h });
}
