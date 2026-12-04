import { useEffect, useState } from 'react';
import type { RoadPath } from '../../../../packages/core/src/routing.ts';
import { api, type Point } from './api';
import { estimate } from './draft';

export type Road =
  | { status: 'loading' }
  | { status: 'ok'; line: [number, number][]; km: number; hours: number }
  /** Yol alınamadı: iki nokta düz çizgiyle ve kuş uçuşu tahminle gösterilir. */
  | { status: 'failed'; line: [number, number][]; km: number; hours: number };

const cache = new Map<string, Road>();

export function useRoad(from?: Point, to?: Point): Road | undefined {
  const key = from && to ? `from=${from.lat},${from.lon}&to=${to.lat},${to.lon}` : '';
  const [result, setResult] = useState<{ key: string; road: Road }>();

  useEffect(() => {
    if (!from || !to || cache.has(key)) return;
    let cancelled = false;
    // Listede hızlı gezinirken her seçim için istek atılmaz.
    const timer = setTimeout(async () => {
      let road: Road;
      try {
        const r = await api<RoadPath>(`/road?${key}`);
        road = { status: 'ok', line: r.line, km: Math.round(r.distanceKm), hours: Math.max(1, Math.round(r.durationMin / 60)) };
        cache.set(key, road);
      } catch {
        road = {
          status: 'failed',
          line: [
            [from.lat, from.lon],
            [to.lat, to.lon],
          ],
          ...estimate(from, to),
        };
      }
      if (!cancelled) setResult({ key, road });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key]);

  if (!key) return undefined;
  return cache.get(key) ?? (result?.key === key ? result.road : { status: 'loading' });
}

export const roadText = (road?: Road) =>
  !road || road.status === 'loading'
    ? 'yol hesaplanıyor…'
    : road.status === 'ok'
      ? `karayoluyla yaklaşık ${road.km} km · ${road.hours} saat`
      : `kuş uçuşu tahmin: ${road.km} km · ${road.hours} saat (yol alınamadı)`;

/** Çizgi boyunca 0–1 arası orandaki nokta. */
export function along(line: [number, number][], ratio: number): [number, number] {
  const lengths = line.slice(1).map(([lat, lon], i) => Math.hypot(lat - line[i]![0], (lon - line[i]![1]) * 0.78));
  let left = lengths.reduce((sum, n) => sum + n, 0) * ratio;
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i]!) {
      const t = lengths[i] ? left / lengths[i]! : 0;
      const [a, b] = [line[i]!, line[i + 1]!];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    left -= lengths[i]!;
  }
  return line[line.length - 1]!;
}
