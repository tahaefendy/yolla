// Yerel geliştirme için örnek sürücü ve yolculuk. API DEV_MODE=true ile çalışıyor olmalı.
// E-posta yalnızca izinli sağlayıcılardan olabilir (bkz. packages/core/src/contact.ts). Adresler uydurmadır;
// SMTP bağlı bir kurulumda bu betiği çalıştırmayın.
const base = 'http://127.0.0.1:4000/api';
// 1x1 örnek görsel; gerçek belge kullanmayın.
const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const driver = {
  identity: {
    nationalId: '10000000146',
    serialNo: 'A12B34567',
    firstName: 'Deneme',
    lastName: 'Sürücü',
    birthDate: '1990-05-01',
    consent: true,
    biometricConsent: true,
    license: { number: 'AB123456', class: 'B', issuedAt: '2015-01-01', expiresAt: '2035-01-01', front: pixel, back: pixel },
    selfie: { center: pixel, up: pixel, down: pixel, right: pixel, left: pixel },
  },
  email: 'yolla.deneme.surucu@icloud.com',
  password: 'yalnizca-yerel-deneme',
  phone: '05000000000',
  roles: ['driver'],
};

async function post(path, body, token) {
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok && res.status !== 409) throw new Error(`${path}: ${data.error}`);
  return { status: res.status, data };
}

const reg = await post('/auth/register', driver);
// Örnek kimlik başka hesaptaysa bu, kurallar değişmeden önce açılmış örnek sürücüdür.
if (reg.status === 409) driver.email = 'surucu@example.test';
if (reg.data.devCode) await post('/auth/verify', { ...driver, code: reg.data.devCode });
const { data } = await post('/auth/login', driver);

if (data.user.verification !== 'approved') {
  console.log(`Sürücü kaydedildi: ${driver.email} (parola bu dosyada). Yönetim panelinde kimliğini onaylayıp betiği yeniden çalıştırın.`);
  process.exit(0);
}

const city = (label, lat, lon) => ({ label, lat, lon });
await post(
  '/trips',
  {
    origin: city('İstanbul', 41.0082, 28.9784),
    destination: city('Erzurum', 39.9043, 41.2679),
    stops: [city('Bolu', 40.7392, 31.6089), city('Erzincan', 39.75, 39.5)],
    departAt: new Date(Date.now() + 48 * 3_600_000).toISOString(),
    capacityKg: 25,
    capacityLiters: 120,
    maxDetourKm: 30,
  },
  data.token,
);
console.log(`Örnek yolculuk eklendi. Sürücü girişi: ${driver.email} (parola bu dosyada).`);
