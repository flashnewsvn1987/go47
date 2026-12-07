import type { MapProvider, Place } from './types';
import { decodePolyline, encodePolyline, type LatLng } from '../geo';

/**
 * VietMap (maps.vietmap.vn) – dữ liệu đường/địa chỉ Việt Nam.
 * Chỉ bật khi có biến VIETMAP_KEY (dùng "services key", KHÔNG dùng tilemap key; giữ bí mật ở máy chủ).
 * Cách tiết kiệm lượt gọi giống Goong: Autocomplete v4 không trả tọa độ nên search() chỉ trả danh sách kèm `ref`
 * (1 lượt/lần tìm); tọa độ lấy bằng resolve() (Place v4) khi khách BẤM CHỌN (1 lượt/lần chọn).
 * Tuyến đường dùng Route v4 (polyline5 → đổi sang polyline6), ma trận dùng Matrix v4.
 */
const BASE = 'https://maps.vietmap.vn';
const ll = (p: LatLng) => `${p.lat},${p.lng}`;
const PREFIX = 'vietmap:';

async function call(path: string, params: [string, string][], key: string, signal: AbortSignal): Promise<any> {
  const u = new URL(path, BASE);
  for (const [k, v] of params) u.searchParams.append(k, v);   // append: Route/Matrix lặp tham số `point`
  u.searchParams.set('apikey', key);
  const r = await fetch(u.toString(), { signal, headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);   // 401 = sai khóa, 423 = hết hạn mức/chưa bật API cho khóa, 429 = quá nhanh
  const d: any = await r.json();
  if (d && !Array.isArray(d) && typeof d.code === 'string' && d.code !== 'OK') throw new Error(String(d.code));
  return d;
}
const sec2min = (s: unknown) => (typeof s === 'number' ? Math.max(1, Math.round(s / 60)) : null);
const ms2min = (ms: unknown) => (typeof ms === 'number' ? Math.max(1, Math.round(ms / 60000)) : null);
const m2km = (m: unknown) => (typeof m === 'number' ? Math.round(m / 100) / 10 : null);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const vietmap = (key: string): MapProvider => ({
  name: 'vietmap',

  async search(q, near, signal) {
    const p: [string, string][] = [['text', q], ['display_type', '5']];
    if (near) p.push(['focus', ll(near)]);
    const d = await call('/api/autocomplete/v4', p, key, signal);
    return (Array.isArray(d) ? d : []).slice(0, 7).flatMap((x: any): Place[] => {
      if (!x?.ref_id) return [];
      const display = String(x.display ?? '');
      const label = String(x.name || display.split(',')[0] || '').trim();
      if (!label) return [];
      return [{ id: `${PREFIX}${x.ref_id}`, ref: `${PREFIX}${x.ref_id}`, label, sub: String(x.address ?? '').replace(/,\s*/g, ', '), lat: 0, lng: 0, provider: 'vietmap' }];
    });
  },

  async resolve(ref, signal) {
    const r = await call('/api/place/v4', [['refid', ref.replace(/^vietmap:/, '')]], key, signal);
    if (!r || !num(r.lat) || !num(r.lng)) return null;
    const sub = [r.ward, r.district, r.city].filter(Boolean).join(', ');
    return { id: ref.startsWith(PREFIX) ? ref : `${PREFIX}${ref}`, label: r.name || r.address || String(r.display ?? '').split(',')[0] || '', sub, lat: r.lat, lng: r.lng, provider: 'vietmap' };
  },

  async reverse(p, signal) {
    const d = await call('/api/reverse/v4', [['lat', String(p.lat)], ['lng', String(p.lng)], ['display_type', '1']], key, signal);
    const r = Array.isArray(d) ? d[0] : null;
    if (!r) return null;
    const display = String(r.display ?? '');
    return { id: `${PREFIX}${r.ref_id ?? ''}`, label: String(r.name || display.split(',')[0] || ''), sub: String(r.address ?? '').replace(/,\s*/g, ', '),
      lat: num(r.lat) ? r.lat : p.lat, lng: num(r.lng) ? r.lng : p.lng, provider: 'vietmap' };
  },

  async route(a, b, signal) {
    const d = await call('/api/route/v4', [['point', ll(a)], ['point', ll(b)], ['vehicle', 'car'], ['points_encoded', 'true']], key, signal);
    const r = d?.paths?.[0];
    if (!r) throw new Error('Không có đường đi');
    // VietMap trả polyline độ chính xác 5 → đổi sang polyline6 như phần còn lại của ứng dụng
    const poly = encodePolyline(decodePolyline(String(r.points ?? ''), 5), 6);
    return { distanceKm: m2km(r.distance) ?? 0, durationMin: ms2min(r.time) ?? 1, polyline: poly };
  },

  async matrix(from, to, signal) {
    if (!to.length) return { durationsMin: [], distancesKm: [] };
    const params: [string, string][] = [['point', ll(from)], ...to.map((t): [string, string] => ['point', ll(t)]),
      ['vehicle', 'car'], ['sources', '0'], ['destinations', to.map((_, i) => i + 1).join(';')], ['annotation', 'duration']];
    const d = await call('/api/matrix/v4', params, key, signal);
    const dur: unknown[] = d?.durations?.[0] ?? [], dist: unknown[] = d?.distances?.[0] ?? [];
    return {
      durationsMin: to.map((_, i) => (num(dur[i]) ? sec2min(dur[i]) : null)),
      distancesKm: to.map((_, i) => (num(dist[i]) ? m2km(dist[i]) : null)),
    };
  },
});
