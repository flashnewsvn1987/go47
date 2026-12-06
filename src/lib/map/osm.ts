import type { MapProvider, Place } from './types';
import type { LatLng } from '../geo';

const UA = (contact?: string) => `GO47/0.4 (+${contact || 'https://go47.vn'})`;
const j = async (url: string, signal: AbortSignal, contact?: string) => {
  const r = await fetch(url, { signal, headers: { 'user-agent': UA(contact), accept: 'application/json', 'accept-language': 'vi' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json<any>();
};
const join = (...p: (string | undefined | null)[]) => p.filter(Boolean).join(', ');

/** Photon (komoot): tìm kiếm theo từng ký tự, phù hợp autocomplete. Dữ liệu OpenStreetMap. */
export const photon = (base = 'https://photon.komoot.io', contact?: string): MapProvider => ({
  name: 'photon',
  async search(q, near, signal) {
    const u = new URL('/api/', base);
    u.searchParams.set('q', q); u.searchParams.set('limit', '7');
    if (near) { u.searchParams.set('lat', String(near.lat)); u.searchParams.set('lon', String(near.lng)); }
    u.searchParams.set('bbox', '102.1,8.3,109.6,23.5');   // Việt Nam
    const d = await j(u.toString(), signal, contact);
    return (d.features ?? []).flatMap((f: any): Place[] => {
      const p = f.properties ?? {}, c = f.geometry?.coordinates;
      if (!Array.isArray(c) || p.countrycode && p.countrycode !== 'VN') return [];
      const street = join(p.housenumber, p.street);
      const label = p.name || street || p.district || p.city || '';
      if (!label) return [];
      return [{ id: `photon:${p.osm_type ?? ''}${p.osm_id ?? ''}`, label: p.name && street ? `${p.name}` : label,
        sub: join(p.name ? street : '', p.district || p.suburb, p.city || p.county, p.state), lat: c[1], lng: c[0], provider: 'photon' }];
    });
  },
});

/** Nominatim (OSM): geocode/reverse chính xác hơn khi đã có địa chỉ đầy đủ. KHÔNG dùng cho gõ-đến-đâu-gợi-ý-đến-đó (chính sách của OSMF). */
export const nominatim = (base = 'https://nominatim.openstreetmap.org', contact?: string): MapProvider => ({
  name: 'nominatim',
  async search(q, near, signal) {
    const u = new URL('/search', base);
    u.searchParams.set('format', 'jsonv2'); u.searchParams.set('addressdetails', '1'); u.searchParams.set('limit', '6');
    u.searchParams.set('countrycodes', 'vn'); u.searchParams.set('accept-language', 'vi'); u.searchParams.set('q', q);
    if (near) u.searchParams.set('viewbox', `${near.lng - 0.6},${near.lat + 0.6},${near.lng + 0.6},${near.lat - 0.6}`);
    const d = await j(u.toString(), signal, contact);
    return (Array.isArray(d) ? d : []).map((r: any): Place => ({
      id: `nom:${r.osm_type?.[0] ?? ''}${r.osm_id}`, label: r.name || String(r.display_name).split(',')[0], sub: String(r.display_name).split(',').slice(1, 4).join(',').trim(),
      lat: Number(r.lat), lng: Number(r.lon), provider: 'nominatim',
    }));
  },
  async reverse(p, signal) {
    const u = new URL('/reverse', base);
    u.searchParams.set('format', 'jsonv2'); u.searchParams.set('zoom', '18'); u.searchParams.set('accept-language', 'vi');
    u.searchParams.set('lat', String(p.lat)); u.searchParams.set('lon', String(p.lng));
    const r = await j(u.toString(), signal, contact);
    if (!r || r.error) return null;
    const a = r.address ?? {};
    const street = join(a.house_number, a.road);
    return { id: `nom:${r.osm_type?.[0] ?? ''}${r.osm_id}`, label: r.name || street || String(r.display_name).split(',')[0],
      sub: join(r.name ? street : '', a.quarter || a.suburb || a.neighbourhood, a.city_district || a.county || a.city || a.town || a.village, a.state),
      lat: Number(r.lat), lng: Number(r.lon), provider: 'nominatim' };
  },
});

/** OSRM: tuyến đường, polyline6, bảng thời gian. Máy chủ demo công khai chỉ phù hợp lưu lượng thấp – nên tự host hoặc đổi nhà cung cấp khi tăng trưởng. */
export const osrm = (base = 'https://router.project-osrm.org', contact?: string): MapProvider => ({
  name: 'osrm',
  async route(a: LatLng, b: LatLng, signal) {
    const d = await j(`${base}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=polyline6&steps=false`, signal, contact);
    const r = d?.routes?.[0];
    if (d?.code !== 'Ok' || !r) throw new Error('Không có đường đi');
    return { distanceKm: Math.round(r.distance / 100) / 10, durationMin: Math.max(1, Math.round(r.duration / 60)), polyline: r.geometry };
  },
  async matrix(from: LatLng, to: LatLng[], signal) {
    if (!to.length) return { durationsMin: [], distancesKm: [] };
    const coords = [from, ...to].map((p) => `${p.lng},${p.lat}`).join(';');
    const dest = to.map((_, i) => i + 1).join(';');
    const d = await j(`${base}/table/v1/driving/${coords}?sources=0&destinations=${dest}&annotations=duration,distance`, signal, contact);
    if (d?.code !== 'Ok') throw new Error('Không tính được ma trận');
    return {
      durationsMin: (d.durations?.[0] ?? []).map((s: number | null) => (s == null ? null : Math.max(1, Math.round(s / 60)))),
      distancesKm: (d.distances?.[0] ?? []).map((m: number | null) => (m == null ? null : Math.round(m / 100) / 10)),
    };
  },
});
