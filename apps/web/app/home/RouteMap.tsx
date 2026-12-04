'use client';

import 'leaflet/dist/leaflet.css';
import type { CircleMarker, LayerGroup, Map as LeafletMap } from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import type { Point } from '../lib/api';
import { PROVINCES } from '../lib/places';
import { along, type Road } from '../lib/road';
import { limitToTurkey, turkeyBounds } from '../lib/turkey-map';

export interface MapEnd {
  province: string;
  point: Required<Point>;
}

interface Props {
  from?: MapEnd;
  to?: MapEnd;
  road?: Road;
  /** Örnek animasyon: görünüm Türkiye genelinde sabit kalır. */
  demo?: boolean;
  /** Güzergâh üzerindeki araç, 0–1 arası; yoksa gösterilmez. */
  vehicle?: number | null;
  onCity: (label: string) => void;
}

export default function RouteMap({ from, to, road, demo, vehicle = null, onCity }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const pick = useRef(onCity);
  pick.current = onCity;
  const ends = useRef({ from, to, road });
  ends.current = { from, to, road };
  const car = useRef<CircleMarker | null>(null);
  const [leaflet, setLeaflet] = useState<{ L: typeof import('leaflet'); map: LeafletMap; layer: LayerGroup } | null>(null);
  const [size, setSize] = useState(0);

  useEffect(() => {
    let map: LeafletMap | undefined;
    let cancelled = false;
    let observer: ResizeObserver | undefined;
    // Leaflet yalnızca tarayıcıda yüklenir.
    import('leaflet').then(({ default: L }) => {
      if (cancelled || !el.current) return;
      map = L.map(el.current, { scrollWheelZoom: false, zoomSnap: 0.25 }).fitBounds(turkeyBounds);
      // Kütüphane etiketi kaldırılır; harita verisi kaynağı lisans gereği kalır.
      map.attributionControl.setPrefix(false);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      const fit = limitToTurkey(L, map);
      const layer = L.layerGroup().addTo(map);
      observer = new ResizeObserver(() => {
        map?.invalidateSize();
        fit();
        setSize((n) => n + 1);
      });
      observer.observe(el.current);
      setLeaflet({ L, map, layer });
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
      map?.remove();
    };
  }, []);

  const key = [from?.province, from?.point.label, to?.province, to?.point.label, road?.status].join('|');

  useEffect(() => {
    if (!leaflet) return;
    const { L, map, layer } = leaflet;
    const { from, to, road } = ends.current;
    layer.clearLayers();
    car.current = null;
    const narrow = map.getSize().x < 560;
    const both = from && to && from.province !== to.province;
    const line = road && road.status !== 'loading' ? road.line : undefined;
    if (both && line) {
      // Kesik çizgi: yol alınamadı, noktalar düz birleştirildi.
      L.polyline(line, { color: '#08753f', weight: narrow ? 4 : 5, dashArray: road?.status === 'failed' ? '4 10' : undefined, interactive: false }).addTo(layer);
    }
    for (const c of PROVINCES) {
      const isFrom = c.label === from?.province;
      const isTo = c.label === to?.province;
      const end = isFrom ? from : isTo ? to : undefined;
      L.circleMarker(end ? [end.point.lat, end.point.lon] : [c.lat, c.lon], {
        radius: end ? (narrow ? 7 : 10) : narrow ? 2.5 : 4.5,
        color: '#08753f',
        weight: end ? 3 : 2,
        fillColor: isFrom ? '#08753f' : isTo ? '#0f1712' : '#ffffff',
        fillOpacity: 1,
      })
        .bindTooltip(end ? `${isFrom ? 'Nereden' : 'Nereye'}: ${end.point.label}` : c.label, {
          permanent: Boolean(end),
          // Kenara yakın etiket içeri doğru açılır.
          direction: c.lon > 39.5 ? 'left' : c.lon < 31 ? 'right' : 'top',
        })
        .on('click', () => pick.current(c.label))
        .addTo(layer);
    }
    if (both && !demo) {
      map.fitBounds(
        L.latLngBounds([[from.point.lat, from.point.lon], [to.point.lat, to.point.lon], ...(line ?? [])]),
        { padding: narrow ? [48, 56] : [96, 72], maxZoom: 9 },
      );
    } else {
      map.fitBounds(turkeyBounds, { padding: [20, 16] });
    }
  }, [leaflet, key, demo, size]);

  useEffect(() => {
    if (!leaflet) return;
    const { road } = ends.current;
    if (vehicle === null || !road || road.status === 'loading') {
      car.current?.remove();
      car.current = null;
      return;
    }
    const at = along(road.line, vehicle);
    car.current ??= leaflet.L.circleMarker(at, { radius: 9, color: '#ffffff', weight: 3, fillColor: '#e8890c', fillOpacity: 1, interactive: false })
      .bindTooltip('Örnek araç', { permanent: true, direction: 'bottom' })
      .addTo(leaflet.layer);
    car.current.setLatLng(at);
  }, [leaflet, vehicle, key, size]);

  return <div ref={el} className="canvas" role="region" aria-label="Türkiye haritası. Şehirleri listelerden de seçebilirsiniz." />;
}
