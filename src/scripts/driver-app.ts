/**
 * Ứng dụng tài xế (PWA): bật/tắt nhận chuyến, gửi GPS, nhận chào chuyến (Phase 3), điều khiển chuyến Đã đến/Bắt đầu/Hoàn thành/Hủy (Phase 4), thu nhập.
 * Hai vòng độc lập, đều do máy chủ chỉ định nhịp:
 *   - Vị trí: POST /api/driver/location {lat,lng,heading,speed,accuracy,deviceTime,seq} → nextMs (5/15/40 s)
 *   - Chuyến: GET /api/driver/poll?seen=<offerId> → lời chào đang chờ + chuyến hiện tại → pollMs (2/4/10 s)
 * Giới hạn của PWA: trình duyệt dừng GPS/hỏi chuyến khi tắt màn hình → ứng dụng giữ màn hình sáng (Wake Lock) và cảnh báo; chạy nền cần app Android/iOS.
 */
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { addBasemap } from '../lib/basemap';
import { decodePolyline } from '../lib/geo';

interface Fix { lat: number; lng: number; heading: number | null; speed: number | null; accuracy: number | null; deviceTime: string }
interface Api { ok: boolean; message?: string; code?: string; [k: string]: any }
interface Offer {
  id: number; code: string; secondsLeft: number; etaMin: number | null; pickupKm: number | null; pickupAddress: string | null; dropoffAddress: string | null;
  tripKm: number | null; durationMin: number | null; fare: number | null; note: string | null;
  pickup: { lat: number; lng: number } | null; dropoff: { lat: number; lng: number } | null; polyline?: string | null;
}
interface TripSig { code: string; status: 'assigned' | 'in_progress'; arrived: boolean }

const root = document.getElementById('drv');
if (root) boot(root);

function boot(root: HTMLElement) {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const vnd = (n: number) => new Intl.NumberFormat('vi-VN').format(n || 0) + ' đ';
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  async function api(url: string, body?: unknown): Promise<Api> {
    try {
      const r = await fetch(url, { method: body === undefined ? 'GET' : 'POST', signal: AbortSignal.timeout(12000),
        headers: body === undefined ? undefined : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      const j = await r.json().catch(() => ({ ok: false, message: 'Phản hồi không hợp lệ' }));
      if (j.code === 'LOGIN') location.href = '/dang-nhap?next=/tai-xe/app';
      return j;
    } catch { return { ok: false, code: 'NET', message: navigator.onLine ? 'Máy chủ phản hồi chậm.' : 'Mất kết nối mạng.' }; }
  }

  /* ---------- Bản đồ ---------- */
  const [clat, clng] = (root.dataset.center ?? '12.6667,108.05').split(',').map(Number);
  const map = L.map('map', { zoomControl: false, center: [clat, clng], zoom: 15, maxZoom: 19 });
  addBasemap(map, root.dataset.tiles || undefined);
  const icon = (cls: string, t = '') => L.divIcon({ className: '', html: `<span class="rd-dot ${cls}">${t}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] });
  let me: L.Marker | null = null, firstFix = true;
  const planLayer = L.layerGroup().addTo(map);

  /* ---------- Trạng thái ---------- */
  const st = {
    online: root.dataset.online === '1', fix: null as Fix | null, fixAt: 0, watch: null as number | null, timer: 0, backoff: 0, seq: 0,
    wake: null as any, busy: false,
    tripKey: null as string | null, trip: '' as string, tripBusy: false,
    poll: 0, pollFails: 0, offer: null as Offer | null, offerEnd: 0, seenOffer: 0, ring: 0, cd: 0, offerBusy: false,
  };
  const btn = $<HTMLButtonElement>('dv-toggle'), chip = $('dv-chip'), msg = $('dv-msg'), offerBox = $('dv-offer');
  const say = (t: string, kind: 'ok' | 'warn' | 'err' | '' = '') => { msg.textContent = t; msg.dataset.kind = kind; };
  const chipSet = (t: string, kind: 'ok' | 'warn' | '' = '') => { chip.textContent = t; chip.className = 'rd-chip dv-chip ' + (kind ? 'rd-' + kind : ''); chip.hidden = !t; };
  const hhmmss = () => new Date().toLocaleTimeString('vi-VN');

  function paint() {
    btn.textContent = st.online ? 'Tắt nhận chuyến' : 'Bật nhận chuyến';
    btn.className = 'btn w-full ' + (st.online ? 'btn-outline' : 'btn-accent');
    $('dv-state').textContent = st.online ? 'Đang nhận chuyến' : 'Đang tắt';
    $('dv-state').className = 'dv-state ' + (st.online ? 'on' : 'off');
  }

  /* ---------- Âm báo (cần một lần chạm của tài xế để trình duyệt cho phát tiếng) ---------- */
  let actx: AudioContext | null = null;
  function unlockAudio() { try { actx ??= new (window.AudioContext || (window as any).webkitAudioContext)(); void actx.resume(); } catch { /* không bắt buộc */ } }
  function beep() {
    navigator.vibrate?.([250, 120, 250]);
    if (!actx) return;
    try { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = 880; g.gain.value = 0.18; o.connect(g); g.connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.2); } catch { /* bỏ qua */ }
  }

  /* ---------- GPS ---------- */
  function startWatch() {
    if (st.watch != null || !('geolocation' in navigator)) return;
    st.watch = navigator.geolocation.watchPosition(onPos, onPosErr, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
  function stopWatch() { if (st.watch != null) navigator.geolocation.clearWatch(st.watch); st.watch = null; }
  const toFix = (p: GeolocationPosition): Fix => ({
    lat: p.coords.latitude, lng: p.coords.longitude,
    heading: Number.isFinite(p.coords.heading as number) ? p.coords.heading : null,
    speed: Number.isFinite(p.coords.speed as number) && (p.coords.speed as number) >= 0 ? p.coords.speed : null,
    accuracy: Number.isFinite(p.coords.accuracy) ? p.coords.accuracy : null, deviceTime: new Date(p.timestamp).toISOString(),
  });
  function onPos(p: GeolocationPosition) { applyFix(toFix(p)); }
  function applyFix(f: Fix) {
    st.fix = f; st.fixAt = Date.now();
    if (!me) me = L.marker([f.lat, f.lng], { icon: icon('rd-me'), interactive: false }).addTo(map); else me.setLatLng([f.lat, f.lng]);
    if (firstFix) { map.setView([f.lat, f.lng], 16); firstFix = false; }
  }
  function onPosErr(e: GeolocationPositionError) {
    if (e.code === e.PERMISSION_DENIED) { say('Bạn đã chặn quyền vị trí. Hãy cho phép định vị cho trang này trong cài đặt trình duyệt.', 'err'); if (st.online) void goOffline(true); }
    else chipSet('Chưa có tín hiệu GPS', 'warn');
  }
  const currentFix = () => new Promise<Fix>((res, rej) => {
    if (!('geolocation' in navigator)) return rej(new Error('Thiết bị không hỗ trợ định vị.'));
    navigator.geolocation.getCurrentPosition((p) => res(toFix(p)), (e) => rej(new Error(e.code === e.PERMISSION_DENIED
      ? 'Bạn cần cho phép truy cập vị trí để nhận chuyến.' : 'Chưa lấy được vị trí. Hãy ra nơi thoáng hơn và thử lại.')), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });

  /* ---------- Vòng gửi vị trí ---------- */
  const active = () => st.online || !!st.trip;       // còn chuyến thì vẫn gửi vị trí dù cờ online đã tắt
  function schedule(ms: number) { clearTimeout(st.timer); if (active()) st.timer = window.setTimeout(tick, ms); }
  async function tick() {
    if (!active()) return;
    const stale = !st.fix || Date.now() - st.fixAt > 30000;
    if (stale) { chipSet('Chưa có tín hiệu GPS – kiểm tra định vị', 'warn'); return schedule(5000); }
    const r = await api('/api/driver/location', { ...st.fix, seq: ++st.seq });
    if (r.ok) {
      st.backoff = 0;
      chipSet(`Đang gửi vị trí · ${hhmmss()}${st.fix!.accuracy ? ` · ±${Math.round(st.fix!.accuracy!)} m` : ''}`, 'ok');
      onTripSignal(r.trip ?? null);
      return schedule(Math.min(60000, Math.max(3000, Number(r.nextMs) || 15000)));
    }
    if (r.code === 'OFFLINE' || r.code === 'NOT_VERIFIED') { await setLocalOffline(r.message || 'Bạn đã bị chuyển sang offline.'); return; }
    st.backoff = Math.min(15000, st.backoff ? st.backoff * 2 : 1000);        // 1 → 2 → 4 → 8 → 15 s rồi giữ nguyên
    chipSet(r.code === 'NET' ? 'Mất kết nối – đang thử lại…' : 'Chưa gửi được vị trí – đang thử lại…', 'warn');
    schedule(Math.max(st.backoff, Number(r.nextMs) || 0));
  }

  async function wakeLock() {
    try { if ('wakeLock' in navigator && active() && !st.wake) { st.wake = await (navigator as any).wakeLock.request('screen'); st.wake.addEventListener('release', () => { st.wake = null; }); } } catch { /* không bắt buộc */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && active()) { void wakeLock(); schedule(300); schedulePoll(200); }       // quay lại: gửi điểm mới nhất + hỏi chuyến ngay
  });

  /* ---------- Vòng hỏi chuyến / lời chào ---------- */
  function schedulePoll(ms: number) { clearTimeout(st.poll); if (active()) st.poll = window.setTimeout(pollOnce, ms); }
  async function pollOnce() {
    if (!active()) return;
    const r = await api('/api/driver/poll?seen=' + st.seenOffer);
    if (!r.ok) {
      if (r.code === 'NOT_VERIFIED' || r.code === 'NO_DRIVER') { await setLocalOffline(r.message || 'Hồ sơ tài xế không còn được phép hoạt động.'); return; }
      st.pollFails++; return schedulePoll(Math.max(Number(r.pollMs) || 0, Math.min(15000, 2000 * st.pollFails)));
    }
    st.pollFails = 0;
    if (st.online && !r.online && !r.trip) { await setLocalOffline('Bạn đã được chuyển sang offline (mất tín hiệu hoặc bỏ lỡ nhiều chuyến liên tiếp). Hãy bật lại để nhận chuyến.'); return; }
    onTripSignal(r.trip ?? null);
    onOffer((r.offer as Offer | null) ?? null);
    schedulePoll(Number(r.pollMs) || 4000);
  }

  /** Chuyến hiện tại thay đổi (nhận mới, đổi bước, hoặc biến mất do khách/điều phối hủy). Lần đầu chỉ lấy mốc, không báo. */
  function onTripSignal(sig: TripSig | null) {
    const key = sig ? `${sig.code}:${sig.status}:${sig.arrived ? 1 : 0}` : '';
    if (key === st.tripKey) return;
    const first = st.tripKey === null, prev = st.trip;
    st.tripKey = key; st.trip = sig?.code ?? '';
    if (!first) {
      if (sig && sig.code !== prev) { navigator.vibrate?.([300, 150, 300]); say('Bạn có chuyến mới. Mở tab Chuyến để xem.', 'ok'); }
      else if (!sig && prev) say('Chuyến đã kết thúc hoặc bị hủy bởi khách/điều phối viên. Xem tab Chuyến.', 'warn');
    }
    if (sig && !st.online) { schedule(300); }
    void loadTrips();
  }

  function onOffer(o: Offer | null) {
    if (!o) { if (st.offer) hideOffer(st.offerEnd && Date.now() >= st.offerEnd ? 'Hết thời gian nhận chuyến.' : 'Chuyến không còn khả dụng.'); return; }
    st.offerEnd = Date.now() + o.secondsLeft * 1000;
    if (st.offer && st.offer.id === o.id) return;           // cùng lời chào: chỉ làm mới giờ hết hạn
    st.offer = o; st.seenOffer = o.id; showOffer(o);
  }

  function drawPlan(pickup: { lat: number; lng: number } | null, dropoff: { lat: number; lng: number } | null, polyline?: string | null) {
    planLayer.clearLayers();
    const b: L.LatLngTuple[] = [];
    if (polyline) { try { const pts = decodePolyline(polyline, 6) as L.LatLngTuple[]; L.polyline(pts, { color: '#2563EB', weight: 5, opacity: .85 }).addTo(planLayer); } catch { /* bỏ qua đường vẽ lỗi */ } }
    if (pickup) { L.marker([pickup.lat, pickup.lng], { icon: icon('rd-a', 'A') }).addTo(planLayer); b.push([pickup.lat, pickup.lng]); }
    if (dropoff) { L.marker([dropoff.lat, dropoff.lng], { icon: icon('rd-b', 'B') }).addTo(planLayer); b.push([dropoff.lat, dropoff.lng]); }
    if (st.fix) b.push([st.fix.lat, st.fix.lng]);
    if (b.length) map.fitBounds(L.latLngBounds(b), { padding: [60, 60], maxZoom: 16 });
  }

  const line = (label: string, value: string) => { const r = el('div', 'dv-line'); r.append(el('span', 'dv-k', label), el('span', 'dv-v', value)); return r; };
  const TTL = 20;

  function showOffer(o: Offer) {
    offerBox.replaceChildren();
    const head = el('div', 'dv-offer-head'); head.append(el('b', '', 'Chuyến mới'), el('span', 'dv-offer-left', ''));
    const left = head.lastElementChild as HTMLElement;
    const bar = el('div', 'dv-bar'), fill = el('i'); bar.append(fill);
    offerBox.append(head, bar, el('p', 'dv-offer-fare', o.fare != null ? vnd(o.fare) : 'Theo báo giá'), el('p', 'rd-sub', 'Thu tiền mặt từ khách'));
    offerBox.append(line('Đón', o.pickupAddress || '—'), line('Đến', o.dropoffAddress || '—'));
    offerBox.append(line('Tới điểm đón', o.pickupKm != null ? `${o.pickupKm} km${o.etaMin ? ` · ~${o.etaMin} phút` : ''}` : '—'));
    if (o.tripKm != null) offerBox.append(line('Quãng đường chuyến', `${o.tripKm} km${o.durationMin ? ` · ~${o.durationMin} phút` : ''}`));
    if (o.note) offerBox.append(line('Ghi chú', o.note));
    const btns = el('div', 'dv-offer-btns');
    const no = el('button', 'btn btn-outline', 'Bỏ qua'), yes = el('button', 'btn btn-accent', 'Nhận chuyến');
    no.type = yes.type = 'button';
    no.addEventListener('click', () => respond(false)); yes.addEventListener('click', () => respond(true));
    btns.append(no, yes); offerBox.append(btns);
    offerBox.hidden = false; drawPlan(o.pickup, o.dropoff, o.polyline);
    const paintCd = () => {
      const s = Math.max(0, Math.ceil((st.offerEnd - Date.now()) / 1000));
      left.textContent = s + ' giây'; fill.style.width = Math.min(100, (s / TTL) * 100) + '%';
      if (s <= 0) { hideOffer('Hết thời gian nhận chuyến.'); void pollOnceSoon(); }
    };
    clearInterval(st.cd); st.cd = window.setInterval(paintCd, 250); paintCd();
    clearInterval(st.ring); beep(); st.ring = window.setInterval(beep, 2500);
  }
  const pollOnceSoon = () => schedulePoll(300);

  function hideOffer(why = '') {
    clearInterval(st.cd); clearInterval(st.ring); st.cd = st.ring = 0;
    const had = !!st.offer; st.offer = null; st.offerEnd = 0; offerBox.hidden = true; offerBox.replaceChildren();
    if (had) { planLayer.clearLayers(); if (why) say(why, 'warn'); void loadTrips(); }
  }

  async function respond(accept: boolean) {
    const o = st.offer; if (!o || st.offerBusy) return;
    st.offerBusy = true; for (const b of offerBox.querySelectorAll('button')) b.disabled = true;
    const r = await api('/api/driver/offer', { offerId: o.id, accept });
    st.offerBusy = false;
    if (accept && r.ok) {
      hideOffer(); st.seenOffer = 0; say('Đã nhận chuyến. Hãy đến điểm đón; bấm “Đã đến điểm đón” khi tới nơi.', 'ok');
      schedule(300); schedulePoll(300); show('trips'); return;
    }
    hideOffer(accept ? '' : 'Đã bỏ qua chuyến.');
    if (accept) say(r.message || 'Chưa nhận được chuyến.', 'err');
    schedulePoll(300);
  }

  function runOnline() { paint(); startWatch(); void wakeLock(); schedule(300); schedulePoll(800); }
  async function setLocalOffline(m: string) {
    st.online = false; hideOffer(); clearTimeout(st.poll); chipSet(''); paint(); say(m, 'warn');
    if (!st.trip) { clearTimeout(st.timer); stopWatch(); st.wake?.release?.(); st.wake = null; }
  }

  async function goOnline() {
    unlockAudio(); say('Đang lấy vị trí…');
    let fix: Fix;
    try { fix = await currentFix(); } catch (e) { say((e as Error).message, 'err'); return; }
    const r = await api('/api/driver/online', { online: true, fix });
    if (!r.ok) { say(r.message || 'Chưa bật được nhận chuyến.', 'err'); return; }
    st.online = true; applyFix(fix); say('Bạn đang nhận chuyến. Giữ màn hình sáng để GPS và chuyến mới không bị trễ.', 'ok');
    runOnline();
  }
  async function goOffline(force = false) {
    const r = await api('/api/driver/online', { online: false });
    if (!r.ok && !force) { say(r.message || 'Chưa tắt được.', 'err'); return; }
    await setLocalOffline('Bạn đã tắt nhận chuyến.');
  }
  btn.addEventListener('click', async () => {
    if (st.busy) return; st.busy = true; btn.disabled = true;
    try { await (st.online ? goOffline() : goOnline()); } finally { st.busy = false; btn.disabled = false; }
  });

  /* ---------- Chuyến + thu nhập ---------- */
  const svcName: Record<string, string> = { ride: 'Đặt xe', delivery: 'Giao hàng', cargo: 'Vận chuyển', rental: 'Xe hợp đồng' };
  const stName = (t: { status: string; arrived_at?: string | null }) =>
    t.status === 'assigned' ? (t.arrived_at ? 'Đã đến điểm đón – chờ khách' : 'Đã nhận – đang đến điểm đón') : ({ in_progress: 'Đang chạy', completed: 'Hoàn tất', cancelled: 'Đã hủy' } as Record<string, string>)[t.status] ?? t.status;
  const navLink = (label: string, lat: number | null, lng: number | null) => {
    if (lat == null || lng == null) return null;
    const a = el('a', 'btn btn-outline sm', label) as HTMLAnchorElement;
    a.href = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a;
  };

  /** Điều khiển chuyến. Máy chủ kiểm tra GPS và thứ tự; thiếu/sai thì trả mã lỗi để hiện hướng dẫn rõ ràng. */
  async function tripAction(action: 'arrive' | 'start' | 'complete' | 'cancel', force = false) {
    if (st.tripBusy) return; st.tripBusy = true;
    for (const b of $('tab-trips').querySelectorAll('button')) (b as HTMLButtonElement).disabled = true;
    let again = false;
    try {
      const r = await api('/api/driver/trip', { action, fix: st.fix ?? undefined, force: force || undefined });
      if (r.ok) {
        if (action === 'complete') { st.trip = ''; st.tripKey = ''; say(`Hoàn thành chuyến. Hãy thu ${r.fare != null ? vnd(r.fare) : 'cước'} tiền mặt từ khách.`, 'ok'); show('trips'); }
        else if (action === 'cancel') { st.trip = ''; st.tripKey = ''; say('Đã hủy nhận chuyến. Đơn được chuyển cho tài xế khác.', 'warn'); }
        else say(action === 'arrive' ? 'Đã báo cho khách: bạn đã đến điểm đón.' : 'Chuyến đã bắt đầu. Chúc bạn lái xe an toàn.', 'ok');
        st.tripKey = null; schedulePoll(300);
      } else if (r.code === 'FAR_FROM_DROPOFF') { again = confirm(r.message || 'Bạn còn cách điểm đến khá xa. Kết thúc chuyến sớm?'); }
      else say(r.message || 'Chưa cập nhật được chuyến.', 'err');
    } finally { st.tripBusy = false; }
    if (again) return tripAction(action, true);
    void loadTrips();
  }

  function renderTrips(d: any) {
    const cur = $('tab-trips'); cur.replaceChildren();
    const t = d.current;
    if (t) {
      const c = el('div', 'dv-card');
      c.append(el('p', 'dv-badge', stName(t)), el('h3', 'dv-h', `${svcName[t.service_code] ?? 'Chuyến'} · ${t.code}`));
      c.append(line('Điểm đón', t.pickup_address || '—'), line('Điểm đến', t.dropoff_address || '—'));
      if (t.distance_km != null) c.append(line('Quãng đường', `${t.distance_km} km${t.duration_min ? ` · ~${t.duration_min} phút` : ''}`));
      c.append(line('Cước (thu tiền mặt)', t.fare != null ? vnd(t.fare) : 'Theo thỏa thuận'));
      if (t.pickup_time) c.append(line('Giờ đón', t.pickup_time));
      if (t.note) c.append(line('Ghi chú', t.note));
      c.append(line('Khách', t.customer_name || '—'));

      const main = el('div', 'dv-acts');
      const go = (label: string, cls: string, a: 'arrive' | 'start' | 'complete' | 'cancel') => { const b = el('button', `btn ${cls} w-full`, label); b.type = 'button'; b.addEventListener('click', () => void tripAction(a)); return b; };
      if (t.status === 'assigned' && !t.arrived_at) main.append(go('Đã đến điểm đón', 'btn-accent', 'arrive'));
      else if (t.status === 'assigned') main.append(go('Bắt đầu chuyến', 'btn-accent', 'start'));
      else if (t.status === 'in_progress') main.append(go('Hoàn thành chuyến', 'btn-accent', 'complete'));
      c.append(main);

      const acts = el('div', 'dv-acts');
      if (t.customer_phone) { const a = el('a', 'btn btn-brand sm', 'Gọi khách') as HTMLAnchorElement; a.href = 'tel:' + String(t.customer_phone).replace(/[^\d+]/g, ''); acts.append(a); }
      const n = t.status === 'in_progress' ? navLink('Chỉ đường đến điểm đến', t.dropoff_lat, t.dropoff_lng) : navLink('Chỉ đường đến điểm đón', t.pickup_lat, t.pickup_lng);
      if (n) acts.append(n);
      if (t.status === 'assigned') { const b = el('button', 'btn btn-outline sm dv-danger', 'Hủy chuyến'); b.type = 'button'; b.addEventListener('click', () => { if (confirm('Hủy nhận chuyến này? Đơn sẽ được chuyển cho tài xế khác.')) void tripAction('cancel'); }); acts.append(b); }
      c.append(acts);
      if (t.status === 'in_progress') c.append(el('p', 'dv-note', 'Cần hủy khi đang chở khách? Hãy liên hệ điều phối viên.'));
      cur.append(c);
      if (!st.offer) drawPlan(t.status === 'in_progress' ? null : { lat: t.pickup_lat, lng: t.pickup_lng }, t.dropoff_lat != null ? { lat: t.dropoff_lat, lng: t.dropoff_lng } : null, t.route_polyline);
    } else {
      cur.append(el('p', 'dv-empty', st.online ? 'Đang chờ chuyến. Chuyến mới sẽ hiện ra kèm âm báo; bạn có 20 giây để nhận.' : 'Bật nhận chuyến để bắt đầu.'));
      if (!st.offer) planLayer.clearLayers();
    }
    const h = d.history as any[];
    if (h?.length) {
      cur.append(el('h3', 'dv-sec', 'Chuyến gần đây'));
      for (const x of h) {
        const r = el('div', 'dv-hist');
        r.append(el('p', 'dv-hist-top', `${x.code} · ${stName(x)}`), el('p', 'dv-hist-addr', `${x.pickup_address || '—'} → ${x.dropoff_address || '—'}`),
          el('p', 'dv-hist-fare', x.status === 'completed' && x.fare != null ? vnd(x.fare) : ''));
        cur.append(r);
      }
    }
    const e = d.earnings, box = $('tab-income'); box.replaceChildren();
    const row = (label: string, v: { trips: number; amount: number }) => { const r = el('div', 'dv-inc'); r.append(el('span', 'dv-k', label), el('strong', 'dv-big', vnd(v.amount)), el('span', 'dv-k', `${v.trips} chuyến`)); return r; };
    box.append(row('Hôm nay', e.today), row('7 ngày qua', e.week), row('Tháng này', e.month), el('p', 'dv-note', 'Đây là doanh thu cước của chuyến đã hoàn tất (khách trả tiền mặt cho bạn), chưa trừ hoa hồng hay chi phí.'));
  }
  async function loadTrips() {
    const d = await api('/api/driver/trips');
    if (d.ok) renderTrips(d); else if (d.code !== 'NET') say(d.message || '', 'err');
  }

  /* ---------- Tab ---------- */
  const tabs = ['trips', 'income', 'profile'];
  function show(name: string) {
    for (const t of tabs) { $('tab-' + t).hidden = t !== name; $('t-' + t).setAttribute('aria-selected', String(t === name)); }
    if (name !== 'profile') void loadTrips();
  }
  for (const t of tabs) $('t-' + t).addEventListener('click', () => show(t));
  $('dv-locate').addEventListener('click', () => { if (st.fix) map.setView([st.fix.lat, st.fix.lng], 16); else void currentFix().then((f) => map.setView([f.lat, f.lng], 16)).catch((e) => say(e.message, 'err')); });
  document.addEventListener('pointerdown', unlockAudio, { once: true });

  /* ---------- Khởi động ---------- */
  paint(); show('trips');
  startWatch();                          // luôn theo dõi GPS để hiện chấm vị trí; chỉ GỬI khi online hoặc đang có chuyến
  if (st.online) { say('Đang nối lại vị trí…'); void wakeLock(); schedule(2500); schedulePoll(800); }
  else schedulePollOnceForTrip();
  /** Mở lại ứng dụng khi đang offline nhưng còn chuyến dở: tiếp tục gửi vị trí và hỏi chuyến. */
  function schedulePollOnceForTrip() { void api('/api/driver/poll?seen=0').then((r) => { if (r.ok && r.trip) { onTripSignal(r.trip); schedule(1500); schedulePoll(1500); void wakeLock(); } }); }
}
