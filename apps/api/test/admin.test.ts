import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from '../src/store.ts';
import { offerFlow } from './helpers.ts';

const NOTE = { note: 'destek talebi üzerine' };

async function setup(t: Parameters<typeof offerFlow>[0], realShipments = false) {
  const f = await offerFlow(t, realShipments, createStore());
  const admin = await f.account('yonetici', ['sender']);
  const idOf = (email: string) => f.store.data.users.find((u) => u.email === email)!.id;
  return { ...f, admin, idOf, driverId: idOf('surucu@gmail.com'), senderId: idOf('gonderici@gmail.com'), adminId: idOf('yonetici@gmail.com') };
}

test('yönetici uçları yalnızca yöneticiye açık', async (t) => {
  const f = await setup(t);
  const gets = ['/api/admin/overview', `/api/admin/users/${f.driverId}`, '/api/admin/offers', '/api/admin/ledger', '/api/admin/payments', '/api/admin/withdrawals', '/api/admin/finance'];
  for (const path of gets) assert.equal((await f.call('GET', path, undefined, f.driver)).status, 403, path);
  const posts = [
    `/api/admin/users/${f.senderId}/profile`,
    `/api/admin/users/${f.senderId}/balance`,
    `/api/admin/shipments/${f.shipmentId}/status`,
    `/api/admin/offers/${f.offerId}/cancel`,
  ];
  for (const path of posts) assert.equal((await f.call('POST', path, { ...NOTE, amount: 100, name: 'x' }, f.sender)).status, 403, path);
  for (const path of gets) assert.equal((await f.call('GET', path, undefined, f.admin)).status, 200, path);
});

test('özet ve kullanıcı ayrıntısı', async (t) => {
  const f = await setup(t);
  const overview = (await f.call('GET', '/api/admin/overview', undefined, f.admin)).body;
  assert.equal(overview.users.total, 3);
  assert.equal(overview.users.admins, 1);
  assert.equal(overview.shipments.matched, 1);
  assert.equal(overview.offers.accepted, 1);
  assert.equal(overview.provider.live, false);

  const detail = (await f.call('GET', `/api/admin/users/${f.driverId}`, undefined, f.admin)).body;
  assert.equal(detail.user.phone, '05000000000');
  assert.equal(detail.trips.length, 1);
  assert.equal(detail.offers[0].senderName, 'gonderici Deneme');
  assert.equal(detail.offers[0].delivery, undefined);
  assert.equal(detail.verification.status, 'approved');
  // Ayrıntı kimlik numarasını veya şifreli kaydı içermez.
  const text = JSON.stringify(detail);
  assert.equal(text.includes('sealed'), false);
  assert.equal(text.includes('fingerprint'), false);
  assert.equal((await f.call('GET', '/api/admin/users/yok', undefined, f.admin)).status, 404);
});

test('kullanıcı düzenleme: gerekçe zorunlu, yönetici hesabı ve yetki yükseltme kapalı', async (t) => {
  const f = await setup(t);
  const edit = (id: string, body: object) => f.call('POST', `/api/admin/users/${id}/profile`, body, f.admin);
  assert.equal((await edit(f.senderId, { name: 'Yeni Ad' })).status, 400);
  assert.equal((await edit(f.senderId, NOTE)).status, 400);
  assert.equal((await edit(f.adminId, { ...NOTE, name: 'Başka' })).status, 409);
  assert.equal((await edit(f.senderId, { ...NOTE, roles: ['sender', 'admin'] })).status, 400);
  assert.equal((await edit(f.senderId, { ...NOTE, email: 'yonetici@gmail.com' })).status, 409);
  assert.equal((await edit(f.senderId, { ...NOTE, email: 'surucu@gmail.com' })).status, 409);
  // Sürücü belgesi olmayan hesaba sürücü rolü verilemez.
  assert.equal((await edit(f.senderId, { ...NOTE, roles: ['sender', 'driver'] })).status, 409);

  const ok = await edit(f.senderId, { ...NOTE, name: 'Gönderici Yeni', phone: '05550000000', email: 'yeni@gmail.com' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.email, 'yeni@gmail.com');
  assert.ok(f.sent.includes('gonderici@gmail.com E-posta adresiniz değiştirildi'));
  assert.ok(f.sent.includes('yeni@gmail.com E-posta adresiniz değiştirildi'));
  const log = f.store.data.audit.find((a) => a.action === 'admin.user.update')!;
  assert.equal(log.note, 'destek talebi üzerine (değişen: ad, telefon, e-posta)');
  // Telefon / e-posta değerleri günlüğe yazılmaz.
  assert.equal(JSON.stringify(f.store.data.audit).includes('05550000000'), false);
});

test('rol kaldırılınca o rolün açık ilanları ve teklifleri kapanır', async (t) => {
  const f = await setup(t);
  const user = f.store.data.users.find((u) => u.id === f.driverId)!;
  user.roles.push('sender');
  const r = await f.call('POST', `/api/admin/users/${f.driverId}/profile`, { ...NOTE, roles: ['sender'] }, f.admin);
  assert.equal(r.status, 200);
  assert.equal(f.store.data.trips[0]!.status, 'cancelled');
  assert.equal(f.store.data.offers[0]!.status, 'cancelled');
  assert.equal(f.store.data.shipments[0]!.status, 'open');
});

test('sipariş durumu yalnızca tutarlı geçişlerle değişir', async (t) => {
  const f = await setup(t);
  const status = (status: string, note = NOTE.note) =>
    f.call('POST', `/api/admin/shipments/${f.shipmentId}/status`, { status, note }, f.admin);
  assert.equal((await status('open', '')).status, 400);
  assert.equal((await status('matched')).status, 400);
  // Gerçek gönderi kapalıyken teslim işaretlenmez.
  assert.equal((await status('delivered')).status, 409);

  f.sent.length = 0;
  assert.equal((await status('open')).body.status, 'open');
  assert.equal(f.store.data.offers[0]!.status, 'cancelled');
  assert.deepEqual(f.sent.sort(), ['gonderici@gmail.com Teklif iptal edildi', 'surucu@gmail.com Teklif iptal edildi']);
  assert.equal((await status('open')).status, 409);

  assert.equal((await status('cancelled')).body.status, 'cancelled');
  assert.equal((await status('cancelled')).status, 409);
  const audit = f.store.data.audit.filter((a) => a.action.startsWith('admin.shipment.'));
  assert.deepEqual(audit.map((a) => [a.action, a.note]), [
    ['admin.shipment.open', NOTE.note],
    ['admin.shipment.cancelled', NOTE.note],
  ]);
  // Teslim edilmiş gönderi son durumdur.
  f.store.data.shipments[0]!.status = 'delivered';
  assert.equal((await status('open')).status, 409);
  assert.equal((await status('cancelled')).status, 409);
});

test('gerçek gönderi açıkken yönetici teslim edildi işaretler; teklif iptali gönderiyi açar', async (t) => {
  const f = await setup(t, true);
  const r = await f.call('POST', `/api/admin/shipments/${f.shipmentId}/status`, { status: 'delivered', ...NOTE }, f.admin);
  assert.equal(r.body.status, 'delivered');
  assert.equal(f.store.data.offers[0]!.status, 'delivered');
  assert.ok(f.store.data.offers[0]!.delivery?.deliveredAt);
  assert.equal((await f.call('POST', `/api/admin/offers/${f.offerId}/cancel`, NOTE, f.admin)).status, 409);

  const g = await setup(t);
  assert.equal((await g.call('POST', `/api/admin/offers/${g.offerId}/cancel`, {}, g.admin)).status, 400);
  assert.equal((await g.call('POST', `/api/admin/offers/${g.offerId}/cancel`, NOTE, g.admin)).body.status, 'cancelled');
  assert.equal(g.store.data.shipments[0]!.status, 'open');
  assert.equal((await g.call('POST', `/api/admin/trips/${g.tripId}/cancel`, {}, g.admin)).status, 400);
  assert.equal((await g.call('POST', `/api/admin/trips/${g.tripId}/cancel`, NOTE, g.admin)).body.status, 'cancelled');
});

test('yolculuk durumu: tamamlama ve yeniden açma yalnızca tutarlıysa', async (t) => {
  const f = await setup(t);
  const status = (value: string, note = NOTE.note) =>
    f.call('POST', `/api/admin/trips/${f.tripId}/status`, { status: value, note }, f.admin);
  assert.equal((await f.call('POST', `/api/admin/trips/${f.tripId}/status`, { status: 'cancelled', ...NOTE }, f.driver)).status, 403);
  assert.equal((await status('cancelled', '')).status, 400);
  // Çıkış zamanı gelmedi.
  assert.equal((await status('completed')).status, 409);
  const trip = f.store.data.trips[0]!;
  const departAt = trip.departAt;
  trip.departAt = new Date(Date.now() - 3_600_000).toISOString();
  // Teslim bekleyen kabul var.
  assert.equal((await status('completed')).status, 409);
  await f.call('POST', `/api/admin/offers/${f.offerId}/cancel`, NOTE, f.admin);
  assert.equal((await status('completed')).body.status, 'completed');
  assert.equal((await status('active')).status, 409);
  assert.equal((await status('cancelled')).status, 409);

  trip.status = 'cancelled';
  assert.equal((await status('active')).status, 409);
  trip.departAt = departAt;
  assert.equal((await status('active')).body.status, 'active');
  assert.ok(f.store.data.audit.some((a) => a.action === 'admin.trip.active' && a.note === NOTE.note));
});

test('iptal edilen gönderi yalnızca uygun göndericide ve alım aralığı geçmemişse yeniden açılır', async (t) => {
  const f = await setup(t);
  const status = (value: string) => f.call('POST', `/api/admin/shipments/${f.shipmentId}/status`, { status: value, ...NOTE }, f.admin);
  await status('cancelled');
  const sender = f.store.data.users.find((u) => u.id === f.senderId)!;
  sender.suspended = true;
  assert.equal((await status('open')).status, 409);
  sender.suspended = false;
  const shipment = f.store.data.shipments[0]!;
  const pickupTo = shipment.pickupTo;
  shipment.pickupTo = new Date(Date.now() - 1000).toISOString();
  assert.equal((await status('open')).status, 409);
  shipment.pickupTo = pickupTo;
  assert.equal((await status('open')).body.status, 'open');
});

test('e-posta değişince oturum ve eski sıfırlama kodu düşer; doğrulanmamış hesap onaylanamaz', async (t) => {
  const f = await setup(t);
  await f.call('POST', '/api/auth/forgot', { email: 'gonderici@gmail.com' });
  const sender = f.store.data.users.find((u) => u.id === f.senderId)!;
  assert.ok(sender.reset);
  const edit = (body: object) => f.call('POST', `/api/admin/users/${f.senderId}/profile`, { ...NOTE, ...body }, f.admin);
  assert.equal((await edit({ email: 'tasindi@gmail.com' })).status, 200);
  assert.equal(sender.reset, undefined);
  assert.equal((await f.call('GET', '/api/me', undefined, f.sender)).status, 401);

  sender.verified = false;
  sender.identity!.status = 'pending';
  assert.equal((await edit({ email: 'baska@gmail.com' })).status, 409);
  const approve = await f.call('POST', `/api/admin/users/${f.senderId}/verification`, { approve: true, submittedAt: sender.identity!.submittedAt }, f.admin);
  assert.equal(approve.status, 409);
  assert.equal((await f.call('GET', `/api/admin/users/${f.senderId}`, undefined, f.admin)).body.verification, null);
});
