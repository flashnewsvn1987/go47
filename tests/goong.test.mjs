import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';

const load = async (entry) => {
  const out = buildSync({ entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'node' });
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
};
const { goong } = await load('src/lib/map/goong.ts');
const { encodePolyline, decodePolyline } = await load('src/lib/geo.ts');

const poly5 = encodePolyline([[10.77, 106.70], [10.78, 106.71]], 5);
const calls = [];
globalThis.fetch = async (url) => {
  const u = new URL(url); calls.push(u.pathname); assert.equal(u.searchParams.get('api_key'), 'K');
  const j = (o) => ({ ok: true, json: async () => o });
  switch (u.pathname) {
    case '/Place/AutoComplete': return j({ status: 'OK', predictions: [{ place_id: 'a', description: 'Chợ Bến Thành, Quận 1', structured_formatting: { main_text: 'Chợ Bến Thành', secondary_text: 'Quận 1' } }, { place_id: 'b', description: 'x, y' }] });
    case '/Place/Detail': return j({ status: 'OK', result: { name: 'n', geometry: { location: u.searchParams.get('place_id') === 'a' ? { lat: 10.772, lng: 106.698 } : {} } } });
    case '/Direction': return j({ status: 'OK', routes: [{ overview_polyline: { points: poly5 }, legs: [{ distance: { value: 4321 }, duration: { value: 610 } }] }] });
    case '/DistanceMatrix': return j({ status: 'OK', rows: [{ elements: [{ status: 'OK', duration: { value: 300 }, distance: { value: 2500 } }, { status: 'ZERO_RESULTS' }] }] });
  }
  return { ok: false, status: 404 };
};

test('goong: tìm địa chỉ chỉ tốn 1 lượt (Autocomplete), chưa gọi Detail', async () => {
  calls.length = 0;
  const s = await goong('K').search('ben thanh', { lat: 10.7, lng: 106.7 }, AbortSignal.timeout(2000));
  assert.deepEqual(calls, ['/Place/AutoComplete']);
  assert.equal(s.length, 2); assert.equal(s[0].label, 'Chợ Bến Thành'); assert.equal(s[0].sub, 'Quận 1'); assert.equal(s[0].ref, 'goong:a');
});
test('goong: bấm chọn mới lấy tọa độ (resolve = 1 lượt Detail)', async () => {
  calls.length = 0;
  const g = goong('K'), sig = AbortSignal.timeout(2000);
  const p = await g.resolve('goong:a', sig);
  assert.deepEqual(calls, ['/Place/Detail']); assert.equal(p.lat, 10.772); assert.equal(p.lng, 106.698);
  assert.equal(await g.resolve('goong:b', sig), null);   // không có tọa độ → null
});
test('goong: tuyến đường đổi polyline5 → polyline6', async () => {
  const r = await goong('K').route({ lat: 10.77, lng: 106.7 }, { lat: 10.78, lng: 106.71 }, AbortSignal.timeout(2000));
  assert.equal(r.distanceKm, 4.3); assert.equal(r.durationMin, 10);
  const pts = decodePolyline(r.polyline, 6);
  assert.ok(Math.abs(pts[1][0] - 10.78) < 1e-5 && Math.abs(pts[1][1] - 106.71) < 1e-5);
});
test('goong: ma trận, phần tử lỗi → null', async () => {
  const m = await goong('K').matrix({ lat: 10.7, lng: 106.7 }, [{ lat: 1, lng: 1 }, { lat: 2, lng: 2 }], AbortSignal.timeout(2000));
  assert.deepEqual(m, { durationsMin: [5, null], distancesKm: [2.5, null] });
});
