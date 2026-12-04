import assert from 'node:assert/strict';
import { test } from 'node:test';
import { city, estimateRouting, evaluate, rankTrips, WEIGHTS } from '../src/index.ts';
import type { Shipment, Trip } from '../src/index.ts';

const routing = estimateRouting();

const trip = (over: Partial<Trip> = {}): Trip => ({
  id: 't1',
  driverId: 'driver',
  origin: city('İstanbul'),
  destination: city('Erzurum'),
  stops: [city('Bolu'), city('Merzifon'), city('Erzincan')],
  departAt: '2027-02-01T06:00:00Z',
  capacityKg: 20,
  capacityLiters: 80,
  maxDetourKm: 30,
  status: 'active',
  ...over,
});

const shipment = (over: Partial<Shipment> = {}): Shipment => ({
  id: 's1',
  senderId: 'sender',
  pickup: city('Bolu'),
  dropoff: city('Erzincan'),
  pickupFrom: '2027-02-01T06:00:00Z',
  pickupTo: '2027-02-01T18:00:00Z',
  deliverBy: '2027-02-03T00:00:00Z',
  weightKg: 5,
  volumeLiters: 20,
  description: 'kitap',
  prohibitedDeclaration: true,
  status: 'open',
  ...over,
});

const reason = async (t: Trip, s: Shipment) => {
  const r = await evaluate(t, s, routing);
  return r.ok ? 'ok' : r.reason;
};

test('güzergâh üstündeki gönderi sapmasız eşleşir ve puan parçaların toplamıdır', async () => {
  const r = await evaluate(trip(), shipment(), routing);
  assert.ok(r.ok);
  assert.equal(r.match.detourKm, 0);
  assert.equal(r.match.parts.detour, WEIGHTS.detour);
  assert.equal(r.match.score, Object.values(r.match.parts).reduce((a, b) => a + b, 0));
  assert.ok(r.match.score > 0 && r.match.score <= 100);
  assert.ok(r.match.pickupAt < r.match.dropoffAt);
});

test('ağırlıklar toplamı 100', () => {
  assert.equal(Object.values(WEIGHTS).reduce((a, b) => a + b, 0), 100);
});

test('zorunlu koşullar eler', async () => {
  assert.equal(await reason(trip(), shipment({ senderId: 'driver' })), 'own_shipment');
  assert.equal(await reason(trip({ status: 'cancelled' }), shipment()), 'trip_inactive');
  assert.equal(await reason(trip(), shipment({ prohibitedDeclaration: false })), 'missing_declaration');
  assert.equal(await reason(trip(), shipment({ weightKg: 21 })), 'over_weight');
  assert.equal(await reason(trip(), shipment({ volumeLiters: 81 })), 'over_volume');
  assert.equal(await reason(trip(), shipment({ pickupTo: '2027-02-01T05:00:00Z' })), 'pickup_window');
  assert.equal(await reason(trip(), shipment({ deliverBy: '2027-02-01T12:00:00Z' })), 'deadline');
});

test('ters yöndeki gönderi sapma sınırına takılır', async () => {
  const s = shipment({ pickup: city('Erzincan'), dropoff: city('Bolu') });
  assert.equal(await reason(trip(), s), 'over_detour');
});

test('kabul edilmiş yükler kalan kapasiteyi azaltır', async () => {
  const r = await evaluate(trip(), shipment(), routing, { kg: 18, liters: 0 });
  assert.deepEqual(r, { ok: false, reason: 'over_weight' });
});

test('sıralama yüksek puanı öne alır ve uygunsuzları atar', async () => {
  const ranked = await rankTrips(
    shipment(),
    [
      { trip: trip({ id: 'dar', capacityKg: 6 }) },
      { trip: trip({ id: 'genis', capacityKg: 100, capacityLiters: 400 }) },
      { trip: trip({ id: 'kucuk', capacityKg: 1 }) },
    ],
    routing,
  );
  assert.deepEqual(ranked.map((m) => m.tripId), ['genis', 'dar']);
});
