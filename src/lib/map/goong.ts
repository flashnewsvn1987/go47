import type { MapProvider, Place } from './types';
import { decodePolyline, encodePolyline, type LatLng } from '../geo';

/**
 * Goong.io (dữ liệu đường/địa chỉ Việt Nam, API tương thích Google Maps).
 * Chỉ bật khi có biến GOONG_KEY (khóa REST, giữ bí mật ở máy chủ). Không có khóa → bỏ qua, dùng chuỗi OSM.
 * Tiết kiệm lượt gọi: Autocomplete của Goong không trả tọa độ nên search() chỉ trả danh sách kèm `ref` (1 lượt/lần tìm);
 * tọa độ lấy bằng resolve() (Place/Detail) khi khách BẤM CHỌN một địa chỉ (1 lượt/lần chọn).
 */
const BASE = 'https://rsapi.goong.io';
const ll = (p: LatLng) => `${p.lat},${p.lng}`;

async function call(path: string, params: Record<string, string>, key: string, signal: AbortSignal): Promise<any> {
  const u = new URL(path, BASE);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set('api_key', key);
  const r = await fetch(u.toString(), { signal, headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d: any = await r.json();
  if (d?.status && !['OK', 'ZERO_RESULTS'].includes(d.status)) throw new Error(String(d.status));
  return d;
}
const sec2min = (s: unknown) => (typeof s === 'number' ? Math.max(1, Math.round(s / 60)) : null);
const m2km = (m: unknown) => (typeof m === 'number' ? Math.round(m / 100) / 10 : null);

export const goong = (key: string): MapProvider => ({
  name: 'goong',

  async search(q, near, signal) {
    const p: Record<string, string> = { input: q, limit: '7' };
    if (near) p.location = ll(near);
    const d = await call('/Place/AutoComplete', p, key, signal);
    return (d.predictions ?? []).slice(0, 7).flatMap((x: any): Place[] => {
      if (!x?.place_id) return [];
      const sf = x.structured_formatting ?? {}, desc = String(x.description ?? '');
      return [{ id: `goong:${x.place_id}`, ref: `goong:${x.place_id}`, label: sf.main_text || desc.split(',')[0], sub: sf.secondary_text || desc.split(',').slice(1).join(',').trim(), lat: 0, lng: 0, provider: 'goong' }];
    });
  },

  async resolve(ref, signal) {
    const det = await call('/Place/Detail', { place_id: ref.replace(/^goong:/, '') }, key, signal);
    const r = det?.result, loc = r?.geometry?.location;
    if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) return null;
    const parts = String(r.formatted_address ?? '').split(',').map((v: string) => v.trim()).filter(Boolean);
    return { id: `goong:${ref}`, label: r.name || parts[0] || '', sub: parts.slice(r.name ? 0 : 1, 4).join(', '), lat: loc.lat, lng: loc.lng, provider: 'goong' };
  },

  async reverse(p, signal) {
    const d = await call('/Geocode', { latlng: ll(p) }, key, signal);
    const r = d?.results?.[0];
    if (!r) return null;
    const parts = String(r.formatted_address ?? '').split(',').map((s: string) => s.trim()).filter(Boolean);
    return { id: `goong:${r.place_id ?? ''}`, label: r.name || parts[0] || '', sub: parts.slice(r.name ? 0 : 1, 4).join(', '),
      lat: r.geometry?.location?.lat ?? p.lat, lng: r.geometry?.location?.lng ?? p.lng, provider: 'goong' };
  },

  async route(a, b, signal) {
    const d = await call('/Direction', { origin: ll(a), destination: ll(b), vehicle: 'car' }, key, signal);
    const r = d?.routes?.[0], leg = r?.legs?.[0];
    if (!r || !leg) throw new Error('Không có đường đi');
    // Goong trả polyline độ chính xác 5 (kiểu Google) → đổi sang polyline6 như phần còn lại của ứng dụng
    const poly = encodePolyline(decodePolyline(r.overview_polyline?.points ?? '', 5), 6);
    return { distanceKm: m2km(leg.distance?.value) ?? 0, durationMin: sec2min(leg.duration?.value) ?? 1, polyline: poly };
  },

  async matrix(from, to, signal) {
    if (!to.length) return { durationsMin: [], distancesKm: [] };
    const d = await call('/DistanceMatrix', { origins: ll(from), destinations: to.map(ll).join('|'), vehicle: 'car' }, key, signal);
    const els: any[] = d?.rows?.[0]?.elements ?? [];
    const ok = (e: any) => e?.status === 'OK';
    return { durationsMin: to.map((_, i) => (ok(els[i]) ? sec2min(els[i].duration?.value) : null)), distancesKm: to.map((_, i) => (ok(els[i]) ? m2km(els[i].distance?.value) : null)) };
  },
});
