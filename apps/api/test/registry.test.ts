// Nüfus kaydı sorgusuna göre otomatik karar ve aynı kimlikle ikinci hesap engeli.
// Sorgu sahte bir Registry ile taklit edilir; hiçbir dış servise istek gitmez.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { IDENTITY_TAKEN, type Person, type Registry, type RegistryResult } from '../src/identity.ts';
import { createStore } from '../src/store.ts';
import { identityInput, nationalIdFor, serialFor, start } from './helpers.ts';

const password = 'deneme-parolasi-123';

function fakeRegistry(answer: RegistryResult | ((p: Person) => RegistryResult | Promise<RegistryResult>)) {
  const asked: Person[] = [];
  const registry: Registry = {
    live: true,
    check: async (p) => {
      asked.push(p);
      return typeof answer === 'function' ? answer(p) : answer;
    },
  };
  return { registry, asked };
}

type Api = Awaited<ReturnType<typeof start>>;

const register = (api: Api, email: string, roles: string[], identity: object) =>
  api.call('POST', '/api/auth/register', { email, password, phone: '05000000000', roles, identity });

async function signUp(api: Api, name: string, roles: string[], identity: object = identityInput(name, roles)) {
  const email = `${name}@gmail.com`;
  const reg = await register(api, email, roles, identity);
  assert.equal(reg.status, 200, JSON.stringify(reg.body));
  const verified = await api.call('POST', '/api/auth/verify', { email, password, code: reg.body.devCode });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  const token = (await api.call('POST', '/api/auth/login', { email, password })).body.token as string;
  return { token, user: api.store.data.users.find((u) => u.email === email)! };
}

test('sorgu sonucu ne olursa olsun her başvuru yönetici onayına düşer', async (t) => {
  let answer: RegistryResult = 'match';
  const { registry, asked } = fakeRegistry(() => answer);
  const api = await start(t, false, createStore(), undefined, registry);
  const admin = await signUp(api, 'yonetici', ['sender']);
  const accounts = [];
  for (const [name, roles, result] of [
    ['gonderen', ['sender'], 'match'],
    ['surucu', ['driver'], 'match'],
    ['ikisi', ['driver', 'sender'], 'match'],
    ['yanlis', ['sender'], 'mismatch'],
    ['bilinmez', ['sender'], 'unavailable'],
  ] as const) {
    answer = result;
    const a = await signUp(api, name, [...roles]);
    assert.deepEqual([a.user.identity!.status, a.user.identity!.registry], ['pending', result], name);
    const me = (await api.call('GET', '/api/me', undefined, a.token)).body;
    assert.equal(me.verification, 'pending');
    // Kullanıcı sorgu sonucunu görmez.
    assert.equal(JSON.stringify(me).includes(result), false);
    accounts.push(a);
  }
  // Sorguya ad, soyad, T.C. no ve seri no birlikte gider.
  const first = asked.find((p) => p.firstName === 'gonderen')!;
  assert.deepEqual(
    [first.nationalId, first.serialNo, first.lastName],
    [nationalIdFor('gonderen'), serialFor('gonderen'), 'Deneme'],
  );
  assert.equal(api.store.data.audit.some((a) => a.action.includes('auto')), false);

  // Onaysız hesap ilan açamaz; yönetici onaylayınca açabilir.
  const sender = accounts[0]!;
  const list = (await api.call('GET', '/api/admin/verifications', undefined, admin.token)).body;
  assert.equal(list.find((e: any) => e.id === sender.user.id).registry, 'match');
  const decide = await api.call(
    'POST',
    `/api/admin/users/${sender.user.id}/verification`,
    { approve: true, submittedAt: sender.user.identity!.submittedAt },
    admin.token,
  );
  assert.equal(decide.status, 200);

  // Yeniden başvuru da beklemeye düşer (eşleşse bile).
  answer = 'match';
  const again = await api.call('POST', '/api/identity', { identity: identityInput('bilinmez', ['sender']) }, accounts[4]!.token);
  assert.equal(again.body.verification, 'pending');
});

test('sorgu hatası veya belirsiz yanıt "unavailable" kaydedilir', async (t) => {
  const answers: (() => Promise<RegistryResult>)[] = [
    async () => {
      throw new Error('zaman aşımı');
    },
    async () => 'evet' as RegistryResult,
  ];
  let i = 0;
  const { registry } = fakeRegistry(() => answers[i++]!());
  const api = await start(t, false, createStore(), undefined, registry);
  for (const name of ['a1', 'a2']) {
    const { user } = await signUp(api, name, ['sender']);
    assert.deepEqual([user.identity!.status, user.identity!.registry], ['pending', 'unavailable']);
  }
});

test('uyuşmayan bekleyen başvuru kimliği kilitlemez', async (t) => {
  const { registry } = fakeRegistry((p) => (p.firstName === 'Sahte' ? 'mismatch' : 'match'));
  const api = await start(t, false, createStore(), undefined, registry);
  const identity = identityInput('gercek', ['sender']);
  await signUp(api, 'sahte', ['sender'], { ...identity, firstName: 'Sahte' });
  assert.equal((await register(api, 'gercek@gmail.com', ['sender'], identity)).status, 200);
});

test('yönetici uyuşmayan veya kimliği başka hesapta olan başvuruyu onaylayamaz', async (t) => {
  const api = await start(t, false);
  const admin = await signUp(api, 'yonetici', ['sender']);
  const a = await signUp(api, 'ilk', ['sender']);
  const b = await signUp(api, 'ikinci', ['sender']);
  const decide = (u: typeof a, approve: boolean, note = '') =>
    api.call('POST', `/api/admin/users/${u.user.id}/verification`, { approve, note, submittedAt: u.user.identity!.submittedAt }, admin.token);

  // Eski veriden kalmış olabilecek durumlar: elle kurulur, hiçbiri silinmez.
  a.user.identity!.registry = 'mismatch';
  assert.equal((await decide(a, true)).status, 409);
  a.user.identity!.registry = 'unavailable';
  b.user.identity!.fingerprint = a.user.identity!.fingerprint;
  assert.equal((await decide(b, true)).status, 409);
  assert.equal((await decide(a, false, 'Başkasının kimliği')).status, 200);
  assert.equal((await decide(b, true)).status, 200);
  assert.ok(api.store.data.users.includes(a.user));
  // Yönetici kendi başvurusuna karar veremez.
  assert.equal((await decide(admin, true)).status, 403);
});

test('aynı T.C. kimlik no veya seri no ile ikinci hesap açılamaz', async (t) => {
  const api = await start(t, false);
  const owner = await signUp(api, 'sahip', ['sender']);
  const mine = identityInput('sahip', ['sender']);
  const other = identityInput('baska', ['sender']);

  const sameId = await register(api, 'kopya1@gmail.com', ['sender'], { ...other, nationalId: mine.nationalId });
  assert.deepEqual([sameId.status, sameId.body.error], [409, IDENTITY_TAKEN]);
  // Yanıt diğer hesabın e-postasını veya adını söylemez.
  assert.equal(JSON.stringify(sameId.body).includes('sahip'), false);
  const sameSerial = await register(api, 'kopya2@gmail.com', ['sender'], { ...other, serialNo: mine.serialNo.toLowerCase() });
  assert.equal(sameSerial.status, 409);
  assert.equal(api.store.data.users.length, 1);
  // Kimlik sahibine günde bir kez bildirilir.
  assert.equal(api.sent.filter((s) => s === 'sahip@gmail.com Kimlik bilgilerinizle kayıt denendi').length, 1);

  // Oturum açmış başka bir hesap da başkasının kimliğiyle başvuramaz; kendi kimliğiyle yeniden başvurabilir.
  const second = await signUp(api, 'baska', ['sender']);
  second.user.identity!.status = 'rejected';
  const steal = await api.call('POST', '/api/identity', { identity: { ...other, nationalId: mine.nationalId } }, second.token);
  assert.equal(steal.status, 409);
  assert.equal((await api.call('POST', '/api/identity', { identity: other }, second.token)).status, 200);
  owner.user.identity!.status = 'rejected';
  assert.equal((await api.call('POST', '/api/identity', { identity: mine }, owner.token)).status, 200);
});

test('doğrulanmamış kayıt kimliği kilitlemez; önce doğrulayan hesabı alır', async (t) => {
  const api = await start(t, false);
  const identity = identityInput('ortak', ['sender']);
  const first = await register(api, 'birinci@gmail.com', ['sender'], identity);
  const second = await register(api, 'ikinci@gmail.com', ['sender'], identity);
  assert.deepEqual([first.status, second.status], [200, 200]);
  const verify = (email: string, code: string) => api.call('POST', '/api/auth/verify', { email, password, code });
  assert.equal((await verify('ikinci@gmail.com', second.body.devCode)).status, 200);
  const late = await verify('birinci@gmail.com', first.body.devCode);
  assert.deepEqual([late.status, late.body.error], [409, IDENTITY_TAKEN]);
  assert.equal(api.store.data.users.some((u) => u.email === 'birinci@gmail.com'), false);
  // Artık doğrulanmış hesap tuttuğu için yeni kayıt baştan reddedilir.
  assert.equal((await register(api, 'ucuncu@gmail.com', ['sender'], identity)).status, 409);
});

test('reddedilen ve silinen hesap kimliği bırakır; askıdaki hesap bırakmaz', async (t) => {
  const api = await start(t, false);
  const admin = await signUp(api, 'yonetici', ['sender']);
  const rejected = await signUp(api, 'red', ['sender']);
  rejected.user.identity!.status = 'rejected';
  assert.equal((await register(api, 'yeni1@gmail.com', ['sender'], identityInput('red', ['sender']))).status, 200);

  const deleted = await signUp(api, 'silinen', ['sender']);
  assert.equal((await api.call('POST', '/api/account/delete', { password }, deleted.token)).status, 200);
  assert.equal((await register(api, 'yeni2@gmail.com', ['sender'], identityInput('silinen', ['sender']))).status, 200);

  const suspended = await signUp(api, 'askida', ['sender']);
  await api.call('POST', `/api/admin/users/${suspended.user.id}/suspension`, { suspended: true, note: 'deneme askısı' }, admin.token);
  assert.equal((await register(api, 'yeni3@gmail.com', ['sender'], identityInput('askida', ['sender']))).status, 409);
});

test('kimlik başvurusu deneme yanılmaya karşı sınırlı', async (t) => {
  // Sorgu bağlı değilken adres başına saatte 10 başvuru.
  const api = await start(t, false);
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) {
    statuses.push((await register(api, `d${i}@gmail.com`, ['sender'], identityInput(`d${i}`, ['sender']))).status);
  }
  assert.deepEqual([statuses.filter((s) => s === 200).length, statuses.at(-1)], [10, 429]);

  // Sorgu bağlıyken aynı kimlik numarasına günde 5 sorgu.
  const { registry, asked } = fakeRegistry('unavailable');
  const live = await start(t, false, createStore(), undefined, registry);
  const target = identityInput('hedef', ['sender']);
  const tries: number[] = [];
  for (let i = 0; i < 6; i++) {
    tries.push((await register(live, `h${i}@gmail.com`, ['sender'], { ...target, firstName: `Ad${i}` })).status);
  }
  // Doğrulanmamış kayıtlar kimliği tutmaz; yine de aynı numaraya 6. sorgu yapılmaz.
  assert.deepEqual(tries, [200, 200, 200, 200, 200, 429]);
  assert.equal(asked.length, 5);
});

test('eski kayıtların seri no özeti şifreli veriden hesaplanır', async (t) => {
  const key = randomBytes(32);
  const store = createStore();
  const api = await start(t, false, store, undefined, undefined, key);
  const { user } = await signUp(api, 'eski', ['sender']);
  const original = user.identity!.serialFingerprint;
  assert.ok(original);
  delete user.identity!.serialFingerprint;

  const reopened = await start(t, false, store, undefined, undefined, key);
  assert.equal(user.identity!.serialFingerprint, original);
  const dup = await register(reopened, 'yeni@gmail.com', ['sender'], {
    ...identityInput('yeni', ['sender']),
    serialNo: serialFor('eski'),
  });
  assert.equal(dup.status, 409);
});
