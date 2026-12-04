'use client';

import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import { CORRIDOR } from '../../../../packages/core/src/corridor.ts';
import type { Point } from './api';

/** Formdan seçilen konumu okur: haritada netleştirildiyse o nokta, yoksa şehir merkezi. */
export function locationFrom(f: FormData, name: string): Point | undefined {
  const exact = String(f.get(`${name}.point`) ?? '');
  if (exact) return JSON.parse(exact) as Point;
  return CORRIDOR.find((c) => c.label === f.get(name));
}

export function LocationField({ name, label, optional, initial }: { name: string; label: string; optional?: boolean; initial?: string }) {
  const [city, setCity] = useState(initial ?? '');
  const [point, setPoint] = useState<Point | null>(null);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const center = CORRIDOR.find((c) => c.label === city);

  useEffect(() => {
    const form = root.current?.closest('form');
    const clear = () => {
      setCity('');
      setPoint(null);
      setOpen(false);
    };
    form?.addEventListener('reset', clear);
    return () => form?.removeEventListener('reset', clear);
  }, []);

  return (
    <div ref={root} className={open ? 'location open' : 'location'}>
      <label>
        {label}
        <select
          name={name}
          required={!optional}
          value={city}
          onChange={(e) => {
            setCity(e.target.value);
            setPoint(null);
            if (!e.target.value) setOpen(false);
          }}
        >
          <option value="" disabled={!optional}>
            {optional ? 'Yok' : 'Seçin'}
          </option>
          {CORRIDOR.map((c) => (
            <option key={c.label}>{c.label}</option>
          ))}
        </select>
      </label>
      <input type="hidden" name={`${name}.point`} value={point ? JSON.stringify(point) : ''} />
      {center && (
        <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Haritayı kapat' : point ? 'Haritada seçildi · değiştir' : 'Haritada netleştir'}
        </button>
      )}
      {open && center && (
        <>
          <MapPicker
            key={city}
            center={center}
            value={point}
            onPick={(lat, lon) => setPoint({ lat, lon, label: `${city} (haritadan)` })}
          />
          <p className="muted">
            {point ? `Seçilen: ${point.lat.toFixed(4)}, ${point.lon.toFixed(4)}` : 'Seçmezseniz şehir merkezi kullanılır.'}
          </p>
        </>
      )}
    </div>
  );
}

function MapPicker({ center, value, onPick }: { center: Point; value: Point | null; onPick: (lat: number, lon: number) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const initial = useRef(value);

  useEffect(() => {
    let dispose = () => {};
    let cancelled = false;
    // Leaflet yalnızca tarayıcıda yüklenir.
    import('leaflet').then(({ default: L }) => {
      if (cancelled || !el.current) return;
      const start = initial.current ?? center;
      const map = L.map(el.current).setView([start.lat, start.lon], 12);
      map.attributionControl.setPrefix(false);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      const marker = L.circleMarker([start.lat, start.lon], { radius: 9 }).addTo(map);
      map.on('click', (e) => {
        marker.setLatLng(e.latlng);
        pick.current(e.latlng.lat, e.latlng.lng);
      });
      dispose = () => map.remove();
    });
    return () => {
      cancelled = true;
      dispose();
    };
  }, [center]);

  return <div ref={el} className="map" aria-label="Konum seçme haritası" />;
}
