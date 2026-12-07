/// <reference types="astro/client" />
/// <reference types="@cloudflare/workers-types" />

interface Env {
  DB: D1Database;
  MEDIA?: R2Bucket;   // tùy chọn: không có R2 thì tệp lưu trong KV
  SETUP_CODE?: string;
  DEMO_CODE?: string;   // bật trang /demo (đăng ký thử không cần OTP/Gmail). Xóa sau khi kiểm tra xong.
  KV: KVNamespace;
  ASSETS: Fetcher;
  // Secrets / biến môi trường (đặt bằng `wrangler secret put`, xem README)
  GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string;
  SMS_PROVIDER?: 'speedsms' | 'webhook'; SPEEDSMS_TOKEN?: string; SPEEDSMS_TYPE?: string; SMS_SENDER?: string;
  SMS_WEBHOOK_URL?: string; SMS_WEBHOOK_SECRET?: string; OTP_SECRET?: string;
  // Bản đồ (tùy chọn): liên hệ gửi kèm User-Agent theo chính sách OSM, và địa chỉ máy chủ tự host
  MAP_CONTACT?: string; PHOTON_URL?: string; NOMINATIM_URL?: string; OSRM_URL?: string; MAP_TILE_URL?: string;
  VIETMAP_KEY?: string; // khóa "services key" của VietMap (tùy chọn, `wrangler secret put VIETMAP_KEY`)
  GOONG_KEY?: string;   // khóa REST API của Goong.io (tùy chọn, đặt bằng `wrangler secret put GOONG_KEY`)
}
type Runtime = import('@astrojs/cloudflare').Runtime<Env>;

declare namespace App {
  interface Locals extends Runtime {
    user: import('./lib/auth').SessionUser | null;
    account: import('./lib/account').Account | null;
  }
}
declare module '*.sql?raw' { const s: string; export default s; }

declare module '@maplibre/maplibre-gl-leaflet';
