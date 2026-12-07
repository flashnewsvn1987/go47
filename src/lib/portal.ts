import { first, safe } from './db';

/* ------------------------------------------------------------------ */
/* Biểu tượng dùng chung (đường dẫn SVG kiểu outline 24x24)            */
/* ------------------------------------------------------------------ */
export const ICONS: Record<string, string> = {
  car: 'M5 11l1.5-4.5A2 2 0 018.4 5h7.2a2 2 0 011.9 1.5L19 11m-14 0h14m-14 0v6h2v-2h10v2h2v-6M8 14h.01M16 14h.01',
  box: 'M21 8l-9-5-9 5m18 0l-9 5m9-5v8l-9 5m0-8L3 8m9 5v8M3 8v8l9 5',
  truck: 'M1 3h15v13H1zM16 8h4l3 3v5h-7zM5.5 21a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM18.5 21a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  key: 'M21 2l-2 2m-7.6 7.6a5.5 5.5 0 11-7.8 7.8 5.5 5.5 0 017.8-7.8zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4',
  clock: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 6v6l4 2',
  pin: 'M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 1118 0zM12 13a3 3 0 100-6 3 3 0 000 6z',
  user: 'M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M12 11a4 4 0 100-8 4 4 0 000 8z',
  phone: 'M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.5 19.5 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7c.1 1 .4 1.9.7 2.8a2 2 0 01-.5 2.1L8.1 9.9a16 16 0 006 6l1.3-1.3a2 2 0 012.1-.4c.9.3 1.8.6 2.8.7a2 2 0 011.7 2z',
  gift: 'M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 110-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 100-5C13 2 12 7 12 7z',
  help: 'M12 22a10 10 0 100-20 10 10 0 000 20zM9.1 9a3 3 0 015.8 1c0 2-3 3-3 3M12 17h.01',
  doc: 'M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  check: 'M20 6L9 17l-5-5',
  search: 'M21 21l-4.3-4.3M11 19a8 8 0 100-16 8 8 0 000 16z',
};
export const ICON_NAMES = Object.keys(ICONS);

/* ------------------------------------------------------------------ */
/* Bộ làm sạch dùng chung                                              */
/* ------------------------------------------------------------------ */
const s = (v: unknown, max: number, d = '') => (typeof v === 'string' ? v.trim().slice(0, max) : d);
const b = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as any) : {});
/** Chỉ cho đường dẫn nội bộ, https:// hoặc tel: (chặn javascript:, data:) */
export const safeHref = (v: unknown, max = 200) => {
  const x = s(v, max);
  return /^(\/(?!\/)[\w\-./?=&#%]*|https:\/\/[^\s"'<>]+|tel:[\d+]+)$/.test(x) ? x : '';
};
const list = <T>(v: unknown, max: number, fn: (x: any) => T | null, fallback: T[]): T[] =>
  Array.isArray(v) ? v.slice(0, max).map(fn).filter((x): x is T => x !== null) : fallback;

export type PType = 'driver' | 'vehicle' | 'company';
export const PTYPES: PType[] = ['driver', 'vehicle', 'company'];
export const SERVICE_CODES = ['ride', 'delivery', 'cargo'] as const;
export const SERVICE_NAMES: Record<string, string> = { ride: 'Chở khách (taxi)', delivery: 'Giao hàng', cargo: 'Vận chuyển hàng hóa' };

/* ------------------------------------------------------------------ */
/* CỔNG KHÁCH HÀNG                                                     */
/* ------------------------------------------------------------------ */
export interface QuickAction { label: string; href: string; icon: string; enabled: boolean }
export interface CustomerPortal {
  auth: {
    methods: { phone: boolean; google: boolean };
    loginTitle: string; loginSubtitle: string; registerTitle: string; registerSubtitle: string;
    sideTitle: string; sideBullets: string[]; termsText: string; termsHref: string;
  };
  home: {
    greeting: string; tagline: string; quickActions: QuickAction[]; showRecent: boolean; showPlaces: boolean;
    promo: { enabled: boolean; title: string; text: string; href: string; cta: string };
  };
  support: { text: string };
}
export const DEFAULT_CUSTOMER: CustomerPortal = {
  auth: {
    methods: { phone: true, google: true },
    loginTitle: 'Đăng nhập GO47', loginSubtitle: 'Nhập số điện thoại hoặc dùng Google để tiếp tục.',
    registerTitle: 'Tạo tài khoản GO47', registerSubtitle: 'Đặt xe, gửi hàng và theo dõi đơn chỉ với vài thao tác.',
    sideTitle: 'Đi lại và gửi hàng dễ hơn',
    sideBullets: ['Đặt xe nhanh, thấy giá trước khi đặt', 'Theo dõi đơn bằng mã GO47', 'Lưu địa chỉ quen thuộc'],
    termsText: 'Bằng việc tiếp tục, bạn đồng ý với điều khoản sử dụng và chính sách bảo mật của GO47.', termsHref: '',
  },
  home: {
    greeting: 'Xin chào', tagline: 'Hôm nay bạn muốn đi đâu?',
    quickActions: [
      { label: 'Đặt xe', href: '/dat-xe', icon: 'car', enabled: true },
      { label: 'Giao hàng', href: '/giao-hang', icon: 'box', enabled: true },
      { label: 'Vận chuyển', href: '/van-chuyen', icon: 'truck', enabled: true },
      { label: 'Xe hợp đồng', href: '/xe-hop-dong', icon: 'key', enabled: true },
    ],
    showRecent: true, showPlaces: true,
    promo: { enabled: false, title: '', text: '', href: '', cta: 'Xem ngay' },
  },
  support: { text: 'Cần hỗ trợ? Liên hệ GO47, chúng tôi phản hồi sớm nhất có thể.' },
};
export function sanitizeCustomer(raw: unknown): CustomerPortal {
  const D = DEFAULT_CUSTOMER, r = obj(raw), a = obj(r.auth), h = obj(r.home), p = obj(h.promo);
  const methods = { phone: b(obj(a.methods).phone, true), google: b(obj(a.methods).google, true) };
  if (!methods.phone && !methods.google) methods.phone = true; // luôn còn ít nhất một cách đăng nhập
  return {
    auth: {
      methods,
      loginTitle: s(a.loginTitle, 80, D.auth.loginTitle) || D.auth.loginTitle,
      loginSubtitle: s(a.loginSubtitle, 200, D.auth.loginSubtitle),
      registerTitle: s(a.registerTitle, 80, D.auth.registerTitle) || D.auth.registerTitle,
      registerSubtitle: s(a.registerSubtitle, 200, D.auth.registerSubtitle),
      sideTitle: s(a.sideTitle, 100, D.auth.sideTitle),
      sideBullets: list(a.sideBullets, 5, (x) => s(x, 120) || null, D.auth.sideBullets),
      termsText: s(a.termsText, 300, D.auth.termsText), termsHref: safeHref(a.termsHref),
    },
    home: {
      greeting: s(h.greeting, 30, D.home.greeting), tagline: s(h.tagline, 120, D.home.tagline),
      quickActions: list(h.quickActions, 8, (x) => {
        const o = obj(x), label = s(o.label, 30), href = safeHref(o.href);
        return label && href ? { label, href, icon: ICONS[o.icon] ? o.icon : 'car', enabled: b(o.enabled, true) } : null;
      }, D.home.quickActions),
      showRecent: b(h.showRecent, true), showPlaces: b(h.showPlaces, true),
      promo: { enabled: b(p.enabled, false), title: s(p.title, 80), text: s(p.text, 200), href: safeHref(p.href), cta: s(p.cta, 24, 'Xem ngay') || 'Xem ngay' },
    },
    support: { text: s(obj(r.support).text, 200, D.support.text) },
  };
}

/* ------------------------------------------------------------------ */
/* CỔNG ĐỐI TÁC                                                        */
/* ------------------------------------------------------------------ */
export interface FieldDef {
  key: string; label: string; step: 'info' | 'vehicle'; applies: PType[];
  input: 'text' | 'tel' | 'date' | 'number' | 'select'; options?: string[]; locked?: boolean; max: number; placeholder?: string; group?: string;
}
/** Mọi trường của biểu mẫu. `locked` = luôn bật và bắt buộc (cần cho vận hành). */
export const FIELD_DEFS: FieldDef[] = [
  { key: 'fullName', label: 'Họ và tên', step: 'info', applies: ['driver', 'vehicle'], input: 'text', locked: true, max: 80, group: 'Thông tin cá nhân' },
  { key: 'companyName', label: 'Tên doanh nghiệp / hợp tác xã', step: 'info', applies: ['company'], input: 'text', locked: true, max: 120, group: 'Thông tin doanh nghiệp' },
  { key: 'representative', label: 'Người đại diện', step: 'info', applies: ['company'], input: 'text', max: 80, group: 'Thông tin doanh nghiệp' },
  { key: 'contactPhone', label: 'Số điện thoại liên hệ', step: 'info', applies: PTYPES, input: 'tel', locked: true, max: 15, group: 'Liên hệ' },
  { key: 'dob', label: 'Ngày sinh', step: 'info', applies: ['driver', 'vehicle'], input: 'date', max: 10, group: 'Thông tin cá nhân' },
  { key: 'idNumber', label: 'Số CCCD / hộ chiếu', step: 'info', applies: ['driver', 'vehicle'], input: 'text', max: 20, group: 'Thông tin cá nhân' },
  { key: 'taxCode', label: 'Mã số thuế', step: 'info', applies: PTYPES, input: 'text', max: 20, group: 'Thông tin cá nhân' },
  { key: 'address', label: 'Địa chỉ', step: 'info', applies: PTYPES, input: 'text', max: 200, group: 'Liên hệ' },
  { key: 'area', label: 'Khu vực hoạt động', step: 'info', applies: PTYPES, input: 'text', max: 100, placeholder: 'Ví dụ: Tân Tiến, Buôn Ma Thuột', group: 'Liên hệ' },
  { key: 'emergencyName', label: 'Người liên hệ khẩn cấp', step: 'info', applies: ['driver', 'vehicle'], input: 'text', max: 80, group: 'Liên hệ khẩn cấp' },
  { key: 'emergencyPhone', label: 'SĐT liên hệ khẩn cấp', step: 'info', applies: ['driver', 'vehicle'], input: 'tel', max: 15, group: 'Liên hệ khẩn cấp' },
  { key: 'bankName', label: 'Ngân hàng', step: 'info', applies: PTYPES, input: 'text', max: 60, group: 'Tài khoản nhận tiền' },
  { key: 'bankAccount', label: 'Số tài khoản', step: 'info', applies: PTYPES, input: 'text', max: 30, group: 'Tài khoản nhận tiền' },
  { key: 'bankHolder', label: 'Chủ tài khoản', step: 'info', applies: PTYPES, input: 'text', max: 80, group: 'Tài khoản nhận tiền' },
  { key: 'licenseNo', label: 'Số giấy phép lái xe', step: 'info', applies: ['driver'], input: 'text', locked: true, max: 30, group: 'Giấy phép lái xe' },
  { key: 'licenseClass', label: 'Hạng bằng', step: 'info', applies: ['driver'], input: 'select', options: ['A1', 'A2', 'B', 'B1', 'B2', 'C', 'D', 'E'], locked: true, max: 4, group: 'Giấy phép lái xe' },
  { key: 'licenseExpiry', label: 'Ngày hết hạn bằng', step: 'info', applies: ['driver'], input: 'date', max: 10, group: 'Giấy phép lái xe' },
  { key: 'fleetSize', label: 'Số lượng xe trong đội', step: 'vehicle', applies: ['company'], input: 'number', locked: true, max: 5, group: 'Đội xe' },
  { key: 'fleetNote', label: 'Loại xe trong đội', step: 'vehicle', applies: ['company'], input: 'text', max: 200, placeholder: 'Ví dụ: 5 xe 4 chỗ, 2 xe tải nhỏ', group: 'Đội xe' },
  { key: 'vehicleType', label: 'Loại xe', step: 'vehicle', applies: ['driver', 'vehicle'], input: 'select', options: ['Xe máy', 'Xe 4 chỗ', 'Xe 7 chỗ', 'Xe bán tải', 'Xe tải nhỏ', 'Xe tải lớn'], locked: true, max: 30, group: 'Phương tiện' },
  { key: 'plate', label: 'Biển số', step: 'vehicle', applies: ['driver', 'vehicle'], input: 'text', locked: true, max: 20, group: 'Phương tiện' },
  { key: 'brand', label: 'Hãng và dòng xe', step: 'vehicle', applies: ['driver', 'vehicle'], input: 'text', max: 60, placeholder: 'Ví dụ: Toyota Vios', group: 'Phương tiện' },
  { key: 'year', label: 'Năm sản xuất', step: 'vehicle', applies: ['driver', 'vehicle'], input: 'number', max: 4, group: 'Phương tiện' },
  { key: 'seats', label: 'Số chỗ ngồi', step: 'vehicle', applies: ['driver', 'vehicle'], input: 'number', max: 2, group: 'Phương tiện' },
  { key: 'capacityKg', label: 'Tải trọng (kg)', step: 'vehicle', applies: ['driver', 'vehicle'], input: 'number', max: 6, group: 'Phương tiện' },
];
export const FIELD_BY_KEY = Object.fromEntries(FIELD_DEFS.map((f) => [f.key, f])) as Record<string, FieldDef>;

export interface DocDef { code: string; label: string; hint: string; applies: PType[]; group: 'person' | 'vehicle' | 'business'; required: boolean; enabled: boolean }
export interface PartnerPortal {
  methods: { phone: boolean; google: boolean };
  landing: {
    heroTitle: string; heroText: string; cta: string;
    benefits: { title: string; text: string }[]; steps: { title: string; text: string }[]; faq: { q: string; a: string }[]; note: string;
  };
  types: { code: PType; label: string; description: string; enabled: boolean }[];
  services: { code: string; enabled: boolean }[];
  fields: Record<string, { enabled: boolean; required: boolean }>;
  documents: DocDef[];
  review: { sla: string; submittedMessage: string; approvedMessage: string; needInfoMessage: string; rejectedMessage: string };
  home: { welcome: string; support: string };
}
const DEFAULT_FIELDS = () => {
  const on = new Set(['fullName', 'companyName', 'contactPhone', 'idNumber', 'address', 'area', 'licenseNo', 'licenseClass', 'fleetSize', 'vehicleType', 'plate', 'taxCode', 'bankName', 'bankAccount', 'bankHolder', 'representative']);
  const req = new Set(['fullName', 'companyName', 'contactPhone', 'idNumber', 'licenseNo', 'licenseClass', 'fleetSize', 'vehicleType', 'plate', 'representative']);
  return Object.fromEntries(FIELD_DEFS.map((f) => [f.key, { enabled: !!f.locked || on.has(f.key), required: !!f.locked || req.has(f.key) }]));
};
// Danh mục giấy tờ khởi tạo tham khảo yêu cầu phổ biến của các ứng dụng gọi xe tại Việt Nam.
// Chủ GO47 cần đối chiếu quy định địa phương và chỉnh ở Admin → Website → Cổng đối tác.
export const DEFAULT_DOCS: DocDef[] = [
  { code: 'id_card', label: 'CCCD / CMND / Hộ chiếu', hint: 'Ảnh rõ nét hai mặt, không bị lóa.', applies: PTYPES, group: 'person', required: true, enabled: true },
  { code: 'portrait', label: 'Ảnh chân dung', hint: 'Ảnh chính diện, rõ mặt, nền sáng.', applies: ['driver', 'vehicle'], group: 'person', required: true, enabled: true },
  { code: 'license', label: 'Giấy phép lái xe', hint: 'Còn hạn, đúng hạng với phương tiện đăng ký.', applies: ['driver'], group: 'person', required: true, enabled: true },
  { code: 'health', label: 'Giấy khám sức khỏe', hint: 'Theo quy định hiện hành về sức khỏe người lái xe.', applies: ['driver'], group: 'person', required: false, enabled: true },
  { code: 'criminal', label: 'Phiếu lý lịch tư pháp', hint: 'Có thể bổ sung sau khi gửi hồ sơ.', applies: ['driver'], group: 'person', required: false, enabled: true },
  { code: 'vehicle_reg', label: 'Giấy đăng ký xe', hint: 'Hoặc giấy tờ xe đang thế chấp ngân hàng.', applies: ['driver', 'vehicle'], group: 'vehicle', required: true, enabled: true },
  { code: 'inspection', label: 'Giấy kiểm định (đăng kiểm)', hint: 'Còn hạn.', applies: ['driver', 'vehicle'], group: 'vehicle', required: false, enabled: true },
  { code: 'insurance', label: 'Bảo hiểm trách nhiệm dân sự', hint: 'Còn hạn.', applies: ['driver', 'vehicle'], group: 'vehicle', required: false, enabled: true },
  { code: 'vehicle_photo', label: 'Ảnh xe', hint: 'Ảnh toàn xe nhìn thấy biển số.', applies: ['driver', 'vehicle'], group: 'vehicle', required: false, enabled: true },
  { code: 'business_license', label: 'Giấy đăng ký kinh doanh', hint: 'Bản chụp hoặc quét rõ nét.', applies: ['company'], group: 'business', required: true, enabled: true },
  { code: 'transport_license', label: 'Giấy phép kinh doanh vận tải', hint: 'Nếu doanh nghiệp đã có.', applies: ['company'], group: 'business', required: false, enabled: true },
];
export const DEFAULT_PARTNER: PartnerPortal = {
  methods: { phone: true, google: true },
  landing: {
    heroTitle: 'Cùng GO47 kết nối mọi hành trình',
    heroText: 'Đăng ký trực tuyến, nộp giấy tờ ngay trên điện thoại và theo dõi trạng thái hồ sơ bất cứ lúc nào.',
    cta: 'Đăng ký ngay',
    benefits: [
      { title: 'Đăng ký hoàn toàn trực tuyến', text: 'Không cần đến văn phòng ở bước đầu. Chụp giấy tờ và gửi bằng điện thoại.' },
      { title: 'Chọn dịch vụ phù hợp', text: 'Chở khách, giao hàng hoặc vận chuyển hàng hóa tùy phương tiện của bạn.' },
      { title: 'Theo dõi hồ sơ minh bạch', text: 'Biết hồ sơ đang ở bước nào và cần bổ sung gì.' },
      { title: 'Hỗ trợ từ đội ngũ GO47', text: 'Có người liên hệ hướng dẫn khi hồ sơ cần chỉnh sửa.' },
    ],
    steps: [
      { title: 'Tạo tài khoản', text: 'Đăng ký bằng số điện thoại hoặc tài khoản Google.' },
      { title: 'Khai báo thông tin', text: 'Chọn loại hình, điền thông tin cá nhân và phương tiện.' },
      { title: 'Tải giấy tờ', text: 'Chụp và tải lên các giấy tờ theo danh sách.' },
      { title: 'Chờ xét duyệt', text: 'GO47 kiểm tra hồ sơ và liên hệ nếu cần bổ sung.' },
    ],
    faq: [
      { q: 'Tôi cần chuẩn bị gì trước khi đăng ký?', a: 'Chuẩn bị ảnh giấy tờ cá nhân, giấy phép lái xe và giấy tờ phương tiện theo danh sách ở trên.' },
      { q: 'Tôi có thể lưu nháp và quay lại sau không?', a: 'Có. Hồ sơ được lưu sau mỗi bước, bạn đăng nhập lại để làm tiếp.' },
      { q: 'Hồ sơ của tôi cần bổ sung thì sao?', a: 'GO47 sẽ ghi rõ giấy tờ nào cần sửa trong trang hồ sơ của bạn để bạn tải lại.' },
      { q: 'Có cần trả tiền cho bên thứ ba để làm hồ sơ không?', a: 'Hãy chỉ đăng ký trực tiếp trên website GO47 và cảnh giác với người nhận làm hồ sơ hộ để thu tiền.' },
    ],
    note: '',
  },
  types: [
    { code: 'driver', label: 'Tài xế', description: 'Tôi có bằng lái và muốn nhận chuyến.', enabled: true },
    { code: 'vehicle', label: 'Chủ xe', description: 'Tôi có xe và muốn đưa xe vào hoạt động.', enabled: true },
    { code: 'company', label: 'Doanh nghiệp vận tải', description: 'Công ty hoặc hợp tác xã có đội xe.', enabled: true },
  ],
  services: SERVICE_CODES.map((code) => ({ code, enabled: true })),
  fields: DEFAULT_FIELDS(),
  documents: DEFAULT_DOCS,
  review: {
    sla: 'trong vài ngày làm việc',
    submittedMessage: 'GO47 đã nhận hồ sơ và sẽ xem xét.',
    approvedMessage: 'Hồ sơ của bạn đã được duyệt. Đội ngũ GO47 sẽ liên hệ hướng dẫn bước kích hoạt.',
    needInfoMessage: 'Hồ sơ cần bổ sung. Vui lòng xem ghi chú và cập nhật giấy tờ bên dưới.',
    rejectedMessage: 'Rất tiếc, hồ sơ chưa đáp ứng yêu cầu. Liên hệ GO47 nếu bạn cần giải thích thêm.',
  },
  home: { welcome: 'Chào mừng bạn đến cổng đối tác GO47', support: 'Cần giúp đỡ? Liên hệ GO47 để được hướng dẫn.' },
};
export function sanitizePartner(raw: unknown): PartnerPortal {
  const D = DEFAULT_PARTNER, r = obj(raw), l = obj(r.landing), rv = obj(r.review), h = obj(r.home);
  const methods = { phone: b(obj(r.methods).phone, true), google: b(obj(r.methods).google, true) };
  if (!methods.phone && !methods.google) methods.phone = true;
  // loại hình: luôn đủ 3 mã, giữ thứ tự admin đã sắp
  const given = list(r.types, 3, (x) => {
    const o = obj(x); if (!PTYPES.includes(o.code)) return null;
    const d = D.types.find((t) => t.code === o.code)!;
    return { code: o.code as PType, label: s(o.label, 40, d.label) || d.label, description: s(o.description, 120, d.description), enabled: b(o.enabled, true) };
  }, []);
  const types = [...given.filter((t, i, a) => a.findIndex((u) => u.code === t.code) === i), ...D.types.filter((t) => !given.some((g) => g.code === t.code))];
  if (!types.some((t) => t.enabled)) types[0].enabled = true;
  const fields: PartnerPortal['fields'] = {};
  const fr = obj(r.fields);
  for (const f of FIELD_DEFS) {
    const o = obj(fr[f.key]), d = D.fields[f.key], enabled = b(o.enabled, d.enabled);
    fields[f.key] = f.locked ? { enabled: true, required: true } : { enabled, required: enabled && b(o.required, d.required) };
  }
  const docs = list(r.documents, 16, (x): DocDef | null => {
    const o = obj(x), label = s(o.label, 60); if (!label) return null;
    const code = /^[a-z0-9_]{2,24}$/.test(o.code) ? o.code : '';
    const applies = (Array.isArray(o.applies) ? o.applies : []).filter((t: any) => PTYPES.includes(t)) as PType[];
    return { code, label, hint: s(o.hint, 160), applies: applies.length ? applies : PTYPES, group: ['person', 'vehicle', 'business'].includes(o.group) ? o.group : 'person', required: b(o.required, false), enabled: b(o.enabled, true) };
  }, D.documents);
  // gán mã cho giấy tờ mới, bảo đảm không trùng
  const seen = new Set<string>();
  const documents = docs.map((d) => {
    let code = d.code || 'doc_' + [...crypto.getRandomValues(new Uint8Array(3))].map((n) => n.toString(36)).join('');
    while (seen.has(code)) code += 'x';
    seen.add(code.slice(0, 24));
    return { ...d, code: code.slice(0, 24) };
  });
  const svcGiven = Array.isArray(r.services) ? r.services : [];
  return {
    methods,
    landing: {
      heroTitle: s(l.heroTitle, 100, D.landing.heroTitle) || D.landing.heroTitle, heroText: s(l.heroText, 240, D.landing.heroText),
      cta: s(l.cta, 30, D.landing.cta) || D.landing.cta,
      benefits: list(l.benefits, 6, (x) => { const o = obj(x), t = s(o.title, 60); return t ? { title: t, text: s(o.text, 200) } : null; }, D.landing.benefits),
      steps: list(l.steps, 6, (x) => { const o = obj(x), t = s(o.title, 60); return t ? { title: t, text: s(o.text, 200) } : null; }, D.landing.steps),
      faq: list(l.faq, 10, (x) => { const o = obj(x), q = s(o.q, 160), a = s(o.a, 500); return q && a ? { q, a } : null; }, D.landing.faq),
      note: s(l.note, 300),
    },
    types,
    services: SERVICE_CODES.map((code) => ({ code, enabled: b(obj(svcGiven.find((x: any) => x?.code === code)).enabled, true) })),
    fields, documents,
    review: {
      sla: s(rv.sla, 60, D.review.sla), submittedMessage: s(rv.submittedMessage, 300, D.review.submittedMessage),
      approvedMessage: s(rv.approvedMessage, 300, D.review.approvedMessage), needInfoMessage: s(rv.needInfoMessage, 300, D.review.needInfoMessage),
      rejectedMessage: s(rv.rejectedMessage, 300, D.review.rejectedMessage),
    },
    home: { welcome: s(h.welcome, 100, D.home.welcome), support: s(h.support, 200, D.home.support) },
  };
}

/** Giấy tờ áp dụng cho một hồ sơ cụ thể (theo loại hình và việc có xe riêng hay không). */
export function docsFor(p: PartnerPortal, type: PType, ownVehicle = true) {
  return p.documents.filter((d) => d.enabled && d.applies.includes(type) && (d.group !== 'vehicle' || type !== 'driver' || ownVehicle));
}
/** Trường áp dụng cho hồ sơ (đã bật + đúng loại hình). */
export function fieldsFor(p: PartnerPortal, type: PType, ownVehicle = true) {
  return FIELD_DEFS.filter((f) => p.fields[f.key]?.enabled && f.applies.includes(type) && !(f.step === 'vehicle' && type === 'driver' && !ownVehicle));
}

async function load(db: D1Database, key: string) {
  const row = await safe(() => first<{ value: string }>(db, 'SELECT value FROM settings WHERE key=?', key), null);
  try { return row ? JSON.parse(row.value) : {}; } catch { return {}; }
}
export const getCustomerPortal = async (db: D1Database) => sanitizeCustomer(await load(db, 'portal_customer'));
export const getPartnerPortal = async (db: D1Database) => sanitizePartner(await load(db, 'portal_partner'));
