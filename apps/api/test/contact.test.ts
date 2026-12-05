import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { emailKey, emailProblem, normalizePhone, typePhone } from '@yolla/core';
import { identityInput, start } from './helpers.ts';

const password = 'deneme-parolasi-123';

async function setup(t: TestContext) {
  const api = await start(t, false);
  const register = (email: string, name: string, phone = '05321234567') =>
    api.call('POST', '/api/auth/register', { email, password, phone, roles: ['sender'], identity: identityInput(name, ['sender']) });
  return { ...api, register };
}

test('e-posta kuralı: yalnızca izinli sağlayıcılar, "+" yok; Gmail yazımları tek anahtar', () => {
  for (const ok of ['a.b@gmail.com', 'A@Hotmail.com', 'a@hotmail.com.tr', 'a_b@outlook.com', 'a-b@outlook.com.tr', 'a@icloud.com']) {
    assert.equal(emailProblem(ok), '', ok);
  }
  for (const bad of ['test+1@gmail.com', 'a@example.com', 'a@googlemail.com', 'a@gmail.com.tr', 'a@mail.gmail.com', 'a@yahoo.com', '.a@gmail.com', 'a..b@gmail.com', 'a b@gmail.com', 'a@@gmail.com', 'gmail.com', 'a@gmail.com@x.com']) {
    assert.notEqual(emailProblem(bad), '', bad);
  }
  assert.equal(emailKey('A.l.i@GoogleMail.com'), 'ali@gmail.com');
  assert.equal(emailKey('ali+2@gmail.com'), 'ali@gmail.com');
  assert.equal(emailKey('a.li@outlook.com'), 'a.li@outlook.com');
  assert.equal(emailKey('a.li+1@yolla.test'), 'a.li+1@yolla.test');
});

test('telefon: yazarken düzenlenir ve tek biçime çevrilir', () => {
  const typed = (keys: string) => [...keys].reduce((value, key) => typePhone(value + key, value), '');
  assert.equal(typed('05321234567999'), '05321234567');
  assert.equal(typed('5321234567999'), '5321234567');
  assert.equal(typed('+90 532 123 45 67'), '05321234567');
  assert.equal(typed('21a'), '');
  assert.equal(typed('0212'), '0');
  for (const pasted of ['+90 (532) 123 45 67', '905321234567', '00905321234567', '+90 0532 123 45 67', '0532-123-45-67']) {
    assert.equal(typePhone(pasted), '05321234567', pasted);
  }
  assert.equal(typePhone('053212345678', '0532'), '0532');
  for (const ok of ['05321234567', '5321234567', '+90 532 123 45 67', '90 532 123 45 67', '0 (532) 123-45-67']) {
    assert.equal(normalizePhone(ok), '05321234567', ok);
  }
  for (const bad of ['0000000000', '02121234567', '0532123456', '053212345678', '532123456a', '+5321234567', '+44 7911 123456', '']) {
    assert.equal(normalizePhone(bad), null, bad);
  }
});

test('kayıt: izinsiz adres ve geçersiz telefon reddedilir; numara tek biçimde saklanır', async (t) => {
  const api = await setup(t);
  for (const email of ['test+1@gmail.com', 'a@example.test', 'a@yahoo.com']) {
    const res = await api.register(email, 'x');
    assert.equal(res.status, 400, email);
    assert.match(res.body.error, /kabul edil/);
  }
  assert.equal((await api.register('a@gmail.com', 'x', '0000000000')).status, 400);
  assert.equal(api.store.data.users.length, 0);
  assert.equal((await api.register('a@gmail.com', 'x', '+90 (532) 123 45 67')).status, 200);
  assert.equal(api.store.data.users[0]!.phone, '05321234567');
});

test('Gmail noktalı ve googlemail yazımları ikinci hesap açamaz', async (t) => {
  const api = await setup(t);
  // Doğrulanmamış kaydın yeniden yazımı aynı kaydı günceller.
  await api.register('de.neme@gmail.com', 'ilk');
  const again = await api.register('deneme@gmail.com', 'ilk');
  assert.equal(api.store.data.users.length, 1);
  assert.equal(api.store.data.users[0]!.email, 'deneme@gmail.com');
  assert.equal((await api.call('POST', '/api/auth/verify', { email: 'deneme@gmail.com', password, code: again.body.devCode })).status, 200);

  const variant = await api.register('d.e.n.e.m.e@gmail.com', 'ikinci');
  assert.deepEqual([variant.status, variant.body], [200, {}]);
  assert.equal(api.store.data.users.length, 1);
  assert.ok(api.sent.includes('deneme@gmail.com Yolla hesabınız zaten var'));

  // Eski googlemail hesabı da aynı kutuyu tutar.
  api.store.data.users[0]!.email = 'de.neme@googlemail.com';
  assert.deepEqual((await api.register('deneme@gmail.com', 'ucuncu')).body, {});
  assert.equal(api.store.data.users.length, 1);
});

test('eski adresli hesap giriş ve parola sıfırlama yapar; yönetici yeni adreste kurala uyar', async (t) => {
  const api = await setup(t);
  const admin = await api.account('yonetici', ['sender']);
  await api.account('eski', ['sender']);
  await api.account('diger', ['sender']);
  const user = api.store.data.users.find((u) => u.email === 'eski@gmail.com')!;
  Object.assign(user, { email: 'gonderici@yolla.test', phone: '0000000000' });

  assert.equal((await api.call('POST', '/api/auth/login', { email: 'gonderici@yolla.test', password })).status, 200);
  const forgot = await api.call('POST', '/api/auth/forgot', { email: 'gonderici@yolla.test' });
  const reset = await api.call('POST', '/api/auth/reset', { email: 'gonderici@yolla.test', code: forgot.body.devCode, password: 'yepyeni-parola-123' });
  assert.equal(reset.status, 200);
  assert.equal((await api.call('POST', '/api/auth/login', { email: 'gonderici@yolla.test', password: 'yepyeni-parola-123' })).status, 200);

  const edit = (body: object) => api.call('POST', `/api/admin/users/${user.id}/profile`, { note: 'deneme', ...body }, admin);
  // Eski adres ve numara değişmeden diğer bilgiler düzenlenebilir.
  assert.equal((await edit({ name: 'Yeni Ad', email: 'gonderici@yolla.test' })).status, 200);
  for (const body of [{ email: 'x@yolla.test' }, { email: 'x+1@gmail.com' }, { phone: '0000000000' }, { phone: '02121234567' }]) {
    assert.equal((await edit(body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await edit({ email: 'di.ger@gmail.com' })).status, 409);
  assert.equal((await edit({ email: 'yo.netici@gmail.com' })).status, 409);
  const ok = await edit({ email: 'yeni@outlook.com', phone: '532 123 45 67' });
  assert.equal(ok.status, 200);
  assert.equal(user.phone, '05321234567');
});
