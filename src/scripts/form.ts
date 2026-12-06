/** Gửi mọi <form data-api="/api/..."> bằng JSON, hiển thị lỗi/ thành công bằng tiếng Việt. */
document.querySelectorAll<HTMLFormElement>('form[data-api]').forEach((form) => {
  const err = form.querySelector<HTMLElement>('[data-error]');
  const ok = form.querySelector<HTMLElement>('[data-success]');
  const btn = form.querySelector<HTMLButtonElement>('button[type=submit]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (err) err.textContent = '';
    form.querySelectorAll('.input').forEach((i) => i.removeAttribute('aria-invalid'));
    if (btn) { btn.disabled = true; btn.dataset.label = btn.textContent ?? ''; btn.textContent = 'Đang gửi…'; }
    try {
      const body: Record<string, unknown> = {};
      for (const [k, v] of new FormData(form).entries()) if (typeof v === 'string') body[k] = v;
      const files = form.querySelector<HTMLInputElement>('input[type=file][data-upload]');
      if (files?.files?.length) {
        const urls: string[] = [];
        for (const f of Array.from(files.files).slice(0, 5)) {
          const fd = new FormData(); fd.append('file', f);
          const r = await (await fetch('/api/upload', { method: 'POST', body: fd })).json();
          if (!r.ok) throw new Error(r.message);
          urls.push(r.url);
        }
        body.photos = urls;
      }
      const res = await fetch(form.dataset.api!, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!data.ok) {
        Object.keys(data.fields ?? {}).forEach((k) => form.querySelector(`[name="${k}"]`)?.setAttribute('aria-invalid', 'true'));
        throw new Error(data.message || 'Không gửi được. Vui lòng thử lại.');
      }
      form.reset();
      if (ok) {
        ok.hidden = false;
        ok.innerHTML = '';
        const p = document.createElement('p'); p.textContent = data.message; ok.append(p);
        if (data.code) {
          const c = document.createElement('p'); c.className = 'mt-2';
          c.append('Mã đơn của bạn: ');
          const b = document.createElement('strong'); b.className = 'text-lg tracking-wide'; b.textContent = data.code; c.append(b);
          ok.append(c);
          const t = document.createElement('p'); t.className = 'mt-1 text-sm opacity-80'; t.textContent = 'Hãy lưu mã này để tra cứu ở trang Tra cứu.'; ok.append(t);
        }
        ok.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } catch (x) {
      if (err) err.textContent = (x as Error).message;
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = btn.dataset.label ?? 'Gửi'; }
    }
  });
});

/** Khách đã đăng nhập: tự điền họ tên và số điện thoại (chỉ vào ô còn trống) để đặt nhanh hơn. */
if (document.querySelector('form[data-api]')) {
  fetch('/api/account/me').then((r) => r.json()).then((d) => {
    const a = d?.account; if (!a) return;
    const fill = (names: string[], v: string | null) => { if (!v) return; names.forEach((n) => document.querySelectorAll<HTMLInputElement>(`form[data-api] input[name="${n}"]`).forEach((i) => { if (!i.value) i.value = v; })); };
    fill(['name', 'senderName'], a.name); fill(['phone', 'senderPhone'], a.phone);
  }).catch(() => {});
}
