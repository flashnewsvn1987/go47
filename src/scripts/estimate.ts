/** Ước tính quãng đường (qua Map Service của GO47: /api/map/search + /api/map/route) rồi hỏi giá từ /api/fare. Chỉ chạy khi người dùng bấm nút. */
const form = document.querySelector<HTMLFormElement>('form[data-estimate]');
if (form) {
  const btn = form.querySelector<HTMLButtonElement>('[data-estimate-btn]')!;
  const out = form.querySelector<HTMLElement>('[data-estimate-out]')!;
  const km = form.querySelector<HTMLInputElement>('input[name=distanceKm]')!;
  const service = form.dataset.estimate!;
  const geo = async (q: string, inp?: HTMLInputElement) => {
    // Khách đã chọn từ gợi ý và chưa sửa chữ → dùng luôn tọa độ đó (chính xác hơn, đỡ một lần tìm kiếm)
    if (inp && inp.dataset.lat && inp.dataset.label === inp.value) return { lat: Number(inp.dataset.lat), lng: Number(inp.dataset.lng) };
    const j = await (await fetch(`/api/map/search?q=${encodeURIComponent(q)}`)).json();
    const p = j?.places?.[0];
    if (!p) throw new Error(`Không tìm thấy địa điểm: ${q}`);
    if (p.ref) {   // gợi ý chưa có tọa độ → lấy tọa độ (1 lượt)
      const r = await (await fetch(`/api/map/place?ref=${encodeURIComponent(p.ref)}`)).json();
      if (!r.ok) throw new Error(`Không xác định được vị trí: ${q}`);
      return { lat: r.place.lat as number, lng: r.place.lng as number };
    }
    return { lat: p.lat as number, lng: p.lng as number };
  };
  const show = (m: string) => { out.textContent = m; };
  btn.addEventListener('click', async () => {
    const pickup = (form.elements.namedItem('pickup') as HTMLInputElement).value.trim();
    const dropoff = (form.elements.namedItem('dropoff') as HTMLInputElement).value.trim();
    const vehicle = (form.elements.namedItem('vehicle') as HTMLSelectElement).value;
    if (!pickup || !dropoff) return show('Nhập điểm đón và điểm đến trước.');
    btn.disabled = true; show('Đang tính quãng đường…');
    try {
      let dist = Number(km.value);
      if (!(dist > 0)) {
        const a = await geo(pickup, form.elements.namedItem('pickup') as HTMLInputElement), b = await geo(dropoff, form.elements.namedItem('dropoff') as HTMLInputElement);
        const r = await (await fetch(`/api/map/route?alat=${a.lat}&alng=${a.lng}&blat=${b.lat}&blng=${b.lng}`)).json();
        if (!r.ok) throw new Error(r.message || 'Không tìm được đường đi.');
        dist = r.distanceKm;
        km.value = String(dist);
      }
      const f = await (await fetch(`/api/fare?service=${service}&vehicle=${encodeURIComponent(vehicle)}&km=${dist}`)).json();
      show(f.fare ? `Khoảng ${dist} km · Giá tạm tính ${new Intl.NumberFormat('vi-VN').format(f.fare)} đ` : `Khoảng ${dist} km · GO47 sẽ báo giá khi xác nhận đơn.`);
    } catch (e) {
      show((e as Error).message + ' Bạn có thể nhập số km thủ công.');
    } finally { btn.disabled = false; }
  });
}
