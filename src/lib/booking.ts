import { z } from 'zod';
import { all, first } from './db';
import { calcFare } from './pricing';

export const phone = z.string().trim().regex(/^(\+?84|0)\d{9,10}$/, 'Số điện thoại chưa đúng');
const text = (max: number) => z.string().trim().max(max);
const req = (max: number, msg = 'Vui lòng nhập thông tin này') => z.string().trim().min(2, msg).max(max);
const num = z.coerce.number().finite();
const optNum = z.preprocess((v) => (v === '' || v == null ? undefined : v), z.coerce.number().finite().nonnegative().optional());

export const rideSchema = z.object({
  name: req(80, 'Vui lòng nhập họ tên'), phone,
  pickup: req(200, 'Vui lòng nhập điểm đón'), dropoff: req(200, 'Vui lòng nhập điểm đến'),
  vehicle: z.string().trim().min(1).max(40),
  distanceKm: optNum.refine((v) => v === undefined || v <= 1500, 'Quãng đường không hợp lệ'),
  pickupTime: text(40).optional(), note: text(500).optional(),
});
export const deliverySchema = z.object({
  senderName: req(80), senderPhone: phone, recipientName: req(80), recipientPhone: phone,
  pickup: req(200), dropoff: req(200), vehicle: z.string().trim().min(1).max(40),
  packageDesc: req(300, 'Mô tả hàng hóa'), weightKg: optNum, codAmount: optNum, distanceKm: optNum,
  photos: z.array(z.string().regex(/^\/media\/uploads\/[\w\-./]+$/)).max(5).optional(), note: text(500).optional(),
});
export const cargoSchema = z.object({
  name: req(80), phone, pickup: req(200), dropoff: req(200), vehicle: z.string().trim().min(1).max(40),
  lengthCm: optNum, widthCm: optNum, heightCm: optNum, weightKg: optNum,
  cargoDesc: req(300, 'Mô tả hàng hóa'), pickupTime: text(40).optional(), note: text(500).optional(),
});
export const partnerSchema = z.object({
  type: z.enum(['driver', 'vehicle', 'company']),
  name: req(120), phone, email: z.string().trim().email().max(120).optional().or(z.literal('')),
  contactName: text(80).optional(), taxCode: text(30).optional(), address: text(200).optional(),
  licenseNo: text(40).optional(), licenseClass: text(10).optional(), area: text(100).optional(),
  vehicleType: text(40).optional(), plate: text(20).optional(), seats: optNum, capacityKg: optNum, note: text(500).optional(),
});

export const normPhone = (p: string) => p.replace(/\s|\./g, '').replace(/^\+?84/, '0');
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newCode = () => 'GO' + [...crypto.getRandomValues(new Uint8Array(8))].map((b) => ALPHA[b % ALPHA.length]).join('');

/** Giá lấy 100% từ bảng pricing_rules. Trả về null nếu cần báo giá. (Công thức nằm ở lib/pricing.ts) */
export async function computeFare(db: D1Database, service: string, vehicle: string, km: number | undefined, waitMin = 0) {
  const r = await first<any>(db, 'SELECT * FROM pricing_rules WHERE service_code=? AND vehicle_category=? AND enabled=1', service, vehicle);
  if (!r) return { ok: false as const, fare: null };
  if (km == null) return { ok: true as const, fare: null };
  const f = calcFare(r, km, waitMin);
  return { ok: true as const, fare: f ? f.total : null };
}
export const vehicleOptions = (db: D1Database, service: string) =>
  all<{ vehicle_category: string; label: string }>(db,
    'SELECT vehicle_category,label FROM pricing_rules WHERE service_code=? AND enabled=1 ORDER BY sort_order', service);

interface Base {
  service: 'ride' | 'delivery' | 'cargo' | 'rental'; name: string; phone: string; pickup: string; dropoff: string;
  vehicle: string; km?: number; fare: number | null; pickupTime?: string; note?: string;
}
/** Tạo khách (nếu mới) + đơn + chi tiết trong một batch (một transaction của D1). */
export async function createBooking(db: D1Database, b: Base, extra?: { delivery?: any; cargo?: any }) {
  const code = newCode();
  const ph = normPhone(b.phone);
  const hist = JSON.stringify([{ at: new Date().toISOString(), event: 'Khách gửi yêu cầu' }]);
  const stmts = [
    db.prepare(`INSERT INTO customers (name,phone) VALUES (?,?) ON CONFLICT(phone) DO UPDATE SET name=excluded.name`).bind(b.name, ph),
    db.prepare(`INSERT INTO bookings (code,service_code,customer_id,vehicle_category,pickup_address,dropoff_address,distance_km,fare,pickup_time,note,history)
      VALUES (?,?,(SELECT id FROM customers WHERE phone=?),?,?,?,?,?,?,?,?)`)
      .bind(code, b.service, ph, b.vehicle, b.pickup, b.dropoff, b.km ?? null, b.fare, b.pickupTime || null, b.note || null, hist),
  ];
  const bid = '(SELECT id FROM bookings WHERE code=?)';
  if (extra?.delivery) {
    const d = extra.delivery;
    stmts.push(db.prepare(`INSERT INTO deliveries (booking_id,sender_name,sender_phone,recipient_name,recipient_phone,package_desc,weight_kg,cod_amount,photos)
      VALUES (${bid},?,?,?,?,?,?,?,?)`).bind(code, d.senderName, normPhone(d.senderPhone), d.recipientName, normPhone(d.recipientPhone),
      d.packageDesc, d.weightKg ?? null, d.codAmount ?? null, JSON.stringify(d.photos ?? [])));
  }
  if (extra?.cargo) {
    const c = extra.cargo;
    stmts.push(db.prepare(`INSERT INTO cargo_orders (booking_id,length_cm,width_cm,height_cm,weight_kg,cargo_desc) VALUES (${bid},?,?,?,?,?)`)
      .bind(code, c.lengthCm ?? null, c.widthCm ?? null, c.heightCm ?? null, c.weightKg ?? null, c.cargoDesc));
  }
  stmts.push(db.prepare(`INSERT INTO notifications (type,title,body,href) VALUES ('booking',?,?,?)`)
    .bind(`Đơn mới ${code}`, `${b.name} · ${b.pickup} → ${b.dropoff}`, '/admin/ops/bookings'));
  await db.batch(stmts);
  return code;
}
