import assert from 'node:assert/strict';
import test from 'node:test';
import { demoShipments, demoTrips } from '../src/demo.ts';
import type { Context } from '../src/context.ts';

const users = [1, 2, 3].flatMap((n) =>
  (['driver', 'sender'] as const).map((role) => ({ id: `${role}${n}`, email: `${role}${n}@toplu.yolla.test`, name: `Test Bilecik`, roles: [role] })),
);
const context = (demoSupply: boolean) => {
  const db = { users, trips: [] as unknown[], shipments: [] as unknown[] };
  return { db, config: { demoSupply }, approved: () => true, store: { save: async () => {} }, routing: { legs: async () => [{ distanceKm: 1000, durationMin: 900 }] } };
};
const bilecik = { label: 'Bilecik', lat: 40.15, lon: 29.98 };
const bitlis = { label: 'Bitlis', lat: 38.4, lon: 42.11 };
const soon = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

test('sahte kayıtlar yalnızca açıkken, aramaya uygun ve bir kez üretilir', async () => {
  const search = { pickup: bilecik, dropoff: bitlis, pickupFrom: soon(24), pickupTo: soon(27), weightKg: 25, volumeLiters: 120 };
  const off = context(false);
  await demoTrips(off as unknown as Context, search);
  assert.equal(off.db.trips.length, 0);

  const on = context(true);
  await demoTrips(on as unknown as Context, search);
  await demoTrips(on as unknown as Context, search);
  assert.equal(on.db.trips.length, 3);
  for (const t of on.db.trips as { departAt: string; capacityKg: number }[]) {
    assert.ok(t.departAt >= search.pickupFrom && t.departAt <= search.pickupTo);
    assert.ok(t.capacityKg >= 25);
  }
  const trip = { origin: bilecik, destination: bitlis, departAt: soon(30), capacityKg: 30, capacityLiters: 150 };
  await demoShipments(on as unknown as Context, trip);
  await demoShipments(on as unknown as Context, trip);
  assert.equal(on.db.shipments.length, 3);
});
