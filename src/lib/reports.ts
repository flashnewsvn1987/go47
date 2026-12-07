import { all } from './db';

export type ReportKey = 'bookings' | 'revenue_daily' | 'revenue_service' | 'drivers' | 'customers' | 'transactions';
export const REPORTS: Record<ReportKey, string> = {
  bookings: 'Danh sách đơn', revenue_daily: 'Doanh thu theo ngày', revenue_service: 'Doanh thu theo dịch vụ',
  drivers: 'Hiệu suất tài xế', customers: 'Khách hàng thân thiết', transactions: 'Giao dịch',
};
export const SVC: Record<string, string> = { ride: 'Đặt xe', delivery: 'Giao hàng', cargo: 'Vận chuyển', rental: 'Xe hợp đồng' };
const ST: Record<string, string> = { new: 'Mới', confirmed: 'Đã xác nhận', assigned: 'Đã gán tài xế', in_progress: 'Đang chạy', completed: 'Hoàn tất', cancelled: 'Đã hủy' };
const TX: Record<string, string> = { payment: 'Thu tiền', refund: 'Hoàn tiền', payout: 'Chi trả tài xế', fee: 'Phí' };
const TS: Record<string, string> = { pending: 'Chờ', paid: 'Đã thanh toán', failed: 'Thất bại', cancelled: 'Đã hủy' };
export interface ReportResult { header: string[]; rows: (string | number | null)[][]; money: number[] }

/** Chạy báo cáo trong khoảng [f, t) (UTC). Giới hạn dòng để không quá tải Worker. */
export async function runReport(db: D1Database, key: ReportKey, f: string, t: string): Promise<ReportResult> {
  const LIM = 5000;
  switch (key) {
    case 'bookings': {
      const r = await all<any>(db, `SELECT b.code,b.service_code,b.status,c.name cname,c.phone cphone,d.name dname,b.pickup_address,b.dropoff_address,b.distance_km,b.fare,datetime(b.created_at,'+7 hours') at
        FROM bookings b JOIN customers c ON c.id=b.customer_id LEFT JOIN drivers d ON d.id=b.driver_id WHERE b.created_at>=? AND b.created_at<? ORDER BY b.id DESC LIMIT ${LIM}`, f, t);
      return { header: ['Mã đơn', 'Dịch vụ', 'Trạng thái', 'Khách hàng', 'SĐT', 'Tài xế', 'Điểm đón', 'Điểm đến', 'Km', 'Giá (đ)', 'Tạo lúc (giờ VN)'],
        rows: r.map((x) => [x.code, SVC[x.service_code] ?? x.service_code, ST[x.status] ?? x.status, x.cname, x.cphone, x.dname, x.pickup_address, x.dropoff_address, x.distance_km, x.fare, x.at]), money: [9] };
    }
    case 'revenue_daily': {
      const r = await all<any>(db, `SELECT date(created_at,'+7 hours') d,COUNT(*) total,SUM(status='completed') done,SUM(status='cancelled') cancelled,COALESCE(SUM(CASE WHEN status='completed' THEN fare END),0) rev
        FROM bookings WHERE created_at>=? AND created_at<? GROUP BY d ORDER BY d`, f, t);
      return { header: ['Ngày', 'Tổng đơn', 'Hoàn tất', 'Đã hủy', 'Doanh thu (đ)'], rows: r.map((x) => [x.d, x.total, x.done, x.cancelled, x.rev]), money: [4] };
    }
    case 'revenue_service': {
      const r = await all<any>(db, `SELECT service_code,COUNT(*) total,SUM(status='completed') done,SUM(status='cancelled') cancelled,COALESCE(SUM(CASE WHEN status='completed' THEN fare END),0) rev
        FROM bookings WHERE created_at>=? AND created_at<? GROUP BY service_code ORDER BY rev DESC`, f, t);
      return { header: ['Dịch vụ', 'Tổng đơn', 'Hoàn tất', 'Đã hủy', 'Doanh thu (đ)'], rows: r.map((x) => [SVC[x.service_code] ?? x.service_code, x.total, x.done, x.cancelled, x.rev]), money: [4] };
    }
    case 'drivers': {
      const r = await all<any>(db, `SELECT d.name,d.phone,d.rating,COUNT(b.id) total,SUM(b.status='completed') done,COALESCE(SUM(CASE WHEN b.status='completed' THEN b.fare END),0) rev
        FROM drivers d LEFT JOIN bookings b ON b.driver_id=d.id AND b.created_at>=? AND b.created_at<? GROUP BY d.id ORDER BY done DESC,d.name LIMIT ${LIM}`, f, t);
      return { header: ['Tài xế', 'SĐT', 'Đánh giá', 'Số chuyến', 'Hoàn tất', 'Doanh thu (đ)'], rows: r.map((x) => [x.name, x.phone, x.rating, x.total, x.done ?? 0, x.rev]), money: [5] };
    }
    case 'customers': {
      const r = await all<any>(db, `SELECT c.name,c.phone,COUNT(b.id) total,SUM(b.status='completed') done,COALESCE(SUM(CASE WHEN b.status='completed' THEN b.fare END),0) spent
        FROM customers c JOIN bookings b ON b.customer_id=c.id WHERE b.created_at>=? AND b.created_at<? GROUP BY c.id ORDER BY spent DESC,total DESC LIMIT 500`, f, t);
      return { header: ['Khách hàng', 'SĐT', 'Số đơn', 'Hoàn tất', 'Tổng chi (đ)'], rows: r.map((x) => [x.name, x.phone, x.total, x.done, x.spent]), money: [4] };
    }
    case 'transactions': {
      const r = await all<any>(db, `SELECT datetime(x.created_at,'+7 hours') at,b.code,x.type,x.amount,x.method,x.status,x.reference,x.note FROM transactions x LEFT JOIN bookings b ON b.id=x.booking_id
        WHERE x.created_at>=? AND x.created_at<? ORDER BY x.id DESC LIMIT ${LIM}`, f, t);
      return { header: ['Thời gian (giờ VN)', 'Mã đơn', 'Loại', 'Số tiền (đ)', 'Phương thức', 'Trạng thái', 'Mã tham chiếu', 'Ghi chú'],
        rows: r.map((x) => [x.at, x.code, TX[x.type] ?? x.type, x.amount, x.method, TS[x.status] ?? x.status, x.reference, x.note]), money: [3] };
    }
  }
}
export const isReportKey = (k: string): k is ReportKey => k in REPORTS;
