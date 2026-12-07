/**
 * NỀN BẢN ĐỒ – dùng chung cho khách (/dat-xe), tài xế (/tai-xe/app) và theo dõi (/theo-doi).
 * Mặc định: OpenFreeMap (vector, miễn phí, không cần khóa/VPS/R2) vẽ bằng MapLibre GL qua cầu nối Leaflet,
 * nên toàn bộ marker/polyline Leaflet hiện có giữ nguyên.
 * - Đặt MAP_TILE_URL (raster {z}/{x}/{y}) → dùng nền raster riêng của bạn.
 * - Thiết bị không có WebGL hoặc tải thư viện lỗi → tự rơi về nền raster OSM (chỉ để dự phòng).
 */
import Lf from 'leaflet';
import type { Map as LMap } from 'leaflet';
import 'maplibre-gl/dist/maplibre-gl.css';

const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const OSM_RASTER = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const hasWebGL = () => {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
};

export function addBasemap(map: LMap, rasterUrl: string | undefined, onTileFail?: () => void) {
  const raster = (url: string) => {
    const t = Lf.tileLayer(url, { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    let n = 0; t.on('tileerror', () => { if (++n === 6) onTileFail?.(); });
  };
  if (rasterUrl) return raster(rasterUrl);
  if (!hasWebGL()) return raster(OSM_RASTER);
  Promise.all([import('maplibre-gl'), import('@maplibre/maplibre-gl-leaflet')])
    .then(() => {
      const make = (Lf as any).maplibreGL as undefined | ((o: object) => import('leaflet').Layer);
      if (!make) throw new Error('maplibre-gl-leaflet chưa nạp');
      make({ style: STYLE, attribution: 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap' }).addTo(map);
    })
    .catch((e) => { console.warn('[basemap] dùng nền raster dự phòng:', e?.message); raster(OSM_RASTER); });
}
