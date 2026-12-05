// Ödeme onaylı kabul, sonradan sürücü başvurusu, hesap silme talepleri ve profil fotoğrafı.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { city } from '@yolla/core';
import { createPostgresStore, type Sql } from '../src/postgres.ts';
import { createStore, type Store } from '../src/store.ts';
import { drain, fund, identityInput, inHours, OPENING, PIXEL, start } from './helpers.ts';

const PASSWORD = 'deneme-parolasi-123';

async function setup(t: TestContext, store: Store = createStore()) {
  const api = await start(t, true, store);
  const driver = await api.account('surucu', ['driver']);
  const sender = await api.account('gonderici', ['sender']);
  const admin = await api.account('yonetici', ['sender']);
  const tripInput = {
    origin: city('İstanbul'),
    destination: city('Erzurum'),
    stops: [city('Bolu'), city('Erzincan')],
    departAt: inHours(24),
    capacityKg: 20,
    capacityLiters: 80,
    maxDetourKm: 30,
  };
  const shipmentInput = {
    pickup: city('Bolu'),
    dropoff: city('Erzincan'),
    pickupFrom: inHours(23),
    pickupTo: inHours(40),
    deliverBy: inHours(72),
    weightKg: 3,
    volumeLiters: 10,
    description: 'kitap',
    prohibitedDeclaration: true,
  };
  const trip = async (token = driver) => (await api.call('POST', '/api/trips', tripInput, token)).body.id as string;
  const tripId = await trip();
  const shipment = await api.call('POST', '/api/shipments', shipmentInput, sender);
  const shipmentId = shipment.body.id as string;
  const fee = shipment.body.fee.amount as number;
  const offer = (tripId_ = tripId) => api.call('POST', `/api/shipments/${shipmentId}/offers`, { tripId: tripId_ }, sender);
  const decide = (id: string, token: string, accept = true) => api.call('POST', `/api/offers/${id}/decision`, { accept }, token);
  const user = (name: string) => store.data.users.find((u) => u.email === `${name}@gmail.com`)!;
  const row = (id: string) => store.data.offers.find((o) => o.id === id)!;
  const mine = async (id: string, token: string) => (await api.call('GET', '/api/offers', undefined, token)).body.find((o: any) => o.id === id);
  const holds = () => store.data.ledger.filter((e) => e.kind === 'fee_hold');
  const get = (path: string, token?: string) => fetch(api.base + path, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { ...api, driver, sender, admin, tripId, shipmentId, fee, trip, offer, decide, user, row, mine, holds, get };
}

test('bakiyesi ücreti karşılamayan gönderici teklif gönderemez; teklif anında para ayrılmaz', async (t) => {
  const f = await setup(t);
  fund(f.store, 'gonderici@gmail.com', f.fee - 1);
  const poor = await f.offer();
  assert.equal(poor.status, 409);
  assert.match(poor.body.error, /Bakiyeniz yetersiz/);
  assert.equal(f.store.data.offers.length, 0);
  fund(f.store, 'gonderici@gmail.com', 1);
  assert.equal((await f.offer()).status, 200);
  assert.equal(f.holds().length, 0);
});

test('sürücünün kabulü kesinleşmez: gönderici ödeyip onaylayınca bloke edilir ve bilgiler açılır', async (t) => {
  const f = await setup(t);
  fund(f.store, 'gonderici@gmail.com');
  const photo = `/api/shipments/${f.shipmentId}/photo`;
  assert.equal((await f.call('POST', photo, { data: PIXEL }, f.sender)).status, 200);
  const exact = f.store.data.shipments[0]!;
  Object.assign(exact, { pickup: { ...exact.pickup, lat: exact.pickup.lat + 0.0137, label: 'Gizli sokak 7' } });
  /** Sürücünün gördüğü: tam nokta ve fotoğraf kapalı mı. */
  const veiled = async (view: any) => {
    const text = JSON.stringify(view);
    assert.equal(text.includes('Gizli sokak') || text.includes(String(exact.pickup.lat)), false, text);
    assert.equal(view.shipment.hasPhoto, false);
    assert.equal((await f.get(photo, f.driver)).status, 404);
  };
  const id = (await f.offer()).body.id as string;
  await veiled(await f.mine(id, f.driver));
  assert.equal((await f.mine(id, f.sender)).shipment.pickup.label, 'Gizli sokak 7');
  assert.equal((await f.get(photo, f.sender)).status, 200);
  f.sent.length = 0;
  const first = await f.decide(id, f.driver);
  await veiled(first.body);
  await veiled(await f.mine(id, f.driver));
  for (const path of ['/api/notifications', `/api/trips/${f.tripId}/matches`]) {
    assert.equal(JSON.stringify((await f.call('GET', path, undefined, f.driver)).body).includes('Gizli sokak'), false, path);
  }
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.status, 'pending');
  assert.ok(first.body.driverAcceptedAt);
  assert.deepEqual(f.sent, ['gonderici@gmail.com Sürücü teklifinizi kabul etti']);
  assert.equal(f.holds().length, 0);
  for (const token of [f.driver, f.sender]) {
    const view = await f.mine(id, token);
    assert.deepEqual([view.counterpart.phone, view.counterpart.email, view.deliveryCode], [undefined, undefined, undefined]);
  }
  assert.equal((await f.call('POST', `/api/offers/${id}/pickup`, { data: PIXEL }, f.driver)).status, 409);
  assert.match((await f.decide(id, f.driver)).body.error, /ödemesi bekleniyor/);

  drain(f.store, 'gonderici@gmail.com');
  const poor = await f.decide(id, f.sender);
  assert.equal(poor.status, 409);
  assert.match(poor.body.error, /Bakiyeniz/);
  assert.equal(f.row(id).status, 'pending');
  assert.equal(f.holds().length, 0);

  fund(f.store, 'gonderici@gmail.com');
  f.sent.length = 0;
  const both = await Promise.all([f.decide(id, f.sender), f.decide(id, f.sender)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  assert.equal(f.row(id).status, 'accepted');
  assert.equal(f.holds().length, 1);
  assert.deepEqual(f.sent, ['surucu@gmail.com Ödeme yapıldı: taşıma kesinleşti']);
  const paid = await f.mine(id, f.driver);
  assert.ok(paid.counterpart.phone);
  assert.deepEqual([paid.shipment.pickup.label, paid.shipment.hasPhoto], ['Gizli sokak 7', true]);
  assert.equal((await f.get(photo, f.driver)).status, 200);
  // Kapanan teklifte yeniden kapanır.
  await veiled((await f.call('POST', `/api/offers/${id}/refuse`, {}, f.driver)).body);
});

test('ödeme bekleyen kabul: vazgeçme, geri çekme, süre geçmesi ve iptal para hareketi yaratmaz', async (t) => {
  const f = await setup(t);
  fund(f.store, 'gonderici@gmail.com');
  const make = async () => {
    const id = (await f.offer(await f.trip())).body.id as string;
    assert.equal((await f.decide(id, f.driver)).status, 200);
    return id;
  };
  const gaveUp = await make();
  assert.equal((await f.decide(gaveUp, f.sender, false)).body.status, 'cancelled');
  assert.equal((await f.decide(gaveUp, f.sender)).status, 409);
  const withdrawn = await make();
  assert.equal((await f.decide(withdrawn, f.driver, false)).body.status, 'rejected');
  assert.equal((await f.decide(withdrawn, f.sender)).status, 409);

  const late = await make();
  f.store.data.trips.find((x) => x.id === f.row(late).tripId)!.departAt = new Date(Date.now() - 1000).toISOString();
  assert.match((await f.decide(late, f.sender)).body.error, /çıkış zamanı geçmiş/);

  const cancelled = await make();
  await f.call('POST', `/api/shipments/${f.shipmentId}/cancel`, {}, f.sender);
  assert.equal(f.row(cancelled).status, 'cancelled');
  assert.equal((await f.decide(cancelled, f.sender)).status, 409);
  assert.equal(f.holds().length, 0);
});

test('aynı gönderiyi kabul eden iki sürücüden ödenen kesinleşir, diğeri düşer; kapasite ödemede yeniden denetlenir', async (t) => {
  const f = await setup(t);
  fund(f.store, 'gonderici@gmail.com');
  const other = await f.account('ikinci', ['driver']);
  const a = (await f.offer()).body.id as string;
  const b = (await f.offer(await f.trip(other))).body.id as string;
  await f.decide(a, f.driver);
  await f.decide(b, other);
  const trip = f.store.data.trips.find((x) => x.id === f.row(a).tripId)!;
  trip.capacityKg = 1;
  assert.equal((await f.decide(a, f.sender)).status, 409);
  trip.capacityKg = 20;
  assert.equal((await f.decide(b, f.sender)).status, 200);
  assert.equal(f.row(a).status, 'cancelled');
  assert.equal((await f.decide(a, f.sender)).status, 409);
  assert.equal(f.holds().length, 1);
});

test('gönderici sonradan sürücü başvurusu yapar; onaya kadar sürücü işlemi kapalı, gönderici onayı korunur', async (t) => {
  const f = await setup(t);
  const trip = () => f.trip(f.sender);
  const refused = await f.call('POST', '/api/trips', {}, f.sender);
  assert.deepEqual([refused.status, refused.body.error], [403, 'Önce sürücü başvurusunda bulunmalısınız']);
  const apply = (name: string) => f.call('POST', '/api/driver-application', { identity: identityInput(name, ['driver']) }, f.sender);
  assert.match((await apply('baskasi')).body.error, /kimlik numarası/);
  assert.equal((await f.call('POST', '/api/driver-application', { identity: identityInput('gonderici', ['sender']) }, f.sender)).status, 400);
  assert.equal((await apply('gonderici')).status, 200);
  assert.equal((await apply('gonderici')).status, 409);
  const u = f.user('gonderici');
  assert.deepEqual([u.identity!.status, u.roles, u.driverApplication!.status], ['approved', ['sender'], 'pending']);

  const entry = async () => (await f.call('GET', '/api/admin/verifications', undefined, f.admin)).body.find((e: any) => e.id === u.id && e.kind === 'driver');
  const decide = (approve: boolean, submittedAt: string, token = f.admin) =>
    f.call('POST', `/api/admin/users/${u.id}/verification`, { kind: 'driver', approve, submittedAt, note: 'belge okunmuyor' }, token);
  let waiting = await entry();
  assert.equal(waiting.status, 'pending');
  assert.equal((await decide(true, waiting.submittedAt, f.sender)).status, 403);
  const photos = Object.values(u.driverApplication!.photos);
  assert.equal((await decide(false, waiting.submittedAt)).status, 200);
  for (const id of photos) assert.equal(await f.blobs.get(id), null);
  assert.deepEqual([u.identity!.status, u.roles, u.driverApplication!.status], ['approved', ['sender'], 'rejected']);
  assert.equal((await f.call('GET', '/api/me', undefined, f.sender)).body.driverApplication.note, 'belge okunmuyor');

  assert.equal((await apply('gonderici')).status, 200);
  waiting = await entry();
  const detail = await f.call('POST', `/api/admin/users/${u.id}/identity`, { kind: 'driver' }, f.admin);
  assert.equal(detail.body.photos.length, 7);
  assert.equal((await decide(true, 'eski')).status, 409);
  assert.equal((await decide(true, waiting.submittedAt)).status, 200);
  assert.deepEqual([u.identity!.status, u.roles, u.driverApplication], ['approved', ['sender', 'driver'], undefined]);
  assert.ok(await trip());
  assert.ok(f.store.data.audit.some((a) => a.action === 'admin.driver.approve'));
});

test('hesap silme talebi: geri çekme, gerekçeli ret, parası olan hesapta onay yok, onayda silme ve denetim kaydı', async (t) => {
  const f = await setup(t);
  fund(f.store, 'gonderici@gmail.com');
  const request = (reason?: string) => f.call('POST', '/api/account/deletion', { password: PASSWORD, ...(reason ? { reason } : {}) }, f.sender);
  const mine = async () => (await f.call('GET', '/api/account/deletion', undefined, f.sender)).body;
  const list = async () => (await f.call('GET', '/api/admin/deletions', undefined, f.admin)).body;
  const decide = (id: string, approve: boolean, note: string, token = f.admin) =>
    f.call('POST', `/api/admin/deletions/${id}/decision`, { approve, note }, token);

  assert.equal((await f.call('POST', '/api/account/delete', { password: PASSWORD }, f.sender)).status, 404);
  assert.equal((await f.call('POST', '/api/account/deletion', { password: 'yanlis' }, f.sender)).status, 403);
  assert.equal((await f.call('POST', '/api/account/deletion', { password: PASSWORD }, f.admin)).status, 409);
  const created = await request('artık kullanmıyorum');
  assert.equal(created.body.request.status, 'pending');
  assert.equal(Date.parse(created.body.request.dueAt) - Date.parse(created.body.request.createdAt), 7 * 86_400_000);
  assert.equal((await request()).status, 409);
  assert.equal((await f.call('POST', '/api/account/deletion/withdraw', {}, f.sender)).body.request.status, 'withdrawn');
  assert.equal((await decide(created.body.request.id, true, 'deneme')).status, 409);

  const second = (await request()).body.request.id;
  assert.equal((await f.call('GET', '/api/admin/deletions', undefined, f.sender)).status, 403);
  assert.equal((await decide(second, true, 'deneme', f.sender)).status, 403);
  assert.equal((await decide(second, false, '')).status, 400);
  await decide(second, false, 'bakiye iadesi bekliyor');
  assert.equal((await mine()).request.review.note, 'bakiye iadesi bekliyor');
  assert.equal((await mine()).request.review.byId, undefined);
  assert.ok((await f.call('GET', '/api/notifications', undefined, f.sender)).body.items.some((n: any) => n.title === 'Hesap silme talebiniz reddedildi'));

  const third = (await request('gizli gerekçe')).body.request.id;
  assert.match((await list())[0].blockers.join(), /bakiye var/);
  const blocked = await decide(third, true, 'uygun');
  assert.equal(blocked.status, 409);
  assert.equal(f.user('gonderici').deletedAt, undefined);

  // Bloke ücret de onayı engeller.
  const offer = (await f.offer()).body.id as string;
  await f.decide(offer, f.driver);
  await f.decide(offer, f.sender);
  assert.match((await decide(third, true, 'uygun')).body.error, /Bloke/);
  await f.call('POST', `/api/shipments/${f.shipmentId}/cancel`, {}, f.sender);
  const id = f.user('gonderici').id;
  drain(f.store, 'gonderici@gmail.com');
  f.user('gonderici').suspended = true;
  assert.match((await decide(third, true, 'uygun')).body.error, /askıda/);
  f.user('gonderici').suspended = false;
  f.sent.length = 0;
  const done = await decide(third, true, 'uygun');
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.ok(f.store.data.users.find((u) => u.id === id)!.deletedAt);
  assert.equal((await f.call('GET', '/api/me', undefined, f.sender)).status, 401);
  assert.ok(f.sent.includes('gonderici@gmail.com Hesabınız silindi'));
  assert.ok(f.store.data.deletions.every((r) => !r.reason));
  const actions = new Set(f.store.data.audit.map((a) => a.action));
  for (const a of ['account.deletion.request', 'account.deletion.withdraw', 'admin.account.deletion.reject', 'admin.account.deletion.approve', 'account.delete']) {
    assert.ok(actions.has(a), a);
  }
});

test('profil fotoğrafı: doğrulanır, yalnızca sahibi, yönetici ve teklif karşı tarafı görür', async (t) => {
  const f = await setup(t);
  fund(f.store, 'gonderici@gmail.com', OPENING);
  const upload = (data: string) => f.call('POST', '/api/me/avatar', { data }, f.driver);
  assert.equal((await upload(Buffer.from('<svg/>').toString('base64'))).status, 415);
  const saved = await upload(PIXEL);
  assert.ok(saved.body.avatar);
  const driverId = f.user('surucu').id;
  const path = `/api/users/${driverId}/avatar`;
  const stranger = await f.account('yabanci', ['sender']);
  const status = async (token?: string) => (await f.get(path, token)).status;
  assert.deepEqual([await status(f.driver), await status(f.admin), await status(f.sender), await status(stranger), await status()], [200, 200, 404, 404, 401]);

  const offer = (await f.offer()).body.id as string;
  assert.equal(await status(f.sender), 200);
  const view = await f.mine(offer, f.sender);
  assert.equal(view.counterpart.avatar, saved.body.avatar);
  assert.equal(JSON.stringify(view).includes(f.user('surucu').avatarId!), false);
  await f.decide(offer, f.driver, false);
  assert.equal(await status(f.sender), 404);
  assert.equal((await f.mine(offer, f.sender)).counterpart.avatar, undefined);

  const old = f.user('surucu').avatarId!;
  await upload(PIXEL);
  assert.equal(await f.blobs.get(old), null);
  const current = f.user('surucu').avatarId!;
  assert.equal((await f.call('POST', '/api/me/avatar/remove', {}, f.driver)).body.avatar, undefined);
  assert.equal(await f.blobs.get(current), null);
  await upload(PIXEL);
  const last = f.user('surucu').avatarId!;
  assert.equal((await f.erase(f.driver)).status, 200);
  assert.equal(await f.blobs.get(last), null);
});

test('ödeme bekleyen kabul, silme talebi, profil fotoğrafı ve sürücü başvurusu PostgreSQL’de korunur', async (t) => {
  const db = await PGlite.create({ extensions: { postgis } });
  t.after(() => db.close());
  const sql: Sql = {
    query: (text, params) => db.query(text, params),
    script: async (text) => void (await db.exec(text)),
    transaction: (work) => db.transaction(async (tx) => work({ query: (text, params) => tx.query(text, params) })),
  };
  const f = await setup(t, await createPostgresStore(sql));
  fund(f.store, 'gonderici@gmail.com');
  const offer = (await f.offer()).body.id as string;
  assert.equal((await f.decide(offer, f.driver)).status, 200);
  assert.equal((await f.call('POST', '/api/me/avatar', { data: PIXEL }, f.sender)).status, 200);
  assert.equal((await f.call('POST', '/api/driver-application', { identity: identityInput('gonderici', ['driver']) }, f.sender)).status, 200);
  await f.call('POST', '/api/account/deletion', { password: PASSWORD }, f.sender);
  await f.call('POST', '/api/account/deletion/withdraw', {}, f.sender);
  assert.equal((await f.call('POST', '/api/account/deletion', { password: PASSWORD, reason: 'deneme' }, f.sender)).status, 200);

  const again = await createPostgresStore(sql);
  const saved = again.data.users.find((u) => u.email === 'gonderici@gmail.com')!;
  assert.equal(saved.avatarId, f.user('gonderici').avatarId);
  assert.deepEqual(saved.driverApplication, f.user('gonderici').driverApplication);
  assert.equal(again.data.offers[0]!.driverAcceptedAt, f.row(offer).driverAcceptedAt);
  assert.deepEqual(again.data.deletions, f.store.data.deletions);
});
