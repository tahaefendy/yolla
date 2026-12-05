// Ücret blokesi, teslimat kanıtı, puan, ara durak, araç profili, alarm, takip ve bildirimler.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { city, quoteFee, estimateRouting } from '@yolla/core';
import { sha256 } from '../src/security.ts';
import { createWallet } from '../src/wallet.ts';
import { drain, fund, inHours, offerFlow, OPENING, PIXEL } from './helpers.ts';

const NOTE = { note: 'deneme gerekçesi' };
const password = 'deneme-parolasi-123';

async function setup(t: TestContext, realShipments: boolean) {
  const f = await offerFlow(t, realShipments);
  const admin = await f.account('yonetici', ['sender']);
  const user = (name: string) => f.store.data.users.find((u) => u.email === `${name}@gmail.com`)!;
  const balance = (name: string) => createWallet(f.store.data).balance(user(name).id);
  const issues = () => createWallet(f.store.data).audit();
  const offer = () => f.store.data.offers.find((o) => o.id === f.offerId)!;
  const shipment = () => f.store.data.shipments.find((s) => s.id === f.shipmentId)!;
  const op = (path: string, body: object, token: string) => f.call('POST', `/api/offers/${f.offerId}/${path}`, body, token);
  const code = () => offer().delivery!.code;
  const mine = async (token: string) => (await f.call('GET', '/api/offers', undefined, token)).body.find((o: any) => o.id === f.offerId);
  const notes = async (token: string) => (await f.call('GET', '/api/notifications', undefined, token)).body;
  return { ...f, admin, user, balance, issues, offer, shipment, op, code, mine, notes, fee: offer().escrow!.amount };
}

/** Arka planda yazılan bildirim için bekler. */
async function eventually(check: () => boolean) {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(check(), 'beklenen olmadı');
}

test('ücret sunucuda hesaplanır; kabulde bloke edilir, gönderici iptalinde tamamı döner', async (t) => {
  const f = await setup(t, false);
  const [leg] = await estimateRouting().legs([city('Bolu'), city('Erzincan')]);
  const expected = quoteFee(leg!.distanceKm, 3, 10);
  assert.deepEqual(f.shipment().fee, expected);
  const quote = await f.call('POST', '/api/quote', { pickup: city('Bolu'), dropoff: city('Erzincan'), weightKg: 3, volumeLiters: 10 }, f.sender);
  assert.deepEqual(quote.body, expected);
  assert.equal((await f.call('POST', '/api/quote', { pickup: city('Bolu'), dropoff: city('Erzincan'), weightKg: 3, volumeLiters: 10 })).status, 401);
  // İstemcinin gönderdiği tutar kullanılmaz.
  const forged = await f.call('POST', '/api/shipments', { ...f.shipmentInput, fee: { amount: 1 } }, f.sender);
  assert.equal(forged.body.fee.amount, expected.amount);

  assert.equal(f.fee, expected.amount);
  assert.equal(f.balance('gonderici'), OPENING - f.fee);
  const wallet = (await f.call('GET', '/api/wallet', undefined, f.sender)).body;
  assert.equal(wallet.escrow, f.fee);
  assert.equal((await f.mine(f.driver)).escrow.status, 'held');

  await f.call('POST', `/api/shipments/${f.shipmentId}/cancel`, {}, f.sender);
  assert.equal(f.balance('gonderici'), OPENING);
  assert.equal(f.offer().escrow!.status, 'refunded');
  assert.equal(f.balance('surucu'), 0);
  assert.deepEqual(f.issues(), []);
  assert.equal(f.offer().lateCancelAt, undefined);
});

test('yetersiz bakiyede kabul olmaz, göndericiye bir kez bildirilir; eşzamanlı iki kabul bakiyeyi aşamaz', async (t) => {
  const f = await setup(t, false);
  await f.op('refuse', {}, f.driver);
  const make = async () => {
    const s = await f.call('POST', '/api/shipments', f.shipmentInput, f.sender);
    return (await f.call('POST', `/api/shipments/${s.body.id}/offers`, { tripId: f.tripId }, f.sender)).body.id as string;
  };
  const [a, b] = [await make(), await make()];
  for (const id of [a, b]) assert.equal((await f.call('POST', `/api/offers/${id}/decision`, { accept: true }, f.driver)).status, 200);
  drain(f.store, 'gonderici@gmail.com');
  const accept = (id: string) => f.call('POST', `/api/offers/${id}/decision`, { accept: true }, f.sender);
  const sentBefore = f.sent.length;
  const poor = await accept(a);
  assert.equal(poor.status, 409);
  assert.match(poor.body.error, /Bakiyeniz/);
  await accept(a);
  const warnings = (await f.notes(f.sender)).items.filter((n: any) => n.title.startsWith('Bakiyeniz yetersiz'));
  assert.equal(warnings.length, 1);
  // Bu bildirim yalnızca uygulama içidir.
  assert.equal(f.sent.length, sentBefore);
  assert.equal(f.store.data.offers.find((o) => o.id === a)!.status, 'pending');
  assert.equal(f.store.data.offers.find((o) => o.id === a)!.escrow, undefined);

  fund(f.store, 'gonderici@gmail.com', f.fee + 100);
  const both = await Promise.all([accept(a), accept(b), accept(a)]);
  assert.equal(both.filter((r) => r.status === 200).length, 1);
  assert.equal(f.balance('gonderici'), 100);
  assert.deepEqual(f.issues(), []);
});

test('ücreti olmayan eski gönderi blokesiz kabul edilir', async (t) => {
  const f = await setup(t, true);
  await f.op('refuse', {}, f.driver);
  const s = await f.call('POST', '/api/shipments', f.shipmentInput, f.sender);
  delete f.store.data.shipments.find((x) => x.id === s.body.id)!.fee;
  drain(f.store, 'gonderici@gmail.com');
  const o = await f.call('POST', `/api/shipments/${s.body.id}/offers`, { tripId: f.tripId }, f.sender);
  const accepted = await f.call('POST', `/api/offers/${o.body.id}/decision`, { accept: true }, f.driver);
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.equal(accepted.body.escrow, undefined);
  assert.equal((await f.call('POST', `/api/offers/${o.body.id}/pickup`, { data: PIXEL }, f.driver)).status, 200);
  const code = f.store.data.offers.find((x) => x.id === o.body.id)!.delivery!.code;
  assert.equal((await f.call('POST', `/api/offers/${o.body.id}/deliver`, { code, data: PIXEL }, f.driver)).status, 200);
  assert.equal(f.balance('surucu'), 0);
  assert.deepEqual(f.issues(), []);
});

test('son dakika iptali yalnızca güven puanını etkiler; iade tamdır', async (t) => {
  const f = await setup(t, false);
  const trust = async () => (await f.call('GET', '/api/me/trust', undefined, f.driver)).body.driver;
  const before = await trust();
  f.offer().match.pickupAt = inHours(3);
  assert.equal((await f.call('POST', `/api/trips/${f.tripId}/cancel`, {}, f.driver)).status, 200);
  assert.equal(f.balance('gonderici'), OPENING);
  assert.ok(f.offer().lateCancelAt);
  const after = await trust();
  assert.equal(after.lateCancels, 1);
  assert.equal(after.score, before.score - 10);
  assert.deepEqual(f.issues(), []);
  // Gönderici bu bayrağı görmez; yalnızca sürücünün güven özetinde sayı olarak görür.
  assert.equal((await f.mine(f.sender)).lateCancel, undefined);
  assert.equal((await f.mine(f.sender)).counterpart.trust.lateCancels, 1);
});

test('gönderi kapalıyken teslim alma, konum ve takip bağlantısı açılmaz', async (t) => {
  const f = await setup(t, false);
  assert.equal((await f.op('pickup', { data: PIXEL }, f.driver)).status, 403);
  assert.equal((await f.op('deliver', { code: '000000', data: PIXEL }, f.driver)).status, 403);
  assert.equal((await f.op('tracking', { share: true, consent: true }, f.driver)).status, 403);
  assert.equal((await f.op('location', { lat: 40, lon: 33 }, f.driver)).status, 403);
  assert.equal((await f.op('share-link', {}, f.sender)).status, 403);
  assert.equal((await f.op('rating', { score: 5 }, f.sender)).status, 409);
  assert.equal((await f.call('POST', '/api/track', { token: 'x' })).status, 404);
  const resolve = (action: string) => f.call('POST', `/api/admin/offers/${f.offerId}/escrow`, { ...NOTE, action }, f.admin);
  assert.equal((await resolve('payout')).status, 409);
  // Denemede de yönetici blokeyi iade ile çözebilir.
  assert.equal((await resolve('refund')).status, 200);
  assert.equal(f.balance('gonderici'), OPENING);
  assert.equal((await resolve('refund')).status, 409);
  assert.deepEqual(f.issues(), []);
});

test('alım ve teslim fotoğraflı; teslimde bloke bir kez sürücüye geçer; kanıtı yalnızca taraflar ve yönetici görür', async (t) => {
  const f = await setup(t, true);
  const stranger = await f.account('yabanci', ['sender', 'driver']);
  assert.equal((await f.op('pickup', { data: PIXEL }, f.sender)).status, 403);
  assert.equal((await f.op('pickup', { data: PIXEL }, stranger)).status, 404);
  assert.equal((await f.op('pickup', { data: Buffer.from('metin').toString('base64') }, f.driver)).status, 415);
  const picks = await Promise.all([f.op('pickup', { data: PIXEL }, f.driver), f.op('pickup', { data: PIXEL }, f.driver)]);
  assert.deepEqual(picks.map((r) => r.status).sort(), [200, 409]);

  // Geçersiz fotoğraf kod denemesi harcamaz.
  assert.equal((await f.op('deliver', { code: f.code() }, f.driver)).status, 400);
  assert.equal(f.offer().delivery!.attempts, 0);
  const code = f.code();
  const done = await Promise.all([f.op('deliver', { code, data: PIXEL }, f.driver), f.op('deliver', { code, data: PIXEL }, f.driver)]);
  assert.deepEqual(done.map((r) => r.status).sort(), [200, 409]);
  assert.equal(f.balance('surucu'), f.fee);
  assert.equal(f.balance('gonderici'), OPENING - f.fee);
  assert.equal(f.store.data.ledger.filter((e) => e.kind === 'fee_payout').length, 1);
  assert.deepEqual(f.issues(), []);
  assert.equal((await f.call('POST', `/api/admin/offers/${f.offerId}/escrow`, { ...NOTE, action: 'refund' }, f.admin)).status, 409);

  const proof = async (kind: string, token?: string) =>
    (await fetch(`${f.base}/api/offers/${f.offerId}/proofs/${kind}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })).status;
  for (const kind of ['pickup', 'delivery']) {
    assert.deepEqual([await proof(kind, f.driver), await proof(kind, f.sender), await proof(kind, f.admin)], [200, 200, 200]);
    assert.deepEqual([await proof(kind, stranger), await proof(kind)], [404, 401]);
  }
  assert.ok(f.store.data.audit.some((a) => a.action === 'admin.proof.view'));
  // Fotoğraf kimliği yanıtlarda yer almaz.
  const photoId = f.offer().proofs!.pickup!.photoId;
  const admin = (await f.call('GET', '/api/admin/offers', undefined, f.admin)).body;
  assert.equal(JSON.stringify([await f.mine(f.sender), admin]).includes(photoId), false);
});

test('teslim alındıktan sonra iptal yalnızca yöneticide; askıda bloke kalır, yönetici iade eder', async (t) => {
  const f = await setup(t, true);
  await f.op('pickup', { data: PIXEL }, f.driver);
  assert.equal((await f.call('POST', `/api/shipments/${f.shipmentId}/cancel`, {}, f.sender)).status, 409);
  assert.equal((await f.op('refuse', {}, f.driver)).status, 409);
  assert.equal((await f.call('POST', `/api/trips/${f.tripId}/cancel`, {}, f.driver)).status, 409);
  assert.equal((await f.call('POST', `/api/trips/${f.tripId}/stops`, { stops: [] }, f.driver)).status, 409);
  for (const token of [f.sender, f.driver]) {
    assert.match((await f.erase(token)).body.error, /Süren bir taşıma/);
  }
  const admin = (path: string, body: object) => f.call('POST', `/api/admin/${path}`, { ...NOTE, ...body }, f.admin);
  assert.equal((await admin(`shipments/${f.shipmentId}/status`, { status: 'open' })).status, 409);
  assert.equal((await admin(`users/${f.user('surucu').id}/profile`, { roles: ['sender'] })).status, 409);

  await admin(`users/${f.user('surucu').id}/suspension`, { suspended: true });
  assert.equal(f.offer().status, 'accepted');
  assert.equal(f.offer().escrow!.status, 'held');

  assert.equal((await admin(`offers/${f.offerId}/escrow`, { action: 'baska' })).status, 400);
  assert.equal((await f.call('POST', `/api/admin/offers/${f.offerId}/escrow`, { action: 'refund', ...NOTE }, f.sender)).status, 403);
  assert.equal((await admin(`offers/${f.offerId}/cancel`, {})).status, 200);
  assert.equal(f.offer().status, 'cancelled');
  // Paket sürücüdeydi: gönderi kendiliğinden yeniden eşleşmeye açılmaz.
  assert.equal(f.shipment().status, 'cancelled');
  assert.equal(f.balance('gonderici'), OPENING);
  assert.deepEqual(f.issues(), []);
});

test('yönetici blokeyi sürücüye geçirebilir; taraf olan yönetici çözemez', async (t) => {
  const f = await setup(t, true);
  const resolve = (token: string) => f.call('POST', `/api/admin/offers/${f.offerId}/escrow`, { ...NOTE, action: 'payout' }, token);
  f.user('surucu').roles.push('admin');
  assert.equal((await resolve(f.driver)).status, 403);
  assert.equal((await f.call('POST', `/api/admin/shipments/${f.shipmentId}/status`, { ...NOTE, status: 'delivered' }, f.driver)).status, 403);
  assert.equal((await resolve(f.admin)).status, 200);
  assert.equal(f.balance('surucu'), f.fee);
  assert.equal(f.offer().status, 'delivered');
  assert.equal(f.offer().escrow!.closedBy, f.user('yonetici').id);
  assert.ok(f.store.data.audit.some((a) => a.action === 'admin.escrow.payout' && a.note === NOTE.note));
  assert.deepEqual(f.issues(), []);
  // Taraflara yöneticinin hesap kimliği gitmez.
  assert.equal(JSON.stringify(await f.mine(f.sender)).includes(f.user('yonetici').id), false);
});

test('puanlama teslimden sonra bir kez; yönetici yorumu gizler', async (t) => {
  const f = await setup(t, true);
  assert.equal((await f.op('rating', { score: 5 }, f.sender)).status, 409);
  await f.op('pickup', { data: PIXEL }, f.driver);
  await f.op('deliver', { code: f.code(), data: PIXEL }, f.driver);
  const stranger = await f.account('yabanci', ['sender']);
  assert.equal((await f.op('rating', { score: 5 }, stranger)).status, 404);
  for (const score of [0, 6, 2.5, '5']) assert.equal((await f.op('rating', { score }, f.sender)).status, 400, String(score));
  assert.equal((await f.op('rating', { score: 4, comment: 'x'.repeat(501) }, f.sender)).status, 400);
  assert.equal((await f.op('rating', { score: 4, comment: 'kaba davrandı' }, f.sender)).status, 200);
  assert.equal((await f.op('rating', { score: 1 }, f.sender)).status, 409);
  assert.equal((await f.op('rating', { score: 5, comment: '' }, f.driver)).status, 200);
  assert.equal((await f.mine(f.driver)).theirRating.comment, 'kaba davrandı');
  assert.equal((await f.mine(f.driver)).counterpart.trust.rating, 5);

  const [first] = (await f.call('GET', '/api/admin/ratings', undefined, f.admin)).body.filter((r: any) => r.comment);
  const hide = (token: string, body: object) => f.call('POST', `/api/admin/ratings/${first.id}/visibility`, body, token);
  assert.equal((await hide(f.driver, { hidden: true, ...NOTE })).status, 403);
  assert.equal((await hide(f.admin, { hidden: true })).status, 400);
  assert.equal((await hide(f.admin, { hidden: true, ...NOTE })).status, 200);
  const seen = await f.mine(f.driver);
  assert.equal(seen.theirRating.comment, undefined);
  assert.equal(seen.theirRating.score, 4);
  assert.equal((await f.mine(f.sender)).myRating.hidden, true);
  const trust = (await f.mine(f.sender)).counterpart.trust;
  assert.deepEqual([trust.rating, trust.deliveries, trust.comments], [4, 1, []]);
  assert.ok(f.store.data.audit.some((a) => a.action === 'admin.rating.hide'));
  assert.equal((await hide(f.admin, { hidden: false, ...NOTE })).status, 200);
});

test('ara durak eklenir ve eşleştirmeye girer; kabul edilen gönderiyi bozan durak reddedilir', async (t) => {
  const f = await setup(t, false);
  const stops = (list: object[], token = f.driver) => f.call('POST', `/api/trips/${f.tripId}/stops`, { stops: list }, token);
  const far = [
    { lat: 38.42, lon: 27.14, label: 'İzmir' },
    { lat: 36.89, lon: 30.71, label: 'Antalya' },
  ];
  const broken = await stops([...far, city('Bolu'), city('Erzincan')]);
  assert.equal(broken.status, 409, JSON.stringify(broken.body));
  assert.equal(f.store.data.trips[0]!.stops.length, 2);
  assert.equal((await stops([], f.sender)).status, 403);
  const other = await f.account('diger', ['driver']);
  assert.equal((await stops([], other)).status, 404);
  assert.equal((await stops(Array.from({ length: 6 }, () => city('Bolu')))).status, 400);

  const ankara = { lat: 39.93, lon: 32.86, label: 'Ankara' };
  const shipment = await f.call('POST', '/api/shipments', { ...f.shipmentInput, pickup: ankara }, f.sender);
  const matches = async () => (await f.call('GET', `/api/shipments/${shipment.body.id}/matches`, undefined, f.sender)).body;
  assert.equal((await matches()).length, 0);
  const added = await stops([city('Bolu'), ankara, city('Erzincan')]);
  assert.equal(added.status, 200, JSON.stringify(added.body));
  assert.equal((await matches())[0].trip.stops.length, 3);
  assert.ok((await f.notes(f.sender)).items.some((n: any) => n.title === 'Sürücünün güzergâhı güncellendi'));
});

test('araç profili kapasiteyi sınırlar', async (t) => {
  const f = await setup(t, false);
  const vehicle = (body: object, token = f.driver) => f.call('POST', '/api/vehicle', body, token);
  assert.equal((await vehicle({ type: 'sedan', capacityKg: 10, capacityLiters: 50 }, f.sender)).status, 403);
  assert.equal((await vehicle({ type: 'tir', capacityKg: 10, capacityLiters: 50 })).status, 400);
  assert.equal((await vehicle({ type: 'motorcycle', capacityKg: 16, capacityLiters: 50 })).status, 400);
  // Kabul edilmiş 3 kg / 10 L yükten küçük kapasite olmaz.
  assert.equal((await vehicle({ type: 'motorcycle', capacityKg: 2, capacityLiters: 50 })).status, 409);
  assert.equal((await vehicle({ type: 'motorcycle', capacityKg: 5, capacityLiters: 20 })).body.vehicle.type, 'motorcycle');
  const shipment = await f.call('POST', '/api/shipments', f.shipmentInput, f.sender);
  const matches = await f.call('GET', `/api/shipments/${shipment.body.id}/matches`, undefined, f.sender);
  // Yolculuk 20 kg ile açılmıştı; araç 5 kg olunca kalan 2 kg yetmez.
  assert.deepEqual(matches.body, []);
  const trip = { origin: city('Bolu'), destination: city('Erzurum'), departAt: inHours(30), capacityKg: 6, capacityLiters: 20, maxDetourKm: 10 };
  assert.equal((await f.call('POST', '/api/trips', trip, f.driver)).status, 400);
});

test('güzergâh alarmı yalnızca uyan yeni ilanda uygulama içi bildirim yazar', async (t) => {
  const f = await setup(t, false);
  const alarm = (token: string, body: object) => f.call('POST', '/api/alarms', body, token);
  assert.equal((await alarm(f.sender, { kind: 'shipments', from: city('Bolu'), to: city('Erzincan'), maxDetourKm: 20 })).status, 403);
  const wanted = await alarm(f.sender, { kind: 'trips', from: city('Bolu'), to: city('Erzincan') });
  assert.equal(wanted.status, 200);
  await alarm(f.sender, { kind: 'trips', from: city('Erzincan'), to: city('Bolu') });
  await alarm(f.driver, { kind: 'shipments', from: city('İstanbul'), to: city('Erzurum'), maxDetourKm: 20 });
  const other = await f.account('diger', ['driver']);
  assert.equal((await f.call('POST', `/api/alarms/${wanted.body.id}/remove`, {}, other)).status, 404);
  const sentBefore = f.sent.length;
  await f.call('POST', '/api/trips', { origin: city('İstanbul'), destination: city('Erzurum'), stops: [city('Bolu'), city('Erzincan')], departAt: inHours(30), capacityKg: 10, capacityLiters: 50, maxDetourKm: 20 }, other);
  const count = (name: string, title: string) => f.store.data.notifications.filter((n) => n.userId === f.user(name).id && n.title === title).length;
  await eventually(() => count('gonderici', 'Güzergâhınıza uygun yeni yolculuk') === 1);
  await f.call('POST', '/api/shipments', f.shipmentInput, f.sender);
  await eventually(() => count('surucu', 'Güzergâhınıza uygun yeni gönderi ilanı') === 1);
  // Ters yöndeki alarm tetiklenmedi; e-posta gitmedi.
  assert.equal(count('gonderici', 'Güzergâhınıza uygun yeni yolculuk'), 1);
  assert.equal(f.sent.length, sentBefore);
  for (let i = 0; i < 3; i++) await alarm(f.sender, { kind: 'trips', from: city('Bolu'), to: city('Erzincan') });
  assert.equal((await alarm(f.sender, { kind: 'trips', from: city('Bolu'), to: city('Erzincan') })).status, 409);
});

test('konum yalnızca taşırken ve izinle; takip bağlantısı süreli, iptal edilebilir ve kişisel veri içermez', async (t) => {
  const f = await setup(t, true);
  const track = (token: string) => f.call('POST', '/api/track', { token });
  const link = async () => ((await f.op('share-link', {}, f.sender)).body.path as string).split('#')[1]!;
  assert.equal((await f.op('share-link', {}, f.driver)).status, 403);
  const early = await link();
  assert.equal((await track(early)).body.stage, 'waiting');
  assert.equal((await f.op('tracking', { share: true, consent: true }, f.driver)).status, 409);

  await f.op('pickup', { data: PIXEL }, f.driver);
  assert.equal((await f.op('tracking', { share: true }, f.driver)).status, 400);
  assert.equal((await f.op('location', { lat: 40.5, lon: 33.1 }, f.driver)).status, 409);
  assert.equal((await f.op('tracking', { share: true, consent: true }, f.sender)).status, 403);
  assert.equal((await f.op('tracking', { share: true, consent: true }, f.driver)).status, 200);
  assert.equal((await f.op('location', { lat: 40.512345, lon: 33.198765 }, f.driver)).status, 200);
  assert.equal((await f.mine(f.sender)).tracking.position.lat, 40.512345);

  const token = await link();
  assert.equal((await track(early)).status, 404);
  assert.equal(f.offer().shareLink!.tokenHash, sha256(token));
  assert.equal(JSON.stringify(f.store.data).includes(token), false);
  const view = (await track(token)).body;
  assert.deepEqual(Object.keys(view).sort(), ['expiresAt', 'position', 'sharing', 'stage']);
  assert.deepEqual([view.position.lat, view.position.lon], [40.512, 33.199]);
  const admin = (await f.call('GET', '/api/admin/offers', undefined, f.admin)).body[0];
  assert.ok(admin.tracking.position && admin.shareLink && !admin.shareLink.tokenHash);
  assert.equal(JSON.stringify(admin).includes(f.offer().shareLink!.tokenHash), false);

  // Bayat konum gösterilmez; süresi dolan bağlantı açılmaz.
  f.offer().tracking!.position!.at = inHours(-1);
  assert.equal((await track(token)).body.position, undefined);
  f.offer().shareLink!.expiresAt = inHours(-1);
  assert.equal((await track(token)).status, 404);

  const second = await link();
  await f.op('share-link/revoke', {}, f.sender);
  assert.equal((await track(second)).status, 404);

  const third = await link();
  const revoke = (user: string) => f.call('POST', `/api/admin/offers/${f.offerId}/tracking/revoke`, NOTE, user);
  assert.equal((await revoke(f.sender)).status, 403);
  assert.equal((await revoke(f.admin)).status, 200);
  assert.equal((await track(third)).status, 404);
  assert.equal(f.offer().tracking, undefined);

  await f.op('tracking', { share: true, consent: true }, f.driver);
  await f.op('location', { lat: 40, lon: 34 }, f.driver);
  const last = await link();
  await f.op('deliver', { code: f.code(), data: PIXEL }, f.driver);
  assert.equal(f.offer().tracking, undefined);
  const delivered = (await track(last)).body;
  assert.deepEqual([delivered.stage, delivered.position], ['delivered', undefined]);
  assert.equal((await f.op('location', { lat: 40, lon: 34 }, f.driver)).status, 409);
  f.offer().delivery!.deliveredAt = inHours(-25);
  assert.equal((await track(last)).status, 404);
});

test('bildirimler yalnızca sahibine; okundu işareti; riskli ilan günlüğe düşer', async (t) => {
  const f = await setup(t, false);
  const driver = await f.notes(f.driver);
  assert.ok(driver.unread >= 1);
  assert.ok(driver.items.some((n: any) => n.title === 'Yeni teklif'));
  const other = await f.account('diger', ['sender']);
  assert.equal((await f.notes(other)).items.length, 0);
  await f.call('POST', '/api/notifications/read', { id: driver.items[0].id }, other);
  assert.equal((await f.notes(f.driver)).unread, driver.unread);
  assert.equal((await f.call('POST', '/api/notifications/read', {}, f.driver)).body.unread, 0);
  assert.equal((await f.call('GET', '/api/notifications')).status, 401);

  await f.call('POST', '/api/shipments', { ...f.shipmentInput, description: 'tiner ve boya' }, f.sender);
  assert.ok(f.store.data.audit.some((a) => a.action === 'shipment.risk' && a.note === 'Yanıcı madde ve gaz'));
});
