/** Tính giá thuần (không đụng DB) – nguồn sự thật duy nhất cho giá cước. Frontend KHÔNG tự tính giá. */
export interface PriceRule {
  base_fare: number; per_km: number; waiting_per_min: number; min_fare: number; extra_fee: number;
  surge_pct?: number | null; base_km?: number | null;
}
export interface FareLine { key: 'base' | 'distance' | 'extra' | 'waiting' | 'surge' | 'adjust' | 'discount'; label: string; amount: number }
export interface Fare { total: number; lines: FareLine[] }

const round1000 = (n: number) => Math.round(n / 1000) * 1000;

/** Trả về null khi loại xe này tính theo báo giá (giá mở cửa và đơn giá/km đều = 0). Với surge=0 và base_km=0 kết quả trùng công thức cũ. */
export function calcFare(r: PriceRule, km: number, waitMin = 0): Fare | null {
  if (r.base_fare === 0 && r.per_km === 0) return null;
  const baseKm = Math.max(0, r.base_km ?? 0);
  const billedKm = Math.max(0, km - baseKm);
  const distance = Math.round(r.per_km * billedKm);
  const waiting = Math.round(r.waiting_per_min * Math.max(0, waitMin));
  const subtotal = r.base_fare + distance + waiting + r.extra_fee;
  const surge = r.surge_pct ? Math.round((subtotal * r.surge_pct) / 100) : 0;
  const raw = subtotal + surge;
  const total = round1000(Math.max(r.min_fare, raw));
  const lines: FareLine[] = [{ key: 'base', label: baseKm > 0 ? `Giá mở cửa (${baseKm} km đầu)` : 'Giá mở cửa', amount: r.base_fare }];
  if (distance > 0) lines.push({ key: 'distance', label: `Quãng đường ${Math.round(billedKm * 10) / 10} km × ${new Intl.NumberFormat('vi-VN').format(r.per_km)} đ`, amount: distance });
  if (r.extra_fee > 0) lines.push({ key: 'extra', label: 'Phụ phí', amount: r.extra_fee });
  if (waiting > 0) lines.push({ key: 'waiting', label: `Phí chờ ${waitMin} phút`, amount: waiting });
  if (surge > 0) lines.push({ key: 'surge', label: `Phụ thu giờ cao điểm ${r.surge_pct}%`, amount: surge });
  const adj = total - raw;
  if (adj !== 0) lines.push({ key: 'adjust', label: raw < r.min_fare ? 'Bù đủ giá tối thiểu' : 'Làm tròn', amount: adj });
  return { total, lines };
}
