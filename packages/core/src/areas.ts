/**
 * İl / ilçe alanları. Girişsiz öneriler ve henüz kabul edilmemiş sürücü teklifleri
 * tam nokta ve kullanıcının yazdığı etiket yerine bu alanları gösterir.
 */
import { haversineKm } from './routing.ts';
import { PROVINCE_ROWS } from './turkey-places.ts';
import type { Point } from './types.ts';

export type Area = Required<Point>;

const AREAS: Area[] = PROVINCE_ROWS.flatMap(([province, lat, lon, districts]) => [
  { label: province, lat, lon },
  ...districts.map(([district, dLat, dLon]) => ({ label: `${district}, ${province}`, lat: dLat ?? lat, lon: dLon ?? lon })),
]);

const BY_LABEL = new Map(AREAS.map((a) => [a.label, a]));

/** Etiketi bilinen bir il / ilçe olsa bile nokta o merkezden bu kadar uzaksa etikete güvenilmez. */
const LABEL_RADIUS_KM = 60;

/**
 * Noktanın il / ilçesi; koordinat o alanın merkezidir. Dönen etiket her zaman sabit
 * listedendir: kullanıcının yazdığı serbest metin hiçbir zaman geri verilmez.
 */
export function areaOf(p: Point): Area {
  const named = p.label === undefined ? undefined : BY_LABEL.get(p.label.replace(/ \(haritadan\)$/, ''));
  if (named && haversineKm(named, p) <= LABEL_RADIUS_KM) return { ...named };
  let best = AREAS[0]!;
  let bestKm = Infinity;
  for (const area of AREAS) {
    const km = haversineKm(area, p);
    if (km < bestKm) [best, bestKm] = [area, km];
  }
  return { ...best };
}
