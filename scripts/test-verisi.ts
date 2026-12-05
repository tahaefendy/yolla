// Yerel deneme için toplu sahte veri: her ilden 3 farklı ile yolculuk, gönderi ve bekleyen teklif.
// Kullanım: önce API'yi kapatın, sonra `npm run test-verisi` (silmek için `npm run test-verisi -- --sil`).
// Yalnızca DEV_MODE ve dosya deposunda çalışır; önceki toplu veriyi yenisiyle değiştirir.
import { randomBytes, randomUUID } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { estimateRouting } from '../packages/core/src/index.ts';
import { PROVINCE_ROWS } from '../packages/core/src/turkey-places.ts';
import { createApp } from '../apps/api/src/app.ts';
import { directoryBlobs } from '../apps/api/src/blobs.ts';
import { identityKeys, noRegistry, vault, type Person } from '../apps/api/src/identity.ts';
import { testPayments } from '../apps/api/src/payments.ts';
import { hashPassword, newToken, sha256 } from '../apps/api/src/security.ts';
import { createStore } from '../apps/api/src/store.ts';
import { nationalIdFor, serialFor } from '../apps/api/test/helpers.ts';

const DOMAIN = '@toplu.yolla.test';
const stop = (message: string): never => {
  console.error(`[test-verisi] ${message}`);
  process.exit(1);
};

process.chdir(join(import.meta.dirname, '..'));
if (existsSync('.env')) process.loadEnvFile('.env');
const env = process.env;
if (env.DEV_MODE !== 'true') stop('Yalnızca DEV_MODE=true iken çalışır.');
if (env.DATABASE_URL) stop('PostgreSQL ayarlıyken çalışmaz; yalnızca geliştirme veri dosyası.');
const dataFile = env.DATA_FILE || stop('DATA_FILE ayarlı değil; veri kalıcı olmaz.');
const apiPort = Number(env.PORT || 4000);
const free = await new Promise<boolean>((resolve) => {
  const probe = createServer()
    .once('error', () => resolve(false))
    .once('listening', () => probe.close(() => resolve(true)))
    .listen(apiPort, '127.0.0.1');
});
if (!free) stop(`API açık görünüyor (${apiPort}). Önce kapatın, yoksa eklenen veri ezilir.`);

const keyFile = join(dirname(dataFile), 'dev.key');
const key = env.DATA_KEY || (existsSync(keyFile) ? readFileSync(keyFile, 'utf8').trim() : stop('Veri anahtarı yok; önce API’yi bir kez çalıştırın.'));
const dataKey = Buffer.from(key, 'hex');

if (existsSync(dataFile)) {
  mkdirSync('backups', { recursive: true });
  const backup = join('backups', `veri-${Date.now()}.json`);
  copyFileSync(dataFile, backup);
  console.log(`[test-verisi] Yedek alındı: ${backup}`);
}

const store = createStore(dataFile);
const db = store.data;

// Önceki toplu veri ve ona bağlı kayıtlar silinir.
const old = new Set(db.users.filter((u) => u.email.endsWith(DOMAIN)).map((u) => u.id));
const oldTrips = new Set(db.trips.filter((t) => old.has(t.driverId)).map((t) => t.id));
const oldShipments = new Set(db.shipments.filter((s) => old.has(s.senderId)).map((s) => s.id));
const linked = db.offers.filter((o) => oldTrips.has(o.tripId) || oldShipments.has(o.shipmentId));
if (linked.some((o) => o.status === 'accepted')) stop('Kabul edilmiş toplu teklif var; önce panelden iptal edin.');
db.offers = db.offers.filter((o) => !linked.includes(o));
db.trips = db.trips.filter((t) => !oldTrips.has(t.id));
db.shipments = db.shipments.filter((s) => !oldShipments.has(s.id));
db.users = db.users.filter((u) => !old.has(u.id));
db.sessions = db.sessions.filter((s) => !old.has(s.userId));
db.notifications = db.notifications.filter((n) => !old.has(n.userId));
db.ledger = db.ledger.filter((e) => !old.has(e.userId));
db.deletions = db.deletions.filter((r) => !old.has(r.userId));

if (process.argv.includes('--sil')) {
  await store.save();
  console.log(`[test-verisi] Silindi: ${old.size} hesap, ${oldTrips.size} yolculuk, ${oldShipments.size} gönderi.`);
  process.exit(0);
}

const v = vault(dataKey);
const password = randomBytes(12).toString('base64url');
const passwordHash = await hashPassword(password);
const tokens = new Map<string, string>();

function addUser(role: 'driver' | 'sender', n: number, province: string) {
  const id = randomUUID();
  const code = String(n + 1).padStart(2, '0');
  const email = `${role === 'driver' ? 'surucu' : 'gonderici'}.${code}${DOMAIN}`;
  const title = role === 'driver' ? 'Sürücü' : 'Gönderici';
  const person: Person = { nationalId: nationalIdFor(email), serialNo: serialFor(email), firstName: `Test ${title}`, lastName: province, birthDate: '1990-05-01' };
  const now = new Date().toISOString();
  db.users.push({
    id,
    email,
    name: `${person.firstName} ${province}`,
    phone: `0500000${role === 'driver' ? '1' : '2'}${code.padStart(3, '0')}`,
    roles: [role],
    passwordHash,
    verified: true,
    createdAt: now,
    identity: { sealed: v.sealPerson(person), ...identityKeys(v, person), photos: {}, ...(role === 'driver' ? { licenseExpiresAt: '2035-01-01' } : {}), registry: 'unavailable', status: 'approved', submittedAt: now, consentAt: now },
  });
  const token = newToken();
  db.sessions.push({ tokenHash: sha256(token), userId: id, expiresAt: Date.now() + 3_600_000 });
  tokens.set(id, token);
  return id;
}

const places = PROVINCE_ROWS.map(([label, lat, lon]) => ({ label, lat, lon }));
const users = places.map((p, i) => ({ driver: addUser('driver', i, p.label), sender: addUser('sender', i, p.label) }));
// Gönderici teklif gönderebilmek ve ödeyip onaylayabilmek için bakiye ister (deneme parası).
for (const u of users) {
  db.ledger.push({ id: randomUUID(), userId: u.sender, amount: 500_000, kind: 'adjustment', ref: randomUUID(), note: 'Toplu test verisi', at: new Date().toISOString() });
}

const app = createApp({
  store,
  dataKey,
  registry: noRegistry,
  payments: testPayments(),
  blobs: directoryBlobs(env.UPLOAD_DIR || join(dirname(dataFile), 'uploads')),
  routing: estimateRouting(),
  road: undefined,
  roadIntervalMs: 0,
  config: { devMode: true, realShipments: false, adminEmail: undefined, trustProxy: true },
  notifier: { mail: async () => {}, push: async () => {} },
});
await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}/api`;

let requests = 0;
async function post(user: string, path: string, body: unknown) {
  // Betik tek istemci olduğu için hız sınırına takılmasın diye her isteğe ayrı adres yazılır.
  const n = ++requests;
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${tokens.get(user)}`, 'x-forwarded-for': `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}` },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as any;
  if (!res.ok) throw new Error(`${path}: ${res.status} ${data.error ?? ''}`);
  return data;
}

const at = (days: number, time: string) => {
  const d = new Date(Date.now() + days * 86_400_000);
  return new Date(`${d.toISOString().slice(0, 10)}T${time}:00+03:00`).toISOString();
};
const SIZES = [
  { kg: 0.5, liters: 2, text: 'Evrak dosyası' },
  { kg: 3, liters: 15, text: 'Ayakkabı kutusu' },
  { kg: 10, liters: 50, text: 'Kitap kolisi' },
];
/** Her ilden üç farklı varış: sabit adımlarla seçilir, hiçbiri kendisi olmaz ve tekrarlanmaz. */
const STEPS = [13, 34, 57];

const count = { trips: 0, shipments: 0, offers: 0, failed: 0 };
const problems = new Set<string>();
for (const [i, from] of places.entries()) {
  for (const [k, step] of STEPS.entries()) {
    const to = places[(i + step) % places.length]!;
    const size = SIZES[k]!;
    const day = 2 + ((i + k * 4) % 12);
    try {
      const trip = await post(users[i]!.driver, '/trips', {
        origin: from, destination: to, stops: [], departAt: at(day, '12:00'), capacityKg: 30, capacityLiters: 150, maxDetourKm: 20,
      });
      count.trips++;
      const shipment = await post(users[i]!.sender, '/shipments', {
        pickup: from, dropoff: to, pickupFrom: at(day, '09:00'), pickupTo: at(day, '18:00'), deliverBy: at(day + 3, '23:00'),
        weightKg: size.kg, volumeLiters: size.liters, description: size.text, prohibitedDeclaration: true,
      });
      count.shipments++;
      // Üçte biri gönderici teklifi, üçte biri sürücü teklifi, kalanı teklifsiz (arama denemek için).
      if (k === 0) await post(users[i]!.sender, `/shipments/${shipment.id}/offers`, { tripId: trip.id });
      if (k === 1) await post(users[i]!.driver, `/trips/${trip.id}/offers`, { shipmentId: shipment.id });
      if (k < 2) count.offers++;
    } catch (e) {
      count.failed++;
      problems.add(e instanceof Error ? e.message : String(e));
    }
  }
}

db.sessions = db.sessions.filter((s) => !tokens.has(s.userId));
await new Promise<void>((resolve) => app.close(() => resolve()));
await store.save();
appendFileSync(
  join(dirname(dataFile), 'test-hesaplari.txt'),
  `\nToplu test hesapları (${new Date().toLocaleString('tr-TR')})\nE-posta: surucu.01${DOMAIN} … surucu.${places.length}${DOMAIN} ve gonderici.01${DOMAIN} … (numara = il sırası)\nOrtak parola: ${password}\n`,
);
console.log(`[test-verisi] ${places.length} il: ${users.length * 2} hesap, ${count.trips} yolculuk, ${count.shipments} gönderi, ${count.offers} bekleyen teklif; hata ${count.failed}.`);
for (const p of [...problems].slice(0, 5)) console.log(`  ${p}`);
process.exit(0);
