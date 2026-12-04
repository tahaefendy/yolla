import type { Point } from './types.ts';

export interface Leg {
  distanceKm: number;
  durationMin: number;
}

export interface RoutingProvider {
  /** Ardışık her nokta çifti için bir bacak döner. */
  legs(points: Point[]): Promise<Leg[]>;
}

export function haversineKm(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** OSRM yokken kullanılan kaba tahmin. Gerçek yol mesafesi değildir. */
export function estimateRouting(roadFactor = 1.25, speedKmh = 70): RoutingProvider {
  return {
    async legs(points) {
      return points.slice(1).map((p, i) => {
        const distanceKm = haversineKm(points[i]!, p) * roadFactor;
        return { distanceKm, durationMin: (distanceKm / speedKmh) * 60 };
      });
    },
  };
}

export function osrmRouting(baseUrl: string, fetchImpl: typeof fetch = fetch): RoutingProvider {
  return {
    async legs(points) {
      const coords = points.map((p) => `${p.lon},${p.lat}`).join(';');
      const res = await fetchImpl(
        `${baseUrl.replace(/\/$/, '')}/route/v1/driving/${coords}?overview=false`,
        { signal: AbortSignal.timeout(5000) },
      );
      if (!res.ok) throw new Error(`OSRM yanıtı: ${res.status}`);
      const body = (await res.json()) as {
        code: string;
        routes?: { legs: { distance: number; duration: number }[] }[];
      };
      const route = body.routes?.[0];
      if (body.code !== 'Ok' || !route) throw new Error(`OSRM rota bulamadı: ${body.code}`);
      return route.legs.map((l) => ({ distanceKm: l.distance / 1000, durationMin: l.duration / 60 }));
    },
  };
}
