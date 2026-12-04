'use client';

import 'leaflet/dist/leaflet.css';
import type { LayerGroup, Map as LeafletMap } from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import { CORRIDOR } from '../../../../packages/core/src/corridor.ts';
import { corridorPath } from '../lib/draft';

interface Props {
  from: string;
  to: string;
  onCity: (label: string) => void;
}

export default function RouteMap({ from, to, onCity }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const pick = useRef(onCity);
  pick.current = onCity;
  const [leaflet, setLeaflet] = useState<{ L: typeof import('leaflet'); map: LeafletMap; layer: LayerGroup } | null>(null);

  useEffect(() => {
    let map: LeafletMap | undefined;
    let cancelled = false;
    let observer: ResizeObserver | undefined;
    // Leaflet yalnızca tarayıcıda yüklenir.
    import('leaflet').then(({ default: L }) => {
      if (cancelled || !el.current) return;
      map = L.map(el.current, { scrollWheelZoom: false }).setView([40.4, 35], 6);
      // Kütüphane etiketi kaldırılır; harita verisi kaynağı lisans gereği kalır.
      map.attributionControl.setPrefix(false);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      const layer = L.layerGroup().addTo(map);
      observer = new ResizeObserver(() => map?.invalidateSize());
      observer.observe(el.current);
      setLeaflet({ L, map, layer });
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
      map?.remove();
    };
  }, []);

  useEffect(() => {
    if (!leaflet) return;
    const { L, map, layer } = leaflet;
    layer.clearLayers();
    const path = corridorPath(from, to);
    L.polyline(CORRIDOR.map((c) => [c.lat, c.lon]), { color: '#8a9890', weight: 3, dashArray: '6 8' }).addTo(layer);
    if (path.length) L.polyline(path.map((c) => [c.lat, c.lon]), { color: '#08753f', weight: 6 }).addTo(layer);
    const narrow = map.getSize().x < 560;
    for (const c of CORRIDOR) {
      const end = c.label === from || c.label === to;
      L.circleMarker([c.lat, c.lon], {
        radius: end ? (narrow ? 8 : 11) : narrow ? 3 : 7,
        color: '#08753f',
        weight: 3,
        fillColor: c.label === from ? '#08753f' : c.label === to ? '#0f1712' : '#ffffff',
        fillOpacity: 1,
      })
        .bindTooltip(c.label === from ? `Nereden: ${c.label}` : c.label === to ? `Nereye: ${c.label}` : c.label, {
          permanent: end,
          direction: 'top',
        })
        .on('click', () => pick.current(c.label))
        .addTo(layer);
    }
    const shown = path.length ? path : CORRIDOR;
    map.fitBounds(L.latLngBounds(shown.map((c) => [c.lat, c.lon])), { padding: narrow ? [56, 48] : [48, 80], maxZoom: 9 });
  }, [leaflet, from, to]);

  return <div ref={el} className="canvas" role="region" aria-label="Güzergâh haritası. Şehirleri listelerden de seçebilirsiniz." />;
}
