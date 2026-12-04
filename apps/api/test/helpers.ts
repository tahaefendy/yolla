import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';
import { randomBytes } from 'node:crypto';
import { city, estimateRouting, type RoadProvider } from '@yolla/core';
import { createApp } from '../src/app.ts';
import { memoryBlobs } from '../src/blobs.ts';
import { noRegistry } from '../src/identity.ts';
import { createStore, type Store } from '../src/store.ts';

/** 1x1 PNG */
export const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

export function identityInput(name: string, roles: string[]) {
  const driver = roles.includes('driver');
  return {
    nationalId: '10000000146',
    serialNo: 'A12B34567',
    firstName: name,
    lastName: 'Deneme',
    birthDate: '1990-05-01',
    consent: true,
    ...(driver
      ? {
          license: { number: 'AB123456', class: 'B', issuedAt: '2015-01-01', expiresAt: '2035-01-01', front: PIXEL, back: PIXEL },
          selfie: { center: PIXEL, up: PIXEL, down: PIXEL, right: PIXEL, left: PIXEL },
          biometricConsent: true,
        }
      : {}),
  };
}

export async function start(t: TestContext, realShipments: boolean, store: Store = createStore(), road?: RoadProvider) {
  const blobs = memoryBlobs();
  const sent: string[] = [];
  const server = createApp({
    store,
    routing: estimateRouting(),
    road,
    config: { devMode: true, realShipments, adminEmail: 'yonetici@example.test' },
    blobs,
    dataKey: randomBytes(32),
    registry: noRegistry,
    notifier: {
      mail: async (to, subject) => void sent.push(`${to} ${subject}`),
      push: async () => {},
    },
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as any };
  };

  const account = async (name: string, roles: string[], approve = true) => {
    const email = `${name}@example.test`;
    const password = 'deneme-parolasi-123';
    const identity = identityInput(name, roles);
    const reg = await call('POST', '/api/auth/register', { email, password, phone: '0000000000', roles, identity });
    await call('POST', '/api/auth/verify', { email, password, code: reg.body.devCode });
    if (approve) store.data.users.find((u) => u.email === email)!.identity!.status = 'approved';
    return (await call('POST', '/api/auth/login', { email, password })).body.token as string;
  };

  return { call, account, sent, base, blobs, store };
}

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

export async function offerFlow(t: TestContext, realShipments: boolean, store?: Store) {
  const api = await start(t, realShipments, store);
  const driver = await api.account('surucu', ['driver']);
  const sender = await api.account('gonderici', ['sender']);
  const trip = await api.call(
    'POST',
    '/api/trips',
    {
      origin: city('İstanbul'),
      destination: city('Erzurum'),
      stops: [city('Bolu'), city('Erzincan')],
      departAt: inHours(24),
      capacityKg: 20,
      capacityLiters: 80,
      maxDetourKm: 30,
    },
    driver,
  );
  const shipmentInput = {
    pickup: city('Bolu'),
    dropoff: city('Erzincan'),
    pickupFrom: inHours(23),
    pickupTo: inHours(40),
    deliverBy: inHours(72),
    weightKg: 3,
    volumeLiters: 10,
    description: 'kitap',
    prohibitedDeclaration: true,
  };
  const shipment = await api.call('POST', '/api/shipments', shipmentInput, sender);
  assert.equal(trip.status, 200);
  assert.equal(shipment.status, 200);
  const matches = await api.call('GET', `/api/shipments/${shipment.body.id}/matches`, undefined, sender);
  assert.equal(matches.body[0].tripId, trip.body.id);
  assert.equal(matches.body[0].driverName, 'surucu Deneme');
  assert.equal(JSON.stringify(matches.body).includes('0000000000'), false);
  const offer = await api.call('POST', `/api/shipments/${shipment.body.id}/offers`, { tripId: trip.body.id }, sender);
  assert.equal(offer.body.status, 'pending');
  assert.equal(offer.body.counterpart.phone, undefined);
  const accepted = await api.call('POST', `/api/offers/${offer.body.id}/decision`, { accept: true }, driver);
  assert.equal(accepted.body.status, 'accepted');
  return {
    ...api,
    driver,
    sender,
    shipmentInput,
    tripId: trip.body.id as string,
    shipmentId: shipment.body.id as string,
    offerId: offer.body.id as string,
    accepted,
  };
}
