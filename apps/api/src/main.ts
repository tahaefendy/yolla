import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { estimateRouting, osrmRoad, osrmRouting } from '@yolla/core';
import { createApp } from './app.ts';
import { directoryBlobs, memoryBlobs } from './blobs.ts';
import { noRegistry } from './identity.ts';
import { consoleNotifier, expoPush, smtpMail, type Notifier } from './notify.ts';
import { testPayments } from './payments.ts';
import { connectPostgres, createPostgresStore } from './postgres.ts';
import { createStore } from './store.ts';

try {
  process.loadEnvFile('.env');
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
}

const env = process.env;
const devMode = env.DEV_MODE === 'true';

if (!devMode) {
  const missing = ['DATABASE_URL', 'SMTP_URL', 'MAIL_FROM', 'UPLOAD_DIR', 'DATA_KEY'].filter((k) => !env[k]);
  if (missing.length) {
    console.error(`Yayın modunda şu ayarlar zorunlu: ${missing.join(', ')}`);
    process.exit(1);
  }
}

const dataFile = env.DATA_FILE || undefined;
const store = env.DATABASE_URL
  ? await createPostgresStore(await connectPostgres(env.DATABASE_URL))
  : createStore(dataFile);
const uploadDir = env.UPLOAD_DIR || (dataFile ? join(dirname(dataFile), 'uploads') : undefined);

/** Geliştirmede anahtar verilmemişse veri dosyasının yanında bir kez üretilir. */
function dataKey(): Buffer {
  if (env.DATA_KEY) {
    if (!/^[0-9a-fA-F]{64}$/.test(env.DATA_KEY)) throw new Error('DATA_KEY 64 onaltılık karakter olmalı');
    return Buffer.from(env.DATA_KEY, 'hex');
  }
  if (!dataFile) return randomBytes(32);
  const file = join(dirname(dataFile), 'dev.key');
  try {
    return Buffer.from(readFileSync(file, 'utf8').trim(), 'hex');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  const key = randomBytes(32);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, key.toString('hex'), { mode: 0o600 });
  return key;
}

// Herkese açık OSRM deneme sunucusu yalnızca geliştirmede, haritadaki çizim ve yol üzerinde
// eşleştirme için, en çok yaklaşık saniyede bir istekle kullanılır. Yayında kendi yol
// sunucunuz (OSRM_URL) gerekir.
const roadUrl = env.OSRM_URL || (devMode ? 'https://router.project-osrm.org' : '');

const notifier: Notifier = {
  mail: env.SMTP_URL ? await smtpMail(env.SMTP_URL, env.MAIL_FROM ?? 'yolla@localhost') : consoleNotifier.mail,
  push: env.EXPO_PUSH === 'true' ? expoPush : devMode ? consoleNotifier.push : async () => {},
};

const server = createApp({
  store,
  dataKey: dataKey(),
  // Erişilebilir resmi sorgu yok (bkz. identity.ts). KPS erişimi alınınca Registry
  // uygulaması yazılıp burada açık bir ayarla (varsayılan kapalı) bağlanmalı.
  registry: noRegistry,
  // Bakiye yükleme: şimdilik yalnızca geliştirmede sahte (test) sağlayıcı; gerçek para yok.
  // Yayında sağlayıcı yoksa yükleme kapalıdır. Gerçek iyzico bağlanınca (bkz. payments.ts):
  //   payments: env.IYZICO_API_KEY ? iyzicoPayments({ ... }) : devMode ? testPayments() : undefined,
  payments: devMode ? testPayments() : undefined,
  blobs: uploadDir ? directoryBlobs(uploadDir) : memoryBlobs(),
  routing: env.OSRM_URL ? osrmRouting(env.OSRM_URL) : estimateRouting(),
  road: roadUrl ? osrmRoad(roadUrl) : undefined,
  roadIntervalMs: env.OSRM_URL ? 0 : 1100,
  config: {
    devMode,
    demoSupply: devMode && env.DEMO_SUPPLY !== 'false',
    realShipments: env.REAL_SHIPMENTS === 'true',
    adminEmail: env.ADMIN_EMAIL?.toLowerCase() || undefined,
    trustProxy: env.TRUST_PROXY === 'true',
  },
  notifier,
});

const port = Number(env.PORT || 4000);
// Geliştirme modu doğrulama kodunu yanıtta verdiği için yalnızca bu bilgisayardan erişilir.
const host = devMode ? '127.0.0.1' : env.HOST || '127.0.0.1';
server.listen(port, host, () => console.log(`Yolla API: http://${host}:${port}`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => store.save().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
