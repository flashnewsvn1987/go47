/**
 * Theo dõi chuyến đi của khách (Phase 4). Hỏi POST /api/ride/track theo nhịp do máy chủ chỉ định (pollMs):
 * đang tìm tài xế 4 s, đã có tài xế 5 s, chờ nhân viên 8 s, hết tài xế 15 s; dừng khi chuyến xong/hủy.
 * Xe chạy mượt trên bản đồ nhờ nội suy giữa hai lần nhận vị trí. Chỉ chủ đơn (mã + SĐT) xem được; SĐT lưu trong trình duyệt, không nằm trên URL.
 */
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { addBasemap } from '../lib/basemap';
import { decodePolyline } from '../lib/geo';

type Stage = 'processing' | 'searching' | 'no_driver' | 'assigned' | 'arrived' | 'in_progress' | 'completed' | 'cancelled';
interface Pt { address: string | null; lat: number | null; lng: number | null }
interface Track {
  code: string; stage: Stage; fare: number | null; distanceKm: number | null; durationMin: number | null; polyline: string | null; vehicleLabel: string | null;
  pickup: Pt; dropoff: Pt;
  driver: { name: string; phone: string | null; rating: number | null; plate: string | null } | null;
  location: { lat: number; lng: number; heading: number | null; ageS: number; stale: boolean } | null;
  etaMin: number | null; searching: { contacted: number; elapsedS: number; windowS: number } | null;
  cancelledBy: string | null; pollMs: number;
}
interface Api { ok: boolean; message?: string; code?: string; track?: Track; pollMs?: number; [k: string]: any }

const root = document.getElementById('trk');
if (root) boot(root);

function boot(root: HTMLElement) {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const vnd = (n: number) => new Intl.NumberFormat('vi-VN').format(n || 0) + ' đ';
  const body = $('tk-body');
  const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* chế độ riêng tư */ } }, del: (k: string) => { try { localStorage.removeItem(k); } catch { /* bỏ qua */ } } };

  /* ---------- Khóa tra đơn: mã + số điện thoại ---------- */
  const qs = new URLSearchParams(location.search);
  let code = (root.dataset.code || '').toUpperCase();
  if (!code) { try { code = String(JSON.parse(store.get('go47:active') || 'null')?.code || '').toUpperCase(); } catch { /* bỏ qua */ } }
  let phone = (qs.get('phone') || (code ? store.get(`go47:trk:${code}`) : '') || root.dataset.phone || '').replace(/[\s.]/g, '');
  if (qs.has('phone') || !qs.has('code')) history.replaceState(null, '', code ? `/theo-doi?code=${encodeURIComponent(code)}` : '/theo-doi');   // không để SĐT lại trên thanh địa chỉ/lịch sử
  if (code && phone) store.set(`go47:trk:${code}`, phone);

  async function api(url: string, payload: unknown): Promise<Api> {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(12000) });
      return await r.json().catch(() => ({ ok: false, message: 'Phản hồi không hợp lệ' }));
    } catch { return { ok: false, code: 'NET', message: navigator.onLine ? 'Máy chủ phản hồi chậm.' : 'Mất kết nối mạng.' }; }
  }

  /* ---------- Bản đồ ---------- */
  const [clat, clng] = (root.dataset.center ?? '12.6667,108.05').split(',').map(Number);
  const map = L.map('map', { zoomControl: false, center: [clat, clng], zoom: 14, maxZoom: 19 });
  addBasemap(map, root.dataset.tiles || undefined);
  const dot = (cls: string, t = '') => L.divIcon({ className: '', html: `<span class="rd-dot ${cls}">${t}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] });
  const carIcon = L.divIcon({ className: '', html: '<span class="tk-car"><i></i></span>', iconSize: [34, 34], iconAnchor: [17, 17] });
  const layer = L.layerGroup().addTo(map);
  let car: L.Marker | null = null, routeKey = '', anim = 0, followUser = true, lastStage: Stage | '' = '';
  map.on('dragstart', () => { followUser = false; });

  function drawStatic(t: Track) {
    const key = `${t.pickup.lat},${t.pickup.lng}|${t.dropoff.lat},${t.dropoff.lng}|${t.polyline?.length ?? 0}`;
    if (key === routeKey) return;
    routeKey = key; layer.clearLayers();
    if (t.polyline) { try { const pts = decodePolyline(t.polyline, 6) as L.LatLngTuple[]; L.polyline(pts, { color: '#fff', weight: 9, opacity: .9 }).addTo(layer); L.polyline(pts, { color: '#2563EB', weight: 5 }).addTo(layer); } catch { /* bỏ qua */ } }
    if (t.pickup.lat != null) L.marker([t.pickup.lat, t.pickup.lng!], { icon: dot('rd-a', 'A') }).addTo(layer);
    if (t.dropoff.lat != null) L.marker([t.dropoff.lat, t.dropoff.lng!], { icon: dot('rd-b', 'B') }).addTo(layer);
  }
  /** Xe di chuyển mượt: nội suy tuyến tính trong ~1,2 s thay vì "nhảy" mỗi 5 s. */
  function moveCar(lat: number, lng: number, heading: number | null) {
    if (!car) { car = L.marker([lat, lng], { icon: carIcon, interactive: false, zIndexOffset: 800 }).addTo(map); }
    else {
      const from = car.getLatLng(), t0 = performance.now(), dur = 1200;
      cancelAnimationFrame(anim);
      const step = (now: number) => { const k = Math.min(1, (now - t0) / dur); car!.setLatLng([from.lat + (lat - from.lat) * k, from.lng + (lng - from.lng) * k]); if (k < 1) anim = requestAnimationFrame(step); };
      anim = requestAnimationFrame(step);
    }
    const i = car.getElement()?.querySelector('i') as HTMLElement | null;
    if (i && heading != null) i.style.transform = `rotate(${heading}deg)`;
  }
  const sheetPad = () => (window.innerWidth < 768 ? Math.round((body.parentElement?.offsetHeight ?? 260) + 24) : 40);
  function fit(points: L.LatLngTuple[], force = false) {
    if (!points.length) return;
    const b = L.latLngBounds(points);
    if (!force && map.getBounds().pad(-0.12).contains(b)) return;     // đã nằm trong khung nhìn: không giật bản đồ
    map.fitBounds(b, { paddingTopLeft: [30, 30], paddingBottomRight: [30, sheetPad()], maxZoom: 17, animate: true });
  }
  let lastPts: L.LatLngTuple[] = [];
  $('tk-fit').addEventListener('click', () => { followUser = true; fit(lastPts, true); });

  /* ---------- Giao diện theo giai đoạn ---------- */
  const TITLE: Record<Stage, string> = {
    processing: 'GO47 đang xử lý yêu cầu', searching: 'Đang tìm tài xế gần bạn…', no_driver: 'Chưa có tài xế nhận chuyến',
    assigned: 'Tài xế đang đến đón bạn', arrived: 'Tài xế đã đến điểm đón', in_progress: 'Đang trên đường đến điểm đến', completed: 'Chuyến đi hoàn tất', cancelled: 'Chuyến đã hủy',
  };
  const line = (k: string, v: string) => { const r = el('div', 'dv-line'); r.append(el('span', 'dv-k', k), el('span', 'dv-v', v)); return r; };
  let busy = false;
  const act = (label: string, cls: string, fn: () => Promise<void>) => {
    const b = el('button', `btn ${cls} w-full`, label); b.type = 'button';
    b.addEventListener('click', async () => { if (busy) return; busy = true; b.disabled = true; try { await fn(); } finally { busy = false; b.disabled = false; } });
    return b;
  };
  const msg = el('p', 'rd-err'); msg.setAttribute('role', 'alert');

  async function doCancel() {
    if (!confirm('Bạn muốn hủy chuyến này?')) return;
    const r = await api('/api/ride/cancel', { code, phone });
    if (!r.ok) { msg.textContent = r.message ?? 'Chưa hủy được.'; return; }
    void tick(true);
  }
  async function doRetry() {
    const r = await api('/api/ride/retry', { code, phone });
    if (!r.ok) { msg.textContent = r.message ?? 'Chưa tìm lại được.'; return; }
    void tick(true);
  }

  function render(t: Track) {
    body.replaceChildren(); msg.textContent = '';
    const head = el('div', 'tk-head');
    head.append(el('h2', 'tk-title', TITLE[t.stage]));
    if (t.etaMin != null && (t.stage === 'assigned' || t.stage === 'in_progress')) head.append(el('span', 'tk-eta', `~${t.etaMin} phút`));
    body.append(head);

    if (t.stage === 'searching' && t.searching) {
      const s = t.searching, pct = Math.min(100, Math.round((s.elapsedS / s.windowS) * 100));
      const bar = el('div', 'dv-bar'); const i = el('i'); i.style.width = pct + '%'; bar.append(i);
      body.append(el('p', 'rd-sub', s.contacted > 0 ? `Đã gửi yêu cầu đến ${s.contacted} tài xế. Mỗi tài xế có 20 giây để nhận.` : 'GO47 đang chọn tài xế gần điểm đón nhất…'), bar);
    } else if (t.stage === 'processing') body.append(el('p', 'rd-sub', 'Điều phối viên sẽ xác nhận và gán tài xế cho bạn. Hãy giữ điện thoại để nhận cuộc gọi.'));
    else if (t.stage === 'no_driver') body.append(el('p', 'rd-sub', 'Hiện chưa có tài xế phù hợp ở gần điểm đón. Bạn có thể tìm lại hoặc hủy chuyến.'));
    else if (t.stage === 'arrived') body.append(el('p', 'rd-sub', 'Hãy ra điểm đón. Tài xế đang chờ bạn.'));
    else if (t.stage === 'cancelled') body.append(el('p', 'rd-sub', t.cancelledBy === 'customer' ? 'Bạn đã hủy chuyến này.' : 'GO47 đã hủy chuyến này. Xin lỗi vì sự bất tiện.'));

    if (t.driver && t.stage !== 'cancelled') {
      const c = el('div', 'tk-driver');
      const who = el('div', 'tk-who'); who.append(el('b', '', t.driver.name), el('span', 'rd-sub', [t.driver.rating ? `★ ${t.driver.rating}` : '', t.driver.plate ?? '', t.vehicleLabel ?? ''].filter(Boolean).join(' · ')));
      c.append(who);
      if (t.driver.phone) { const a = el('a', 'btn btn-brand sm', 'Gọi tài xế') as HTMLAnchorElement; a.href = 'tel:' + t.driver.phone.replace(/[^\d+]/g, ''); c.append(a); }
      body.append(c);
      if ((t.stage === 'assigned' || t.stage === 'in_progress') && (!t.location || t.location.stale)) body.append(el('p', 'rd-sub', 'Đang chờ cập nhật vị trí mới của tài xế…'));
    }

    const info = el('div', 'tk-info');
    info.append(line('Điểm đón', t.pickup.address || '—'), line('Điểm đến', t.dropoff.address || '—'));
    if (t.distanceKm != null) info.append(line('Quãng đường', `${t.distanceKm} km${t.durationMin ? ` · ~${t.durationMin} phút` : ''}`));
    info.append(line(t.stage === 'completed' ? 'Đã thanh toán (tiền mặt)' : 'Cước (tiền mặt)', t.fare != null ? vnd(t.fare) : 'Theo báo giá'));
    body.append(info, msg);

    const acts = el('div', 'tk-acts');
    if (t.stage === 'no_driver') acts.append(act('Tìm tài xế lại', 'btn-accent', doRetry));
    if (['processing', 'searching', 'no_driver', 'assigned', 'arrived'].includes(t.stage)) acts.append(act('Hủy chuyến', 'btn-outline', doCancel));
    if (t.stage === 'in_progress') acts.append(el('p', 'rd-sub', 'Cần hỗ trợ khi đang đi? Hãy gọi tài xế hoặc liên hệ GO47.'));
    if (t.stage === 'completed' || t.stage === 'cancelled') { const a = el('a', 'btn btn-accent w-full', 'Đặt chuyến mới') as HTMLAnchorElement; a.href = '/dat-xe'; acts.append(a); }
    body.append(acts);
  }

  /* ---------- Vòng hỏi trạng thái ---------- */
  let timer = 0, fails = 0, ended = false;
  function askPhone(note = '') {
    ended = true; body.replaceChildren();
    body.append(el('h2', 'tk-title', 'Xem chuyến của bạn'), el('p', 'rd-sub', 'Nhập mã đơn và số điện thoại đã dùng khi đặt xe.'));
    const c = el('input', 'input') as HTMLInputElement; c.placeholder = 'Mã đơn (GO…)'; c.value = code; c.autocapitalize = 'characters'; c.setAttribute('aria-label', 'Mã đơn');
    const p = el('input', 'input mt-2') as HTMLInputElement; p.type = 'tel'; p.placeholder = 'Số điện thoại'; p.value = phone; p.inputMode = 'tel'; p.setAttribute('aria-label', 'Số điện thoại');
    const e = el('p', 'rd-err', note); e.setAttribute('role', 'alert');
    const go = el('button', 'btn btn-accent w-full', 'Xem chuyến'); go.type = 'button';
    go.addEventListener('click', () => {
      code = c.value.trim().toUpperCase(); phone = p.value.replace(/[\s.]/g, '');
      if (code.length < 6 || phone.length < 9) { e.textContent = 'Vui lòng nhập đủ mã đơn và số điện thoại.'; return; }
      store.set(`go47:trk:${code}`, phone); history.replaceState(null, '', `/theo-doi?code=${encodeURIComponent(code)}`);
      ended = false; fails = 0; void tick(true);
    });
    body.append(c, p, e, go);
  }

  async function tick(now = false) {
    clearTimeout(timer);
    if (ended || (!now && document.visibilityState === 'hidden')) { if (!ended) timer = window.setTimeout(() => tick(), 15000); return; }
    const r = await api('/api/ride/track', { code, phone });
    let next = 5000;
    if (r.ok && r.track) {
      fails = 0; const t = r.track; render(t); drawStatic(t);
      const pts: L.LatLngTuple[] = [];
      if (t.pickup.lat != null) pts.push([t.pickup.lat, t.pickup.lng!]);
      if (t.location && (t.stage === 'assigned' || t.stage === 'arrived' || t.stage === 'in_progress')) {
        moveCar(t.location.lat, t.location.lng, t.location.heading); pts.push([t.location.lat, t.location.lng]);
        if (t.stage === 'in_progress' && t.dropoff.lat != null) pts.push([t.dropoff.lat, t.dropoff.lng!]);
      } else { if (car) { car.remove(); car = null; } if (t.dropoff.lat != null) pts.push([t.dropoff.lat, t.dropoff.lng!]); }
      lastPts = pts;
      if (t.stage !== lastStage) {                         // đổi giai đoạn: báo rung + tiêu đề tab, căn lại bản đồ
        if (lastStage) navigator.vibrate?.(t.stage === 'arrived' || t.stage === 'assigned' ? [250, 120, 250] : 200);
        document.title = `${TITLE[t.stage]} | GO47`; lastStage = t.stage; followUser = true; fit(pts, true);
      } else if (followUser) fit(pts);
      if (t.stage === 'completed' || t.stage === 'cancelled') { store.del('go47:active'); store.del(`go47:trk:${code}`); ended = true; return; }
      store.set('go47:active', JSON.stringify({ code, at: Date.now() }));
      next = t.pollMs || 5000;
    } else if (r.code === 'NOT_FOUND') { askPhone(code && phone ? 'Không tìm thấy đơn. Hãy kiểm tra lại mã đơn và số điện thoại.' : ''); return; }
    else {
      fails++; const lim = r.pollMs || 0;
      next = Math.max(lim, Math.min(30000, 3000 * 2 ** Math.min(fails, 4)));
      if (fails >= 2 && !body.querySelector('.tk-net')) body.prepend(Object.assign(el('p', 'rd-chip rd-warn tk-net', r.code === 'NET' ? 'Mất kết nối – đang thử lại…' : (r.message ?? 'Đang thử lại…')), { style: 'position:static;margin-bottom:.5rem;display:block;border-radius:12px' }));
    }
    timer = window.setTimeout(() => tick(), next);
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !ended) void tick(true); });

  if (!code || !phone) askPhone(); else void tick(true);
  window.addEventListener('resize', () => map.invalidateSize());
}
