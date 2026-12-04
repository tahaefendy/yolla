import type { Map as LeafletMap } from 'leaflet';
import { TURKEY_RINGS } from './turkey-border';

type Leaflet = typeof import('leaflet');

const BOUNDS: [[number, number], [number, number]] = [
  [35.8, 25.6],
  [42.15, 44.85],
];

/** Nokta Türkiye sınırları içinde mi (ışın yöntemi). */
export function inTurkey(lat: number, lon: number) {
  return TURKEY_RINGS.some((ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [aLat, aLon] = ring[i]!;
      const [bLat, bLon] = ring[j]!;
      if (aLat > lat !== bLat > lat && lon < ((bLon - aLon) * (lat - aLat)) / (bLat - aLat) + aLon) inside = !inside;
    }
    return inside;
  });
}

/**
 * Haritayı Türkiye ile sınırlar: dışı örtülür, sınır çizilir, ülke dışına kaydırılamaz ve uzaklaştırılamaz.
 * Dönen işlev harita boyutu değiştiğinde çağrılır.
 */
export function limitToTurkey(L: Leaflet, map: LeafletMap) {
  const world: [number, number][] = [
    [85, -180],
    [85, 180],
    [-85, 180],
    [-85, -180],
  ];
  const renderer = L.svg({ padding: 1 });
  L.polygon([world, ...TURKEY_RINGS], { renderer, stroke: false, fillColor: '#eef2f0', fillOpacity: 1, interactive: false }).addTo(map);
  L.polygon(
    TURKEY_RINGS.map((ring) => [ring]),
    { renderer, fill: false, color: '#08753f', weight: 2, interactive: false },
  ).addTo(map);

  const bounds = L.latLngBounds(BOUNDS);
  const fit = () => {
    map.setMinZoom(0);
    // Kenar payı: sınırdaki noktalar ve etiketler kırpılmasın.
    map.setMinZoom(Math.min(map.getBoundsZoom(bounds, false, L.point(40, 32)), 18));
    map.setMaxBounds(bounds.pad(0.03));
  };
  map.options.maxBoundsViscosity = 1;
  fit();
  return fit;
}

export const turkeyBounds = BOUNDS;
