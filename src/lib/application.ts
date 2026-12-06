import { all, first, run } from './db';
import { normPhone, phone as phoneSchema } from './booking';
import { FIELD_DEFS, SERVICE_CODES, docsFor, fieldsFor, type PartnerPortal, type PType } from './portal';

export interface AppRow {
  id: number; account_id: number; type: PType; services: string; data: string;
  status: 'draft' | 'submitted' | 'need_info' | 'approved' | 'rejected';
  review_note: string | null; partner_id: number | null; submitted_at: string | null; reviewed_at: string | null; updated_at: string;
}
export interface DocRow { id: number; application_id: number; doc_type: string; filename: string | null; mime: string; size: number; status: 'pending' | 'accepted' | 'rejected'; note: string | null; created_at: string }

export const getApplication = (db: D1Database, accountId: number) =>
  first<AppRow>(db, 'SELECT * FROM partner_applications WHERE account_id=?', accountId);
export const getDocs = (db: D1Database, appId: number) =>
  all<DocRow>(db, 'SELECT id,application_id,doc_type,filename,mime,size,status,note,created_at FROM application_documents WHERE application_id=? ORDER BY id', appId);
export const parseJson = <T>(s: string | null | undefined, d: T): T => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
export const editable = (a: Pick<AppRow, 'status'> | null) => !a || a.status === 'draft' || a.status === 'need_info';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Làm sạch dữ liệu biểu mẫu theo đúng cấu hình admin (chỉ giữ trường áp dụng và đang bật). */
export function cleanData(portal: PartnerPortal, type: PType, raw: Record<string, unknown>) {
  const own = raw.ownVehicle !== '0' && raw.ownVehicle !== false;
  const out: Record<string, string> = {};
  if (type === 'driver') out.ownVehicle = own ? '1' : '0';
  for (const f of fieldsFor(portal, type, own)) {
    let v = typeof raw[f.key] === 'string' || typeof raw[f.key] === 'number' ? String(raw[f.key]).trim().slice(0, f.max) : '';
    if (f.input === 'date' && v && !DATE.test(v)) v = '';
    if (f.input === 'number') v = v.replace(/\D/g, '');
    if (f.input === 'select' && f.options && !f.options.includes(v)) v = '';
    if (f.input === 'tel' && v) v = normPhone(v);
    if (f.key === 'plate') v = v.toUpperCase();
    if (v) out[f.key] = v;
  }
  return { data: out, own };
}

/** Kiểm tra đủ điều kiện gửi hồ sơ. Trả về thông báo lỗi đầu tiên hoặc null. */
export function validateSubmit(portal: PartnerPortal, type: PType, services: string[], data: Record<string, string>, docs: DocRow[]): string | null {
  const own = data.ownVehicle !== '0';
  if (!portal.types.find((t) => t.code === type && t.enabled)) return 'Loại hình này hiện chưa nhận đăng ký.';
  const okServices = services.filter((s) => portal.services.find((x) => x.code === s && x.enabled));
  if (okServices.length === 0) return 'Vui lòng chọn ít nhất một dịch vụ bạn muốn tham gia.';
  for (const f of fieldsFor(portal, type, own)) {
    const v = data[f.key];
    if (portal.fields[f.key].required && !v) return `Vui lòng nhập: ${f.label}.`;
    if (v && f.input === 'tel' && !phoneSchema.safeParse(v).success) return `${f.label} chưa đúng định dạng.`;
  }
  for (const d of docsFor(portal, type, own)) {
    if (!d.required) continue;
    if (!docs.some((x) => x.doc_type === d.code && x.status !== 'rejected')) return `Vui lòng tải lên: ${d.label}.`;
  }
  return null;
}
export const validServices = (portal: PartnerPortal, s: string[]) =>
  [...new Set(s)].filter((x) => (SERVICE_CODES as readonly string[]).includes(x) && portal.services.find((p) => p.code === x && p.enabled));

/** Tạo/cập nhật bản ghi `partners` (và `drivers`) để đội vận hành dùng luồng duyệt hiện có. */
export async function syncPartner(db: D1Database, app: AppRow, type: PType, data: Record<string, string>, services: string[], email: string | null) {
  const name = (type === 'company' ? data.companyName : data.fullName) || 'Đối tác';
  const contact = data.representative || data.fullName || null;
  const details = JSON.stringify({ ...data, services });
  let pid = app.partner_id;
  if (pid) {
    await run(db, `UPDATE partners SET type=?,name=?,contact_name=?,phone=?,email=?,tax_code=?,address=?,details=?,status='pending' WHERE id=?`,
      type, name, contact, data.contactPhone, email, data.taxCode || null, data.address || null, details, pid);
  } else {
    const r = await run(db, `INSERT INTO partners (type,name,contact_name,phone,email,tax_code,address,details,account_id) VALUES (?,?,?,?,?,?,?,?,?)`,
      type, name, contact, data.contactPhone, email, data.taxCode || null, data.address || null, details, app.account_id);
    pid = Number(r.meta.last_row_id);
  }
  if (type === 'driver') {
    await run(db,
      `INSERT INTO drivers (partner_id,name,phone,email,license_no,license_class,license_expiry,area) VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(phone) DO UPDATE SET partner_id=excluded.partner_id,name=excluded.name,license_no=excluded.license_no,
         license_class=excluded.license_class,license_expiry=excluded.license_expiry,area=excluded.area
       WHERE drivers.status IN ('pending','rejected')`,
      pid, name, data.contactPhone, email, data.licenseNo || null, data.licenseClass || null, data.licenseExpiry || null, data.area || null);
  }
  return pid;
}
export { FIELD_DEFS };
