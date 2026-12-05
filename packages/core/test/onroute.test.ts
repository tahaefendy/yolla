import assert from 'node:assert/strict';
import { test } from 'node:test';
import { areaOf, estimateRouting, evaluate, routeFit, type Point, type RoutingProvider, type Shipment, type Trip } from '../src/index.ts';
import { fakeRoad, place } from './fake-road.ts';

const routing = estimateRouting();
const { path } = fakeRoad();
const ankara = place('Ankara');
const istanbul = place('İstanbul');
const bolu = place('Bolu');
const duzce = place('Düzce');

const trip = (over: Partial<Trip> = {}): Trip => ({
  id: 't1',
  driverId: 'driver',
  origin: ankara,
  destination: istanbul,
  stops: [],
  departAt: '2027-02-01T06:00:00Z',
  capacityKg: 20,
  capacityLiters: 80,
  maxDetourKm: 20,
  status: 'active',
  ...over,
});

const shipment = (pickup: Point, dropoff: Point): Shipment => ({
  id: 's1',
  senderId: 'sender',
  pickup,
  dropoff,
  pickupFrom: '2027-02-01T06:00:00Z',
  pickupTo: '2027-02-01T18:00:00Z',
  deliverBy: '2027-02-03T00:00:00Z',
  weightKg: 5,
  volumeLiters: 20,
  description: 'kitap',
  prohibitedDeclaration: true,
  status: 'open',
});

const road = (t: Trip) => path(t.origin, ...t.stops, t.destination);
const run = (t: Trip, s: Shipment, r: RoutingProvider = routing) => evaluate(t, s, r, undefined, road(t));

test('Ankara→İstanbul yolcusu Bolu→Düzce gönderisini yol üzerinde alır; düz çizgi tahmini bunu göremez', async () => {
  const strict = trip({ maxDetourKm: 15 });
  const without = await evaluate(strict, shipment(bolu, duzce), routing);
  assert.deepEqual(without, { ok: false, reason: 'over_detour' });
  const r = await run(strict, shipment(bolu, duzce));
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.match.onRoute, true);
  assert.ok(r.match.detourKm <= 15, String(r.match.detourKm));
  assert.ok(r.match.pickupAt > trip().departAt && r.match.pickupAt < r.match.dropoffAt);
});

test('ters yön geniş sapma sınırında bile önerilmez', async () => {
  assert.deepEqual(await run(trip({ maxDetourKm: 100 }), shipment(duzce, bolu)), { ok: false, reason: 'wrong_direction' });
  // Yol çizgisi yokken de yön denetlenir.
  const wide = await evaluate(trip({ maxDetourKm: 100, stops: [bolu, duzce] }), shipment(duzce, bolu), routing);
  assert.deepEqual(wide, { ok: false, reason: 'wrong_direction' });
});

test('dönüş yolunda yön tersine işler', async () => {
  const back = trip({ origin: istanbul, destination: ankara });
  assert.equal((await run(back, shipment(duzce, bolu))).ok, true);
  assert.equal((await run(back, shipment(bolu, duzce))).ok, false);
});

test('yoldan uzak gönderi eşleşmez', async () => {
  assert.equal((await run(trip(), shipment(place('Eskişehir'), duzce))).ok, false);
});

test('ara duraklar güzergâha katılır', async () => {
  const t = trip({ origin: place('Konya'), stops: [ankara] });
  for (const [from, to] of [[ankara, bolu], [place('Konya'), duzce], [bolu, duzce]] as const) {
    const r = await run(t, shipment(from, to));
    assert.ok(r.ok && r.match.onRoute, `${from.label} → ${to.label}: ${JSON.stringify(r)}`);
  }
  assert.equal((await run(t, shipment(bolu, ankara))).ok, false);
});

test('gerçek yol sağlayıcısında yol üzerindeki gönderi için ek yol isteği yapılmaz', async () => {
  let calls = 0;
  const real: RoutingProvider = {
    async legs(points) {
      calls++;
      return estimateRouting().legs(points);
    },
  };
  assert.equal((await run(trip(), shipment(bolu, duzce), real)).ok, true);
  assert.equal(calls, 0);
  await run(trip(), shipment(place('Eskişehir'), duzce), real);
  assert.ok(calls > 0);
});

test('güzergâh uyumu zaman ve kapasiteye bakmaz', async () => {
  const fit = await routeFit({ points: [ankara, istanbul], maxDetourKm: 20 }, bolu, duzce, routing, road(trip()));
  assert.ok(fit.ok && fit.onRoute);
});

test('alan adı yalnızca sabit listeden gelir', () => {
  assert.equal(areaOf({ ...bolu, label: 'Bolu (haritadan)' }).label, 'Bolu');
  const tricky = areaOf({ lat: bolu.lat + 0.001, lon: bolu.lon, label: 'Ayşe 0555 111 22 33, Gül sokak 4' });
  assert.match(tricky.label, /Bolu$/);
  // Uzak bir yerin adı etiket olarak verilirse koordinat esas alınır.
  assert.match(areaOf({ lat: bolu.lat, lon: bolu.lon, label: 'Van' }).label, /Bolu$/);
});
