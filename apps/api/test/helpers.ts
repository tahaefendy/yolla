import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { city, estimateRouting, type RoadProvider } from '@yolla/core';
import { createApp, type Deps } from '../src/app.ts';
import { memoryBlobs } from '../src/blobs.ts';
import { noRegistry, type Registry } from '../src/identity.ts';
import { testPayments, type PaymentProvider } from '../src/payments.ts';
import { createStore, type Store } from '../src/store.ts';

/** 1x1 PNG */
export const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** Ada göre değişen, denetim basamakları geçerli uydurma numara (gerçek bir kişiye ait olması amaçlanmaz). */
export function nationalIdFor(name: string) {
  const seed = createHash('sha256').update(name).digest().readUInt32BE(0) % 100_000_000;
  const d = [1, ...String(seed).padStart(8, '0')].map(Number);
  const odd = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
  const even = d[1]! + d[3]! + d[5]! + d[7]!;
  d.push((((odd * 7 - even) % 10) + 10) % 10);
  d.push(d.reduce((a, b) => a + b, 0) % 10);
  return d.join('');
}
export const serialFor = (name: string) =>
  `Z${createHash('sha256').update(`seri${name}`).digest().readUInt32BE(0).toString().padStart(10, '0').replace(/^(\d{2})(\d{5}).*/, '$1Y$2')}`;

export function identityInput(name: string, roles: string[]) {
  const driver = roles.includes('driver');
  return {
    nationalId: nationalIdFor(name),
    serialNo: serialFor(name),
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

export async function start(
  t: TestContext,
  realShipments: boolean,
  store: Store = createStore(),
  road?: RoadProvider,
  registry: Registry = noRegistry,
  dataKey: Buffer = randomBytes(32),
  /** null: sağlayıcı bağlı değil */
  payments: PaymentProvider | null = testPayments(),
  /** Kopya istek koruması: çoğu test alttaki denetimleri sınadığı için kapalıdır (bkz. repeat.test.ts). */
  repeatGuard: Deps['repeatGuard'] = false,
  roadWaitMs?: number,
) {
  const blobs = memoryBlobs();
  const sent: string[] = [];
  const server = createApp({
    store,
    routing: estimateRouting(),
    road,
    roadWaitMs,
    config: { devMode: true, realShipments, adminEmail: 'yonetici@gmail.com' },
    blobs,
    dataKey,
    registry,
    payments: payments ?? undefined,
    repeatGuard,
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
    const email = `${name}@gmail.com`;
    const password = 'deneme-parolasi-123';
    const identity = identityInput(name, roles);
    const reg = await call('POST', '/api/auth/register', { email, password, phone: '05000000000', roles, identity });
    await call('POST', '/api/auth/verify', { email, password, code: reg.body.devCode });
    if (approve) store.data.users.find((u) => u.email === email)!.identity!.status = 'approved';
    return (await call('POST', '/api/auth/login', { email, password })).body.token as string;
  };

  /** Hesap silme: kullanıcı talep açar (bekleyen talep varsa o kullanılır), yönetici onaylar. */
  const erase = async (token: string, password = 'deneme-parolasi-123') => {
    const requested = await call('POST', '/api/account/deletion', { password }, token);
    if (requested.status !== 200 && !/zaten var/.test(requested.body.error)) return requested;
    const userId = (await call('GET', '/api/me', undefined, token)).body.id;
    const admin = store.data.users.some((u) => u.email === 'yonetici@gmail.com')
      ? (await call('POST', '/api/auth/login', { email: 'yonetici@gmail.com', password: 'deneme-parolasi-123' })).body.token
      : await account('yonetici', ['sender']);
    const request = store.data.deletions.find((r) => r.userId === userId && r.status === 'pending')!;
    return call('POST', `/api/admin/deletions/${request.id}/decision`, { approve: true, note: 'deneme onayı' }, admin);
  };

  return { call, account, erase, sent, base, blobs, store };
}

export const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

/** offerFlow'daki göndericinin başlangıç bakiyesi (kuruş). */
export const OPENING = 200_000;

/** Test için doğrudan deftere bakiye yazar. */
export function fund(store: Store, email: string, amount = OPENING) {
  const userId = store.data.users.find((u) => u.email === email)!.id;
  store.data.ledger.push({ id: randomUUID(), userId, amount, kind: 'adjustment', ref: randomUUID(), at: new Date().toISOString() });
}

/** Bakiyeyi sıfırlar (hesap silme denemeleri için). */
export function drain(store: Store, email: string) {
  const userId = store.data.users.find((u) => u.email === email)!.id;
  const total = store.data.ledger.reduce((sum, e) => (e.userId === userId ? sum + e.amount : sum), 0);
  if (total) fund(store, email, -total);
}

type Call = Awaited<ReturnType<typeof start>>['call'];

/** Gönderici teklifini kesinleştirir: sürücü kabul eder, gönderici ödeyip onaylar. Sürücünün gördüğü teklif döner. */
export async function confirm(call: Call, offerId: string, driver: string, sender: string) {
  const first = await call('POST', `/api/offers/${offerId}/decision`, { accept: true }, driver);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const paid = await call('POST', `/api/offers/${offerId}/decision`, { accept: true }, sender);
  assert.equal(paid.status, 200, JSON.stringify(paid.body));
  const mine = await call('GET', '/api/offers', undefined, driver);
  return { status: 200, body: mine.body.find((o: any) => o.id === offerId) };
}

export async function offerFlow(t: TestContext, realShipments: boolean, store?: Store) {
  const api = await start(t, realShipments, store);
  const driver = await api.account('surucu', ['driver']);
  const sender = await api.account('gonderici', ['sender']);
  fund(api.store, 'gonderici@gmail.com');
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
  assert.equal(JSON.stringify(matches.body).includes('05000000000'), false);
  const offer = await api.call('POST', `/api/shipments/${shipment.body.id}/offers`, { tripId: trip.body.id }, sender);
  assert.equal(offer.body.status, 'pending');
  assert.equal(offer.body.counterpart.phone, undefined);
  const accepted = await confirm(api.call, offer.body.id, driver, sender);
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
