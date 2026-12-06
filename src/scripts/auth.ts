/** Luồng đăng nhập/đăng ký bằng SĐT + OTP (nhập số → nhập mã → nếu là số mới thì nhập tên). */
const root = document.getElementById('auth');
if (root) {
  const mode = root.dataset.mode ?? 'login', next = root.dataset.next ?? '/tai-khoan';
  const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const forms = { phone: q<HTMLFormElement>('[data-step=phone]'), otp: q<HTMLFormElement>('[data-step=otp]'), name: q<HTMLFormElement>('[data-step=name]') };
  const err = q<HTMLElement>('[data-err]'), resend = q<HTMLButtonElement>('[data-resend]');
  let phone = '', name = '', terms = false, timer: number | undefined;

  const show = (k: keyof typeof forms) => { (Object.keys(forms) as (keyof typeof forms)[]).forEach((x) => (forms[x].hidden = x !== k)); err.textContent = ''; forms[k].querySelector<HTMLInputElement>('input:not([type=checkbox])')?.focus(); };
  const fail = (m: string) => { err.textContent = m; };
  const normalize = (v: string) => { let d = v.replace(/\D/g, ''); if (d.startsWith('84') && d.length >= 11) d = '0' + d.slice(2); else if (!d.startsWith('0')) d = '0' + d; return /^0\d{9}$/.test(d) ? d : ''; };
  const post = async (url: string, body: object) => {
    try { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return await r.json(); }
    catch { return { ok: false, message: 'Mất kết nối. Vui lòng thử lại.' }; }
  };
  const busy = (f: HTMLFormElement, on: boolean) => f.querySelectorAll<HTMLButtonElement>('button[type=submit]').forEach((b) => (b.disabled = on));
  const countdown = (s: number) => {
    clearInterval(timer); resend.disabled = true;
    const tick = () => { resend.textContent = s > 0 ? `Gửi lại mã (${s}s)` : 'Gửi lại mã'; if (s <= 0) { resend.disabled = false; clearInterval(timer); } s--; };
    tick(); timer = window.setInterval(tick, 1000);
  };
  const sendCode = async () => {
    const d = await post('/api/auth/otp/send', { phone });
    if (!d.ok) { fail(d.message); return false; }
    q<HTMLElement>('[data-phone-label]').textContent = phone; countdown(d.resendIn ?? 60); return true;
  };

  forms.phone.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    const f = new FormData(forms.phone);
    phone = normalize(String(f.get('phone') ?? ''));
    if (!phone) return fail('Số điện thoại chưa đúng. Ví dụ: 0912 345 678');
    if (mode === 'register') {
      name = String(f.get('name') ?? '').trim(); terms = f.get('terms') === 'on';
      if (name.length < 2) return fail('Vui lòng nhập họ và tên.');
      if (!terms) return fail('Vui lòng đồng ý điều khoản sử dụng để tiếp tục.');
    }
    busy(forms.phone, true);
    if (await sendCode()) { forms.otp.reset(); show('otp'); }
    busy(forms.phone, false);
  });

  const verify = async () => {
    const code = String(new FormData(forms.otp).get('code') ?? '').replace(/\D/g, '');
    if (code.length !== 6) return fail('Vui lòng nhập đủ 6 chữ số.');
    busy(forms.otp, true);
    const d = await post('/api/auth/otp/verify', { phone, code, next, ...(name ? { name, terms } : {}) });
    busy(forms.otp, false);
    if (!d.ok) return fail(d.message);
    if (d.needName) return show('name');
    location.href = d.next ?? next;
  };
  forms.otp.addEventListener('submit', (e) => { e.preventDefault(); err.textContent = ''; verify(); });
  forms.otp.querySelector<HTMLInputElement>('[name=code]')!.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement; el.value = el.value.replace(/\D/g, '').slice(0, 6); if (el.value.length === 6) verify();
  });
  forms.name.addEventListener('submit', (e) => {
    e.preventDefault(); err.textContent = '';
    const f = new FormData(forms.name); name = String(f.get('name') ?? '').trim(); terms = f.get('terms') === 'on';
    if (name.length < 2) return fail('Vui lòng nhập họ và tên.');
    if (!terms) return fail('Vui lòng đồng ý điều khoản sử dụng để tạo tài khoản.');
    verify();
  });
  q('[data-back]').addEventListener('click', () => show('phone'));
  resend.addEventListener('click', () => { void sendCode(); });
}
