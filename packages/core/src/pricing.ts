/**
 * Taşıma ücreti. Formül ve değerler yalnızca burada tanımlıdır; sunucu hesaplar,
 * web ve mobil boyut seçicisi aynı sınıfları kullanır. Tutarlar kuruş cinsinden tam sayıdır.
 *
 *   ham ücret = (PRICING.baseKurus + PRICING.perKmKurus × km) × boyut yüzdesi / 100
 *   ücret     = ham ücret, tam TL'ye yuvarlanır ve [minKurus, maxKurus] aralığında tutulur
 *
 * km: alım–teslim arası yol mesafesi (tam sayıya yuvarlanır). Platform komisyonu yoktur.
 */
export const PRICING = {
  /** 50 TL */
  baseKurus: 5_000,
  /** 0,60 TL / km */
  perKmKurus: 60,
  /** 75 TL */
  minKurus: 7_500,
  /** 5.000 TL */
  maxKurus: 500_000,
  roundKurus: 100,
} as const;

/** Küçükten büyüğe. Gönderi, ağırlık ve hacminin ikisine de sığdığı ilk sınıfa girer. */
export const SIZE_CLASSES = [
  { id: 'envelope', label: 'Zarf', example: 'Evrak, dosya', hint: 'en fazla 500 g', maxKg: 0.5, maxLiters: 2, percent: 100 },
  { id: 'small', label: 'Küçük koli', example: 'Ayakkabı kutusu kadar', hint: 'en fazla 3 kg', maxKg: 3, maxLiters: 15, percent: 130 },
  { id: 'medium', label: 'Orta koli', example: 'Sırt çantası veya kabin bavulu kadar', hint: 'en fazla 10 kg', maxKg: 10, maxLiters: 50, percent: 180 },
  { id: 'large', label: 'Büyük koli', example: 'Büyük bavul kadar', hint: 'en fazla 25 kg', maxKg: 25, maxLiters: 120, percent: 260 },
  { id: 'xlarge', label: 'Çok büyük', example: 'Büyük bavula sığmayan eşya', hint: '25 kg üstü', maxKg: 100, maxLiters: 1000, percent: 400 },
] as const;

export type SizeId = (typeof SIZE_CLASSES)[number]['id'];

export const sizeClass = (weightKg: number, volumeLiters: number) =>
  SIZE_CLASSES.find((c) => weightKg <= c.maxKg && volumeLiters <= c.maxLiters) ?? SIZE_CLASSES[SIZE_CLASSES.length - 1]!;

export interface Fee {
  /** Kuruş */
  amount: number;
  distanceKm: number;
  size: SizeId;
}

export function quoteFee(distanceKm: number, weightKg: number, volumeLiters: number): Fee {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) throw new Error('Geçersiz mesafe');
  const km = Math.round(distanceKm);
  const size = sizeClass(weightKg, volumeLiters);
  const raw = ((PRICING.baseKurus + PRICING.perKmKurus * km) * size.percent) / 100;
  const rounded = Math.round(raw / PRICING.roundKurus) * PRICING.roundKurus;
  return { amount: Math.min(PRICING.maxKurus, Math.max(PRICING.minKurus, rounded)), distanceKm: km, size: size.id };
}
