import assert from 'node:assert/strict';
import { test } from 'node:test';
import { offerFlow, PIXEL, start } from './helpers.ts';

test('gönderi kapalıyken kabul sonrası iletişim ve teslim açılmaz', async (t) => {
  const f = await offerFlow(t, false);
  assert.equal(f.accepted.body.counterpart.phone, undefined);
  const mine = await f.call('GET', '/api/offers', undefined, f.sender);
  assert.equal(mine.body[0].deliveryCode, undefined);
  const deliver = await f.call('POST', `/api/offers/${f.offerId}/deliver`, { code: '000000' }, f.driver);
  assert.equal(deliver.status, 403);
});

test('gönderi açıkken teslim kodu yalnızca göndericiye görünür ve teslimi onaylar', async (t) => {
  const f = await offerFlow(t, true);
  assert.equal(f.accepted.body.counterpart.phone, '05000000000');
  assert.equal(f.accepted.body.deliveryCode, undefined);
  const code = (await f.call('GET', '/api/offers', undefined, f.sender)).body[0].deliveryCode as string;
  const wrong = code === '000000' ? '111111' : '000000';
  const deliver = (body: object) => f.call('POST', `/api/offers/${f.offerId}/deliver`, body, f.driver);
  // Alım fotoğrafı olmadan teslim onaylanmaz.
  assert.equal((await deliver({ code, data: PIXEL })).status, 409);
  assert.equal((await f.call('POST', `/api/offers/${f.offerId}/pickup`, { data: PIXEL }, f.driver)).status, 200);
  assert.equal((await deliver({ code: wrong, data: PIXEL })).status, 400);
  const done = await deliver({ code, data: PIXEL });
  assert.equal(done.body.status, 'delivered');
});

test('başkasının kaydına erişilemez, yönetici uçları korunur', async (t) => {
  const f = await offerFlow(t, false);
  const other = await f.account('yabanci', ['sender', 'driver']);
  assert.equal((await f.call('GET', `/api/shipments/${f.shipmentId}/matches`, undefined, other)).status, 404);
  assert.equal((await f.call('POST', `/api/offers/${f.offerId}/refuse`, {}, other)).status, 404);
  assert.equal((await f.call('GET', '/api/admin/audit', undefined, other)).status, 403);
  assert.equal((await f.call('GET', '/api/offers')).status, 401);
  const admin = await f.account('yonetici', ['sender']);
  assert.equal((await f.call('GET', '/api/admin/audit', undefined, admin)).status, 200);
});

test('engelleme sonraki eşleşmeleri gizler', async (t) => {
  const f = await offerFlow(t, false);
  await f.call('POST', `/api/offers/${f.offerId}/refuse`, {}, f.driver);
  await f.call('POST', `/api/offers/${f.offerId}/block`, {}, f.driver);
  const matches = await f.call('GET', `/api/shipments/${f.shipmentId}/matches`, undefined, f.sender);
  assert.deepEqual(matches.body, []);
});

test('yönetici askıya alınca oturum düşer, teklif kapanır, gönderi yeniden açılır', async (t) => {
  const f = await offerFlow(t, false);
  const admin = await f.account('yonetici', ['sender']);
  const users = (await f.call('GET', '/api/admin/users', undefined, admin)).body as { id: string; name: string }[];
  const id = (name: string) => users.find((u) => u.name === name)!.id;

  assert.equal((await f.call('POST', `/api/admin/users/${id('surucu Deneme')}/suspension`, { suspended: true }, f.sender)).status, 403);
  assert.equal((await f.call('POST', `/api/admin/users/${id('yonetici Deneme')}/suspension`, { suspended: true }, admin)).status, 409);
  assert.equal((await f.call('POST', `/api/admin/users/${id('surucu Deneme')}/suspension`, { suspended: true }, admin)).status, 400);
  assert.equal((await f.call('POST', `/api/admin/users/${id('surucu Deneme')}/suspension`, { suspended: true, note: 'şikayet incelemesi' }, admin)).status, 200);

  assert.equal((await f.call('GET', '/api/offers', undefined, f.driver)).status, 401);
  const login = { email: 'surucu@gmail.com', password: 'deneme-parolasi-123' };
  assert.equal((await f.call('POST', '/api/auth/login', login)).status, 403);
  assert.equal((await f.call('GET', '/api/offers', undefined, f.sender)).body[0].status, 'cancelled');
  assert.equal((await f.call('GET', '/api/shipments/mine', undefined, f.sender)).body[0].status, 'open');
  assert.deepEqual((await f.call('GET', `/api/shipments/${f.shipmentId}/matches`, undefined, f.sender)).body, []);

  await f.call('POST', `/api/admin/users/${id('surucu Deneme')}/suspension`, { suspended: false, note: 'inceleme bitti' }, admin);
  assert.equal((await f.call('POST', '/api/auth/login', login)).status, 200);
});

test('yönetici ilanı kapatır ve şikayeti notla sonuçlandırır', async (t) => {
  const f = await offerFlow(t, false);
  const admin = await f.account('yonetici', ['sender']);
  await f.call('POST', `/api/offers/${f.offerId}/complaints`, { text: 'deneme' }, f.sender);
  const [complaint] = (await f.call('GET', '/api/admin/complaints', undefined, admin)).body;
  assert.equal(complaint.againstName, 'surucu Deneme');
  const path = `/api/admin/complaints/${complaint.id}/resolve`;
  assert.equal((await f.call('POST', path, {}, admin)).status, 400);
  assert.equal((await f.call('POST', path, { note: 'incelendi' }, admin)).status, 200);
  assert.equal((await f.call('POST', path, { note: 'tekrar' }, admin)).status, 409);

  const cancel = `/api/admin/shipments/${f.shipmentId}/cancel`;
  assert.equal((await f.call('POST', cancel, {}, admin)).status, 400);
  assert.equal((await f.call('POST', cancel, { note: 'yasaklı içerik' }, admin)).body.status, 'cancelled');
  assert.equal((await f.call('POST', cancel, { note: 'yasaklı içerik' }, admin)).status, 409);
  assert.equal((await f.call('GET', '/api/offers', undefined, f.driver)).body[0].status, 'cancelled');
  const audit = (await f.call('GET', '/api/admin/audit', undefined, admin)).body as { action: string }[];
  assert.ok(audit.some((a) => a.action === 'admin.shipment.cancelled'));
});
