import type { Point } from './types.ts';

/** MVP koridoru: İstanbul–Erzurum ve ara şehirler (yaklaşık şehir merkezleri). */
export const CORRIDOR: readonly Required<Point>[] = [
  { label: 'İstanbul', lat: 41.0082, lon: 28.9784 },
  { label: 'Kocaeli', lat: 40.7654, lon: 29.9408 },
  { label: 'Sakarya', lat: 40.7731, lon: 30.3948 },
  { label: 'Düzce', lat: 40.8438, lon: 31.1565 },
  { label: 'Bolu', lat: 40.7392, lon: 31.6089 },
  { label: 'Gerede', lat: 40.8008, lon: 32.1973 },
  { label: 'Ilgaz', lat: 40.9244, lon: 33.6256 },
  { label: 'Osmancık', lat: 40.9738, lon: 34.8031 },
  { label: 'Merzifon', lat: 40.8733, lon: 35.4633 },
  { label: 'Amasya', lat: 40.6539, lon: 35.8331 },
  { label: 'Suşehri', lat: 40.1646, lon: 38.0848 },
  { label: 'Erzincan', lat: 39.75, lon: 39.5 },
  { label: 'Erzurum', lat: 39.9043, lon: 41.2679 },
];

export function city(label: string): Required<Point> {
  const found = CORRIDOR.find((c) => c.label === label);
  if (!found) throw new Error(`Koridorda böyle bir şehir yok: ${label}`);
  return found;
}
