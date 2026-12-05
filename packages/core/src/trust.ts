/** Güven seviyesi, puanı ve rozetleri. Saklanmaz; her seferinde kayıtlardan hesaplanır. */
export const TRUST = {
  /** Son dakika iptali: alıma bu kadar saatten az kala. */
  lateCancelHours: 24,
  /** Son dakika iptali bu kadar gün boyunca hesaba katılır. */
  lateCancelDays: 180,
} as const;

export interface TrustInput {
  /** Yönetici onaylı kimlik */
  approved: boolean;
  /** Geçerli sürücü belgesi */
  licenseValid: boolean;
  /** Başarılı teslimat sayısı */
  deliveries: number;
  ratingSum: number;
  ratingCount: number;
  lateCancels: number;
}

export type TrustLevel = 'new' | 'trusted' | 'expert';

export const TRUST_LEVEL: Record<TrustLevel, string> = { new: 'Yeni', trusted: 'Güvenilir', expert: 'Usta' };

export interface TrustSummary {
  /** 0–100 */
  score: number;
  level: TrustLevel;
  badges: string[];
  deliveries: number;
  /** Puan yoksa null. */
  rating: number | null;
  ratingCount: number;
  lateCancels: number;
}

export function computeTrust(i: TrustInput): TrustSummary {
  const rating = i.ratingCount ? Math.round((i.ratingSum / i.ratingCount) * 10) / 10 : null;
  const raw =
    (i.approved ? 30 : 0) +
    Math.min(i.deliveries, 20) * 2 +
    (rating === null ? 0 : Math.round((rating - 3) * 15)) -
    i.lateCancels * 10;
  const level: TrustLevel = !i.approved
    ? 'new'
    : i.deliveries >= 15 && i.ratingCount >= 5 && rating! >= 4.5 && i.lateCancels === 0
      ? 'expert'
      : i.deliveries >= 3 && (rating === null || rating >= 4) && i.lateCancels <= 1
        ? 'trusted'
        : 'new';
  const badges: string[] = [];
  if (i.approved) badges.push('Kimliği onaylı');
  if (i.licenseValid) badges.push('Sürücü belgesi geçerli');
  if (i.deliveries >= 10) badges.push('10+ teslimat');
  else if (i.deliveries >= 1) badges.push('Teslimat yaptı');
  if (i.ratingCount >= 3 && rating! >= 4.5) badges.push('Yüksek puanlı');
  if (i.deliveries >= 3 && i.lateCancels === 0) badges.push('Sözünde duruyor');
  return {
    score: Math.min(100, Math.max(0, raw)),
    level,
    badges,
    deliveries: i.deliveries,
    rating,
    ratingCount: i.ratingCount,
    lateCancels: i.lateCancels,
  };
}
