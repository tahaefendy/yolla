// Gömülü PostgreSQL + PostGIS (PGlite) üzerinde gerçek şema ve gerçek akış.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { createPostgresStore, type Sql } from '../src/postgres.ts';
import { offerFlow } from './helpers.ts';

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
  await f.call('POST', '/api/auth/forgot', { email: 'surucu@example.test' });

  const reopened = await createPostgresStore(sql);
  const sorted = (rows: unknown[]) => rows.map((r) => JSON.parse(JSON.stringify(r))).sort(byJson);
  const byJson = (a: unknown, b: unknown) => JSON.stringify(a).localeCompare(JSON.stringify(b));
  for (const key of Object.keys(store.data) as (keyof typeof store.data)[]) {
    assert.deepStrictEqual(sorted(reopened.data[key]), sorted(store.data[key]), key);
  }

  const { rows } = await sql.query(
    'SELECT ST_Distance(pickup_geo, dropoff_geo) / 1000 AS km FROM shipments',
  );
  assert.ok(rows[0].km > 600 && rows[0].km < 750, String(rows[0].km));

  // Silmeler de yazılır.
  await f.call('POST', '/api/account/delete', { password: 'deneme-parolasi-123' }, f.sender);
  const after = await createPostgresStore(sql);
  assert.equal(after.data.sessions.length, store.data.sessions.length);
  assert.ok(after.data.users.some((u) => u.deletedAt));
});
