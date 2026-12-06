/**
 * Ứng dụng đặt xe trên bản đồ (Phase 1). Mọi dữ liệu bản đồ/giá đều đi qua API của GO47:
 *   /api/map/search, /api/map/reverse, /api/ride/quote, /api/ride/book  → không gọi nhà cung cấp bản đồ trực tiếp từ trình duyệt.
 * Leaflet chỉ dùng để VẼ bản đồ (map rendering); đổi sang Mapbox/Google chỉ cần thay lớp `MapView` bên dưới.
 */
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { addBasemap } from '../lib/basemap';
import { decodePolyline } from '../lib/geo';

interface Loc { lat: number; lng: number; label: string; sub: string; ref?: string }
interface Option { vehicle: string; label: string; description: string | null; seats: number | null; image: string | null; fare: number | null; lines: { label: string; amount: number }[]; near: { count: number; etaMin: number | null } | null }
interface Route { distanceKm: number; durationMin: number; polyline: string; source: 'osrm' | 'estimate' }
type Step = 'pickup' | 'dropoff' | 'quote' | 'done';

const root = document.getElementById('ride');
if (root) {
  try { boot(root); }
  catch (e) {
    console.error('[ride] lỗi khởi tạo', e);
    const n = document.createElement('p'); n.className = 'rd-noscript';
    n.innerHTML = 'Không tải được bản đồ. <a href="/dat-xe?mode=form">Dùng biểu mẫu nhập tay</a> hoặc tải lại trang.';
    root.append(n);
  }
}

function boot(root: HTMLElement) {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const vnd = (n: number) => new Intl.NumberFormat('vi-VN').format(n) + ' đ';
  const [clat, clng] = (root.dataset.center ?? '12.6667,108.05').split(',').map(Number);
  const logged = root.dataset.logged === '1', accPhone = root.dataset.phone ?? '', accName = root.dataset.name ?? '';

  /* ---------- Tiện ích ---------- */
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  async function api<T = any>(url: string, init?: RequestInit): Promise<T & { ok: boolean; message?: string }> {
    try {
      const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000), headers: { ...(init?.body ? { 'content-type': 'application/json' } : {}), ...init?.headers } });
      return await r.json();
    } catch (e) {
      return { ok: false, message: navigator.onLine ? 'Máy chủ phản hồi chậm. Vui lòng thử lại.' : 'Mất kết nối mạng. Vui lòng kiểm tra Internet.' } as any;
    }
  }
  const debounce = <A extends unknown[]>(fn: (...a: A) => void, ms: number) => { let t: number; return (...a: A) => { clearTimeout(t); t = window.setTimeout(() => fn(...a), ms); }; };

  /* ---------- Lớp bản đồ (đổi nhà cung cấp hiển thị tại đây) ---------- */
  const map = L.map('map', { zoomControl: false, attributionControl: true, center: [clat, clng], zoom: 15, maxZoom: 19 } as L.MapOptions);
  addBasemap(map, root.dataset.tiles || undefined, () => gpsStatus('Chưa tải được nền bản đồ. Kiểm tra mạng rồi tải lại trang.', 'warn'));
  setTimeout(() => map.invalidateSize(), 0); setTimeout(() => map.invalidateSize(), 400);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  const dot = (cls: string, text = '') => L.divIcon({ className: '', html: `<span class="rd-dot ${cls}">${text}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] });
  let meMarker: L.Marker | null = null, meCircle: L.Circle | null = null, routeLayer: L.LayerGroup | null = null;

  /* ---------- Trạng thái ---------- */
  let step: Step = 'pickup';
  let pickup: Loc | null = null, dropoff: Loc | null = null;
  let cand: Loc | null = null;            // vị trí đang ghim ở giữa bản đồ
  let me: { lat: number; lng: number } | null = null;
  let programmatic = false;               // true khi bản đồ di chuyển do code (không phải khách kéo)
  let reverseSeq = 0;
  let options: Option[] = [], route: Route | null = null, selected = '';
  let requestId = crypto.randomUUID();

  const ui = {
    gps: $('gps'), pin: $('pin'), fromIn: $<HTMLInputElement>('in-from'), toIn: $<HTMLInputElement>('in-to'), sug: $('sug'),
    vPick: $('v-pick'), vQuote: $('v-quote'), vDone: $('v-done'),
    addr: $<HTMLInputElement>('addr'), addrTitle: $('addr-title'), confirm: $<HTMLButtonElement>('confirm'), pickErr: $('pick-err'),
    list: $('vehicles'), bill: $('bill'), summary: $('summary'), name: $<HTMLInputElement>('c-name'), phone: $<HTMLInputElement>('c-phone'),
    note: $<HTMLInputElement>('c-note'), book: $<HTMLButtonElement>('book'), bookErr: $('book-err'), quoteErr: $('quote-err'), save: $('save-menu'),
  };
  const setHidden = (e: HTMLElement, h: boolean) => { e.hidden = h; };

  /* ---------- GPS khách ---------- */
  const MODE_KEY = 'go47:locmode';   // 'auto' = đã cho phép GPS, 'manual' = khách chọn tự ghim
  function gpsStatus(text: string, tone: 'info' | 'ok' | 'warn' = 'info') {
    ui.gps.textContent = text; ui.gps.className = `rd-chip rd-${tone}`;
    setHidden(ui.gps, !text);
  }
  function locate(initial = false, onFail?: () => void) {
    if (!('geolocation' in navigator)) { gpsStatus('Thiết bị không hỗ trợ GPS. Hãy tìm địa chỉ hoặc kéo bản đồ.', 'warn'); onFail?.(); return; }
    gpsStatus('Đang xác định vị trí của bạn…');
    navigator.geolocation.getCurrentPosition((p) => {
      me = { lat: p.coords.latitude, lng: p.coords.longitude };
      if (!meMarker) { meCircle = L.circle([me.lat, me.lng], { radius: p.coords.accuracy, color: '#2563EB', weight: 1, fillOpacity: 0.08, interactive: false }).addTo(map); meMarker = L.marker([me.lat, me.lng], { icon: dot('rd-me'), interactive: false, zIndexOffset: 500 }).addTo(map); }
      else { meMarker.setLatLng([me.lat, me.lng]); meCircle!.setLatLng([me.lat, me.lng]).setRadius(p.coords.accuracy); }
      const acc = Math.round(p.coords.accuracy);
      gpsStatus(acc > 200 ? `Vị trí chưa chính xác (±${acc} m). Hãy kéo bản đồ để chỉnh điểm đón.` : `Đã định vị (±${acc} m)`, acc > 200 ? 'warn' : 'ok');
      if (step === 'pickup' || step === 'dropoff' || !initial) flyTo(me.lat, me.lng, 17);
      if (initial) setTimeout(() => gpsStatus(''), 4000);
      try { localStorage.setItem(MODE_KEY, 'auto'); } catch { /* bỏ qua */ }
    }, (err) => {
      const m = err.code === 1 ? 'Bạn chưa cho phép định vị. Bật quyền vị trí trong cài đặt trình duyệt hoặc chọn điểm đón thủ công.'
        : err.code === 3 ? 'Định vị quá lâu. Hãy thử lại hoặc ghim điểm đón thủ công.' : 'Không xác định được vị trí. Hãy ghim điểm đón thủ công.';
      gpsStatus(m, 'warn');
      onFail?.();
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 });
  }
  function flyTo(lat: number, lng: number, zoom = 17) { programmatic = true; map.setView([lat, lng], zoom, { animate: true }); setTimeout(() => (programmatic = false), 700); }

  /* ---------- Ghim ở giữa bản đồ → địa chỉ ---------- */
  const reverse = debounce(async () => {
    if (step !== 'pickup' && step !== 'dropoff') return;
    const c = map.getCenter(), seq = ++reverseSeq;
    ui.addr.placeholder = 'Đang tìm địa chỉ…';
    const r = await api<{ place: { label: string; sub: string } | null }>(`/api/map/reverse?lat=${c.lat.toFixed(6)}&lng=${c.lng.toFixed(6)}`);
    if (seq !== reverseSeq) return;    // đã kéo tiếp
    const label = r.ok && r.place ? r.place.label : 'Vị trí đã ghim', sub = r.ok && r.place ? r.place.sub : `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`;
    setCand({ lat: c.lat, lng: c.lng, label, sub });
  }, 450);
  function setCand(c: Loc) {
    cand = c; ui.addr.value = c.label; ui.addr.placeholder = 'Nhập địa chỉ'; ui.addrTitle.textContent = c.sub || ' ';
    ui.confirm.disabled = false; ui.pickErr.textContent = '';
    (step === 'pickup' ? ui.fromIn : ui.toIn).value = c.label;
  }
  map.on('movestart', () => { if (!programmatic && (step === 'pickup' || step === 'dropoff')) { ui.pin.classList.add('lift'); ui.confirm.disabled = true; } });
  map.on('moveend', () => {
    ui.pin.classList.remove('lift');
    if (programmatic || step === 'quote' || step === 'done') return;
    reverse();
  });
  ui.addr.addEventListener('input', () => { if (cand) cand.label = ui.addr.value.trim() || cand.label; });   // nhập tay: sửa tên/số nhà, giữ nguyên tọa độ đã ghim

  /* ---------- Gợi ý địa chỉ ---------- */
  const RKEY = 'go47:recent';
  const recents = (): Loc[] => { try { return JSON.parse(localStorage.getItem(RKEY) || '[]'); } catch { return []; } };
  const pushRecent = (l: Loc) => { try { const r = [l, ...recents().filter((x) => x.label !== l.label)].slice(0, 8); localStorage.setItem(RKEY, JSON.stringify(r)); } catch { /* bộ nhớ đầy/ẩn danh */ } };
  let saved: (Loc & { kind: string })[] = [];
  if (logged) api<{ places: any[] }>('/api/account/places').then((r) => { if (r.ok) saved = (r.places ?? []).filter((p) => p.lat != null).map((p) => ({ lat: p.lat, lng: p.lng, label: p.label, sub: p.address, kind: p.kind })); });

  let activeField: 'pickup' | 'dropoff' = 'pickup', searchSeq = 0;
  function showSug(items: { loc: Loc; tag?: string }[], empty = '') {
    ui.sug.replaceChildren();
    if (!items.length) { if (empty) ui.sug.append(el('p', 'rd-sug-empty', empty)); setHidden(ui.sug, !empty); return; }
    for (const { loc, tag } of items) {
      const b = el('button', 'rd-sug-item'); b.type = 'button';
      const t = el('span', 'rd-sug-main', loc.label); if (tag) t.prepend(el('b', 'rd-tag', tag));
      b.append(t, el('span', 'rd-sug-sub', loc.sub));
      b.addEventListener('click', () => choose(loc));
      ui.sug.append(b);
    }
    setHidden(ui.sug, false);
  }
  function idleList() {
    const items = [...saved.map((s) => ({ loc: s, tag: s.kind === 'home' ? 'Nhà' : s.kind === 'work' ? 'Cơ quan' : '★' })), ...recents().map((r) => ({ loc: r, tag: '' }))].slice(0, 8);
    showSug(items);
  }
  async function choose(loc: Loc) {
    if (loc.ref) {   // gợi ý chưa có tọa độ (Goong): chỉ khi khách chọn mới tốn 1 lượt lấy tọa độ
      const r = await api<{ place: { lat: number; lng: number } }>(`/api/map/place?ref=${encodeURIComponent(loc.ref)}`);
      if (!r.ok || !r.place) return showSug([], r.message ?? 'Chưa lấy được vị trí của địa chỉ này. Hãy chọn địa chỉ khác hoặc ghim trên bản đồ.');
      loc = { lat: r.place.lat, lng: r.place.lng, label: loc.label, sub: loc.sub };
    }
    setHidden(ui.sug, true); (document.activeElement as HTMLElement)?.blur();
    if (step === 'quote' || step === 'done') { step = activeField; showPick(); }
    else if (step !== activeField) { step = activeField; showPick(); }
    cand = loc; setCand(loc); flyTo(loc.lat, loc.lng, 17);
  }
  const onType = debounce(async (inp: HTMLInputElement) => {
    const q = inp.value.trim(), seq = ++searchSeq;
    if (q.length < 2) return idleList();
    const c = map.getCenter();
    const r = await api<{ places: { label: string; sub: string; lat: number; lng: number; ref?: string }[] }>(`/api/map/search?q=${encodeURIComponent(q)}&lat=${c.lat.toFixed(4)}&lng=${c.lng.toFixed(4)}`);
    if (seq !== searchSeq) return;
    if (!r.ok) return showSug([], r.message ?? 'Không tìm được địa chỉ lúc này.');
    showSug(r.places.map((p) => ({ loc: { lat: p.lat, lng: p.lng, label: p.label, sub: p.sub, ref: p.ref } })), 'Không tìm thấy. Hãy thử từ khóa khác hoặc kéo bản đồ để ghim vị trí.');
  }, 350);
  for (const [inp, f] of [[ui.fromIn, 'pickup'], [ui.toIn, 'dropoff']] as const) {
    inp.addEventListener('focus', () => { activeField = f; inp.select(); idleList(); });
    inp.addEventListener('input', () => { activeField = f; onType(inp); });
  }
  document.addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('#search-card')) setHidden(ui.sug, true); });

  /* ---------- Các bước ---------- */
  function showPick() {
    setHidden(ui.vPick, false); setHidden(ui.vQuote, true); setHidden(ui.vDone, true);
    routeLayer?.remove(); routeLayer = null; setHidden(ui.pin, false);
    ui.pin.className = `rd-pin ${step === 'pickup' ? 'from' : 'to'}`;
    ui.confirm.textContent = step === 'pickup' ? 'Xác nhận điểm đón' : 'Xác nhận điểm đến';
    ui.confirm.className = 'btn btn-accent w-full';
    (step === 'pickup' ? ui.fromIn : ui.toIn).setAttribute('aria-current', 'true'); (step === 'pickup' ? ui.toIn : ui.fromIn).removeAttribute('aria-current');
    const l = step === 'pickup' ? pickup : dropoff;
    if (l) { cand = l; ui.addr.value = l.label; ui.addrTitle.textContent = l.sub; ui.confirm.disabled = false; flyTo(l.lat, l.lng, 17); }
    else { ui.addr.value = ''; ui.addrTitle.textContent = step === 'pickup' ? 'Kéo bản đồ để ghim điểm đón' : 'Kéo bản đồ để ghim điểm đến'; ui.confirm.disabled = true; reverse(); }
    ui.save.hidden = !logged;
  }
  ui.confirm.addEventListener('click', async () => {
    if (!cand) return;
    const c = { ...cand, label: ui.addr.value.trim() || cand.label };
    if (c.label.length < 3) { ui.pickErr.textContent = 'Vui lòng nhập địa chỉ rõ hơn.'; return; }
    pushRecent(c);
    if (step === 'pickup') { pickup = c; ui.fromIn.value = c.label; step = 'dropoff'; cand = null; showPick(); if (dropoff) { cand = dropoff; } return; }
    dropoff = c; ui.toIn.value = c.label; await getQuote();
  });

  async function getQuote() {
    if (!pickup || !dropoff) return;
    ui.confirm.disabled = true; ui.confirm.textContent = 'Đang tính đường đi và giá…'; ui.pickErr.textContent = '';
    const r = await api<{ route: Route; options: Option[] }>('/api/ride/quote', { method: 'POST', body: JSON.stringify({ pickup: { lat: pickup.lat, lng: pickup.lng }, dropoff: { lat: dropoff.lat, lng: dropoff.lng } }) });
    ui.confirm.disabled = false; ui.confirm.textContent = 'Xác nhận điểm đến';
    if (!r.ok) { ui.pickErr.textContent = r.message ?? 'Chưa tính được giá. Vui lòng thử lại.'; return; }
    route = r.route; options = r.options; step = 'quote';
    selected = options.find((o) => o.fare != null)?.vehicle ?? options[0]?.vehicle ?? '';
    drawRoute(); renderQuote();
  }

  function drawRoute() {
    routeLayer?.remove(); setHidden(ui.pin, true);
    if (!pickup || !dropoff || !route) return;
    const pts = decodePolyline(route.polyline, 6) as L.LatLngTuple[];
    routeLayer = L.layerGroup([
      L.polyline(pts, { color: '#ffffff', weight: 9, opacity: 0.9 }), L.polyline(pts, { color: '#2563EB', weight: 5, opacity: 1, dashArray: route.source === 'estimate' ? '8 8' : undefined }),
      L.marker([pickup.lat, pickup.lng], { icon: dot('rd-a', 'A') }), L.marker([dropoff.lat, dropoff.lng], { icon: dot('rd-b', 'B') }),
    ]).addTo(map);
    programmatic = true;
    map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [30, 150], paddingBottomRight: [30, Math.round(window.innerHeight * 0.48)] });
    setTimeout(() => (programmatic = false), 700);
  }

  function renderQuote() {
    setHidden(ui.vPick, true); setHidden(ui.vQuote, false); setHidden(ui.vDone, true);
    ui.quoteErr.textContent = ''; ui.bookErr.textContent = '';
    ui.summary.textContent = route ? `${route.distanceKm} km · khoảng ${route.durationMin} phút${route.source === 'estimate' ? ' (ước tính, chưa lấy được đường thực tế)' : ''}` : '';
    ui.list.replaceChildren();
    if (!options.length) ui.list.append(el('p', 'text-sm text-slate-600 p-3', 'Hiện chưa có loại xe nào đang mở. Vui lòng thử lại sau hoặc gọi GO47.'));
    for (const o of options) {
      const b = el('button', `rd-veh${o.vehicle === selected ? ' on' : ''}`); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(o.vehicle === selected));
      const ico = el('span', 'rd-veh-ico'); if (o.image) { const im = el('img'); im.src = o.image; im.alt = ''; im.width = 48; im.height = 48; ico.append(im); } else ico.textContent = o.seats === 1 ? '🏍️' : '🚕';
      const mid = el('span', 'rd-veh-mid'); mid.append(el('b', '', o.label));
      mid.append(el('span', 'rd-veh-sub', [o.seats ? `${o.seats} chỗ` : '', o.description ?? ''].filter(Boolean).join(' · ')));
      mid.append(el('span', 'rd-veh-near', o.near && o.near.count > 0 ? `Gần bạn: ${o.near.count} xe${o.near.etaMin ? ` · khoảng ${o.near.etaMin} phút` : ''}` : 'GO47 sẽ điều phối tài xế gần nhất'));
      b.append(ico, mid, el('span', 'rd-veh-fare', o.fare != null ? vnd(o.fare) : 'Báo giá'));
      b.addEventListener('click', () => { selected = o.vehicle; renderQuote(); });
      ui.list.append(b);
    }
    const o = options.find((x) => x.vehicle === selected);
    ui.bill.replaceChildren();
    if (o && o.lines.length) {
      for (const l of o.lines) { const row = el('div', 'rd-bill-row'); row.append(el('span', '', l.label), el('span', '', (l.amount < 0 ? '−' : '') + vnd(Math.abs(l.amount)))); ui.bill.append(row); }
      const t = el('div', 'rd-bill-row total'); t.append(el('span', '', 'Tổng cộng'), el('span', '', vnd(o.fare!))); ui.bill.append(t);
      ui.bill.append(el('p', 'rd-bill-note', 'Thanh toán tiền mặt cho tài xế. Giá có thể thay đổi nếu bạn đổi điểm đến giữa chuyến.'));
    } else if (o) ui.bill.append(el('p', 'rd-bill-note', 'Loại xe này tính theo báo giá. GO47 sẽ liên hệ xác nhận giá trước khi điều xe.'));
    ui.book.disabled = !o; ui.book.textContent = o ? `Đặt ${o.label}${o.fare != null ? ' · ' + vnd(o.fare) : ''}` : 'Đặt xe';
  }

  /* ---------- Đặt xe ---------- */
  if (accName && !ui.name.value) ui.name.value = accName;
  if (accPhone) { ui.phone.value = accPhone; ui.phone.readOnly = true; }
  ui.book.addEventListener('click', async () => {
    const o = options.find((x) => x.vehicle === selected); if (!o || !pickup || !dropoff) return;
    const name = ui.name.value.trim(), phone = ui.phone.value.trim();
    ui.bookErr.textContent = '';
    if (name.length < 2) { ui.bookErr.textContent = 'Vui lòng nhập họ tên.'; ui.name.focus(); return; }
    if (!/^(\+?84|0)\d{9,10}$/.test(phone.replace(/[\s.]/g, ''))) { ui.bookErr.textContent = 'Số điện thoại chưa đúng.'; ui.phone.focus(); return; }
    ui.book.disabled = true; const label = ui.book.textContent; ui.book.textContent = 'Đang gửi yêu cầu…';
    const r = await api<{ code: string; fare: number | null }>('/api/ride/book', { method: 'POST', body: JSON.stringify({
      name, phone: phone.replace(/[\s.]/g, ''), vehicle: o.vehicle, quotedFare: o.fare, requestId, note: ui.note.value.trim() || undefined,
      pickup: { lat: pickup.lat, lng: pickup.lng, address: pickup.label }, dropoff: { lat: dropoff.lat, lng: dropoff.lng, address: dropoff.label },
    }) });
    ui.book.disabled = false; ui.book.textContent = label;
    if (!r.ok) {
      ui.bookErr.textContent = r.message ?? 'Chưa gửi được. Vui lòng thử lại.';
      if ((r as any).code === 'FARE_CHANGED') await getQuote();
      return;
    }
    done(r.code, r.fare, phone);
  });

  function done(code: string, fare: number | null, phone: string) {
    step = 'done'; requestId = crypto.randomUUID();
    const ph = phone.replace(/[\s.]/g, '');
    // Chuyển sang trang theo dõi trực tiếp (Phase 3–4). SĐT lưu trong trình duyệt; chỉ khi không lưu được mới kèm trên URL (trang sẽ xóa ngay).
    let saved = true;
    try { localStorage.setItem(`go47:trk:${code}`, ph); localStorage.setItem('go47:active', JSON.stringify({ code, at: Date.now() })); } catch { saved = false; }
    setHidden(ui.vPick, true); setHidden(ui.vQuote, true); setHidden(ui.vDone, false);
    $('d-code').textContent = code; $('d-fare').textContent = fare != null ? vnd(fare) : 'Báo giá khi xác nhận';
    const href = `/theo-doi?code=${encodeURIComponent(code)}${saved ? '' : `&phone=${encodeURIComponent(ph)}`}`;
    ($('d-track') as HTMLAnchorElement).href = href;
    location.assign(href);
  }
  $('d-again').addEventListener('click', () => { pickup = dropoff = cand = null; ui.fromIn.value = ui.toIn.value = ''; options = []; route = null; step = 'pickup'; showPick(); if (me) flyTo(me.lat, me.lng, 17); });
  $('back').addEventListener('click', () => { step = 'dropoff'; showPick(); });

  /* ---------- Lưu địa chỉ (Nhà / Cơ quan / Yêu thích) ---------- */
  for (const b of ui.save.querySelectorAll<HTMLButtonElement>('button[data-kind]')) b.addEventListener('click', async () => {
    const c = cand; if (!c) return;
    const kind = b.dataset.kind!, label = kind === 'home' ? 'Nhà' : kind === 'work' ? 'Cơ quan' : c.label.slice(0, 30);
    const r = await api('/api/account/places', { method: 'POST', body: JSON.stringify({ action: 'add', label, address: ui.addr.value.trim() || c.label, lat: c.lat, lng: c.lng, kind }) });
    ui.pickErr.textContent = r.ok ? `Đã lưu “${label}”.` : (r.message ?? 'Chưa lưu được.');
    if (r.ok) api<{ places: any[] }>('/api/account/places').then((x) => { if (x.ok) saved = (x.places ?? []).filter((p) => p.lat != null).map((p) => ({ lat: p.lat, lng: p.lng, label: p.label, sub: p.address, kind: p.kind })); });
  });

  $('locate').addEventListener('click', () => locate(false, () => askLocation()));

  /* ---------- Hộp thoại BẮT BUỘC chọn: bật GPS tự động hoặc chọn thủ công ---------- */
  const gate = $('gps-gate');
  const gateMsg = $('gps-gate-msg');
  function closeGate() { gate.hidden = true; root!.removeAttribute('aria-busy'); }
  function askLocation(deniedHint = '') {
    gateMsg.textContent = deniedHint;
    gate.hidden = false; root!.setAttribute('aria-busy', 'true');
    ($('gps-allow') as HTMLButtonElement).focus();
  }
  $('gps-allow').addEventListener('click', () => {
    gateMsg.textContent = '';
    locate(true, () => { gateMsg.textContent = 'Chưa bật được GPS. Hãy cấp quyền vị trí cho trình duyệt rồi bấm lại, hoặc chọn “Chọn điểm đón thủ công”.'; });
    // đóng hộp thoại ngay khi có vị trí
    const t = window.setInterval(() => { if (me) { clearInterval(t); closeGate(); } }, 300);
    setTimeout(() => clearInterval(t), 15000);
  });
  $('gps-manual').addEventListener('click', () => {
    try { localStorage.setItem(MODE_KEY, 'manual'); } catch { /* bỏ qua */ }
    closeGate(); gpsStatus('Chế độ thủ công: kéo bản đồ hoặc gõ địa chỉ để ghim điểm đón.', 'info'); setTimeout(() => gpsStatus(''), 5000);
  });
  gate.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Escape') e.preventDefault(); });   // không cho đóng bằng Esc: bắt buộc chọn

  async function startLocation() {
    let perm: PermissionState | 'unknown' = 'unknown';
    try { perm = (await navigator.permissions.query({ name: 'geolocation' as PermissionName })).state; } catch { /* trình duyệt cũ không có Permissions API */ }
    let mode = ''; try { mode = localStorage.getItem(MODE_KEY) || ''; } catch { /* bỏ qua */ }
    if (perm === 'granted') { locate(true, () => askLocation()); return; }                       // đã đồng ý trước đó → tự bật
    if (perm === 'denied') { askLocation('Quyền vị trí đang bị chặn. Bật lại trong cài đặt trình duyệt (biểu tượng ổ khóa cạnh địa chỉ) hoặc chọn thủ công.'); return; }
    if (mode === 'manual') return;                                                                 // khách đã chọn thủ công lần trước
    askLocation();                                                                                 // chưa hỏi → bắt buộc chọn
  }
  /* Chuyến đang chạy của khách (lưu khi đặt xe): lối tắt quay lại theo dõi */
  try {
    const a = JSON.parse(localStorage.getItem('go47:active') || 'null');
    if (a?.code && Date.now() - Number(a.at) < 12 * 3600_000) { const l = $('active-trip') as HTMLAnchorElement; l.href = `/theo-doi?code=${encodeURIComponent(a.code)}`; l.textContent = `Chuyến ${a.code} đang chạy – xem trạng thái`; l.hidden = false; }
  } catch { /* bỏ qua */ }
  /* Chạy */
  showPick(); startLocation();
  window.addEventListener('resize', () => map.invalidateSize());
}
