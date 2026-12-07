import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';

const load = async (entry) => {
  const out = buildSync({ entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'node' });
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
};
const { vietmap } = await load('src/lib/map/vietmap.ts');
const { encodePolyline, decodePolyline } = await load('src/lib/geo.ts');

const poly5 = encodePolyline([[10.77, 106.70], [10.78, 106.71]], 5);
const calls = [];
globalThis.fetch = async (url) => {
  const u = new URL(url); calls.push(u); assert.equal(u.searchParams.get('apikey'), 'K');
  const j = (o) => ({ ok: true, json: async () => o });
  switch (u.pathname) {
    case '/api/autocomplete/v4': return j([
      { ref_id: 'auto:abc-_1', name: '197 Trần Phú', address: 'Phường Chợ Quán,Thành Phố Hồ Chí Minh', display: '197 Trần Phú Phường Chợ Quán,Thành Phố Hồ Chí Minh' },
      { name: 'không có ref_id' },
    ]);
    case '/api/place/v4': return j(u.searchParams.get('refid') === 'auto:abc-_1'
      ? { display: '197 Đường Trần Phú,Phường Chợ Quán,Thành Phố Hồ Chí Minh', name: '', address: '197 Đường Trần Phú', ward: 'Phường Chợ Quán', district: '', city: 'Thành Phố Hồ Chí Minh', lat: 10.759, lng: 106.675 }
      : { display: 'x' });
    case '/api/reverse/v4': return j([{ lat: 10.759221, lng: 106.675901, ref_id: 'vm:ADDRESS:1', name: '197 Trần Phú', address: 'Phường Chợ Quán,Thành Phố Hồ Chí Minh', display: '197 Trần Phú Phường Chợ Quán' }]);
    case '/api/route/v4': return j({ code: 'OK', paths: [{ distance: 4321, time: 610000, points: poly5 }] });
    case '/api/matrix/v4': return j({ code: 'OK', durations: [[300, null]], distances: [[2500, null]] });
  }
  return { ok: false, status: 404 };
};

test('vietmap: tìm địa chỉ chỉ tốn 1 lượt (Autocomplete), có focus, chưa gọi Place', async () => {
  calls.length = 0;
  const s = await vietmap('K').search('197 tran phu', { lat: 10.7, lng: 106.7 }, AbortSignal.timeout(2000));
  assert.deepEqual(calls.map((u) => u.pathname), ['/api/autocomplete/v4']);
  assert.equal(calls[0].searchParams.get('focus'), '10.7,106.7');
  assert.equal(s.length, 1); assert.equal(s[0].label, '197 Trần Phú'); assert.equal(s[0].sub, 'Phường Chợ Quán, Thành Phố Hồ Chí Minh');
  assert.equal(s[0].ref, 'vietmap:auto:abc-_1');
});
test('vietmap: bấm chọn mới lấy tọa độ (resolve = 1 lượt Place), ref giữ nguyên tiền tố auto:', async () => {
  calls.length = 0;
  const v = vietmap('K'), sig = AbortSignal.timeout(2000);
  const p = await v.resolve('vietmap:auto:abc-_1', sig);
  assert.deepEqual(calls.map((u) => u.pathname), ['/api/place/v4']);
  assert.equal(calls[0].searchParams.get('refid'), 'auto:abc-_1');
  assert.equal(p.lat, 10.759); assert.equal(p.lng, 106.675); assert.equal(p.label, '197 Đường Trần Phú');
  assert.equal(await v.resolve('vietmap:auto:zzz', sig), null);   // không có tọa độ → null
});
test('vietmap: ngược địa chỉ', async () => {
  const r = await vietmap('K').reverse({ lat: 10.759221, lng: 106.675901 }, AbortSignal.timeout(2000));
  assert.equal(r.label, '197 Trần Phú'); assert.equal(r.lat, 10.759221);
});
test('vietmap: tuyến đường (m, ms) → km/phút, polyline5 → polyline6, 2 tham số point', async () => {
  calls.length = 0;
  const r = await vietmap('K').route({ lat: 10.77, lng: 106.7 }, { lat: 10.78, lng: 106.71 }, AbortSignal.timeout(2000));
  assert.deepEqual(calls[0].searchParams.getAll('point'), ['10.77,106.7', '10.78,106.71']);
  assert.equal(r.distanceKm, 4.3); assert.equal(r.durationMin, 10);
  const pts = decodePolyline(r.polyline, 6);
  assert.ok(Math.abs(pts[1][0] - 10.78) < 1e-5 && Math.abs(pts[1][1] - 106.71) < 1e-5);
});
test('vietmap: ma trận 1×N, phần tử null → null', async () => {
  calls.length = 0;
  const m = await vietmap('K').matrix({ lat: 10.7, lng: 106.7 }, [{ lat: 1, lng: 1 }, { lat: 2, lng: 2 }], AbortSignal.timeout(2000));
  assert.equal(calls[0].searchParams.getAll('point').length, 3);
  assert.equal(calls[0].searchParams.get('destinations'), '1;2');
  assert.deepEqual(m, { durationsMin: [5, null], distancesKm: [2.5, null] });
});
