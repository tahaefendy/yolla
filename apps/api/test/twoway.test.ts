// İki yönlü teklif ve yol üzerinde öneriler (sahte yol sağlayıcısıyla, ağsız).
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { fakeRoad, place } from '../../../packages/core/test/fake-road.ts';
import { createPostgresStore, type Sql } from '../src/postgres.ts';
import { createStore, type Store } from '../src/store.ts';
import { fund, inHours, PIXEL, start } from './helpers.ts';

const SECRET = 'Gizli sokak 7, 0555 111 22 33';

async function market(t: TestContext, store: Store = createStore()) {
  const fake = fakeRoad();
  const api = await start(t, false, store, fake.road);
  const driver = await api.account('surucu', ['driver']);
  const sender = await api.account('gonderici', ['sender']);
  const admin = await api.account('yonetici', ['sender']);
  const trip = await api.call(
    'POST',
    '/api/trips',
    {
      origin: { ...place('Ankara'), label: SECRET },
      destination: place('İstanbul'),
      stops: [],
      departAt: inHours(24),
      capacityKg: 20,
      capacityLiters: 80,
      maxDetourKm: 20,
    },
    driver,
  );
  assert.equal(trip.status, 200, JSON.stringify(trip.body));
  const bolu = place('Bolu');
  const duzce = place('Düzce');
  const input = (pickup: object, dropoff: object, description = 'kitap') => ({
    pickup,
    dropoff,
    pickupFrom: inHours(23),
    pickupTo: inHours(40),
    deliverBy: inHours(72),
    weightKg: 3,
    volumeLiters: 10,
    description,
    prohibitedDeclaration: true,
  });
  const exact = { lat: bolu.lat + 0.004, lon: bolu.lon + 0.003, label: SECRET };
  const shipment = await api.call('POST', '/api/shipments', input(exact, duzce, 'GIZLI-ACIKLAMA'), sender);
  const reverse = await api.call('POST', '/api/shipments', input(duzce, bolu, 'ters'), sender);
  assert.equal(shipment.status, 200, JSON.stringify(shipment.body));
  assert.equal(reverse.status, 200);
  const search = (kind: 'trips' | 'shipments', from: object, to: object, extra: object = {}, token?: string) =>
    api.call('POST', '/api/public/suggestions', { kind, from, to, ...extra }, token);
  return { ...api, fake, driver, sender, admin, tripId: trip.body.id as string, shipmentId: shipment.body.id as string, reverseId: reverse.body.id as string, input, search };
}

test('girişsiz öneriler: yol üzerinde olan gelir, ters yön gelmez, kişisel veri dönmez', async (t) => {
  const m = await market(t);
  const ankara = place('Ankara');
  const istanbul = place('İstanbul');
  const bolu = place('Bolu');
  const duzce = place('Düzce');

  const forDriver = await m.search('shipments', ankara, istanbul);
  assert.equal(forDriver.status, 200, JSON.stringify(forDriver.body));
  assert.equal(forDriver.body.roads, 'ok');
  assert.equal(forDriver.body.results.length, 1);
  const [found] = forDriver.body.results;
  assert.deepEqual(Object.keys(found).sort(), ['deliverBy', 'detourKm', 'dropoff', 'fee', 'onDate', 'onRoute', 'pickup', 'pickupFrom', 'pickupTo', 'size', 'trust']);
  assert.equal(found.onRoute, true);
  assert.deepEqual([found.pickup, found.dropoff], [bolu, duzce]);
  assert.match(found.pickupFrom, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(found.trust, 'new');

  const forSender = await m.search('trips', bolu, duzce);
  assert.equal(forSender.body.results.length, 1);
  const [ride] = forSender.body.results;
  assert.deepEqual(Object.keys(ride).sort(), ['date', 'detourKm', 'onDate', 'onRoute', 'route', 'size', 'trust']);
  assert.equal(ride.onRoute, true);
  assert.deepEqual(ride.route, [ankara, istanbul]);
  assert.equal((await m.search('trips', duzce, bolu)).body.results.length, 0);

  const everything = JSON.stringify([forDriver.body, forSender.body]);
  for (const secret of ['GIZLI', 'Gizli sokak', '0555', '@gmail.com', 'Deneme', m.tripId, m.shipmentId, String(bolu.lat + 0.004)]) {
    assert.equal(everything.includes(secret), false, secret);
  }

  // İlan başına yol isteği yok: her çift yol sunucusuna bir kez sorulur.
  const before = m.fake.asked.length;
  await m.search('shipments', ankara, istanbul);
  await m.search('trips', bolu, duzce);
  assert.equal(m.fake.asked.length, before);
  assert.equal(new Set(m.fake.asked).size, m.fake.asked.length);

  // Büyük paket kalan yere sığmaz; kendi ilanı önerilmez.
  assert.equal((await m.search('trips', bolu, duzce, { weightKg: 25, volumeLiters: 100 })).body.results.length, 0);
  assert.equal((await m.search('trips', bolu, duzce, {}, m.driver)).body.results.length, 0);
  assert.equal((await m.search('shipments', ankara, istanbul, {}, m.sender)).body.results.length, 0);
});

test('girişsiz öneriler: onaysız, askıdaki ve kapalı ilanlar görünmez; girdi denetlenir ve sınırlanır', async (t) => {
  const m = await market(t);
  const run = async () => [
    (await m.search('shipments', place('Ankara'), place('İstanbul'))).body.results.length,
    (await m.search('trips', place('Bolu'), place('Düzce'))).body.results.length,
  ];
  assert.deepEqual(await run(), [1, 1]);
  const users = m.store.data.users;
  const d = users.find((u) => u.email === 'surucu@gmail.com')!;
  const s = users.find((u) => u.email === 'gonderici@gmail.com')!;
  d.identity!.status = 'pending';
  s.suspended = true;
  assert.deepEqual(await run(), [0, 0]);
  d.identity!.status = 'approved';
  s.suspended = false;
  m.store.data.shipments[0]!.status = 'cancelled';
  m.store.data.trips[0]!.status = 'cancelled';
  assert.deepEqual(await run(), [0, 0]);

  assert.equal((await m.search('shipments', { lat: 10, lon: 10 }, place('Bolu'))).status, 400);
  assert.equal((await m.search('shipments', place('Ankara'), place('Bolu'), { date: 'yarın-sabah' })).status, 400);
  // Onaysız ziyaretçiye kapalı olan uçlar kapalı kalır.
  assert.equal((await m.call('GET', `/api/trips/${m.tripId}/matches`)).status, 401);
  let last = 200;
  for (let i = 0; i < 70 && last !== 429; i++) last = (await m.search('trips', place('Bolu'), place('Düzce'))).status;
  assert.equal(last, 429);
});

test('sürücü teklifi: gönderici karar verir, ücret kabulde göndericiden bloke edilir', async (t) => {
  const m = await market(t);
  const photo = `/api/shipments/${m.shipmentId}/photo`;
  assert.equal((await m.call('POST', photo, { data: PIXEL }, m.sender)).status, 200);

  const matches = await m.call('GET', `/api/trips/${m.tripId}/matches`, undefined, m.driver);
  assert.equal(matches.status, 200, JSON.stringify(matches.body));
  assert.deepEqual(matches.body.map((x: any) => x.shipmentId), [m.shipmentId]);
  assert.equal(matches.body[0].onRoute, true);
  assert.equal(matches.body[0].shipment.pickup.label, 'Bolu');
  assert.equal(JSON.stringify(matches.body).includes('05000000000'), false);
  assert.equal(JSON.stringify(matches.body).includes('Gizli sokak'), false);

  const other = await m.account('baska', ['driver']);
  assert.equal((await m.call('GET', `/api/trips/${m.tripId}/matches`, undefined, other)).status, 404);
  assert.equal((await m.call('POST', `/api/trips/${m.tripId}/offers`, { shipmentId: m.shipmentId }, other)).status, 404);
  assert.equal((await m.call('POST', `/api/trips/${m.tripId}/offers`, { shipmentId: m.shipmentId }, m.sender)).status, 403);
  assert.equal((await m.call('POST', `/api/trips/${m.tripId}/offers`, { shipmentId: m.reverseId }, m.driver)).status, 409);

  m.sent.length = 0;
  const offer = await m.call('POST', `/api/trips/${m.tripId}/offers`, { shipmentId: m.shipmentId }, m.driver);
  assert.equal(offer.status, 200, JSON.stringify(offer.body));
  assert.deepEqual([offer.body.initiator, offer.body.side, offer.body.status], ['driver', 'driver', 'pending']);
  assert.deepEqual(m.sent, ['gonderici@gmail.com Yeni sürücü teklifi']);
  // Kabulden önce sürücüye tam nokta ve fotoğraf yok.
  assert.equal(offer.body.shipment.pickup.label, 'Bolu');
  assert.equal(offer.body.shipment.hasPhoto, false);
  const get = (token: string) => fetch(m.base + photo, { headers: { authorization: `Bearer ${token}` } });
  assert.equal((await get(m.driver)).status, 404);

  // Aynı çifte iki yönden de ikinci teklif yok.
  assert.equal((await m.call('POST', `/api/trips/${m.tripId}/offers`, { shipmentId: m.shipmentId }, m.driver)).status, 409);
  assert.equal((await m.call('POST', `/api/shipments/${m.shipmentId}/offers`, { tripId: m.tripId }, m.sender)).status, 409);

  const decide = (token: string, accept = true) => m.call('POST', `/api/offers/${offer.body.id}/decision`, { accept }, token);
  assert.equal((await decide(m.driver)).status, 403);
  assert.equal((await decide(m.driver, false)).status, 403);
  assert.equal((await decide(other)).status, 404);

  const poor = await decide(m.sender);
  assert.equal(poor.status, 409);
  assert.match(poor.body.error, /Bakiyeniz/);
  assert.equal(m.store.data.offers[0]!.status, 'pending');
  assert.equal(m.store.data.ledger.length, 0);
  const notes = await m.call('GET', '/api/notifications', undefined, m.sender);
  assert.ok(notes.body.items.some((n: any) => n.title.startsWith('Bakiyeniz yetersiz')));

  fund(m.store, 'gonderici@gmail.com');
  m.sent.length = 0;
  const accepted = await decide(m.sender);
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.deepEqual([accepted.body.status, accepted.body.escrow.status], ['accepted', 'held']);
  assert.deepEqual(m.sent, ['surucu@gmail.com Teklifiniz kabul edildi']);
  const senderId = m.store.data.users.find((u) => u.email === 'gonderici@gmail.com')!.id;
  assert.deepEqual(m.store.data.ledger.filter((e) => e.kind === 'fee_hold').map((e) => e.userId), [senderId]);

  const mine = (await m.call('GET', '/api/offers', undefined, m.driver)).body[0];
  assert.equal(mine.shipment.pickup.label, SECRET);
  assert.equal(mine.shipment.hasPhoto, true);
  assert.equal((await get(m.driver)).status, 200);
  const admin = await m.call('GET', '/api/admin/offers', undefined, m.admin);
  assert.equal(admin.body[0].initiator, 'driver');

  // İptal kuralı aynı: kesinti yok, son dakika vazgeçen sürücünün güveni etkilenir.
  m.store.data.offers[0]!.match.pickupAt = inHours(2);
  assert.equal((await m.call('POST', `/api/offers/${offer.body.id}/refuse`, {}, m.driver)).status, 200);
  assert.equal(m.store.data.ledger.filter((e) => e.kind === 'fee_release').length, 1);
  assert.ok(m.store.data.offers[0]!.lateCancelAt);
});

test('sürücü teklifini gönderici reddeder; engel ve düşen onay teklifi kapatır', async (t) => {
  const m = await market(t);
  const send = () => m.call('POST', `/api/trips/${m.tripId}/offers`, { shipmentId: m.shipmentId }, m.driver);
  const d = m.store.data.users.find((u) => u.email === 'surucu@gmail.com')!;
  const s = m.store.data.users.find((u) => u.email === 'gonderici@gmail.com')!;
  d.identity!.status = 'pending';
  assert.equal((await send()).status, 403);
  d.identity!.status = 'approved';
  m.store.data.blocks.push({ byId: s.id, blockedId: d.id });
  assert.equal((await send()).status, 404);
  assert.equal((await m.call('GET', `/api/trips/${m.tripId}/matches`, undefined, m.driver)).body.length, 0);
  m.store.data.blocks.length = 0;
  const offer = await send();
  s.identity!.status = 'pending';
  assert.equal((await m.call('POST', `/api/offers/${offer.body.id}/decision`, { accept: true }, m.sender)).status, 403);
  s.identity!.status = 'approved';
  const rejected = await m.call('POST', `/api/offers/${offer.body.id}/decision`, { accept: false }, m.sender);
  assert.equal(rejected.body.status, 'rejected');
  assert.ok(m.sent.includes('surucu@gmail.com Teklifiniz reddedildi'));
  assert.equal((await send()).status, 409);
});

test('gönderici yolu üzerindeki sürücüyü bulur ve teklif gönderir; güzergâh alarmı da yolu izler', async (t) => {
  const m = await market(t);
  await m.call('POST', '/api/alarms', { kind: 'trips', from: place('Bolu'), to: place('Düzce') }, m.sender);
  await m.call('POST', '/api/alarms', { kind: 'trips', from: place('Düzce'), to: place('Bolu') }, m.admin);
  const matches = await m.call('GET', `/api/shipments/${m.shipmentId}/matches`, undefined, m.sender);
  assert.equal(matches.body[0].onRoute, true, JSON.stringify(matches.body));
  assert.equal((await m.call('GET', `/api/shipments/${m.reverseId}/matches`, undefined, m.sender)).body.length, 0);
  fund(m.store, 'gonderici@gmail.com');
  const offer = await m.call('POST', `/api/shipments/${m.shipmentId}/offers`, { tripId: m.tripId }, m.sender);
  assert.equal(offer.body.initiator, 'sender');
  assert.equal((await m.call('POST', `/api/offers/${offer.body.id}/decision`, { accept: true }, m.sender)).status, 403);

  await m.call(
    'POST',
    '/api/trips',
    { origin: place('Ankara'), destination: place('İstanbul'), stops: [], departAt: inHours(30), capacityKg: 20, capacityLiters: 80, maxDetourKm: 20 },
    m.driver,
  );
  const alarmed = async (token: string) =>
    (await m.call('GET', '/api/notifications', undefined, token)).body.items.some((n: any) => n.title.startsWith('Güzergâhınıza uygun'));
  for (let i = 0; i < 50 && !(await alarmed(m.sender)); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(await alarmed(m.sender), true);
  assert.equal(await alarmed(m.admin), false);
});

test('teklif yönü PostgreSQL’de korunur; yönü olmayan eski satır gönderici teklifi sayılır', async (t) => {
  const db = await PGlite.create({ extensions: { postgis } });
  t.after(() => db.close());
  const sql: Sql = {
    query: (text, params) => db.query(text, params),
    script: async (text) => void (await db.exec(text)),
    transaction: (work) => db.transaction(async (tx) => work({ query: (text, params) => tx.query(text, params) })),
  };
  const m = await market(t, await createPostgresStore(sql));
  const offer = await m.call('POST', `/api/trips/${m.tripId}/offers`, { shipmentId: m.shipmentId }, m.driver);
  assert.equal(offer.status, 200, JSON.stringify(offer.body));
  const reopened = await createPostgresStore(sql);
  assert.equal(reopened.data.offers[0]!.initiator, 'driver');
  assert.equal(reopened.data.offers[0]!.match.onRoute, true);
  await sql.query('UPDATE offers SET initiator = NULL');
  assert.equal('initiator' in (await createPostgresStore(sql)).data.offers[0]!, false);
  delete m.store.data.offers[0]!.initiator;
  assert.equal((await m.call('GET', '/api/offers', undefined, m.driver)).body[0].initiator, 'sender');
  fund(m.store, 'gonderici@gmail.com');
  assert.equal((await m.call('POST', `/api/offers/${offer.body.id}/decision`, { accept: true }, m.sender)).status, 403);
  const waiting = await m.call('POST', `/api/offers/${offer.body.id}/decision`, { accept: true }, m.driver);
  assert.deepEqual([waiting.body.status, Boolean(waiting.body.driverAcceptedAt)], ['pending', true]);
  assert.equal((await m.call('POST', `/api/offers/${offer.body.id}/decision`, { accept: true }, m.sender)).body.status, 'accepted');
});
