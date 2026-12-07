/**
 * Trình soạn khối trực quan của GO47.
 * Khởi tạo trên mọi phần tử [data-block-editor]. Dữ liệu được ghi vào <input type="hidden"> dưới dạng JSON;
 * máy chủ luôn chuẩn hóa lại bằng normalizeBlocks() nên không tin dữ liệu từ trình duyệt.
 */
import { renderBlocks, normalizeBlocks, BLOCK_TYPES } from '../lib/blocks';
import type { Block, SimpleBlock } from '../lib/blocks';

type AnyBlock = Block | SimpleBlock;
const LABEL: Record<string, string> = {
  heading: 'Tiêu đề', paragraph: 'Đoạn văn', image: 'Hình ảnh', gallery: 'Thư viện ảnh', video: 'Video', button: 'Nút',
  columns: 'Cột', quote: 'Trích dẫn', list: 'Danh sách', table: 'Bảng', spacer: 'Khoảng trống', html: 'Mã HTML',
};
const COLUMN_OK = BLOCK_TYPES.filter((t) => t !== 'columns');

function blank(type: string): AnyBlock {
  switch (type) {
    case 'heading': return { type: 'heading', level: 2, text: '' };
    case 'image': return { type: 'image', src: '', alt: '', caption: '', align: 'left' };
    case 'gallery': return { type: 'gallery', images: [] };
    case 'video': return { type: 'video', url: '', caption: '' };
    case 'button': return { type: 'button', label: '', href: '', style: 'primary', align: 'left' };
    case 'columns': return { type: 'columns', cols: [[], []] };
    case 'quote': return { type: 'quote', text: '', cite: '' };
    case 'list': return { type: 'list', ordered: false, items: [] };
    case 'table': return { type: 'table', header: true, rows: [['', ''], ['', '']] };
    case 'spacer': return { type: 'spacer', height: 32 };
    case 'html': return { type: 'html', code: '' };
    default: return { type: 'paragraph', text: '' };
  }
}

type Kid = Node | string | null | false | undefined;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, any> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') (el as any).value = v;
    else if (k === 'checked') (el as any).checked = !!v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c) el.append(c);
  return el;
}

function init(root: HTMLElement) {
  const input = root.querySelector<HTMLInputElement>('input[data-blocks-input]')!;
  const list = root.querySelector<HTMLElement>('[data-blocks-list]')!;
  const preview = root.querySelector<HTMLElement>('[data-blocks-preview]')!;
  const palette = root.querySelector<HTMLElement>('[data-blocks-palette]')!;
  const status = root.querySelector<HTMLElement>('[data-blocks-status]');
  let media: { key: string; filename: string }[] = [];
  try { media = JSON.parse(root.dataset.media || '[]'); } catch { /* bỏ qua */ }
  let state = normalizeBlocks(input.value || '[]') as Block[];
  let dirty = false;
  const form = root.closest('form');
  form?.addEventListener('submit', () => { dirty = false; });
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  const commit = () => {
    input.value = JSON.stringify(state);
    preview.innerHTML = state.length ? renderBlocks(state) : '<p class="text-slate-500">Chưa có khối nào. Chọn một khối ở phía trên để bắt đầu.</p>';
    dirty = true;
    if (status) status.textContent = `${state.length} khối · chưa lưu`;
  };

  /* ----- chọn ảnh từ thư viện ----- */
  const dlg = h('dialog', { class: 'rounded-2xl p-0 w-[min(720px,92vw)] backdrop:bg-black/40' });
  root.append(dlg);
  function pick(cb: (src: string, alt: string) => void) {
    dlg.replaceChildren(h('div', { class: 'p-5' },
      h('div', { class: 'flex items-center justify-between mb-3' }, h('h3', { class: 'font-bold' }, 'Chọn ảnh từ thư viện'),
        h('button', { type: 'button', class: 'btn btn-outline sm', onclick: () => dlg.close() }, 'Đóng')),
      media.length === 0
        ? h('p', { class: 'text-slate-600' }, 'Thư viện chưa có ảnh. Hãy tải ảnh lên ở mục Thư viện media, hoặc dán đường dẫn https của ảnh vào ô “Đường dẫn ảnh”.')
        : h('div', { class: 'grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-[60vh] overflow-y-auto' },
          ...media.map((m) => h('button', { type: 'button', class: 'border rounded-lg overflow-hidden hover:border-brand', title: m.filename, onclick: () => { cb(`/media/${m.key}`, m.filename.replace(/\.[a-z0-9]+$/i, '')); dlg.close(); } },
            h('img', { src: `/media/${m.key}`, alt: m.filename, loading: 'lazy', class: 'aspect-square object-cover w-full' }))))));
    dlg.showModal();
  }

  /* ----- trường nhập ----- */
  const lab = (t: string) => h('label', { class: 'label' }, t);
  const field = (label: string, el: HTMLElement) => h('div', {}, lab(label), el);
  const text = (label: string, val: string, set: (v: string) => void, ph = '') =>
    field(label, h('input', { class: 'input !min-h-10', value: val, placeholder: ph, oninput: (e: Event) => { set((e.target as HTMLInputElement).value); commit(); } }));
  const area = (label: string, val: string, set: (v: string) => void, rows = 4, mono = false) =>
    field(label, h('textarea', { class: `input ${mono ? 'font-mono text-sm' : ''}`, rows, oninput: (e: Event) => { set((e.target as HTMLTextAreaElement).value); commit(); } }, val));
  const select = (label: string, val: string, opts: [string, string][], set: (v: string) => void) =>
    field(label, h('select', { class: 'input !min-h-10', onchange: (e: Event) => { set((e.target as HTMLSelectElement).value); commit(); } },
      ...opts.map(([k, l]) => h('option', { value: k, selected: k === val }, l))));
  const ALIGNS: [string, string][] = [['left', 'Trái'], ['center', 'Giữa'], ['right', 'Phải']];

  function fields(b: any, redraw: () => void): HTMLElement {
    switch (b.type) {
      case 'heading': return h('div', { class: 'grid gap-2' }, text('Nội dung tiêu đề', b.text, (v) => (b.text = v)),
        select('Cấp', String(b.level), [['2', 'Tiêu đề lớn (H2)'], ['3', 'Tiêu đề vừa (H3)'], ['4', 'Tiêu đề nhỏ (H4)']], (v) => (b.level = Number(v))));
      case 'paragraph': return area('Nội dung (hỗ trợ **đậm**, *nghiêng*, [chữ](liên kết))', b.text, (v) => (b.text = v), 5);
      case 'image': {
        const src = h('input', { class: 'input !min-h-10', value: b.src, placeholder: '/media/… hoặc https://…', oninput: (e: Event) => { b.src = (e.target as HTMLInputElement).value; commit(); } });
        const alt = h('input', { class: 'input !min-h-10', value: b.alt, oninput: (e: Event) => { b.alt = (e.target as HTMLInputElement).value; commit(); } });
        return h('div', { class: 'grid gap-2' }, field('Đường dẫn ảnh', src),
          h('button', { type: 'button', class: 'btn btn-outline sm justify-self-start', onclick: () => pick((s, a) => { b.src = s; src.value = s; if (!b.alt) { b.alt = a; alt.value = a; } commit(); }) }, 'Chọn từ thư viện'),
          field('Mô tả ảnh (alt) – quan trọng cho SEO và người khiếm thị', alt), text('Chú thích', b.caption, (v) => (b.caption = v)), select('Căn lề', b.align, ALIGNS, (v) => (b.align = v)));
      }
      case 'gallery': return h('div', { class: 'grid gap-2' },
        h('div', { class: 'flex flex-wrap gap-2' }, ...b.images.map((im: any, i: number) => h('div', { class: 'relative' },
          h('img', { src: im.src, alt: im.alt, class: 'w-20 h-20 object-cover rounded-lg border' }),
          h('button', { type: 'button', class: 'absolute -top-2 -right-2 bg-red-600 text-white rounded-full w-6 h-6 text-xs', 'aria-label': 'Xóa ảnh', onclick: () => { b.images.splice(i, 1); commit(); redraw(); } }, '×')))),
        h('button', { type: 'button', class: 'btn btn-outline sm justify-self-start', onclick: () => pick((s, a) => { b.images.push({ src: s, alt: a }); commit(); redraw(); }) }, 'Thêm ảnh từ thư viện'));
      case 'video': return h('div', { class: 'grid gap-2' }, text('Liên kết YouTube, Vimeo hoặc tệp .mp4 (https)', b.url, (v) => (b.url = v), 'https://www.youtube.com/watch?v=…'), text('Chú thích', b.caption, (v) => (b.caption = v)));
      case 'button': return h('div', { class: 'grid gap-2 sm:grid-cols-2' }, text('Chữ trên nút', b.label, (v) => (b.label = v)), text('Liên kết', b.href, (v) => (b.href = v), '/dat-xe hoặc https://…'),
        select('Kiểu', b.style, [['primary', 'Xanh'], ['accent', 'Cam'], ['outline', 'Viền']], (v) => (b.style = v)), select('Căn lề', b.align, ALIGNS, (v) => (b.align = v)));
      case 'quote': return h('div', { class: 'grid gap-2' }, area('Câu trích', b.text, (v) => (b.text = v), 3), text('Nguồn', b.cite, (v) => (b.cite = v)));
      case 'list': return h('div', { class: 'grid gap-2' },
        area('Mỗi dòng là một mục', b.items.join('\n'), (v) => (b.items = v.split('\n').map((s) => s.trim()).filter(Boolean)), 5),
        select('Kiểu', b.ordered ? '1' : '0', [['0', 'Dấu chấm'], ['1', 'Đánh số']], (v) => (b.ordered = v === '1')));
      case 'table': return tableEditor(b, redraw);
      case 'spacer': return field(`Chiều cao: ${b.height}px`, h('input', { type: 'range', min: 8, max: 200, step: 4, value: b.height, class: 'w-full', oninput: (e: Event) => { b.height = Number((e.target as HTMLInputElement).value); commit(); (e.target as HTMLElement).previousElementSibling!.textContent = `Chiều cao: ${b.height}px`; } }));
      case 'html': return h('div', { class: 'grid gap-2' }, area('Mã HTML (script, iframe, sự kiện onclick… sẽ bị loại bỏ khi lưu)', b.code, (v) => (b.code = v), 6, true));
      case 'columns': return h('div', { class: `grid gap-3 ${b.cols.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}` },
        ...b.cols.map((col: SimpleBlock[], ci: number) => h('div', { class: 'border border-dashed border-slate-300 rounded-xl p-2 grid gap-2 content-start' },
          h('p', { class: 'text-xs font-bold text-slate-500' }, `Cột ${ci + 1}`),
          ...col.map((cb, i) => card(cb, col, i, redraw, true)),
          h('select', { class: 'input !min-h-9 text-sm', 'aria-label': `Thêm khối vào cột ${ci + 1}`, onchange: (e: Event) => { const t = (e.target as HTMLSelectElement).value; if (t) { col.push(blank(t) as SimpleBlock); commit(); redraw(); } } },
            h('option', { value: '' }, '+ Thêm khối…'), ...COLUMN_OK.map((t) => h('option', { value: t }, LABEL[t]))))),
        h('div', { class: 'md:col-span-full flex gap-2' },
          b.cols.length < 3 && h('button', { type: 'button', class: 'btn btn-outline sm', onclick: () => { b.cols.push([]); commit(); redraw(); } }, 'Thêm cột'),
          b.cols.length > 2 && h('button', { type: 'button', class: 'btn sm text-red-600', onclick: () => { b.cols.pop(); commit(); redraw(); } }, 'Bớt cột')));
      default: return h('div');
    }
  }

  function tableEditor(b: any, redraw: () => void) {
    const w = b.rows[0]?.length ?? 0;
    return h('div', { class: 'grid gap-2' },
      h('label', { class: 'flex items-center gap-2 text-sm font-semibold' }, h('input', { type: 'checkbox', checked: b.header, onchange: (e: Event) => { b.header = (e.target as HTMLInputElement).checked; commit(); } }), 'Dòng đầu là tiêu đề cột'),
      h('div', { class: 'overflow-x-auto' }, h('table', {}, h('tbody', {}, ...b.rows.map((r: string[], ri: number) => h('tr', {}, ...r.map((c, ci) =>
        h('td', { class: 'p-0.5' }, h('input', { class: 'input !min-h-9 !min-w-24 text-sm', value: c, 'aria-label': `Hàng ${ri + 1}, cột ${ci + 1}`, oninput: (e: Event) => { b.rows[ri][ci] = (e.target as HTMLInputElement).value; commit(); } })))))))),
      h('div', { class: 'flex flex-wrap gap-2' },
        h('button', { type: 'button', class: 'btn btn-outline sm', onclick: () => { b.rows.push(Array(w || 2).fill('')); commit(); redraw(); } }, 'Thêm hàng'),
        h('button', { type: 'button', class: 'btn btn-outline sm', disabled: w >= 8 || undefined, onclick: () => { b.rows.forEach((r: string[]) => r.push('')); commit(); redraw(); } }, 'Thêm cột'),
        h('button', { type: 'button', class: 'btn sm text-red-600', disabled: b.rows.length <= 1 || undefined, onclick: () => { b.rows.pop(); commit(); redraw(); } }, 'Xóa hàng cuối'),
        h('button', { type: 'button', class: 'btn sm text-red-600', disabled: w <= 1 || undefined, onclick: () => { b.rows.forEach((r: string[]) => r.pop()); commit(); redraw(); } }, 'Xóa cột cuối')));
  }

  /* ----- thẻ khối ----- */
  function card(b: AnyBlock, arr: AnyBlock[], i: number, redraw: () => void, nested = false): HTMLElement {
    const move = (d: number) => { const j = i + d; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; commit(); redraw(); };
    const btn = (t: string, label: string, fn: () => void, extra = '') => h('button', { type: 'button', class: `px-2 py-1 rounded hover:bg-slate-100 text-sm ${extra}`, 'aria-label': label, title: label, onclick: fn }, t);
    const el = h('div', { class: 'border border-slate-200 rounded-xl bg-white', 'data-i': String(i) },
      h('div', { class: 'flex items-center gap-1 px-2 py-1.5 border-b border-slate-100 bg-slate-50 rounded-t-xl' },
        !nested && h('span', { class: 'cursor-grab select-none px-1 text-slate-400', draggable: 'true', title: 'Kéo để sắp xếp', 'aria-hidden': 'true', ondragstart: (e: DragEvent) => { e.dataTransfer!.setData('text/plain', String(i)); e.dataTransfer!.effectAllowed = 'move'; (el as HTMLElement).classList.add('opacity-50'); }, ondragend: () => (el as HTMLElement).classList.remove('opacity-50') }, '⋮⋮'),
        h('strong', { class: 'text-sm' }, LABEL[b.type]),
        h('span', { class: 'ml-auto flex' }, btn('↑', 'Chuyển lên', () => move(-1)), btn('↓', 'Chuyển xuống', () => move(1)),
          btn('⧉', 'Nhân đôi', () => { arr.splice(i + 1, 0, JSON.parse(JSON.stringify(b))); commit(); redraw(); }),
          btn('✕', 'Xóa khối', () => { if (confirm('Xóa khối này?')) { arr.splice(i, 1); commit(); redraw(); } }, 'text-red-600'))),
      h('div', { class: 'p-3' }, fields(b, redraw)));
    if (!nested) {
      el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('ring-2', 'ring-brand'); });
      el.addEventListener('dragleave', () => el.classList.remove('ring-2', 'ring-brand'));
      el.addEventListener('drop', (e) => {
        e.preventDefault(); el.classList.remove('ring-2', 'ring-brand');
        const from = Number(e.dataTransfer!.getData('text/plain'));
        if (Number.isNaN(from) || from === i) return;
        const [m] = state.splice(from, 1); state.splice(i, 0, m); commit(); redraw();
      });
    }
    return el;
  }

  function redraw() {
    list.replaceChildren(...(state.length ? state.map((b, i) => card(b, state, i, redraw)) : [h('p', { class: 'text-slate-500 text-center py-8' }, 'Bài viết chưa có khối nào. Chọn loại khối ở thanh phía trên.')]));
  }

  palette.replaceChildren(...BLOCK_TYPES.map((t) => h('button', { type: 'button', class: 'btn btn-outline sm', onclick: () => { state.push(blank(t) as Block); commit(); redraw(); list.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }, '+ ' + LABEL[t])));

  redraw();
  commit(); dirty = false;
  if (status) status.textContent = `${state.length} khối`;
}

document.querySelectorAll<HTMLElement>('[data-block-editor]').forEach(init);
