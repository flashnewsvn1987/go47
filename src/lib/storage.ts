/**
 * Lưu tệp (ảnh, giấy tờ). Ưu tiên R2 nếu đã gắn binding MEDIA; nếu chưa có R2 (cần thẻ thanh toán)
 * thì dùng Workers KV (miễn phí, không cần thẻ). Giới hạn KV: 25 MB/tệp, gói free 1.000 lượt ghi/ngày.
 */
export type FileEnv = { MEDIA?: R2Bucket; KV: KVNamespace };
export const storageKind = (env: FileEnv): 'r2' | 'kv' => (env.MEDIA ? 'r2' : 'kv');
const kvKey = (key: string) => `file:${key}`;

export async function putFile(env: FileEnv, key: string, buf: ArrayBuffer, contentType: string, cacheControl: string) {
  if (env.MEDIA) { await env.MEDIA.put(key, buf, { httpMetadata: { contentType, cacheControl } }); return; }
  await env.KV.put(kvKey(key), buf, { metadata: { contentType } });
}
export async function getFile(env: FileEnv, key: string): Promise<{ body: ReadableStream; contentType: string } | null> {
  if (env.MEDIA) {
    const o = await env.MEDIA.get(key);
    return o ? { body: o.body, contentType: o.httpMetadata?.contentType ?? 'application/octet-stream' } : null;
  }
  const r = await env.KV.getWithMetadata<{ contentType?: string }>(kvKey(key), 'stream');
  return r.value ? { body: r.value, contentType: r.metadata?.contentType ?? 'application/octet-stream' } : null;
}
export async function deleteFile(env: FileEnv, key: string) {
  if (env.MEDIA) await env.MEDIA.delete(key); else await env.KV.delete(kvKey(key));
}
