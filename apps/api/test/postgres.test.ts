// Gömülü PostgreSQL + PostGIS (PGlite) üzerinde gerçek şema ve gerçek akış.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { createPostgresStore, type Sql } from '../src/postgres.ts';
import { offerFlow, OPENING, PIXEL } from './helpers.ts';

function adapter(db: PGlite): Sql {
  return {
    query: (text, params) => db.query(text, params),
    script: async (text) => void (await db.exec(text)),
    transaction: (work) => db.transaction(async (tx) => work({ query: (text, params) => tx.query(text, params) })),
  };
}

test('akış PostgreSQL’e yazılır ve yeniden açılışta aynen okunur', async (t) => {
  const db = await PGlite.create({ extensions: { postgis } });
  t.after(() => db.close());
  const sql = adapter(db);
  const store = await createPostgresStore(sql);
  const f = await offerFlow(t, true, store);

  await f.call('POST', `/api/offers/${f.offerId}/complaints`, { text: 'deneme' }, f.sender);
  await f.call('POST', `/api/offers/${f.offerId}/block`, {}, f.driver);
  // Ön kayıt kaldırıldı; eskiden toplanan kayıtlar saklanmaya devam eder.
  store.data.preregistrations.push({ email: 'a@example.test', role: 'sender', city: 'Bolu', consentAt: new Date().toISOString() });
  await f.call('POST', '/api/push-tokens', { token: 'ExponentPushToken[abc]' }, f.driver);
  await f.call('POST', '/api/auth/forgot', { email: 'surucu@gmail.com' });

  // Bakiye: yükleme, düzeltme, çekim talebi; yönetici notu günlükte.
  const admin = await f.account('yonetici', ['sender']);
  const started = await f.call('POST', '/api/wallet/topups', { amount: 12_345 }, f.sender);
  const payToken = new URL(started.body.redirectUrl, 'http://x').searchParams.get('token');
  await f.call('POST', `/api/payments/test/${payToken}`, { approve: true }, f.sender);
  const fee = store.data.offers[0]!.escrow!.amount;
  const afterTopup = OPENING - fee + 12_345;
  assert.equal((await f.call('POST', `/api/wallet/topups/${started.body.payment.id}/complete`, {}, f.sender)).body.available, afterTopup);
  const driverId = store.data.users.find((u) => u.email === 'surucu@gmail.com')!.id;
  await f.call('POST', `/api/admin/users/${driverId}/balance`, { amount: 9_000, note: 'deneme' }, admin);
  const iban = 'TR330006100519786457841326';
  const w = await f.call('POST', '/api/wallet/withdrawals', { amount: 6_000, iban }, f.driver);
  assert.equal(w.status, 200, JSON.stringify(w.body));
  await f.call('POST', `/api/admin/withdrawals/${w.body.id}/decision`, { approve: true, note: 'uygun' }, admin);
  // Açılış bakiyesi, ücret blokesi, yükleme, düzeltme, çekim blokesi.
  assert.equal(store.data.ledger.length, 5);

  const reopened = await createPostgresStore(sql);
  const sorted = (rows: unknown[]) => rows.map((r) => JSON.parse(JSON.stringify(r))).sort(byJson);
  const byJson = (a: unknown, b: unknown) => JSON.stringify(a).localeCompare(JSON.stringify(b));
  for (const key of Object.keys(store.data) as (keyof typeof store.data)[]) {
    assert.deepStrictEqual(sorted(reopened.data[key]), sorted(store.data[key]), key);
  }

  // Seri no özeti kimlik kaydıyla birlikte yazılır (aynı kimlikle ikinci hesap engeli yeniden açılışta da çalışsın).
  assert.ok(reopened.data.users.every((u) => !u.identity || /^[0-9a-f]{64}$/.test(u.identity.serialFingerprint ?? '')));

  const { rows } = await sql.query(
    'SELECT ST_Distance(pickup_geo, dropoff_geo) / 1000 AS km FROM shipments',
  );
  assert.ok(rows[0].km > 600 && rows[0].km < 750, String(rows[0].km));

  // Defter satırları veritabanında değiştirilemez ve silinemez; aynı ödeme iki kez yazılamaz.
  await assert.rejects(sql.query('UPDATE ledger SET amount = 1'));
  await assert.rejects(sql.query('DELETE FROM ledger'));
  const row = store.data.ledger[0]!;
  await assert.rejects(
    sql.query('INSERT INTO ledger (id, user_id, amount, kind, ref, at) VALUES (gen_random_uuid(), $1, 1, $2, $3, now())', [row.userId, row.kind, row.ref]),
  );
  assert.equal((await sql.query('SELECT count(*)::int AS n FROM ledger')).rows[0].n, 5);

  // Yöneticinin teslim işaretlemesi (teslim kodu olmayan kabul) yeniden açılışta kaybolmaz.
  const offer = store.data.offers[0]!;
  delete offer.delivery;
  const delivered = await f.call('POST', `/api/admin/shipments/${f.shipmentId}/status`, { status: 'delivered', note: 'deneme' }, admin);
  assert.equal(delivered.status, 200, JSON.stringify(delivered.body));
  const reread = await createPostgresStore(sql);
  assert.ok(reread.data.offers[0]!.delivery?.deliveredAt);

  // Silmeler de yazılır. Bakiyesi olan hesap silinemez; önce sıfırlanır.
  const senderId = store.data.users.find((u) => u.email === 'gonderici@gmail.com')!.id;
  await f.call('POST', `/api/admin/users/${senderId}/balance`, { amount: -afterTopup, note: 'iade edildi' }, admin);
  const removed = await f.call('POST', '/api/account/delete', { password: 'deneme-parolasi-123' }, f.sender);
  assert.equal(removed.status, 200, JSON.stringify(removed.body));
  const after = await createPostgresStore(sql);
  assert.equal(after.data.sessions.length, store.data.sessions.length);
  assert.ok(after.data.users.some((u) => u.deletedAt));
});

test('ücret blokesi, kanıt, takip, puan, bildirim, alarm ve araç profili PostgreSQL’de korunur', async (t) => {
  const db = await PGlite.create({ extensions: { postgis } });
  t.after(() => db.close());
  const sql = adapter(db);
  const store = await createPostgresStore(sql);
  const f = await offerFlow(t, true, store);
  const op = async (path: string, body: object, token: string) => {
    const r = await f.call('POST', `/api/offers/${f.offerId}/${path}`, body, token);
    assert.equal(r.status, 200, `${path} ${JSON.stringify(r.body)}`);
  };
  await f.call('POST', '/api/vehicle', { type: 'sedan', capacityKg: 40, capacityLiters: 200 }, f.driver);
  await f.call('POST', '/api/alarms', { kind: 'trips', from: f.shipmentInput.pickup, to: f.shipmentInput.dropoff }, f.sender);
  await op('pickup', { data: PIXEL }, f.driver);
  await op('tracking', { share: true, consent: true }, f.driver);
  await op('location', { lat: 40.1, lon: 33.2 }, f.driver);
  await op('share-link', {}, f.sender);
  const same = async () => {
    await store.save();
    const reopened = await createPostgresStore(sql);
    const sorted = (rows: unknown[]) => rows.map((r) => JSON.stringify(r, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v))).sort();
    for (const key of Object.keys(store.data) as (keyof typeof store.data)[]) {
      assert.deepStrictEqual(sorted(reopened.data[key]), sorted(store.data[key]), key);
    }
  };
  await same();
  await op('deliver', { code: store.data.offers[0]!.delivery!.code, data: PIXEL }, f.driver);
  await op('rating', { score: 5, comment: 'sorunsuz' }, f.sender);
  store.data.offers[0]!.lateCancelAt = new Date().toISOString();
  await f.call('POST', '/api/notifications/read', {}, f.sender);
  await same();
  // Veritabanı da aynı blokenin ikinci kez kapanmasını reddeder.
  const payout = store.data.ledger.find((e) => e.kind === 'fee_payout')!;
  await assert.rejects(
    sql.query("INSERT INTO ledger (id, user_id, amount, kind, ref, at) VALUES (gen_random_uuid(), $1, 1, 'fee_release', $2, now())", [payout.userId, payout.ref]),
  );
});

test('bakiye tabloları olmayan eski veritabanı açılışta tamamlanır', async (t) => {
  const db = await PGlite.create({ extensions: { postgis } });
  t.after(() => db.close());
  const sql = adapter(db);
  // Önceki sürümün şeması: yalnızca db/schema.sql (bakiye tabloları ve günlük notu yok).
  const { readFile } = await import('node:fs/promises');
  await sql.script(`BEGIN;
${await readFile(new URL('../../../db/schema.sql', import.meta.url), 'utf8')}
COMMIT;`);
  await sql.query(
    `INSERT INTO users (id, email, name, phone, roles, password_hash, verified, suspended, push_tokens)
     VALUES (gen_random_uuid(), 'eski@example.test', 'Eski Kullanıcı', '0000000000', '{sender}', 'x.y', true, false, '{}')`,
  );
  await sql.query("INSERT INTO audit_log (id, at, user_id, action, target) VALUES (gen_random_uuid(), now(), NULL, 'register', 'x')");
  const store = await createPostgresStore(sql);
  assert.equal(store.data.users[0]!.createdAt, undefined);
  assert.equal(store.data.audit[0]!.note, undefined);
  assert.deepEqual([store.data.ledger, store.data.payments, store.data.withdrawals], [[], [], []]);
  // Geçiş tekrar çalıştırılabilir.
  const again = await createPostgresStore(sql);
  assert.equal(again.data.users.length, 1);
});
