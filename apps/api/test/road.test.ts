import assert from 'node:assert/strict';
import { test } from 'node:test';
import { osrmRoad, simplifyLine } from '@yolla/core';
import { start } from './helpers.ts';

test('yol çizgisi sadeleşir, dönemeçler korunur', () => {
  assert.deepEqual(simplifyLine([[0, 0], [0, 1], [0, 2], [1, 2]]), [[0, 0], [0, 2], [1, 2]]);
});

test('OSRM yanıtı [enlem, boylam] çizgisine çevrilir', async () => {
  let asked = '';
  const road = osrmRoad('http://osrm.test/', async (url) => {
    asked = String(url);
    return Response.json({ code: 'Ok', routes: [{ distance: 5000, duration: 600, geometry: { coordinates: [[29, 41], [30, 40]] } }] });
  });
  const result = await road({ lat: 41, lon: 29 }, { lat: 40, lon: 30 });
  assert.match(asked, /^http:\/\/osrm\.test\/route\/v1\/driving\/29,41;30,40\?/);
  assert.deepEqual(result, { distanceKm: 5, durationMin: 10, line: [[41, 29], [40, 30]] });
});

test('yol ucu: doğrulama, önbellek ve hata', async (t) => {
  let calls = 0;
  let broken = true;
  const api = await start(t, false, undefined, async () => {
    calls++;
    if (broken) throw new Error('kapalı');
    return { distanceKm: 1, durationMin: 1, line: [[41, 29], [40, 30]] };
  });
  const path = '/api/road?from=41,29&to=40,30';
  assert.equal((await api.call('GET', '/api/road?from=41,29')).status, 400);
  assert.equal((await api.call('GET', '/api/road?from=10,10&to=40,30')).status, 400);
  t.mock.method(console, 'error', () => {});
  assert.equal((await api.call('GET', path)).status, 502);
  broken = false;
  assert.equal((await api.call('GET', path)).status, 200);
  assert.equal((await api.call('GET', path)).status, 200);
  assert.equal(calls, 2);
});

test('yol ucu: sağlayıcı veya sıra gecikirse vekil sınırından önce 504; yol sonradan önbellekten gelir', async (t) => {
  const waiting: (() => void)[] = [];
  const api = await start(t, false, undefined, () => new Promise((resolve) => waiting.push(() => resolve({ distanceKm: 1, durationMin: 1, line: [[41, 29], [40, 30]] }))), undefined, undefined, undefined, undefined, 50);
  const paths = ['/api/road?from=41,29&to=40,30', '/api/road?from=40,30&to=39,31', '/api/road?from=39,31&to=38,32', '/api/road?from=38,32&to=37,33', '/api/road?from=37,33&to=36,34'];
  // Eşzamanlılık sınırının ötesindeki istek sırada beklerken de yanıtlanır.
  const results = await Promise.all(paths.map((p) => api.call('GET', p)));
  assert.deepEqual(results.map((r) => r.status), [504, 504, 504, 504, 504]);
  waiting.shift()!();
  await new Promise((r) => setImmediate(r));
  assert.equal((await api.call('GET', paths[0]!)).status, 200);
});

test('yol sunucusu yoksa 503', async (t) => {
  const api = await start(t, false);
  assert.equal((await api.call('GET', '/api/road?from=41,29&to=40,30')).status, 503);
});
