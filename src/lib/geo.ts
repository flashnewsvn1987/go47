/** Hàm địa lý thuần (không phụ thuộc Worker) – dùng chung cho máy chủ và kiểm thử. */
export interface LatLng { lat: number; lng: number }

export const isCoord = (p: unknown): p is LatLng =>
  !!p && typeof (p as any).lat === 'number' && typeof (p as any).lng === 'number' &&
  Number.isFinite((p as any).lat) && Number.isFinite((p as any).lng) &&
  Math.abs((p as any).lat) <= 90 && Math.abs((p as any).lng) <= 180 &&
  !((p as any).lat === 0 && (p as any).lng === 0);   // (0,0) gần như luôn là lỗi GPS

/** Khung bao Việt Nam (có lề) – chặn tọa độ rác trước khi gọi nhà cung cấp bản đồ. */
export const inVietnam = (p: LatLng) => p.lat >= 7.5 && p.lat <= 24 && p.lng >= 101.5 && p.lng <= 110.5;

export interface Bounds { minLat: number; minLng: number; maxLat: number; maxLng: number }
export const inBounds = (p: LatLng, b: Bounds) => p.lat >= b.minLat && p.lat <= b.maxLat && p.lng >= b.minLng && p.lng <= b.maxLng;

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;
/** Khoảng cách đường chim bay (mét). CHỈ dùng để lọc thô/dự phòng, không dùng làm giá hay ETA chính. */
export function haversineM(a: LatLng, b: LatLng) {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
/** Hộp bao quanh một điểm theo bán kính (km) – để lọc tài xế bằng chỉ mục SQL trước khi tính đường bộ. */
export function bboxAround(p: LatLng, km: number): Bounds {
  const dLat = km / 111.32, dLng = km / (111.32 * Math.max(0.01, Math.cos(rad(p.lat))));
  return { minLat: p.lat - dLat, maxLat: p.lat + dLat, minLng: p.lng - dLng, maxLng: p.lng + dLng };
}
/** Làm tròn tọa độ để làm khóa cache (4 chữ số ≈ 11 m). */
export const roundKey = (p: LatLng, d = 4) => `${p.lat.toFixed(d)},${p.lng.toFixed(d)}`;

/* ---- Polyline (Google/OSRM) – precision 5 hoặc 6 ---- */
export function decodePolyline(str: string, precision = 6): [number, number][] {
  const f = 10 ** precision, out: [number, number][] = [];
  let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const k of [0, 1]) {
      let shift = 0, result = 0, b: number;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 31) << shift; shift += 5; } while (b >= 32 && i < str.length + 1);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (k === 0) lat += d; else lng += d;
    }
    out.push([lat / f, lng / f]);
  }
  return out;
}
export function encodePolyline(pts: [number, number][], precision = 6): string {
  const f = 10 ** precision; let pl = 0, pg = 0, s = '';
  const enc = (v: number) => { v = v < 0 ? ~(v << 1) : v << 1; let o = ''; while (v >= 32) { o += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } return o + String.fromCharCode(v + 63); };
  for (const [la, ln] of pts) { const a = Math.round(la * f), b = Math.round(ln * f); s += enc(a - pl) + enc(b - pg); pl = a; pg = b; }
  return s;
}
