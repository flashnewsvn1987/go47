import type { LatLng } from '../geo';

/** `ref` có giá trị = nhà cung cấp chưa trả tọa độ (lat/lng = 0): khách bấm chọn thì gọi /api/map/place để lấy tọa độ (tiết kiệm lượt gọi). */
export interface Place { id: string; label: string; sub: string; lat: number; lng: number; provider: string; ref?: string }
export interface RouteResult {
  distanceKm: number; durationMin: number;
  polyline: string;                 // polyline6
  source: 'osrm' | 'estimate';      // 'estimate' = đường chim bay × hệ số, chỉ dùng khi nhà cung cấp lỗi
}
export interface MatrixResult { durationsMin: (number | null)[]; distancesKm: (number | null)[]; source: 'osrm' | 'estimate' }

/** Một nhà cung cấp bản đồ. Thêm Mapbox/Goong/Google = thêm một tệp thực thi giao diện này rồi đăng ký ở registry. */
export interface MapProvider {
  name: string;
  search?(q: string, near: LatLng | null, signal: AbortSignal): Promise<Place[]>;
  resolve?(ref: string, signal: AbortSignal): Promise<Place | null>;   // ref = id của nhà cung cấp (phần sau 'tên:')
  reverse?(p: LatLng, signal: AbortSignal): Promise<Place | null>;
  route?(a: LatLng, b: LatLng, signal: AbortSignal): Promise<Omit<RouteResult, 'source'>>;
  matrix?(from: LatLng, to: LatLng[], signal: AbortSignal): Promise<{ durationsMin: (number | null)[]; distancesKm: (number | null)[] }>;
}
