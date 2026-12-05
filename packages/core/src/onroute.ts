/**
 * Yol geometrisine dayalı "yol üzerinde" eşleştirmesi. Güzergâhın yol çizgisi
 * (ardışık her nokta çifti için bir RoadPath) bir kez alınır; alım ve teslim
 * noktaları bu çizgiye yerelde izdüşürülür. İlan başına ek yol isteği gerekmez.
 */
import { haversineKm, type RoadPath } from './routing.ts';
import type { Point } from './types.ts';

export const ON_ROUTE = {
  /** İki nokta da yola bu kadar yakınsa "yol üzerinde" sayılır. */
  maxOffKm: 10,
  /** Kuş uçuşu yoldan ayrılma mesafesini yol mesafesine çeviren kaba katsayı. */
  roadFactor: 1.25,
  /** Yoldan ayrılan kısımda varsayılan hız. */
  detourSpeedKmh: 50,
  /** Güzergâh boyunca bu kadarlık geri sıra aynı yer sayılır (izdüşüm hatası). */
  samePlaceKm: 2,
  /** Ters yön kararı: noktaya en yakın geçişten en çok bu kadar uzak geçişler de olası sayılır. */
  passSlackKm: 5,
} as const;

/** Noktanın güzergâhın bir parçasına en yakın yeri. */
interface Pass {
  /** Çıkıştan itibaren yol mesafesi ve süresi. */
  km: number;
  min: number;
  offKm: number;
}

/** Güzergâh sırasında her çizgi parçası için bir geçiş. */
function passes(path: RoadPath[], p: Point): Pass[] {
  const kx = 111.32 * Math.cos((p.lat * Math.PI) / 180);
  const ky = 110.57;
  const out: Pass[] = [];
  let startKm = 0;
  let startMin = 0;
  for (const segment of path) {
    const points = segment.line.map(([lat, lon]) => [(lon - p.lon) * kx, (lat - p.lat) * ky] as const);
    const lengths = points.slice(1).map(([x, y], i) => Math.hypot(x - points[i]![0], y - points[i]![1]));
    const total = lengths.reduce((a, b) => a + b, 0);
    let before = 0;
    for (let i = 0; i < lengths.length; i++) {
      const [ax, ay] = points[i]!;
      const [bx, by] = points[i + 1]!;
      const length = lengths[i]!;
      const t = length ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / (length * length))) : 0;
      const fraction = total ? (before + t * length) / total : 0;
      out.push({
        km: startKm + fraction * segment.distanceKm,
        min: startMin + fraction * segment.durationMin,
        offKm: Math.hypot(ax + t * (bx - ax), ay + t * (by - ay)),
      });
      before += length;
    }
    startKm += segment.distanceKm;
    startMin += segment.durationMin;
  }
  return out;
}

export interface RoadFit {
  detourKm: number;
  /** Çıkıştan itibaren dakika (yoldan ayrılma süresi dahil). */
  pickupMin: number;
  dropoffMin: number;
  /** Paketin güzergâh üzerinde taşındığı mesafe. */
  carriedKm: number;
  totalKm: number;
  onRoute: boolean;
}

/**
 * Alım güzergâhta teslimden önce gelecek şekilde yola en yakın iki geçişi bulur.
 * Böyle bir sıra yoksa (ters yön) null döner.
 */
export function fitOnRoad(path: RoadPath[], pickup: Point, dropoff: Point): RoadFit | null {
  const from = passes(path, pickup);
  const to = passes(path, dropoff);
  let next = 0;
  let nearest: Pass | undefined;
  let best: [Pass, Pass] | undefined;
  for (const drop of to) {
    while (next < from.length && from[next]!.km <= drop.km + ON_ROUTE.samePlaceKm) {
      if (!nearest || from[next]!.offKm < nearest.offKm) nearest = from[next]!;
      next++;
    }
    if (nearest && (!best || nearest.offKm + drop.offKm < best[0].offKm + best[1].offKm)) best = [nearest, drop];
  }
  if (!best) return null;
  const [a, b] = best;
  const offMin = (km: number) => ((km * ON_ROUTE.roadFactor) / ON_ROUTE.detourSpeedKmh) * 60;
  return {
    detourKm: 2 * (a.offKm + b.offKm) * ON_ROUTE.roadFactor,
    pickupMin: a.min + offMin(a.offKm),
    dropoffMin: b.min + offMin(2 * a.offKm + b.offKm),
    carriedKm: Math.max(0, b.km - a.km),
    totalKm: path.reduce((sum, s) => sum + s.distanceKm, 0),
    onRoute: a.offKm <= ON_ROUTE.maxOffKm && b.offKm <= ON_ROUTE.maxOffKm,
  };
}

/** Teslim noktasının güzergâhtaki bütün olası geçişleri alımdan belirgin biçimde önce mi (ters yön). */
export function isBackward(path: RoadPath[], pickup: Point, dropoff: Point): boolean {
  const likely = (p: Point) => {
    const all = passes(path, p);
    const min = Math.min(...all.map((x) => x.offKm));
    return all.filter((x) => x.offKm <= min + ON_ROUTE.passSlackKm).map((x) => x.km);
  };
  return Math.max(...likely(dropoff)) < Math.min(...likely(pickup)) - ON_ROUTE.samePlaceKm;
}

/** Yol alınamadığında yön denetimi için noktaları birleştiren düz çizgi. */
export const straightPath = (points: Point[]): RoadPath[] =>
  points.slice(1).map((p, i) => ({
    distanceKm: haversineKm(points[i]!, p),
    durationMin: 0,
    line: [
      [points[i]!.lat, points[i]!.lon],
      [p.lat, p.lon],
    ],
  }));
