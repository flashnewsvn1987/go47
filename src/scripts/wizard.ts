/** Biểu mẫu đăng ký đối tác nhiều bước: lưu nháp sau mỗi bước, tải giấy tờ ngay khi chọn tệp. */
const form = document.getElementById('wiz') as HTMLFormElement | null;
if (form) {
  const json = <T,>(id: string, d: T): T => { try { return JSON.parse(document.getElementById(id)?.textContent || ''); } catch { return d; } };
  type Doc = { id: number; type: string; name: string; status: string; note?: string | null };
  const fieldLabels = json<Record<string, string>>('wiz-fields', {});
  const labels = json<{ types: Record<string, string>; docs: Record<string, string>; services: Record<string, string> }>('wiz-labels', { types: {}, docs: {}, services: {} });
  let docs = json<Doc[]>('wiz-docs', []);
  const steps = [...form.querySelectorAll<HTMLElement>('[data-step]')];
  const title = document.getElementById('wiz-title')!, err = document.getElementById('wiz-err')!;
  const bars = [...document.querySelectorAll<HTMLElement>('.stepper i')];
  const back = document.getElementById('wiz-back') as HTMLButtonElement, nextBtn = document.getElementById('wiz-next') as HTMLButtonElement;
  const names = ['Loại hình', 'Thông tin', 'Phương tiện', 'Giấy tờ', 'Xác nhận'];
  let cur = Number(form.dataset.start) || 0, hasApp = form.dataset.hasApp === '1';

  const type = () => (form.querySelector<HTMLInputElement>('input[name=type]:checked')?.value ?? '');
  const own = () => form.querySelector<HTMLInputElement>('input[name=ownVehicle]')?.checked !== false;
  const services = () => [...form.querySelectorAll<HTMLInputElement>('input[name=svc]:checked')].map((x) => x.value);
  const setOn = (el: HTMLElement, on: boolean) => { el.hidden = !on; el.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input,select').forEach((i) => { if (i.type !== 'file') i.disabled = !on; }); };

  /** Hiện/ẩn trường và giấy tờ theo loại hình đã chọn và việc có xe riêng. */
  const refresh = () => {
    const t = type(), o = own();
    form.querySelectorAll<HTMLElement>('[data-field]').forEach((el) => setOn(el, !!t && (el.dataset.applies ?? '').split(' ').includes(t) && !(el.hasAttribute('data-vehicle') && t === 'driver' && !o)));
    form.querySelectorAll<HTMLElement>('[data-doc]').forEach((el) => setOn(el, !!t && (el.dataset.applies ?? '').split(' ').includes(t) && !(el.dataset.docgrp === 'vehicle' && t === 'driver' && !o)));
    form.querySelectorAll<HTMLElement>('[data-group]').forEach((g) => (g.hidden = ![...g.querySelectorAll<HTMLElement>('[data-field]')].some((f) => !f.hidden)));
    form.querySelectorAll<HTMLElement>('[data-docgroup]').forEach((g) => (g.hidden = ![...g.querySelectorAll<HTMLElement>('[data-doc]')].some((f) => !f.hidden)));
    const ownBox = form.querySelector<HTMLElement>('[data-own]'); if (ownBox) ownBox.hidden = t !== 'driver';
  };
  const hasVehicleStep = () => [...steps[2].querySelectorAll<HTMLElement>('[data-field]')].some((f) => !f.hidden) || type() === 'driver';

  const show = (i: number) => {
    cur = i; steps.forEach((s, k) => (s.hidden = k !== i)); bars.forEach((b, k) => b.classList.toggle('on', k <= i));
    title.textContent = `Bước ${i + 1}/${steps.length}: ${names[i]}`;
    back.hidden = i === 0; nextBtn.textContent = i === steps.length - 1 ? 'Gửi hồ sơ' : 'Tiếp tục';
    err.textContent = ''; if (i === 4) buildReview(); window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const collect = () => {
    const data: Record<string, string> = {};
    for (const [k, v] of new FormData(form).entries()) if (typeof v === 'string' && !['type', 'svc'].includes(k)) data[k] = v.trim();
    data.ownVehicle = own() ? '1' : '0';
    return { type: type(), services: services(), data };
  };
  const api = async (url: string, init: RequestInit) => { try { return await (await fetch(url, init)).json(); } catch { return { ok: false, message: 'Mất kết nối. Vui lòng thử lại.' }; } };
  const save = async (action: 'save' | 'submit') => {
    const r = await api('/api/partner/application', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...collect() }) });
    if (r.ok) hasApp = true; return r;
  };

  const phoneOk = (v: string) => /^(\+?84|0)\d{9,10}$/.test(v.replace(/[\s.]/g, ''));
  const validate = (i: number): string => {
    if (i === 0) { if (!type()) return 'Vui lòng chọn vai trò của bạn.'; if (services().length === 0) return 'Vui lòng chọn ít nhất một dịch vụ.'; }
    if (i === 1 || i === 2) {
      for (const f of steps[i].querySelectorAll<HTMLElement>('[data-field]')) {
        if (f.hidden) continue;
        const el = f.querySelector<HTMLInputElement | HTMLSelectElement>('input,select')!, v = el.value.trim(), lb = fieldLabels[f.dataset.key!] ?? '';
        if (f.dataset.required === '1' && !v) { el.focus(); return `Vui lòng nhập: ${lb}.`; }
        if (v && f.dataset.input === 'tel' && !phoneOk(v)) { el.focus(); return `${lb} chưa đúng định dạng.`; }
      }
    }
    if (i === 3) for (const d of steps[3].querySelectorAll<HTMLElement>('[data-doc]')) {
      if (d.hidden || d.dataset.required !== '1') continue;
      if (!docs.some((x) => x.type === d.dataset.doc && x.status !== 'rejected')) return `Vui lòng tải lên: ${labels.docs[d.dataset.doc!] ?? ''}.`;
    }
    return '';
  };

  /* ---- Giấy tờ ---- */
  const renderDocs = () => {
    form.querySelectorAll<HTMLElement>('[data-doc]').forEach((box) => {
      const ul = box.querySelector<HTMLElement>('[data-list]')!; ul.replaceChildren();
      for (const d of docs.filter((x) => x.type === box.dataset.doc)) {
        const li = document.createElement('li'); li.className = 'flex items-center gap-2 text-sm rounded-lg bg-slate-50 px-3 py-2';
        const a = document.createElement('a'); a.href = `/api/partner/docs/${d.id}`; a.target = '_blank'; a.rel = 'noopener'; a.className = 'flex-1 min-w-0 truncate text-brand font-semibold'; a.textContent = d.name || 'Tệp đã tải';
        const chip = document.createElement('span'); chip.className = 'chip ' + (d.status === 'accepted' ? 'chip-ok' : d.status === 'rejected' ? 'chip-bad' : 'chip-info');
        chip.textContent = d.status === 'accepted' ? 'Đã duyệt' : d.status === 'rejected' ? 'Cần tải lại' : 'Đã tải lên';
        const del = document.createElement('button'); del.type = 'button'; del.className = 'text-red-600 font-semibold'; del.textContent = 'Xóa';
        del.addEventListener('click', async () => {
          const r = await api('/api/partner/docs/delete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: d.id }) });
          if (r.ok) { docs = docs.filter((x) => x.id !== d.id); renderDocs(); } else box.querySelector<HTMLElement>('[data-doc-err]')!.textContent = r.message;
        });
        li.append(a, chip, del);
        if (d.status === 'rejected' && d.note) { const n = document.createElement('span'); n.className = 'basis-full text-xs text-red-700'; n.textContent = d.note; li.classList.add('flex-wrap'); li.append(n); }
        ul.append(li);
      }
    });
  };
  form.querySelectorAll<HTMLInputElement>('[data-file]').forEach((inp) => inp.addEventListener('change', async () => {
    const box = inp.closest<HTMLElement>('[data-doc]')!, e = box.querySelector<HTMLElement>('[data-doc-err]')!; e.textContent = '';
    if (!hasApp) { const s = await save('save'); if (!s.ok) { e.textContent = s.message; inp.value = ''; return; } }
    for (const f of Array.from(inp.files ?? [])) {
      e.textContent = `Đang tải ${f.name}…`;
      const fd = new FormData(); fd.append('docType', box.dataset.doc!); fd.append('file', f);
      const r = await api('/api/partner/docs', { method: 'POST', body: fd });
      if (!r.ok) { e.textContent = r.message; break; }
      docs.push({ id: r.doc.id, type: r.doc.docType, name: r.doc.filename, status: 'pending' }); e.textContent = ''; renderDocs();
    }
    inp.value = '';
  }));

  /* ---- Xem lại ---- */
  const buildReview = () => {
    const box = document.getElementById('review')!; box.replaceChildren();
    const row = (k: string, v: string) => { const d = document.createElement('div'); d.className = 'flex gap-3 border-b border-slate-100 pb-2'; const a = document.createElement('span'); a.className = 'w-40 shrink-0 text-slate-500'; a.textContent = k; const b = document.createElement('span'); b.className = 'font-semibold break-words min-w-0'; b.textContent = v; d.append(a, b); box.append(d); };
    row('Vai trò', labels.types[type()] ?? ''); row('Dịch vụ', services().map((s) => labels.services[s]).join(', '));
    form.querySelectorAll<HTMLElement>('[data-field]').forEach((f) => {
      if (f.hidden) return; const v = f.querySelector<HTMLInputElement | HTMLSelectElement>('input,select')!.value.trim(); if (v) row(fieldLabels[f.dataset.key!] ?? '', v);
    });
    form.querySelectorAll<HTMLElement>('[data-doc]').forEach((d) => {
      if (d.hidden) return; const n = docs.filter((x) => x.type === d.dataset.doc && x.status !== 'rejected').length;
      row(labels.docs[d.dataset.doc!] ?? '', n ? `${n} tệp đã tải` : d.dataset.required === '1' ? 'Chưa tải (bắt buộc)' : 'Chưa tải');
    });
  };

  /* ---- Điều hướng ---- */
  form.querySelectorAll('input[name=type], input[name=ownVehicle]').forEach((i) => i.addEventListener('change', refresh));
  back.addEventListener('click', () => { let t = cur - 1; if (t === 2 && !hasVehicleStep()) t = 1; show(Math.max(0, t)); });
  nextBtn.addEventListener('click', async () => {
    err.textContent = ''; const last = cur === steps.length - 1;
    const v = validate(cur); if (v) { err.textContent = v; return; }
    if (last && !(document.getElementById('confirm') as HTMLInputElement).checked) { err.textContent = 'Vui lòng xác nhận cam đoan để gửi hồ sơ.'; return; }
    nextBtn.disabled = true; const label = nextBtn.textContent; nextBtn.textContent = 'Đang xử lý…';
    const r = await save(last ? 'submit' : 'save');
    nextBtn.disabled = false; nextBtn.textContent = label;
    if (!r.ok) { err.textContent = r.message; return; }
    if (last) { location.href = r.next ?? '/doi-tac/ho-so'; return; }
    let n = cur + 1; if (n === 2 && !hasVehicleStep()) n = 3; show(n);
  });

  refresh(); renderDocs(); show(cur);
}
