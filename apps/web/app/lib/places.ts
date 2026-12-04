import type { Point } from './api';
import { PROVINCE_ROWS } from './turkey-places';

export const PROVINCES = PROVINCE_ROWS.map(([label, lat, lon, districts]) => ({ label, lat, lon, districts }));

export const province = (name: string) => PROVINCES.find((p) => p.label === name);

export const districtsOf = (name: string) => province(name)?.districts.map((d) => d[0]) ?? [];

/** Seçilen il ve (varsa) ilçenin noktası; ilçe seçilmediyse il merkezi. */
export function pointFor(city: string, district = ''): Required<Point> | undefined {
  const p = province(city);
  if (!p) return undefined;
  const d = p.districts.find((row) => row[0] === district);
  if (!d) return { label: p.label, lat: p.lat, lon: p.lon };
  return { label: `${d[0]}, ${p.label}`, lat: d[1] ?? p.lat, lon: d[2] ?? p.lon };
}
