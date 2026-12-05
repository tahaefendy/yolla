// Ağ kullanmayan sahte yol sağlayıcısı: Ankara–İstanbul otoyolunun kaba şekli.
import { areaOf, haversineKm, PROVINCE_ROWS, type Area, type Point, type RoadPath, type RoadProvider } from '../src/index.ts';

export function place(province: string, district?: string): Area {
  const row = PROVINCE_ROWS.find((r) => r[0] === province)!;
  const d = district ? row[3].find((x) => x[0] === district)! : undefined;
  return areaOf({ label: d ? `${d[0]}, ${province}` : province, lat: d?.[1] ?? row[1], lon: d?.[2] ?? row[2] });
}

/** Doğudan batıya: Kızılcahamam, Gerede, Bolu, Düzce, Sakarya, Kocaeli. */
const HIGHWAY: [number, number][] = [
  [40.35, 32.55],
  [40.79, 32.2],
  [40.72, 31.6],
  [40.82, 31.17],
  [40.74, 30.4],
  [40.77, 29.95],
];

function build(from: Point, to: Point): RoadPath {
  // Kuzey hattındaki iki nokta arasında otoyol izlenir; diğerleri düz çizgidir.
  const northern = from.lat > 39.8 && to.lat > 39.8;
  const [west, east] = [Math.min(from.lon, to.lon), Math.max(from.lon, to.lon)];
  const via = northern ? HIGHWAY.filter(([, lon]) => lon > west + 0.05 && lon < east - 0.05) : [];
  via.sort((a, b) => (from.lon > to.lon ? b[1] - a[1] : a[1] - b[1]));
  const line: [number, number][] = [[from.lat, from.lon], ...via, [to.lat, to.lon]];
  const distanceKm = line.slice(1).reduce((sum, [lat, lon], i) => sum + haversineKm({ lat: line[i]![0], lon: line[i]![1] }, { lat, lon }), 0);
  return { line, distanceKm, durationMin: (distanceKm / 80) * 60 };
}

export function fakeRoad() {
  const asked: string[] = [];
  const road: RoadProvider = async (from, to) => {
    asked.push(`${from.lat},${from.lon}>${to.lat},${to.lon}`);
    return build(from, to);
  };
  return { road, asked, path: (...points: Point[]) => points.slice(1).map((p, i) => build(points[i]!, p)) };
}
