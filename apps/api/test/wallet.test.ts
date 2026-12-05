import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { estimateRouting } from '@yolla/core';
import { createApp } from '../src/app.ts';
import { memoryBlobs } from '../src/blobs.ts';
import { noRegistry } from '../src/identity.ts';
import { testPayments } from '../src/payments.ts';
import { createStore } from '../src/store.ts';
import { normalizeIban } from '../src/wallet.ts';
import { start } from './helpers.ts';

/** 22 haneli hesap kısmından geçerli denetim basamaklı TR IBAN üretir (uydurma). */
export function ibanFor(bban: string) {
  let rest = 0;
  for (const d of `${bban}292700`) rest = (rest * 10 + Number(d)) % 97;
  return `TR${String(98 - rest).padStart(2, '0')}${bban}`;
}
const IBAN = ibanFor('0006100519786457841326');

async function setup(t: Parameters<typeof start>[0]) {
  const api = await start(t, false);
  const sender = await api.account('gonderici', ['sender']);
  const driver = await api.account('surucu', ['driver']);
  const admin = await api.account('yonetici', ['sender']);
  const idOf = (email: string) => api.store.data.users.find((u) => u.email === email)!.id;
  const wallet = async (token: string) => (await api.call('GET', '/api/wallet', undefined, token)).body;
  /** Test sağlayıcısıyla uçtan uca yükleme. */
  const topup = async (token: string, amount: number, approve = true) => {
    const started = await api.call('POST', '/api/wallet/topups', { amount }, token);
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const payToken = new URL(started.body.redirectUrl, 'http://x').searchParams.get('token')!;
    const decided = await api.call('POST', `/api/payments/test/${payToken}`, { approve }, token);
    assert.equal(decided.status, 200);
    assert.equal(decided.body.callbackUrl, `/panel/bakiye?odeme=${started.body.payment.id}`);
    return { paymentId: started.body.payment.id as string, payToken };
  };
  const complete = (token: string, id: string) => api.call('POST', `/api/wallet/topups/${id}/complete`, {}, token);
  return { ...api, sender, driver, admin, idOf, wallet, topup, complete };
}

test('IBAN denetimi', () => {
  assert.equal(normalizeIban(IBAN.replace(/(.{4})/g, '$1 ').toLowerCase()), IBAN);
  assert.throws(() => normalizeIban(IBAN.slice(0, -1) + ((Number(IBAN.at(-1)) + 1) % 10)));
  assert.throws(() => normalizeIban('DE89370400440532013000'));
});

test('test ödemesiyle yükleme: tek kez işlenir, eşzamanlı sonuç sorgusu çift yüklemez', async (t) => {
  const f = await setup(t);
  const pending = await f.account('bekleyen', ['sender'], false);
  assert.equal((await f.call('POST', '/api/wallet/topups', { amount: 5_000 }, pending)).status, 403);
  for (const amount of [999, 500_001, 10.5, '1000', -1000]) {
    assert.equal((await f.call('POST', '/api/wallet/topups', { amount }, f.sender)).status, 400, String(amount));
  }

  const { paymentId, payToken } = await f.topup(f.sender, 25_050);
  // Ödeme sayfasını başka kullanıcı göremez ve karar veremez.
  assert.equal((await f.call('GET', `/api/payments/test/${payToken}`, undefined, f.driver)).status, 404);
  assert.equal((await f.call('POST', `/api/payments/test/${payToken}`, { approve: false }, f.driver)).status, 404);
  // Başkasının ödemesini sonuçlandıramaz.
  assert.equal((await f.complete(f.driver, paymentId)).status, 404);

  const results = await Promise.all(Array.from({ length: 5 }, () => f.complete(f.sender, paymentId)));
  for (const r of results) assert.equal(r.body.payment.status, 'succeeded');
  const w = await f.wallet(f.sender);
  assert.equal(w.available, 25_050);
  assert.equal(w.entries.length, 1);
  assert.equal(w.payments[0].token, undefined);
  assert.equal(w.provider.live, false);
  assert.deepEqual([w.canWithdraw, w.minWithdrawal], [true, 5_000]);
  // Karar sonradan değişmez.
  await f.call('POST', `/api/payments/test/${payToken}`, { approve: false }, f.sender);
  assert.equal((await f.complete(f.sender, paymentId)).body.available, 25_050);
  assert.ok(f.sent.includes('gonderici@gmail.com Bakiye yüklendi'));
});

test('reddedilen veya yarım kalan ödeme bakiye yüklemez; bekleyen ödeme sayısı ve bakiye sınırlı', async (t) => {
  const f = await setup(t);
  const { paymentId } = await f.topup(f.sender, 10_000, false);
  assert.equal((await f.complete(f.sender, paymentId)).body.payment.status, 'failed');
  assert.equal((await f.wallet(f.sender)).available, 0);

  // Sonuçlanmamış en çok 3 ödeme.
  const starts = await Promise.all(Array.from({ length: 5 }, () => f.call('POST', '/api/wallet/topups', { amount: 1_000 }, f.sender)));
  assert.equal(starts.filter((s) => s.status === 200).length, 3);
  assert.equal(starts.filter((s) => s.status === 409).length, 2);
  const pending = await f.complete(f.sender, starts.find((s) => s.status === 200)!.body.payment.id);
  assert.equal(pending.body.payment.status, 'pending');

  // Bakiye üst sınırı (20.000 TL) bekleyen yüklemelerle birlikte hesaplanır.
  const api2 = await setup(t);
  for (let i = 0; i < 4; i++) {
    const { paymentId: id } = await api2.topup(api2.sender, 500_000);
    await api2.complete(api2.sender, id);
  }
  assert.equal((await api2.wallet(api2.sender)).available, 2_000_000);
  assert.equal((await api2.call('POST', '/api/wallet/topups', { amount: 1_000 }, api2.sender)).status, 409);
});

test('sürücü çekim talebi tutarı bloke eder; iptal, ret, onay ve ödeme defterle tutarlı', async (t) => {
  const f = await setup(t);
  const driverId = f.idOf('surucu@gmail.com');
  const adjust = (id: string, amount: unknown, note = 'deneme düzeltmesi', token = f.admin) =>
    f.call('POST', `/api/admin/users/${id}/balance`, { amount, note }, token);
  assert.equal((await adjust(driverId, 10_000, '')).status, 400);
  assert.equal((await adjust(driverId, 0)).status, 400);
  assert.equal((await adjust(driverId, -1)).status, 409);
  assert.equal((await adjust(driverId, 10_000, 'deneme', f.driver)).status, 403);
  assert.equal((await adjust(driverId, 10_000)).status, 200);

  const request = (amount: unknown, iban: unknown = IBAN, token = f.driver) =>
    f.call('POST', '/api/wallet/withdrawals', { amount, iban }, token);
  // Başkasının bakiyesinden çekilemez: gönderici yalnızca kendi (boş) bakiyesini görür.
  assert.match((await request(5_000, IBAN, f.sender)).body.error, /Yetersiz bakiye/);
  assert.equal((await request(4_999)).status, 400);
  assert.equal((await request(5_000, 'TR000000000000000000000000')).status, 400);
  assert.equal((await request(10_001)).status, 409);

  // Eşzamanlı iki talep bakiyeyi birlikte aşamaz.
  const both = await Promise.all([request(8_000), request(8_000)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const first = both.find((r) => r.status === 200)!.body;
  assert.equal(first.iban.includes(IBAN.slice(4, 20)), false);
  assert.ok(first.iban.endsWith(`${IBAN.slice(-4, -2)} ${IBAN.slice(-2)}`));
  assert.deepEqual([(await f.wallet(f.driver)).available, (await f.wallet(f.driver)).held], [2_000, 8_000]);
  // IBAN depoda açık metin olarak durmaz.
  assert.equal(JSON.stringify(f.store.data).includes(IBAN), false);

  // Kullanıcı iptali → tutar geri döner; ikinci iptal olmaz.
  assert.equal((await f.call('POST', `/api/wallet/withdrawals/${first.id}/cancel`, {}, f.driver)).status, 200);
  assert.equal((await f.call('POST', `/api/wallet/withdrawals/${first.id}/cancel`, {}, f.driver)).status, 409);
  assert.equal((await f.wallet(f.driver)).available, 10_000);

  // Yönetici reddi → geri döner.
  const second = (await request(6_000)).body;
  const decide = (id: string, approve: boolean, note = 'incelendi', token = f.admin) =>
    f.call('POST', `/api/admin/withdrawals/${id}/decision`, { approve, note }, token);
  assert.equal((await decide(second.id, false, '')).status, 400);
  assert.equal((await decide(second.id, false, 'IBAN adı tutmuyor')).status, 200);
  assert.equal((await decide(second.id, true)).status, 409);
  assert.equal((await f.wallet(f.driver)).available, 10_000);
  assert.equal((await f.wallet(f.driver)).withdrawals[0].review.note, 'IBAN adı tutmuyor');

  // Onay → ödendi. Ödenmeden önce tam IBAN görüntülenir ve günlüğe yazılır.
  const third = (await request(7_000)).body;
  assert.equal((await f.call('POST', `/api/admin/withdrawals/${third.id}/paid`, { reference: 'DEKONT-1' }, f.admin)).status, 409);
  assert.equal((await decide(third.id, true)).status, 200);
  assert.equal((await f.call('POST', `/api/wallet/withdrawals/${third.id}/cancel`, {}, f.driver)).status, 409);
  const iban = await f.call('POST', `/api/admin/withdrawals/${third.id}/iban`, {}, f.admin);
  assert.equal(iban.body.iban, IBAN);
  assert.ok(f.store.data.audit.some((a) => a.action === 'admin.withdrawal.iban_view' && a.target === third.id));
  assert.equal((await f.call('POST', `/api/admin/withdrawals/${third.id}/paid`, { reference: 'DEKONT-1' }, f.admin)).status, 200);
  const w = await f.wallet(f.driver);
  assert.deepEqual([w.available, w.held], [3_000, 0]);
  assert.equal(w.withdrawals[0].status, 'paid');

  const finance = (await f.call('GET', '/api/admin/finance', undefined, f.admin)).body;
  assert.deepEqual(finance.issues, []);
  // Bakiye düzeltmesi eksiye düşüremez.
  assert.equal((await adjust(driverId, -3_001)).status, 409);
  assert.equal((await adjust(driverId, -3_000)).status, 200);
  const audit = (await f.call('GET', '/api/admin/audit', undefined, f.admin)).body as { action: string; note?: string }[];
  assert.ok(audit.some((a) => a.action === 'admin.balance.adjust' && a.note?.includes('deneme düzeltmesi')));
});

test('yönetici kendi bakiyesini düzeltemez ve kendi çekim talebine karar veremez', async (t) => {
  const api = await start(t, false);
  const admin = await api.account('yonetici', ['driver']);
  const other = await api.account('ikinci', ['sender']);
  const adminId = api.store.data.users.find((u) => u.email === 'yonetici@gmail.com')!.id;
  // İkinci yönetici yalnızca depodan verilebilir; panelde yönetici rolü verme yok.
  api.store.data.users.find((u) => u.email === 'ikinci@gmail.com')!.roles.push('admin');

  const adjust = (token: string) => api.call('POST', `/api/admin/users/${adminId}/balance`, { amount: 20_000, note: 'deneme' }, token);
  assert.equal((await adjust(admin)).status, 403);
  assert.equal((await adjust(other)).status, 200);
  const w = (await api.call('POST', '/api/wallet/withdrawals', { amount: 10_000, iban: IBAN }, admin)).body;
  const decide = (token: string) => api.call('POST', `/api/admin/withdrawals/${w.id}/decision`, { approve: true, note: 'tamam' }, token);
  assert.equal((await decide(admin)).status, 403);
  assert.equal((await decide(other)).status, 200);
  assert.equal((await api.call('POST', `/api/admin/withdrawals/${w.id}/paid`, { reference: 'X-123' }, admin)).status, 403);
});

test('sağlayıcı yoksa yükleme kapalı; test sağlayıcısı yayın modunda açılmaz', async (t) => {
  const api = await start(t, false, createStore(), undefined, noRegistry, randomBytes(32), null);
  const sender = await api.account('gonderici', ['sender']);
  assert.equal((await api.call('POST', '/api/wallet/topups', { amount: 5_000 }, sender)).status, 503);
  assert.equal((await api.call('GET', '/api/payments/test/abc', undefined, sender)).status, 404);
  assert.equal((await api.call('GET', '/api/wallet', undefined, sender)).body.provider, null);

  assert.throws(
    () =>
      createApp({
        store: createStore(),
        routing: estimateRouting(),
        config: { devMode: false, realShipments: false },
        blobs: memoryBlobs(),
        dataKey: randomBytes(32),
        registry: noRegistry,
        payments: testPayments(),
        notifier: { mail: async () => {}, push: async () => {} },
      }),
    /DEV_MODE/,
  );
});

test('bakiye alanları olmayan eski geliştirme verisi sorunsuz açılır', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'yolla-'));
  const file = join(dir, 'dev.json');
  // Bakiye öncesi sürümün yazdığı biçim: ledger / payments / withdrawals yok, audit'te not yok.
  writeFileSync(
    file,
    JSON.stringify({ users: [], sessions: [], trips: [], shipments: [], offers: [], complaints: [], blocks: [], preregistrations: [], audit: [] }),
  );
  const store = createStore(file);
  assert.deepEqual([store.data.ledger, store.data.payments, store.data.withdrawals], [[], [], []]);
  const api = await start(t, false, store);
  const sender = await api.account('gonderici', ['sender']);
  assert.equal((await api.call('GET', '/api/wallet', undefined, sender)).body.available, 0);
});

test('onaylanan çekim ödenemezse reddedilip iade edilir; askıdaki hesabın talebi onaylanamaz', async (t) => {
  const f = await setup(t);
  const driverId = f.idOf('surucu@gmail.com');
  const admin = (path: string, body: object) => f.call('POST', `/api/admin/${path}`, body, f.admin);
  await admin(`users/${driverId}/balance`, { amount: 20_000, note: 'deneme' });
  const w = (await f.call('POST', '/api/wallet/withdrawals', { amount: 8_000, iban: IBAN }, f.driver)).body;
  await admin(`withdrawals/${w.id}/decision`, { approve: true, note: 'uygun' });
  // Kullanıcıya yöneticinin hesap kimliği gitmez.
  assert.equal((await f.wallet(f.driver)).withdrawals[0].review.byId, undefined);
  assert.equal((await admin(`withdrawals/${w.id}/decision`, { approve: true, note: 'yine' })).status, 409);
  assert.equal((await admin(`withdrawals/${w.id}/decision`, { approve: false, note: 'havale geri döndü' })).status, 200);
  assert.equal((await admin(`withdrawals/${w.id}/decision`, { approve: false, note: 'ikinci kez' })).status, 409);
  assert.equal((await admin(`withdrawals/${w.id}/paid`, { reference: 'DEKONT-2' })).status, 409);
  assert.equal((await f.wallet(f.driver)).available, 20_000);

  const second = (await f.call('POST', '/api/wallet/withdrawals', { amount: 8_000, iban: IBAN }, f.driver)).body;
  await admin(`users/${driverId}/suspension`, { suspended: true, note: 'inceleme' });
  assert.equal((await admin(`withdrawals/${second.id}/decision`, { approve: true, note: 'uygun' })).status, 409);
  assert.equal((await admin(`withdrawals/${second.id}/decision`, { approve: false, note: 'hesap askıda' })).status, 200);
  assert.deepEqual((await f.call('GET', '/api/admin/finance', undefined, f.admin)).body.issues, []);
});

test('doğrulanmamış hesaba bakiye işlenmez; düzeltme bakiye üst sınırını aşamaz', async (t) => {
  const f = await setup(t);
  const senderId = f.idOf('gonderici@gmail.com');
  const adjust = (id: string, amount: number) => f.call('POST', `/api/admin/users/${id}/balance`, { amount, note: 'deneme' }, f.admin);
  const user = f.store.data.users.find((u) => u.id === senderId)!;
  user.verified = false;
  assert.equal((await adjust(senderId, 1_000)).status, 409);
  user.verified = true;
  assert.equal((await adjust(senderId, 1_000_000)).status, 200);
  assert.equal((await adjust(senderId, 1_000_000)).status, 200);
  assert.equal((await adjust(senderId, 1)).status, 409);
});

test('gönderici yalnızca kullanılabilir bakiyesini çeker; bekleyen yükleme, onaysız ve askıdaki hesap çekemez', async (t) => {
  const f = await setup(t);
  const senderId = f.idOf('gonderici@gmail.com');
  const user = f.store.data.users.find((u) => u.id === senderId)!;
  const request = (amount: number) => f.call('POST', '/api/wallet/withdrawals', { amount, iban: IBAN }, f.sender);
  const { paymentId } = await f.topup(f.sender, 12_000);
  await f.call('POST', '/api/wallet/topups', { amount: 50_000 }, f.sender);
  await f.complete(f.sender, paymentId);
  assert.equal((await request(12_001)).status, 409);
  assert.equal((await request(4_999)).status, 400);

  user.identity!.status = 'pending';
  assert.equal((await request(5_000)).status, 403);
  assert.equal((await f.wallet(f.sender)).canWithdraw, false);
  user.identity!.status = 'approved';

  const both = await Promise.all([request(8_000), request(8_000)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  assert.deepEqual([(await f.wallet(f.sender)).available, (await f.wallet(f.sender)).held], [4_000, 8_000]);
  const w = f.store.data.withdrawals[0]!;
  const decide = () => f.call('POST', `/api/admin/withdrawals/${w.id}/decision`, { approve: true, note: 'uygun' }, f.admin);
  user.suspended = true;
  assert.equal((await decide()).status, 409);
  assert.equal((await request(4_000)).status, 401);
  user.suspended = false;
});

test('silme talebi bekleyen hesap asgari tutarın altındaki bakiyenin tamamını çeker ve silinebilir', async (t) => {
  const f = await setup(t);
  const senderId = f.idOf('gonderici@gmail.com');
  await f.call('POST', `/api/admin/users/${senderId}/balance`, { amount: 1_234, note: 'deneme' }, f.admin);
  const request = (amount: number) => f.call('POST', '/api/wallet/withdrawals', { amount, iban: IBAN }, f.sender);
  const open = () => f.call('POST', '/api/account/deletion', { password: 'deneme-parolasi-123' }, f.sender);
  assert.equal((await request(1_234)).status, 400);
  assert.equal((await open()).status, 200);
  await f.call('POST', '/api/account/deletion/withdraw', {}, f.sender);
  assert.equal((await request(1_234)).status, 400);
  assert.equal((await open()).status, 200);
  assert.equal((await f.wallet(f.sender)).minWithdrawal, 1_234);
  // Yalnızca tamamı: parça parça küçük talep açılamaz, bakiye aşılamaz.
  assert.equal((await request(1_000)).status, 400);
  assert.equal((await request(1_235)).status, 409);
  const w = await request(1_234);
  assert.equal(w.status, 200, JSON.stringify(w.body));
  assert.equal((await request(1_234)).status, 400);
  assert.match((await f.erase(f.sender)).body.error, /çekim talebi/);
  await f.call('POST', `/api/admin/withdrawals/${w.body.id}/decision`, { approve: true, note: 'uygun' }, f.admin);
  await f.call('POST', `/api/admin/withdrawals/${w.body.id}/paid`, { reference: 'DEKONT-3' }, f.admin);
  assert.equal((await f.erase(f.sender)).status, 200);
  assert.deepEqual((await f.call('GET', '/api/admin/finance', undefined, f.admin)).body.issues, []);
});

test('bakiyesi, açık çekimi veya bekleyen ödemesi olan hesap silinemez', async (t) => {
  const f = await setup(t);
  const driverId = f.idOf('surucu@gmail.com');
  const remove = (token: string) => f.erase(token);
  const adjust = (amount: number) => f.call('POST', `/api/admin/users/${driverId}/balance`, { amount, note: 'deneme' }, f.admin);

  await f.call('POST', '/api/wallet/topups', { amount: 5_000 }, f.sender);
  assert.match((await remove(f.sender)).body.error, /bekleyen bir ödeme/);

  await adjust(6_000);
  const w = (await f.call('POST', '/api/wallet/withdrawals', { amount: 6_000, iban: IBAN }, f.driver)).body;
  assert.match((await remove(f.driver)).body.error, /çekim talebi/);
  await f.call('POST', `/api/wallet/withdrawals/${w.id}/cancel`, {}, f.driver);
  assert.match((await remove(f.driver)).body.error, /bakiye var/);
  await adjust(-6_000);
  assert.equal((await remove(f.driver)).status, 200);
});
