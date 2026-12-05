'use client';

import 'leaflet/dist/leaflet.css';
import type { CircleMarker, Map as LeafletMap } from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import type { RoadPath } from '../../../../packages/core/src/routing.ts';
import { api, place, type Point, type Position } from './api';
import { limitToTurkey } from './turkey-map';

/**
 * Güzergâh (çıkış, ara duraklar, varış) ve isteğe bağlı canlı konum.
 * Yol bacak bacak alınır; alınamayan bacak kesik düz çizgiyle gösterilir.
 * Güzergâh değişince bileşen `key` ile yeniden kurulmalıdır.
 */
export function PathMap({ path = [], live, marks = [] }: { path?: Point[]; live?: Position; marks?: { point: Point; label: string }[] }) {
  const el = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState<{ L: typeof import('leaflet'); map: LeafletMap } | null>(null);
  const marker = useRef<CircleMarker | null>(null);

  useEffect(() => {
    let map: LeafletMap | undefined;
    let cancelled = false;
    // Leaflet yalnızca tarayıcıda yüklenir.
    import('leaflet').then(({ default: L }) => {
      if (cancelled || !el.current) return;
      map = L.map(el.current, { scrollWheelZoom: false });
      map.attributionControl.setPrefix(false);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      limitToTurkey(L, map);
      if (path.length > 0) map.fitBounds(L.latLngBounds([...path, ...marks.map((m) => m.point)].map((p) => [p.lat, p.lon])), { padding: [40, 40], maxZoom: 10 });
      else map.setView([39, 35.2], 6);
      path.forEach((p, i) => {
        const end = i === 0 || i === path.length - 1;
        L.circleMarker([p.lat, p.lon], { radius: end ? 8 : 6, color: '#08753f', weight: 3, fillColor: end ? '#08753f' : '#ffffff', fillOpacity: 1 })
          .bindTooltip(i === 0 ? `Çıkış: ${place(p)}` : end ? `Varış: ${place(p)}` : `${i}. durak: ${place(p)}`)
          .addTo(map!);
      });
      path.slice(1).forEach(async (to, i) => {
        const from = path[i]!;
        let line: [number, number][] = [
          [from.lat, from.lon],
          [to.lat, to.lon],
        ];
        let failed = false;
        try {
          line = (await api<RoadPath>(`/road?from=${from.lat},${from.lon}&to=${to.lat},${to.lon}`)).line;
        } catch {
          failed = true;
        }
        if (!cancelled) L.polyline(line, { color: '#08753f', weight: 4, dashArray: failed ? '4 10' : undefined, interactive: false }).addTo(map!);
      });
      for (const m of marks) {
        L.circleMarker([m.point.lat, m.point.lon], { radius: 7, color: '#ffffff', weight: 2, fillColor: '#c2410c', fillOpacity: 1 })
          .bindTooltip(m.label)
          .addTo(map);
      }
      setReady({ L, map });
    });
    return () => {
      cancelled = true;
      marker.current = null;
      map?.remove();
    };
    // Güzergâh değişince bileşen `key` ile yeniden kurulur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const at = live ? `${live.lat},${live.lon}` : '';
  useEffect(() => {
    if (!ready) return;
    if (!live) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    const first = !marker.current;
    marker.current ??= ready.L.circleMarker([live.lat, live.lon], { radius: 10, color: '#ffffff', weight: 3, fillColor: '#e8890c', fillOpacity: 1 })
      .bindTooltip('Sürücü', { permanent: true, direction: 'bottom' })
      .addTo(ready.map);
    marker.current.setLatLng([live.lat, live.lon]).bringToFront();
    if (first && path.length === 0) ready.map.setView([live.lat, live.lon], 12);
    else if (!ready.map.getBounds().contains([live.lat, live.lon])) ready.map.panTo([live.lat, live.lon]);
  }, [ready, at]);

  return <div ref={el} className="map" role="region" aria-label="Güzergâh haritası" />;
}
