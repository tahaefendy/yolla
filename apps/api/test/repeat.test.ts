import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { randomBytes } from 'node:crypto';
import { city } from '@yolla/core';
import { noRegistry } from '../src/identity.ts';
import { testPayments } from '../src/payments.ts';
import { repeatGuard } from '../src/security.ts';
import { createStore } from '../src/store.ts';
import { fund, identityInput, inHours, start } from './helpers.ts';

const WINDOWS = { successMs: 1_000, failureMs: 300 };
const PASSWORD = 'deneme-parolasi-123';
const guarded = (t: TestContext) => start(t, false, createStore(), undefined, noRegistry, randomBytes(32), testPayments(), WINDOWS);
const ten = <T>(f: () => Promise<T>) => Promise.all(Array.from({ length: 10 }, f));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function onlyOne(results: { status: number; body: any }[]) {
  const seen = JSON.stringify(results.map((r) => r.status));
  assert.equal(results.filter((r) => r.status === 200).length, 1, seen);
  assert.equal(results.filter((r) => r.status === 409 && /Aynı istek/.test(r.body.error)).length, 9, seen);
  return results.find((r) => r.status === 200)!.body;
}

test('10 eşzamanlı aynı istek: kayıt, doğrulama, giriş, ilan, teklif, karar ve bakiye işlemlerinde tek etki', async (t) => {
  const f = await guarded(t);
  const db = () => f.store.data;

  const email = 'kopya@gmail.com';
  const registration = { email, password: PASSWORD, phone: '05000000000', roles: ['sender'], identity: identityInput('kopya', ['sender']) };
  const reg = onlyOne(await ten(() => f.call('POST', '/api/auth/register', registration)));
  assert.equal(db().users.length, 1);
  onlyOne(await ten(() => f.call('POST', '/api/auth/verify', { email, password: PASSWORD, code: reg.devCode })));
  onlyOne(await ten(() => f.call('POST', '/api/auth/login', { email, password: PASSWORD })));
  assert.equal(db().sessions.length, 1);

  const driver = await f.account('surucu', ['driver']);
  const sender = await f.account('gonderici', ['sender']);
  const admin = await f.account('yonetici', ['sender']);
  const senderId = db().users.find((u) => u.email === 'gonderici@gmail.com')!.id;

  const trip = onlyOne(
    await ten(() =>
      f.call('POST', '/api/trips', { origin: city('İstanbul'), destination: city('Erzurum'), stops: [city('Bolu'), city('Erzincan')], departAt: new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 86_400_000).toISOString(), capacityKg: 20, capacityLiters: 80, maxDetourKm: 30 }, driver),
    ),
  );
  assert.equal(db().trips.length, 1);

  const shipmentBody = { pickup: city('Bolu'), dropoff: city('Erzincan'), pickupFrom: inHours(23), pickupTo: inHours(40), deliverBy: inHours(72), weightKg: 3, volumeLiters: 10, description: 'kitap', prohibitedDeclaration: true };
  const shipment = onlyOne(await ten(() => f.call('POST', '/api/shipments', shipmentBody, sender)));
  assert.equal(db().shipments.length, 1);

  fund(f.store, 'gonderici@gmail.com');
  const offer = onlyOne(await ten(() => f.call('POST', `/api/shipments/${shipment.id}/offers`, { tripId: trip.id }, sender)));
  assert.equal(db().offers.length, 1);
  onlyOne(await ten(() => f.call('POST', `/api/offers/${offer.id}/decision`, { accept: true }, driver)));
  assert.equal(db().ledger.filter((e) => e.kind === 'fee_hold').length, 0);
  onlyOne(await ten(() => f.call('POST', `/api/offers/${offer.id}/decision`, { accept: true }, sender)));
  assert.equal(db().ledger.filter((e) => e.kind === 'fee_hold').length, 1);

  onlyOne(await ten(() => f.call('POST', '/api/wallet/topups', { amount: 5_000 }, sender)));
  assert.equal(db().payments.length, 1);
  const before = db().ledger.length;
  onlyOne(await ten(() => f.call('POST', `/api/admin/users/${senderId}/balance`, { amount: 1_000, note: 'deneme düzeltmesi' }, admin)));
  assert.equal(db().ledger.length, before + 1);

  // Çıkışta geç kalan kopya, oturum kapandığı için 409 yerine 401 de alabilir.
  const exits = await ten(() => f.call('POST', '/api/auth/logout', {}, sender));
  assert.equal(exits.filter((r) => r.status === 200).length, 1, JSON.stringify(exits.map((r) => r.status)));
});

test('kopya koruması: okumalar serbest, farklı gövde geçer, pencere sonrası yeniden denenir, kopyalar deneme hakkı yemez', async (t) => {
  const f = await guarded(t);
  const token = await f.account('gonderici', ['sender']);
  const reads = await ten(() => f.call('GET', '/api/me', undefined, token));
  assert.ok(reads.every((r) => r.status === 200));
  const quotes = await ten(() => f.call('POST', '/api/quote', { pickup: city('Bolu'), dropoff: city('Erzincan'), weightKg: 3, volumeLiters: 10 }, token));
  assert.ok(quotes.every((r) => r.status === 200));

  const wrong = () => f.call('POST', '/api/auth/login', { email: 'gonderici@gmail.com', password: 'yanlis-parola-123' });
  // Giriş sınırı 15 dakikada 20: kopyalar sayılsaydı üçüncü turda doğru parola da reddedilirdi.
  for (let round = 0; round < 3; round++) {
    const results = await ten(wrong);
    assert.deepEqual(results.map((r) => r.status).sort(), [401, ...Array(9).fill(409)]);
    assert.equal((await wrong()).status, 409);
    await sleep(WINDOWS.failureMs + 50);
  }
  const right = () => f.call('POST', '/api/auth/login', { email: 'gonderici@gmail.com', password: PASSWORD });
  await sleep(WINDOWS.successMs);
  assert.equal((await right()).status, 200);
  assert.equal((await right()).status, 409);
  await sleep(WINDOWS.successMs + 50);
  assert.equal((await right()).status, 200);
});

test('farklı gövdeli eşzamanlı istekler: tek bakiye iki kez harcanamaz, aynı kimlikle paralel kayıt tek hesap tutar', async (t) => {
  const f = await guarded(t);
  const driver = await f.account('surucu', ['driver']);
  const admin = await f.account('yonetici', ['sender']);
  fund(f.store, 'surucu@gmail.com', 10_000);
  const iban = 'TR330006100519786457841326';
  const both = await Promise.all([8_000, 8_001].map((amount) => f.call('POST', '/api/wallet/withdrawals', { amount, iban }, driver)));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const w = f.store.data.withdrawals[0]!;
  const decisions = await Promise.all([true, false].map((approve) => f.call('POST', `/api/admin/withdrawals/${w.id}/decision`, { approve, note: 'deneme kararı' }, admin)));
  assert.equal(decisions.filter((r) => r.status === 200).length >= 1, true);
  assert.equal(f.store.data.ledger.filter((e) => e.kind === 'withdrawal_release').length <= 1, true);

  const identity = identityInput('ikiz', ['sender']);
  const regs = await Promise.all(
    ['ikizbir@gmail.com', 'ikiziki@gmail.com'].map((email) => f.call('POST', '/api/auth/register', { email, password: PASSWORD, phone: '05000000000', roles: ['sender'], identity })),
  );
  const verified = await Promise.all(
    regs.map((r, i) => f.call('POST', '/api/auth/verify', { email: ['ikizbir@gmail.com', 'ikiziki@gmail.com'][i], password: PASSWORD, code: r.body.devCode })),
  );
  assert.deepEqual(verified.map((r) => r.status).sort(), [200, 409]);

  // Aynı adresle farklı parolalı paralel kayıt: tek hesap; parola ile kod aynı kayda aittir.
  const email = 'paralel@gmail.com';
  const passwords = ['birinci-parola-123', 'ikinci-parola-123'];
  const parallel = await Promise.all(
    passwords.map((password) => f.call('POST', '/api/auth/register', { email, password, phone: '05000000000', roles: ['sender'], identity: identityInput('paralel', ['sender']) })),
  );
  assert.equal(f.store.data.users.filter((u) => u.email === email).length, 1);
  const tries = [];
  for (const [i, r] of parallel.entries()) tries.push((await f.call('POST', '/api/auth/verify', { email, password: passwords[i], code: r.body.devCode })).status);
  assert.equal(tries.filter((s) => s === 200).length, 1, JSON.stringify(tries));
});

test('kopya kilidi belleği sınırlıdır ve işlenen istek atılmaz', () => {
  let now = 0;
  const claim = repeatGuard(WINDOWS, 10, () => now);
  const held = claim('suren')!;
  for (let i = 0; i < 100; i++) claim(`k${i}`)!(true);
  assert.equal(claim('suren'), null);
  held(true);
  assert.equal(claim('suren'), null);
  now += WINDOWS.successMs;
  assert.ok(claim('suren'));
  const full = repeatGuard(WINDOWS, 3, () => now);
  for (const k of ['a', 'b', 'c']) assert.ok(full(k));
  assert.equal(full('d'), null);
});
