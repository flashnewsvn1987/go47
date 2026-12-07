/**
 * MAP SERVICE – cổng DUY NHẤT để lấy dữ liệu bản đồ ở phía máy chủ.
 * Component/trang KHÔNG được gọi trực tiếp Nominatim/OSRM/Google… mà phải qua /api/map/* (dùng các hàm dưới đây).
 * Đổi nhà cung cấp: viết thêm một MapProvider (src/lib/map/types.ts) và đăng ký trong `build()`.
 * Có: cache (Cache API của Cloudflare – không tốn hạn mức KV), timeout, chuỗi dự phòng, ước tính khi mọi nhà cung cấp lỗi.
 */
import { haversineM, roundKey, encodePolyline, inVietnam, type LatLng } from '../geo';
import { nominatim, osrm, photon } from './osm';
import { goong } from './goong';
import { vietmap } from './vietmap';
import type { MapProvider, MatrixResult, Place, RouteResult } from './types';

export interface MapEnv { MAP_CONTACT?: string; PHOTON_URL?: string; NOMINATIM_URL?: string; OSRM_URL?: string; GOONG_KEY?: string; VIETMAP_KEY?: string }
const TIMEOUT_MS = 4500;

function build(env: MapEnv) {
  const c = env.MAP_CONTACT;
  // Thứ tự ưu tiên: VietMap → Goong → OSM. Có khóa nào thì dùng khóa đó; cả hai khóa → cái trước lỗi/hết hạn mức thì tự chuyển sang cái sau.
  const g: MapProvider[] = [...(env.VIETMAP_KEY ? [vietmap(env.VIETMAP_KEY)] : []), ...(env.GOONG_KEY ? [goong(env.GOONG_KEY)] : [])];
  return {
    searchChain: [...g, photon(env.PHOTON_URL, c), nominatim(env.NOMINATIM_URL, c)] as MapProvider[],
    reverseChain: [...g, nominatim(env.NOMINATIM_URL, c)] as MapProvider[],
    routeChain: [...g, osrm(env.OSRM_URL, c)] as MapProvider[],
  };
}

/** Cache bằng Cloudflare Cache API (theo từng trung tâm dữ liệu). Không có `caches` (vd. test) thì chạy thẳng. */
async function cached<T>(key: string, ttlSec: number, fn: () => Promise<T>): Promise<T> {
  const store: Cache | undefined = typeof caches !== 'undefined' ? (caches as any).default : undefined;
  const req = new Request(`https://map-cache.go47.invalid/${encodeURIComponent(key)}`);
  if (store) {
    try { const hit = await store.match(req); if (hit) return (await hit.json()) as T; } catch { /* bỏ qua lỗi cache */ }
  }
  const v = await fn();
  if (store) {
    try { await store.put(req, new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${ttlSec}` } })); } catch { /* ignore */ }
  }
  return v;
}
const tryChain = async <P extends MapProvider, T>(chain: P[], fn: (p: P, s: AbortSignal) => Promise<T> | undefined, isEmpty: (v: T) => boolean = () => false): Promise<T | null> => {
  for (const p of chain) {
    try {
      const v = await fn(p, AbortSignal.timeout(TIMEOUT_MS));
      if (v !== undefined && !isEmpty(v)) return v;
    } catch (e) { console.warn(`[map] ${p.name}: ${(e as Error).message}`); }
  }
  return null;
};

const norm = (q: string) => q.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

export async function searchPlaces(env: MapEnv, q: string, near: LatLng | null): Promise<Place[]> {
  const query = norm(q);
  if (query.length < 2) return [];
  const bias = near ? `${near.lat.toFixed(1)},${near.lng.toFixed(1)}` : 'vn';   // ~11 km: chia sẻ cache giữa khách cùng vùng
  return cached(`s:${bias}:${query}`, 6 * 3600, async () => {
    const chain = build(env).searchChain;
    const r = await tryChain(chain, (p, s) => p.search?.(q, near, s), (v) => v.length === 0);
    return (r ?? []).filter((x) => x.ref || (Number.isFinite(x.lat) && Number.isFinite(x.lng) && inVietnam(x))).slice(0, 7);
  });
}

/** Lấy tọa độ cho một gợi ý chưa có tọa độ (Place.ref, vd. 'goong:abc' hoặc 'vietmap:auto:abc'). Chỉ khi khách bấm chọn → 1 lượt gọi. */
export async function resolvePlace(env: MapEnv, ref: string): Promise<Place | null> {
  const m = /^(goong|vietmap):[\w\-=.+/:]{1,700}$/.exec(ref);
  if (!m) return null;
  const key = m[1] === 'vietmap' ? env.VIETMAP_KEY : env.GOONG_KEY;
  if (!key) return null;
  const prov = m[1] === 'vietmap' ? vietmap(key) : goong(key);
  return cached(`p:${ref}`, 24 * 3600, async () => {
    const hit = await tryChain([prov], (p, s) => p.resolve?.(ref, s));
    return hit && inVietnam(hit) ? hit : null;
  });
}

export async function reverseGeocode(env: MapEnv, p: LatLng): Promise<Place | null> {
  const r = await cached(`r:${roundKey(p, 4)}`, 24 * 3600, async () => {
    const hit = await tryChain(build(env).reverseChain, (x, s) => x.reverse?.(p, s));
    return hit ?? null;
  });
  // Giữ đúng điểm khách ghim (không "nhảy" sang tâm tòa nhà); chỉ dùng nhãn địa chỉ từ nhà cung cấp.
  return r ? { ...r, lat: p.lat, lng: p.lng } : null;
}

const DETOUR = 1.35, URBAN_KMH = 28;
/** Ước tính khi nhà cung cấp lỗi: luôn gắn nhãn source='estimate' để UI báo rõ cho khách. */
export function estimateRoute(a: LatLng, b: LatLng): RouteResult {
  const km = Math.round((haversineM(a, b) * DETOUR) / 100) / 10;
  return { distanceKm: km, durationMin: Math.max(1, Math.round((km / URBAN_KMH) * 60)), polyline: encodePolyline([[a.lat, a.lng], [b.lat, b.lng]]), source: 'estimate' };
}

export async function getRoute(env: MapEnv, a: LatLng, b: LatLng): Promise<RouteResult> {
  const key = `rt:${roundKey(a, 4)}>${roundKey(b, 4)}`;
  const ok = await cached<RouteResult | null>(key, 3600, async () => {
    const r = await tryChain(build(env).routeChain, (p, s) => p.route?.(a, b, s));
    return r ? { ...r, source: 'osrm' as const } : null;   // KHÔNG cache kết quả ước tính, để lần sau thử lại nhà cung cấp thật
  }).catch(() => null);
  return ok ?? estimateRoute(a, b);
}

/** Thời gian/khoảng cách thực tế theo đường bộ từ một điểm tới nhiều điểm (dùng tìm tài xế – Phase 3). */
export async function getMatrix(env: MapEnv, from: LatLng, to: LatLng[]): Promise<MatrixResult> {
  const r = await tryChain(build(env).routeChain, (p, s) => p.matrix?.(from, to, s));
  if (r && r.durationsMin.length === to.length) return { ...r, source: 'osrm' };
  const est = to.map((t) => estimateRoute(from, t));
  return { durationsMin: est.map((e) => e.durationMin), distancesKm: est.map((e) => e.distanceKm), source: 'estimate' };
}
