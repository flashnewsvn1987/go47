/**
 * Mô hình khối nội dung (block) cho bài viết và trang.
 * - normalizeBlocks(): làm sạch dữ liệu từ trình soạn trước khi lưu (không tin dữ liệu client).
 * - renderBlocks(): chuyển khối thành HTML an toàn (luôn escape, kiểm URL).
 * Tệp này không phụ thuộc Astro/Cloudflare nên chạy được cả ở máy chủ, trình duyệt và bài kiểm thử.
 */
import { cleanHtml } from './sanitize';

export type Align = 'left' | 'center' | 'right';
export interface Img { src: string; alt: string }
export type SimpleBlock =
  | { type: 'heading'; level: 2 | 3 | 4; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'image'; src: string; alt: string; caption: string; align: Align }
  | { type: 'gallery'; images: Img[] }
  | { type: 'video'; url: string; caption: string }
  | { type: 'button'; label: string; href: string; style: 'primary' | 'accent' | 'outline'; align: Align }
  | { type: 'quote'; text: string; cite: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; header: boolean; rows: string[][] }
  | { type: 'spacer'; height: number }
  | { type: 'html'; code: string };
export type Block = SimpleBlock | { type: 'columns'; cols: SimpleBlock[][] };

export const BLOCK_TYPES = ['heading', 'paragraph', 'image', 'gallery', 'video', 'button', 'columns', 'quote', 'list', 'table', 'spacer', 'html'] as const;
export const LIMITS = { blocks: 200, text: 20000, items: 100, rows: 50, cols: 8, images: 30, html: 20000 };

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').slice(0, max) : '');

/** Chỉ cho phép đường dẫn nội bộ, https, tel và mailto. Trả về '' nếu không an toàn. */
export function safeUrl(u: unknown): string {
  const s = typeof u === 'string' ? u.trim() : '';
  if (!s || /[\s"'<>`\\]/.test(s)) return '';
  if (/^\/(?!\/)/.test(s) || s.startsWith('#')) return s;
  if (/^https:\/\//i.test(s) || /^mailto:[^\s@]+@[^\s@]+$/i.test(s) || /^tel:\+?[\d\s().-]{6,20}$/i.test(s.replace(/%20/g, ' '))) return s;
  return '';
}
/** Ảnh chỉ nhận /media/… (R2 của GO47) hoặc https. */
export function safeImg(u: unknown): string {
  const s = safeUrl(u);
  return /^(\/media\/|https:\/\/)/i.test(s) ? s : '';
}

/** Định dạng nội dòng tối giản: **đậm**, *nghiêng*, [chữ](liên kết). Escape trước rồi mới chèn thẻ. */
export function inline(text: string): string {
  let h = esc(text);
  h = h.replace(/\[([^\]\n]{1,200})\]\(([^)\s]{1,500})\)/g, (_m, label: string, href: string) => {
    const raw = href.replace(/&amp;/g, '&');
    const u = safeUrl(raw);
    if (!u) return label;
    const ext = /^https:/i.test(u);
    return `<a href="${esc(u)}"${ext ? ' target="_blank" rel="noopener noreferrer"' : ''}>${label}</a>`;
  });
  h = h.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  return h.replace(/\n/g, '<br>');
}

export type VideoInfo = { kind: 'embed' | 'file'; src: string };
/** Nhận YouTube, Vimeo hoặc tệp .mp4/.webm trực tiếp qua https. */
export function parseVideo(url: string): VideoInfo | null {
  const u = safeUrl(url);
  if (!u || !/^https:/i.test(u)) return null;
  let m = u.match(/^https:\/\/(?:www\.|m\.)?youtube\.com\/watch\?(?:[^#]*&)?v=([\w-]{11})/i) || u.match(/^https:\/\/youtu\.be\/([\w-]{11})/i) || u.match(/^https:\/\/(?:www\.)?youtube\.com\/(?:embed|shorts)\/([\w-]{11})/i);
  if (m) return { kind: 'embed', src: `https://www.youtube-nocookie.com/embed/${m[1]}` };
  m = u.match(/^https:\/\/(?:www\.)?vimeo\.com\/(\d{5,12})/i);
  if (m) return { kind: 'embed', src: `https://player.vimeo.com/video/${m[1]}` };
  if (/^https:\/\/[^?#]+\.(mp4|webm)(\?[^#]*)?$/i.test(u)) return { kind: 'file', src: u };
  return null;
}

const asAlign = (v: unknown): Align => (v === 'center' || v === 'right' ? v : 'left');

function normSimple(b: any): SimpleBlock | null {
  if (!b || typeof b !== 'object') return null;
  switch (b.type) {
    case 'heading': { const l = Number(b.level); return { type: 'heading', level: l === 3 || l === 4 ? l : 2, text: str(b.text, 300) }; }
    case 'paragraph': return { type: 'paragraph', text: str(b.text, LIMITS.text) };
    case 'image': return { type: 'image', src: safeImg(b.src), alt: str(b.alt, 200), caption: str(b.caption, 300), align: asAlign(b.align) };
    case 'gallery': return { type: 'gallery', images: (Array.isArray(b.images) ? b.images : []).slice(0, LIMITS.images).map((i: any) => ({ src: safeImg(i?.src), alt: str(i?.alt, 200) })).filter((i: Img) => i.src) };
    case 'video': return { type: 'video', url: str(b.url, 500), caption: str(b.caption, 300) };
    case 'button': return { type: 'button', label: str(b.label, 80), href: safeUrl(b.href), style: b.style === 'accent' || b.style === 'outline' ? b.style : 'primary', align: asAlign(b.align) };
    case 'quote': return { type: 'quote', text: str(b.text, 2000), cite: str(b.cite, 150) };
    case 'list': return { type: 'list', ordered: !!b.ordered, items: (Array.isArray(b.items) ? b.items : []).slice(0, LIMITS.items).map((i: unknown) => str(i, 500)).filter(Boolean) };
    case 'table': {
      const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, LIMITS.rows).map((r: unknown) => (Array.isArray(r) ? r : []).slice(0, 8).map((c: unknown) => str(c, 300)));
      const w = Math.max(0, ...rows.map((r: string[]) => r.length));
      return { type: 'table', header: b.header !== false, rows: rows.map((r: string[]) => Array.from({ length: w }, (_, i) => r[i] ?? '')) };
    }
    case 'spacer': { const h = Math.round(Number(b.height)); return { type: 'spacer', height: Math.min(200, Math.max(8, Number.isFinite(h) ? h : 32)) }; }
    case 'html': return { type: 'html', code: cleanHtml(str(b.code, LIMITS.html)) };
    default: return null;
  }
}

/** Làm sạch toàn bộ danh sách khối. Khối lạ bị bỏ; cột chỉ chứa khối đơn giản (không lồng cột). */
export function normalizeBlocks(input: unknown): Block[] {
  const arr = typeof input === 'string' ? safeParse(input) : input;
  if (!Array.isArray(arr)) return [];
  const out: Block[] = [];
  for (const b of arr.slice(0, LIMITS.blocks)) {
    if (b && typeof b === 'object' && (b as any).type === 'columns') {
      const cols = (Array.isArray((b as any).cols) ? (b as any).cols : []).slice(0, 3)
        .map((c: unknown) => (Array.isArray(c) ? c : []).slice(0, 20).map(normSimple).filter(Boolean) as SimpleBlock[]);
      while (cols.length < 2) cols.push([]);
      out.push({ type: 'columns', cols: cols.slice(0, 3) });
    } else { const n = normSimple(b); if (n) out.push(n); }
  }
  return out;
}
function safeParse(s: string): unknown { try { return JSON.parse(s); } catch { return []; } }

const BTN = { primary: 'btn btn-brand', accent: 'btn btn-accent', outline: 'btn btn-outline' } as const;
const ALIGN = { left: 'justify-start text-left', center: 'justify-center text-center', right: 'justify-end text-right' } as const;

function renderSimple(b: SimpleBlock): string {
  switch (b.type) {
    case 'heading': return `<h${b.level}>${esc(b.text)}</h${b.level}>`;
    case 'paragraph': return b.text.trim() ? `<p>${inline(b.text)}</p>` : '';
    case 'image': {
      if (!b.src) return '';
      const fig = `<img src="${esc(b.src)}" alt="${esc(b.alt)}" loading="lazy" decoding="async" />${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}`;
      return `<figure class="blk-img ${b.align === 'center' ? 'mx-auto text-center' : b.align === 'right' ? 'ml-auto text-right' : ''}">${fig}</figure>`;
    }
    case 'gallery': return b.images.length ? `<div class="blk-gallery">${b.images.map((i) => `<img src="${esc(i.src)}" alt="${esc(i.alt)}" loading="lazy" decoding="async" />`).join('')}</div>` : '';
    case 'video': {
      const v = parseVideo(b.url); if (!v) return '';
      const cap = b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : '';
      return v.kind === 'embed'
        ? `<figure class="blk-video"><div class="blk-ratio"><iframe src="${esc(v.src)}" title="${esc(b.caption || 'Video')}" loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>${cap}</figure>`
        : `<figure class="blk-video"><video src="${esc(v.src)}" controls preload="metadata" playsinline></video>${cap}</figure>`;
    }
    case 'button': return b.label && b.href ? `<p class="flex ${ALIGN[b.align]}"><a class="${BTN[b.style]}" href="${esc(b.href)}">${esc(b.label)}</a></p>` : '';
    case 'quote': return b.text.trim() ? `<blockquote class="blk-quote"><p>${inline(b.text)}</p>${b.cite ? `<footer>— ${esc(b.cite)}</footer>` : ''}</blockquote>` : '';
    case 'list': { if (!b.items.length) return ''; const t = b.ordered ? 'ol' : 'ul'; return `<${t}>${b.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${t}>`; }
    case 'table': {
      if (!b.rows.length) return '';
      const head = b.header ? b.rows[0] : null;
      const body = b.header ? b.rows.slice(1) : b.rows;
      return `<div class="blk-table"><table>${head ? `<thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>` : ''}<tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }
    case 'spacer': return `<div style="height:${b.height}px" aria-hidden="true"></div>`;
    case 'html': return b.code ? `<div class="blk-html">${cleanHtml(b.code)}</div>` : '';
  }
}

export function renderBlocks(input: unknown): string {
  return normalizeBlocks(input).map((b) =>
    b.type === 'columns'
      ? `<div class="blk-cols blk-cols-${b.cols.length}">${b.cols.map((c) => `<div>${c.map(renderSimple).join('')}</div>`).join('')}</div>`
      : renderSimple(b)).join('\n');
}

/** Văn bản thuần của khối, dùng cho tóm tắt/SEO/tìm kiếm. */
export function blocksToText(input: unknown, max = 300): string {
  const parts: string[] = [];
  const walk = (b: SimpleBlock) => {
    if (b.type === 'heading' || b.type === 'paragraph' || b.type === 'quote') parts.push(b.text);
    else if (b.type === 'list') parts.push(b.items.join('. '));
  };
  for (const b of normalizeBlocks(input)) b.type === 'columns' ? b.cols.flat().forEach(walk) : walk(b);
  return parts.join(' ').replace(/[*\[\]()]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Dùng chung cho trang công khai: trả HTML theo định dạng đã lưu. */
export function renderContent(format: string | null | undefined, content: string): string {
  return format === 'blocks' ? renderBlocks(content) : cleanHtml(content ?? '');
}
