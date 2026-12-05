import assert from 'node:assert/strict';
import { test } from 'node:test';
import { city } from '@yolla/core';
import { sanitizeImage } from '../src/images.ts';
import { createStore } from '../src/store.ts';
import { drain, offerFlow, start, identityInput, inHours, PIXEL } from './helpers.ts';

const segment = (marker: number, data: string) => {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([head, Buffer.from(data)]);
};
const jpegWithExif = Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  segment(0xe0, 'JFIF'),
  segment(0xe1, 'Exif GIZLI-KONUM'),
  segment(0xfe, 'GIZLI-YORUM'),
  segment(0xdb, 'tablo'),
  segment(0xda, 'tarama'),
  Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd9]),
  Buffer.from('GIZLI-EK'),
]);

const chunk = (type: string, data: string) => {
  const b = Buffer.alloc(12 + data.length);
  b.writeUInt32BE(data.length, 0);
  b.write(type, 4, 'latin1');
  b.write(data, 8, 'latin1');
  return b;
};
const ihdr = (width: number, height: number) => {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(width, 0);
  b.writeUInt32BE(height, 4);
  return b.toString('latin1');
};

test('JPEG ve PNG meta verisi silinir, bozuk veya başka tür dosya reddedilir', () => {
  const jpeg = sanitizeImage(jpegWithExif)!;
  assert.equal(jpeg.type, 'image/jpeg');
  assert.equal(jpeg.bytes.includes('GIZLI'), false);
  assert.ok(jpeg.bytes.includes('JFIF') && jpeg.bytes.includes('tarama'));
  assert.deepEqual([...jpeg.bytes.subarray(-6)], [0x12, 0xff, 0x00, 0x34, 0xff, 0xd9]);

  const png = sanitizeImage(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr(10, 10)),
      chunk('tEXt', 'GIZLI'),
      chunk('eXIf', 'GIZLI'),
      chunk('IDAT', 'veri'),
      chunk('IEND', ''),
    ]),
  )!;
  assert.equal(png.bytes.includes('GIZLI'), false);
  assert.equal(sanitizeImage(Buffer.from('<svg onload=alert(1)>')), null);
  assert.equal(sanitizeImage(jpegWithExif.subarray(0, 20)), null);
});

test('fotoğrafı yalnızca taraflar görür', async (t) => {
  const f = await offerFlow(t, false);
  const created = await f.call('POST', '/api/shipments', { ...f.shipmentInput, description: 'ikinci' }, f.sender);
  const path = `/api/shipments/${created.body.id}/photo`;
  assert.equal((await f.call('POST', path, { data: Buffer.from('metin').toString('base64') }, f.sender)).status, 415);
  assert.equal((await f.call('POST', path, { data: jpegWithExif.toString('base64') }, f.sender)).status, 200);
  const get = (token: string) => fetch(f.base + path, { headers: { authorization: `Bearer ${token}` } });
  const own = await get(f.sender);
  assert.equal(own.headers.get('content-type'), 'image/jpeg');
  assert.equal(Buffer.from(await own.arrayBuffer()).includes('GIZLI'), false);
  // Sürücü teklif öncesinde, beklemede ve ödeme beklenirken göremez; kesinleşince görür.
  assert.equal((await get(f.driver)).status, 404);
  const offer = await f.call('POST', `/api/shipments/${created.body.id}/offers`, { tripId: f.tripId }, f.sender);
  assert.equal((await get(f.driver)).status, 404);
  await f.call('POST', `/api/offers/${offer.body.id}/decision`, { accept: true }, f.driver);
  assert.equal((await get(f.driver)).status, 404);
  await f.call('POST', `/api/offers/${offer.body.id}/decision`, { accept: true }, f.sender);
  assert.equal((await get(f.driver)).status, 200);
});

test('ücret blokesi kapalıyken tam adres ve fotoğraf sürücünün kabulüyle açılır', async (t) => {
  const api = await start(t, false, undefined, undefined, undefined, undefined, null);
  const driver = await api.account('surucu', ['driver']);
  const sender = await api.account('gonderici', ['sender']);
  const trip = await api.call(
    'POST',
    '/api/trips',
    { origin: city('İstanbul'), destination: city('Erzurum'), stops: [city('Bolu'), city('Erzincan')], departAt: inHours(24), capacityKg: 20, capacityLiters: 80, maxDetourKm: 30 },
    driver,
  );
  const shipment = await api.call(
    'POST',
    '/api/shipments',
    { pickup: { ...city('Bolu'), label: 'Gizli sokak 7' }, dropoff: city('Erzincan'), pickupFrom: inHours(23), pickupTo: inHours(40), deliverBy: inHours(72), weightKg: 3, volumeLiters: 10, description: 'kitap', prohibitedDeclaration: true },
    sender,
  );
  const path = `/api/shipments/${shipment.body.id}/photo`;
  await api.call('POST', path, { data: PIXEL }, sender);
  const get = async () => (await fetch(api.base + path, { headers: { authorization: `Bearer ${driver}` } })).status;
  const offer = await api.call('POST', `/api/shipments/${shipment.body.id}/offers`, { tripId: trip.body.id }, sender);
  const pending = (await api.call('GET', '/api/offers', undefined, driver)).body[0];
  assert.deepEqual([pending.shipment.pickup.label, pending.shipment.hasPhoto, await get()], ['Bolu', false, 404]);
  const accepted = await api.call('POST', `/api/offers/${offer.body.id}/decision`, { accept: true }, driver);
  assert.deepEqual([accepted.body.status, accepted.body.shipment.pickup.label, accepted.body.shipment.hasPhoto, await get()], ['accepted', 'Gizli sokak 7', true, 200]);
});

test('kendi ilanını iptal eder, başkası edemez, karşı tarafa bildirim gider', async (t) => {
  const f = await offerFlow(t, false);
  const other = await f.account('yabanci', ['driver', 'sender']);
  assert.equal((await f.call('POST', `/api/trips/${f.tripId}/cancel`, {}, other)).status, 404);
  assert.equal((await f.call('POST', `/api/shipments/${f.shipmentId}/cancel`, {}, other)).status, 404);
  f.sent.length = 0;
  assert.equal((await f.call('POST', `/api/trips/${f.tripId}/cancel`, {}, f.driver)).body.status, 'cancelled');
  assert.equal((await f.call('GET', '/api/shipments/mine', undefined, f.sender)).body[0].status, 'open');
  assert.deepEqual(f.sent, ['gonderici@gmail.com Teklif iptal edildi']);
});

test('engel listelenir ve kaldırılır', async (t) => {
  const f = await offerFlow(t, false);
  await f.call('POST', `/api/offers/${f.offerId}/block`, {}, f.driver);
  const [entry] = (await f.call('GET', '/api/blocks', undefined, f.driver)).body;
  assert.equal(entry.name, 'gonderici Deneme');
  await f.call('POST', `/api/blocks/${entry.id}/remove`, {}, f.driver);
  assert.deepEqual((await f.call('GET', '/api/blocks', undefined, f.driver)).body, []);
});

test('parola sıfırlama eski oturumu kapatır; kayıtsız adres sızdırılmaz', async (t) => {
  const f = await offerFlow(t, false);
  const email = 'gonderici@gmail.com';
  assert.deepEqual((await f.call('POST', '/api/auth/forgot', { email: 'yok@gmail.com' })).body, {});
  const { devCode } = (await f.call('POST', '/api/auth/forgot', { email })).body;
  const password = 'yeni-deneme-parolasi';
  assert.equal((await f.call('POST', '/api/auth/reset', { email, code: devCode, password })).status, 200);
  assert.equal((await f.call('POST', '/api/auth/reset', { email, code: devCode, password })).status, 400);
  assert.equal((await f.call('GET', '/api/me', undefined, f.sender)).status, 401);
  assert.equal((await f.call('POST', '/api/auth/login', { email, password })).status, 200);
});

test('hesap silme kişisel veriyi kaldırır ve teklifi kapatır', async (t) => {
  const f = await offerFlow(t, false);
  const remove = (password: string) => f.erase(f.sender, password);
  assert.equal((await remove('yanlis')).status, 403);
  // Bloke ücret ve bakiye varken silinemez.
  assert.match((await remove('deneme-parolasi-123')).body.error, /Bloke/);
  await f.call('POST', `/api/shipments/${f.shipmentId}/cancel`, {}, f.sender);
  assert.match((await remove('deneme-parolasi-123')).body.error, /bakiye var/);
  drain(f.store, 'gonderici@gmail.com');
  assert.equal((await remove('deneme-parolasi-123')).status, 200);
  assert.equal((await f.call('GET', '/api/me', undefined, f.sender)).status, 401);
  const [offer] = (await f.call('GET', '/api/offers', undefined, f.driver)).body;
  assert.equal(offer.status, 'cancelled');
  assert.equal(offer.counterpart.name, 'Silinmiş kullanıcı');
  assert.equal(offer.shipment.description, '(silindi)');
  // Aynı adresle yeniden kayıt olunabilir.
  await f.account('gonderici', ['sender']);
});

test('geçersiz bildirim anahtarı reddedilir', async (t) => {
  const f = await offerFlow(t, false);
  assert.equal((await f.call('POST', '/api/push-tokens', { token: 'abc' }, f.driver)).status, 400);
  assert.equal((await f.call('POST', '/api/push-tokens', { token: 'ExponentPushToken[abc123]' }, f.driver)).status, 200);
});

test('devasa boyut bildiren görsel reddedilir', () => {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const png = (w: number, h: number) => Buffer.concat([signature, chunk('IHDR', ihdr(w, h)), chunk('IDAT', 'v'), chunk('IEND', '')]);
  assert.ok(sanitizeImage(png(100, 100)));
  assert.equal(sanitizeImage(png(60000, 60000)), null);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x08, 0x08, 0xff, 0xff, 0xff, 0xff, 0x01]);
  assert.equal(sanitizeImage(Buffer.concat([Buffer.from([0xff, 0xd8]), sof, jpegWithExif.subarray(2)])), null);
});

test('kayıt ve sıfırlama yanıtı hesabın varlığını ele vermez', async (t) => {
  const api = await start(t, false);
  await api.account('var', ['sender']);
  const body = { email: 'var@gmail.com', password: 'baska-bir-parola', phone: '05000000000', roles: ['sender'], identity: identityInput('x', ['sender']) };
  const again = await api.call('POST', '/api/auth/register', body);
  assert.deepEqual([again.status, again.body], [200, {}]);
  assert.ok(api.sent.includes('var@gmail.com Yolla hesabınız zaten var'));
  assert.equal((await api.call('POST', '/api/auth/login', body)).status, 401);
});

test('kullanıcı başına açık ilan ve teklif başına şikayet sınırlıdır', async (t) => {
  const f = await offerFlow(t, false);
  const statuses: number[] = [];
  for (let i = 0; i < 21; i++) statuses.push((await f.call('POST', '/api/shipments', f.shipmentInput, f.sender)).status);
  assert.equal(statuses.filter((s) => s === 200).length, 20);
  assert.equal(statuses.at(-1), 409);
  const complain = () => f.call('POST', `/api/offers/${f.offerId}/complaints`, { text: 'x' }, f.sender);
  for (let i = 0; i < 5; i++) assert.equal((await complain()).status, 200);
  assert.equal((await complain()).status, 409);
});

test('çıkış zamanı geçmiş yolculukta teklif kabul edilemez', async (t) => {
  const store = createStore();
  const f = await offerFlow(t, false, store);
  const created = await f.call('POST', '/api/shipments', f.shipmentInput, f.sender);
  const offer = await f.call('POST', `/api/shipments/${created.body.id}/offers`, { tripId: f.tripId }, f.sender);
  store.data.trips[0]!.departAt = new Date(Date.now() - 1000).toISOString();
  const accepted = await f.call('POST', `/api/offers/${offer.body.id}/decision`, { accept: true }, f.driver);
  assert.equal(accepted.status, 409);
});
