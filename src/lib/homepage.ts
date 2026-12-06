import { all, safe } from './db';

export type Content = Record<string, any>;
export interface HomeSection { key: string; enabled: boolean; sort: number; content: Content; hasDraft: boolean }

/** Nội dung mặc định. Admin ghi đè từng trường, không cần sửa code. */
export const HOME_DEFAULTS: Record<string, Content> = {
  hero: {
    title: 'KẾT NỐI MỌI HÀNH TRÌNH',
    text: 'Taxi • Giao hàng • Vận chuyển hàng hóa. Bắt đầu từ Tân Tiến, Đắk Lắk.',
    image: '', ctaLabel: 'Đặt xe ngay', ctaHref: '/dat-xe', cta2Label: 'Gửi hàng', cta2Href: '/giao-hang',
  },
  booking: { title: 'Đặt xe nhanh' },
  services: { title: 'Dịch vụ của GO47', text: 'Chọn dịch vụ phù hợp với chuyến đi hoặc món hàng của bạn.' },
  about: {
    title: 'GO47 là ai?',
    text: 'GO47 là nền tảng di chuyển và vận chuyển của người địa phương, kết nối khách hàng với tài xế và đối tác vận tải một cách nhanh, rõ ràng và đáng tin cậy.',
    points: ['Kết nối nhanh chóng', 'An toàn, tin cậy', 'Vận chuyển linh hoạt', 'Cùng bạn phát triển'],
  },
  how: {
    title: 'Cách hoạt động',
    steps: [
      { t: 'Gửi yêu cầu', d: 'Nhập điểm đón, điểm đến hoặc thông tin hàng hóa.' },
      { t: 'Nhận xác nhận', d: 'GO47 xác nhận đơn và điều phối tài xế phù hợp.' },
      { t: 'Theo dõi và hoàn tất', d: 'Tra cứu trạng thái bằng mã đơn và số điện thoại.' },
    ],
  },
  driver: { title: 'Trở thành tài xế GO47', text: 'Chủ động thời gian, nhận chuyến gần bạn và được hỗ trợ từ đội ngũ điều phối.', ctaLabel: 'Đăng ký tài xế', ctaHref: '/dang-ky-tai-xe' },
  partner: { title: 'Hợp tác cùng GO47', text: 'Chủ xe và doanh nghiệp vận tải có thể đăng ký phương tiện để nhận thêm đơn hàng.', ctaLabel: 'Trở thành đối tác', ctaHref: '/doi-tac' },
  testimonials: { title: 'Khách hàng nói gì', items: [] as { name: string; role?: string; quote: string }[] },
  news: { title: 'Tin tức và bài viết' },
  faq: {
    title: 'Câu hỏi thường gặp',
    items: [
      { q: 'Làm sao để đặt xe?', a: 'Vào trang Đặt xe, nhập điểm đón, điểm đến và thông tin liên hệ. GO47 sẽ xác nhận đơn cho bạn.' },
      { q: 'Tôi theo dõi đơn bằng cách nào?', a: 'Vào trang Tra cứu và nhập mã đơn cùng số điện thoại đã đặt.' },
      { q: 'Giá cước được tính ra sao?', a: 'Giá tạm tính theo quãng đường và loại xe. Với hàng lớn, GO47 sẽ báo giá theo yêu cầu.' },
    ],
  },
  contact: { title: 'Liên hệ GO47' },
};

export async function getHomeSections(db: D1Database, preview = false): Promise<HomeSection[]> {
  const rows = await safe(() => all<any>(db, 'SELECT key,enabled,sort_order,content,draft_content FROM homepage_sections ORDER BY sort_order'), []);
  const parse = (s: string | null) => { try { return s ? JSON.parse(s) : {}; } catch { return {}; } };
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return Object.keys(HOME_DEFAULTS).map((key, i) => {
    const r = byKey.get(key);
    const stored = r ? parse(preview && r.draft_content ? r.draft_content : r.content) : {};
    return {
      key, enabled: r ? !!r.enabled : true, sort: r ? r.sort_order : i + 1,
      content: { ...HOME_DEFAULTS[key], ...stored }, hasDraft: !!r?.draft_content,
    };
  }).sort((a, b) => a.sort - b.sort);
}
