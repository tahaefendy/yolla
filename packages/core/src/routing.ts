import type { Point } from './types.ts';

export interface Leg {
  distanceKm: number;
  durationMin: number;
}

export interface RoutingProvider {
  /** Gerçek yol mesafesi değil, kaba tahmin: yol çizgisi varsa eşleştirmede çizgiye güvenilir. */
  estimated?: boolean;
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
    estimated: true,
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

export interface RoadPath extends Leg {
  /** Yolu izleyen [enlem, boylam] noktaları. */
  line: [number, number][];
}

export type RoadProvider = (from: Point, to: Point) => Promise<RoadPath>;

/** Haritada çizmek için iki nokta arasındaki yolun şeklini verir. */
export function osrmRoad(baseUrl: string, fetchImpl: typeof fetch = fetch): RoadProvider {
  return async (from, to) => {
    const res = await fetchImpl(
      `${baseUrl.replace(/\/$/, '')}/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson`,
      { signal: AbortSignal.timeout(8000) },
    );
    if (!res.ok) throw new Error(`OSRM yanıtı: ${res.status}`);
    const body = (await res.json()) as {
      code: string;
      routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[];
    };
    const route = body.routes?.[0];
    if (body.code !== 'Ok' || !route) throw new Error(`OSRM rota bulamadı: ${body.code}`);
    return {
      distanceKm: route.distance / 1000,
      durationMin: route.duration / 60,
      line: simplifyLine(route.geometry.coordinates.map(([lon, lat]) => [lat, lon])),
    };
  };
}

/** Douglas–Peucker: yoldan en çok `tolerance` derece (yaklaşık 200 m) sapan daha az noktalı çizgi. */
export function simplifyLine(line: [number, number][], tolerance = 0.002): [number, number][] {
  if (line.length < 3) return line;
  const keep = new Set([0, line.length - 1]);
  const stack: [number, number][] = [[0, line.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    const [aLat, aLon] = line[first]!;
    const [bLat, bLon] = line[last]!;
    const dLat = bLat - aLat;
    const dLon = bLon - aLon;
    const length = dLat * dLat + dLon * dLon;
    let far = 0;
    let at = -1;
    for (let i = first + 1; i < last; i++) {
      const [lat, lon] = line[i]!;
      const t = length ? Math.max(0, Math.min(1, ((lat - aLat) * dLat + (lon - aLon) * dLon) / length)) : 0;
      const distance = Math.hypot(lat - aLat - t * dLat, lon - aLon - t * dLon);
      if (distance > far) [far, at] = [distance, i];
    }
    if (far > tolerance) {
      keep.add(at);
      stack.push([first, at], [at, last]);
    }
  }
  return line.filter((_, i) => keep.has(i));
}
