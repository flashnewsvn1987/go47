/**
 * GỢI Ý ĐỊA CHỈ cho mọi <input data-suggest> (giao hàng, vận chuyển, xe hợp đồng, đặt xe dạng biểu mẫu, trang chủ, sổ địa chỉ…).
 * - Gõ ≥ 2 ký tự → gọi /api/map/search (Map Service: cache + giới hạn tần suất + dự phòng), hiện danh sách để chọn.
 * - Chọn xong: ô nhận địa chỉ đầy đủ; tọa độ lưu ở data-lat / data-lng (estimate.ts dùng để tính đường không cần tìm lại).
 * - Gõ tiếp sau khi chọn → tọa độ cũ bị xóa (tránh lệch giữa chữ và vị trí).
 * - data-suggest="pickup": khi ô trống, có thêm mục "Vị trí hiện tại" (GPS → /api/map/reverse).
 * - Bàn phím: ↑ ↓ Enter Esc; có role/aria để trình đọc màn hình hiểu.
 */
interface Place { label: string; sub: string; lat: number; lng: number; ref?: string }
type Item = { kind: 'place'; place: Place } | { kind: 'here' };

const DEFAULT_NEAR = { lat: 12.6667, lng: 108.05 };   // tâm khu vực phục vụ mặc định (trùng /dat-xe); chỉ ưu tiên kết quả gần đây, không loại nơi khác
const MAX_LEN = 200;                                    // khớp giới hạn của máy chủ
const full = (p: Place) => [p.label, p.sub].filter(Boolean).join(', ').slice(0, MAX_LEN);
const near = (inp: HTMLInputElement) => {
  const [a, b] = (inp.dataset.near ?? '').split(',').map(Number);
  return Number.isFinite(a) && Number.isFinite(b) ? { lat: a, lng: b } : DEFAULT_NEAR;
};

function attach(inp: HTMLInputElement) {
  if (inp.dataset.suggestReady) return;
  inp.dataset.suggestReady = '1';
  const host = inp.parentElement!; host.classList.add('relative');
  const id = `sg-${Math.random().toString(36).slice(2, 8)}`;
  const list = document.createElement('ul');
  list.id = id; list.hidden = true; list.setAttribute('role', 'listbox');
  list.className = 'absolute z-50 left-0 right-0 top-full mt-1 max-h-80 overflow-auto rounded-xl border border-slate-200 bg-white shadow-xl text-left';
  host.append(list);
  inp.setAttribute('autocomplete', 'off');
  inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-autocomplete', 'list');
  inp.setAttribute('aria-controls', id); inp.setAttribute('aria-expanded', 'false');

  let items: Item[] = [], active = -1, seq = 0, ctl: AbortController | null = null;
  const cache = new Map<string, Place[]>();
  const wantsHere = inp.dataset.suggest === 'pickup' && 'geolocation' in navigator;

  const close = () => { list.hidden = true; inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); active = -1; };
  const setActive = (i: number) => {
    active = i;
    [...list.children].forEach((li, k) => { li.classList.toggle('bg-slate-100', k === i); li.setAttribute('aria-selected', String(k === i)); });
    if (i >= 0) { inp.setAttribute('aria-activedescendant', `${id}-${i}`); list.children[i]?.scrollIntoView({ block: 'nearest' }); } else inp.removeAttribute('aria-activedescendant');
  };
  function render(next: Item[], message?: string) {
    items = next; list.innerHTML = ''; active = -1;
    if (!items.length) {
      const li = document.createElement('li'); li.className = 'px-3 py-3 text-sm text-slate-500'; li.textContent = message ?? 'Không tìm thấy. Hãy thử thêm tên đường, phường hoặc xã.'; list.append(li);
    }
    items.forEach((it, i) => {
      const li = document.createElement('li');
      li.id = `${id}-${i}`; li.setAttribute('role', 'option');
      li.className = 'px-3 py-2.5 cursor-pointer border-t first:border-t-0 border-slate-100 hover:bg-slate-50';
      const a = document.createElement('div'); a.className = 'text-sm font-semibold text-slate-900';
      const b = document.createElement('div'); b.className = 'text-xs text-slate-500';
      if (it.kind === 'here') { a.textContent = '📍 Vị trí hiện tại'; b.textContent = 'Dùng GPS của thiết bị'; }
      else { a.textContent = it.place.label; b.textContent = it.place.sub; }
      li.append(a); if (b.textContent) li.append(b);
      // pointerdown (không phải click) để chọn trước khi ô nhập mất focus – chạy ổn trên điện thoại
      li.addEventListener('pointerdown', (e) => { e.preventDefault(); void choose(it); });
      list.append(li);
    });
    list.hidden = false; inp.setAttribute('aria-expanded', 'true');
  }
  const status = (t: string) => render([], t);

  async function choose(it: Item) {
    close();
    if (it.kind === 'place') { set(it.place); return; }
    const old = inp.placeholder; inp.value = ''; inp.placeholder = 'Đang lấy vị trí…';
    try {
      const pos = await new Promise<GeolocationPosition>((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: true, timeout: 10000 }));
      const { latitude: lat, longitude: lng } = pos.coords;
      const r = await (await fetch(`/api/map/reverse?lat=${lat.toFixed(6)}&lng=${lng.toFixed(6)}`)).json();
      set({ label: r?.place?.label || `${lat.toFixed(5)}, ${lng.toFixed(5)}`, sub: r?.place?.sub || '', lat, lng });
    } catch { status('Không lấy được vị trí. Hãy cho phép truy cập vị trí hoặc gõ địa chỉ.'); }
    finally { inp.placeholder = old; }
  }
  function set(p: Place) {
    const text = full(p);
    inp.value = text; inp.removeAttribute('aria-invalid');
    delete inp.dataset.lat; delete inp.dataset.lng; delete inp.dataset.label;
    if (!p.ref) { inp.dataset.lat = String(p.lat); inp.dataset.lng = String(p.lng); inp.dataset.label = text; }
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    if (p.ref) void resolve(p.ref, text);
  }
  /** Gợi ý chưa có tọa độ: lấy khi khách chọn (1 lượt). Lỗi thì vẫn giữ chữ – estimate.ts sẽ tự tìm lại. */
  async function resolve(ref: string, text: string) {
    try {
      const r = await (await fetch(`/api/map/place?ref=${encodeURIComponent(ref)}`)).json();
      const q = r?.ok && r.place;
      if (q && inp.value === text) { inp.dataset.lat = String(q.lat); inp.dataset.lng = String(q.lng); inp.dataset.label = text; }
    } catch { /* bỏ qua */ }
  }

  async function search(q: string) {
    const my = ++seq; ctl?.abort();
    const key = q.toLowerCase();
    const hit = cache.get(key);
    if (hit) return hit.length ? render(hit.map((place) => ({ kind: 'place', place }))) : status();
    status('Đang tìm…'); ctl = new AbortController();
    try {
      const n = near(inp);
      const r = await (await fetch(`/api/map/search?q=${encodeURIComponent(q)}&lat=${n.lat.toFixed(4)}&lng=${n.lng.toFixed(4)}`, { signal: ctl.signal })).json();
      if (my !== seq) return;
      if (!r.ok) return status(r.message ?? 'Chưa tìm được địa chỉ lúc này. Bạn có thể tự nhập địa chỉ.');
      const places: Place[] = r.places ?? []; cache.set(key, places);
      places.length ? render(places.map((place) => ({ kind: 'place', place }))) : status();
    } catch (e) { if ((e as Error).name !== 'AbortError' && my === seq) status('Chưa tìm được địa chỉ lúc này. Bạn có thể tự nhập địa chỉ.'); }
  }
  let timer = 0;
  const onType = () => {
    delete inp.dataset.lat; delete inp.dataset.lng; delete inp.dataset.label;
    clearTimeout(timer);
    const q = inp.value.trim();
    if (q.length < 2) { seq++; ctl?.abort(); return wantsHere && !q ? render([{ kind: 'here' }]) : close(); }
    timer = window.setTimeout(() => search(q), 400);   // 400 ms: bớt lượt gọi khi khách còn đang gõ
  };
  inp.addEventListener('input', onType);
  inp.addEventListener('focus', () => {
    inp.select();
    if (wantsHere && !inp.value.trim()) render([{ kind: 'here' }]);
    else if (inp.value.trim().length >= 2 && !inp.dataset.lat && cache.has(inp.value.trim().toLowerCase())) void search(inp.value.trim());
  });
  inp.addEventListener('blur', () => setTimeout(close, 120));
  inp.addEventListener('keydown', (e) => {
    if (list.hidden || !items.length) { if (e.key === 'ArrowDown' && inp.value.trim().length >= 2) void search(inp.value.trim()); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((active + 1) % items.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((active - 1 + items.length) % items.length); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); void choose(items[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') close();
  });
}

document.querySelectorAll<HTMLInputElement>('input[data-suggest]').forEach(attach);
