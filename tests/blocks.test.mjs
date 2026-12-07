// Chạy: npm test  (bundle TypeScript bằng esbuild rồi kiểm thử bằng node:test)
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';

const load = async (entry) => {
  const out = buildSync({ entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'node' });
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
};
const B = await load('src/lib/blocks.ts');

test('escape văn bản và chặn XSS trong đoạn văn', () => {
  const h = B.renderBlocks([{ type: 'paragraph', text: '<script>alert(1)</script> **đậm**' }]);
  assert.ok(!h.includes('<script'));
  assert.ok(h.includes('&lt;script&gt;'));
  assert.ok(h.includes('<strong>đậm</strong>'));
});
test('liên kết nguy hiểm bị loại, liên kết hợp lệ giữ nguyên', () => {
  assert.equal(B.safeUrl('javascript:alert(1)'), '');
  assert.equal(B.safeUrl('//evil.com'), '');
  assert.equal(B.safeUrl('data:text/html,x'), '');
  assert.equal(B.safeUrl('/dat-xe'), '/dat-xe');
  assert.equal(B.safeUrl('https://go47.vn/a?b=1'), 'https://go47.vn/a?b=1');
  assert.equal(B.safeUrl('tel:+84901234567'), 'tel:+84901234567');
  const h = B.inline('[x](javascript:alert(1)) và [ok](https://a.vn)');
  assert.ok(!h.includes('javascript'));
  assert.ok(h.includes('rel="noopener noreferrer"'));
});
test('ảnh chỉ nhận /media/ hoặc https', () => {
  assert.equal(B.safeImg('/media/site/a.png'), '/media/site/a.png');
  assert.equal(B.safeImg('/dat-xe'), '');
  assert.equal(B.safeImg('http://x.vn/a.png'), '');
});
test('video: YouTube/Vimeo/mp4 hợp lệ, trang bất kỳ bị từ chối', () => {
  assert.equal(B.parseVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ').src, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  assert.equal(B.parseVideo('https://youtu.be/dQw4w9WgXcQ').kind, 'embed');
  assert.equal(B.parseVideo('https://vimeo.com/123456789').src, 'https://player.vimeo.com/video/123456789');
  assert.equal(B.parseVideo('https://a.vn/v.mp4').kind, 'file');
  assert.equal(B.parseVideo('https://evil.com/page'), null);
  assert.equal(B.parseVideo('http://youtu.be/dQw4w9WgXcQ'), null);
});
test('normalizeBlocks bỏ khối lạ, giới hạn kích thước, cột không lồng cột', () => {
  const r = B.normalizeBlocks([{ type: 'evil' }, { type: 'heading', level: 9, text: 'A' }, { type: 'spacer', height: 99999 },
    { type: 'columns', cols: [[{ type: 'columns', cols: [] }, { type: 'paragraph', text: 'x' }]] }]);
  assert.equal(r.length, 3);
  assert.equal(r[0].level, 2);
  assert.equal(r[1].height, 200);
  assert.equal(r[2].cols.length, 2);
  assert.equal(r[2].cols[0].length, 1);
  assert.equal(B.normalizeBlocks('không phải json').length, 0);
  assert.equal(B.normalizeBlocks(Array.from({ length: 500 }, () => ({ type: 'paragraph', text: 'a' }))).length, 200);
});
test('bảng, danh sách, nút, HTML embed được render và làm sạch', () => {
  const h = B.renderBlocks([
    { type: 'table', header: true, rows: [['A', 'B'], ['1']] },
    { type: 'list', ordered: true, items: ['x', 'y'] },
    { type: 'button', label: 'Đặt xe', href: '/dat-xe', style: 'accent', align: 'center' },
    { type: 'button', label: 'Xấu', href: 'javascript:1' },
    { type: 'html', code: '<p onclick="x()">ok</p><script>bad()</script><iframe src="x"></iframe>' },
  ]);
  assert.ok(h.includes('<th>A</th>') && h.includes('<td></td>'));
  assert.ok(h.includes('<ol><li>x</li>'));
  assert.ok(h.includes('btn btn-accent') && !h.includes('Xấu'));
  assert.ok(!h.includes('onclick') && !h.includes('<script') && !h.includes('<iframe'));
});
test('blocksToText tạo tóm tắt sạch', () => {
  assert.equal(B.blocksToText([{ type: 'heading', level: 2, text: 'Xin chào' }, { type: 'paragraph', text: 'Thế **giới**' }]), 'Xin chào Thế giới');
});
test('renderContent giữ tương thích nội dung HTML cũ', () => {
  assert.ok(!B.renderContent('html', '<p>a</p><script>x</script>').includes('script'));
  assert.ok(B.renderContent('blocks', '[{"type":"paragraph","text":"hi"}]').includes('<p>hi</p>'));
});

const C = await load('src/lib/cms.ts');
test('giờ hẹn đăng: chuyển đổi VN <-> UTC và từ chối đầu vào sai', () => {
  assert.equal(C.vnLocalToUtc('2026-12-04T09:30'), '2026-12-04 02:30:00');
  assert.equal(C.utcToVnLocal('2026-12-04 02:30:00'), '2026-12-04T09:30');
  assert.equal(C.vnLocalToUtc('abc'), null);
  assert.equal(C.vnLocalToUtc('2026-13-45T99:99'), null);
  assert.equal(C.vnLocalToUtc(''), null);
});
test('parseTags: bỏ trùng, giới hạn 10, tạo slug không dấu', () => {
  const t = C.parseTags('Taxi, taxi , Giao hàng,,  Đắk Lắk');
  assert.deepEqual(t.map((x) => x.slug), ['taxi', 'giao-hang', 'dak-lak']);
  assert.equal(C.parseTags(Array.from({ length: 30 }, (_, i) => 't' + i).join(',')).length, 10);
});

const V = await load('src/lib/csv.ts');
test('CSV: chống chèn công thức, escape dấu phẩy/ngoặc kép, có BOM', () => {
  assert.equal(V.csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(V.csvCell('+84901234567'), "'+84901234567");
  assert.equal(V.csvCell(-5000), '-5000');
  assert.equal(V.csvCell('a,b'), '"a,b"');
  assert.equal(V.csvCell(null), '');
  assert.ok(V.toCsv(['a'], [['é']]).startsWith('\uFEFFa'));
});

const R = await load('src/lib/range.ts');
test('khoảng thời gian: biên ngày theo giờ Việt Nam', () => {
  const now = Date.parse('2026-12-04T10:00:00Z');   // 17:00 ngày 04/12 giờ VN
  const today = R.parseRange(new URLSearchParams('range=today'), now);
  assert.equal(today.f, '2026-12-03 17:00:00');
  assert.equal(today.t, '2026-12-04 17:00:00');
  assert.equal(R.parseRange(new URLSearchParams('range=yesterday'), now).f, '2026-12-02 17:00:00');
  assert.equal(R.parseRange(new URLSearchParams('range=7d'), now).f, '2026-11-27 17:00:00');
  assert.equal(R.parseRange(new URLSearchParams('range=month'), now).f, '2026-11-30 17:00:00');
  const c = R.parseRange(new URLSearchParams('range=custom&from=2026-12-01&to=2026-12-03'), now);
  assert.equal(c.f, '2026-11-30 17:00:00'); assert.equal(c.t, '2026-12-03 17:00:00');
  assert.equal(R.parseRange(new URLSearchParams('range=custom&from=x&to=y'), now).key, '7d');
  assert.equal(R.parseRange(new URLSearchParams('range=custom&from=2026-12-05&to=2026-12-01'), now).key, '7d');
  assert.equal(R.parseRange(new URLSearchParams('range=zzz'), now).key, '7d');
});
