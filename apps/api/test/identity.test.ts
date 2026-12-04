import assert from 'node:assert/strict';
import { test } from 'node:test';
import { city } from '@yolla/core';
import { validNationalId } from '../src/identity.ts';
import { identityInput, offerFlow, PIXEL, start } from './helpers.ts';

const password = 'deneme-parolasi-123';
const register = (roles: string[], identity: unknown, email = 'yeni@example.test') => ({ email, password, phone: '0000000000', roles, identity });
const trip = () => ({
  origin: city('İstanbul'),
  destination: city('Erzurum'),
  departAt: new Date(Date.now() + 86_400_000).toISOString(),
  capacityKg: 10,
  capacityLiters: 50,
  maxDetourKm: 20,
});

test('kimlik numarası denetim basamakları', () => {
  assert.ok(validNationalId('10000000146'));
  for (const id of ['10000000147', '00000000000', '1234567890', 'abcdefghijk']) assert.equal(validNationalId(id), false);
});

test('eksik veya geçersiz kimlik bilgisiyle kayıt olunamaz', async (t) => {
  const api = await start(t, false);
  const status = async (roles: string[], identity: unknown) => (await api.call('POST', '/api/auth/register', register(roles, identity))).status;
  const sender = identityInput('a', ['sender']);
  const driver = identityInput('a', ['driver']);
  assert.equal(await status(['sender'], undefined), 400);
  assert.equal(await status(['sender'], { ...sender, nationalId: '12345678901' }), 400);
  assert.equal(await status(['sender'], { ...sender, serialNo: '123' }), 400);
  assert.equal(await status(['sender'], { ...sender, birthDate: new Date().toISOString().slice(0, 10) }), 400);
  assert.equal(await status(['sender'], { ...sender, consent: false }), 400);
  // Gönderici bilgisi sürücü olmaya yetmez.
  assert.equal(await status(['driver'], sender), 400);
  assert.equal(await status(['driver'], { ...driver, license: { ...driver.license, expiresAt: '2020-01-01' } }), 400);
  assert.equal(await status(['driver'], { ...driver, selfie: { ...driver.selfie, left: undefined } }), 400);
  assert.equal(await status(['driver'], { ...driver, biometricConsent: false }), 400);
  assert.equal(api.store.data.users.length, 0);
  assert.equal(await status(['driver'], driver), 200);
});

test('göndericiden sürücü belgesi saklanmaz; veriler şifrelidir', async (t) => {
  const api = await start(t, false);
  const extra = { ...identityInput('s', ['driver']) };
  assert.equal((await api.call('POST', '/api/auth/register', register(['sender'], extra))).status, 200);
  const identity = api.store.data.users[0]!.identity!;
  assert.deepEqual(identity.photos, {});
  const saved = JSON.stringify(api.store.data);
  for (const secret of ['10000000146', 'A12B34567', '1990-05-01', 'AB123456']) assert.equal(saved.includes(secret), false);

  await api.call('POST', '/api/auth/register', register(['driver'], identityInput('d', ['driver']), 'surucu@example.test'));
  const driver = api.store.data.users[1]!.identity!;
  assert.equal(Object.keys(driver.photos).length, 7);
  const file = await api.blobs.get(driver.photos['selfie-up']!);
  assert.equal(file!.equals(Buffer.from(PIXEL, 'base64')), false);
  assert.notEqual(file![0], 0x89);
});

test('onaysız hesap ilan açamaz; yalnızca yönetici belgeleri görür ve onaylar', async (t) => {
  const api = await start(t, false);
  const driver = await api.account('surucu', ['driver'], false);
  const admin = await api.account('yonetici', ['sender']);
  assert.equal((await api.call('GET', '/api/me', undefined, driver)).body.verification, 'pending');
  assert.equal((await api.call('POST', '/api/trips', trip(), driver)).status, 403);

  const id = api.store.data.users.find((u) => u.email === 'surucu@example.test')!.id;
  assert.equal((await api.call('POST', `/api/admin/users/${id}/identity`, {}, driver)).status, 403);
  const [entry] = (await api.call('GET', '/api/admin/verifications', undefined, admin)).body.filter((v: any) => v.id === id);
  assert.equal(entry.registry, 'unavailable');
  assert.equal(entry.sharedNationalId, true);
  const view = (await api.call('POST', `/api/admin/users/${id}/identity`, {}, admin)).body;
  assert.equal(view.person.nationalId, '10000000146');
  assert.equal(view.photos.length, 7);
  assert.equal(view.photos[0].data.startsWith('data:image/png;base64,'), true);
  assert.ok(api.store.data.audit.some((a) => a.action === 'admin.identity.view' && a.target === id));

  const decide = (body: object) => api.call('POST', `/api/admin/users/${id}/verification`, body, admin);
  assert.equal((await decide({ approve: true, submittedAt: 'eski' })).status, 409);
  assert.equal((await decide({ approve: false, submittedAt: view.submittedAt })).status, 400);
  assert.equal((await decide({ approve: false, note: 'Fotoğraf bulanık', submittedAt: view.submittedAt })).status, 200);
  assert.equal((await api.call('GET', '/api/me', undefined, driver)).body.verificationNote, 'Fotoğraf bulanık');

  assert.equal((await api.call('POST', '/api/identity', { identity: identityInput('surucu', ['driver']) }, driver)).status, 200);
  const again = (await api.call('POST', `/api/admin/users/${id}/identity`, {}, admin)).body;
  assert.equal((await decide({ approve: true, submittedAt: again.submittedAt })).status, 200);
  assert.equal((await api.call('POST', '/api/trips', trip(), driver)).status, 200);
  assert.equal((await api.call('POST', '/api/identity', { identity: identityInput('surucu', ['driver']) }, driver)).status, 409);

  // Süresi dolan belgeyle yeni yolculuk açılamaz.
  api.store.data.users.find((u) => u.id === id)!.identity!.licenseExpiresAt = '2020-01-01';
  assert.equal((await api.call('POST', '/api/trips', trip(), driver)).status, 403);
});

test('teklif geçmişi olan hesabın kimlik kaydı silmede korunur, olmayanınki silinir', async (t) => {
  const f = await offerFlow(t, false);
  const spare = await f.account('bos', ['driver']);
  const find = (email: string) => f.store.data.users.find((u) => u.email === email)!;
  const unused = find('bos@example.test');
  const used = find('gonderici@example.test');
  const files = Object.values(unused.identity!.photos);
  assert.equal((await f.call('POST', '/api/account/delete', { password }, spare)).status, 200);
  assert.equal(unused.identity, undefined);
  for (const id of files) assert.equal(await f.blobs.get(id), null);
  assert.equal((await f.call('POST', '/api/account/delete', { password }, f.sender)).status, 200);
  assert.ok(used.identity);
});
