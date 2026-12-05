import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeTrust, PRICING, quoteFee, riskWarnings, sizeClass } from '../src/index.ts';

test('ücret: mesafe ve boyut sınıfına göre tam TL, alt ve üst sınırla', () => {
  assert.equal(sizeClass(0.5, 2).id, 'envelope');
  assert.equal(sizeClass(0.5, 3).id, 'small');
  assert.equal(sizeClass(11, 10).id, 'large');
  assert.equal(sizeClass(100, 1000).id, 'xlarge');
  // (50 + 0,60 × 850) × 1,30 = 728 TL
  assert.deepEqual(quoteFee(850.2, 3, 10), { amount: 72_800, distanceKm: 850, size: 'small' });
  assert.equal(quoteFee(0, 0.1, 0.1).amount, PRICING.minKurus);
  assert.equal(quoteFee(100_000, 100, 1000).amount, PRICING.maxKurus);
  for (const km of [1, 7, 333, 1234]) assert.equal(quoteFee(km, 7, 30).amount % PRICING.roundKurus, 0);
  assert.throws(() => quoteFee(Number.NaN, 1, 1));
});

test('riskli sözcük uyarısı: ekli biçimleri bulur, benzer masum sözcükleri atlar', () => {
  const categories = (s: string) => riskWarnings(s).map((w) => w.category);
  assert.deepEqual(categories('Av TÜFEĞİ ve mermiler'), ['Silah ve mühimmat']);
  assert.deepEqual(categories('yanici tiner ve gaz'), ['Yanıcı madde ve gaz']);
  assert.deepEqual(categories('Babama ilacı'), ['İlaç ve tıbbi ürün']);
  assert.equal(categories('nakit para').length, 1);
  for (const clean of ['kitap kolisi', 'gazete arşivi', 'masanın altında duran kamera', 'asılı tablo', 'parça yedek', 'pilot kıyafeti', 'hapishane romanı']) {
    assert.deepEqual(riskWarnings(clean), [], clean);
  }
});

test('güven: onaysız hesap yeni; son dakika iptali puanı ve seviyeyi düşürür', () => {
  const base = { approved: true, licenseValid: true, deliveries: 16, ratingSum: 30, ratingCount: 6, lateCancels: 0 };
  const best = computeTrust(base);
  assert.equal(best.level, 'expert');
  assert.ok(best.badges.includes('Sözünde duruyor'));
  const late = computeTrust({ ...base, lateCancels: 2 });
  assert.equal(late.level, 'new');

  assert.ok(late.score < best.score);
  assert.equal(late.badges.includes('Sözünde duruyor'), false);
  assert.equal(computeTrust({ ...base, approved: false }).level, 'new');
  assert.equal(computeTrust({ ...base, deliveries: 0, ratingCount: 0, ratingSum: 0, lateCancels: 9 }).score, 0);
});
