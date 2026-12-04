'use client';

import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import type { Point } from './api';
import { PROVINCES, districtsOf, pointFor } from './places';
import { inTurkey, limitToTurkey } from './turkey-map';

/** Formdan seçilen konumu okur: haritada netleştirildiyse o nokta, yoksa ilçe veya il merkezi. */
export function locationFrom(f: FormData, name: string): Point | undefined {
  const exact = String(f.get(`${name}.point`) ?? '');
  if (exact) return JSON.parse(exact) as Point;
  return pointFor(String(f.get(name) ?? ''), String(f.get(`${name}.district`) ?? ''));
}

interface FieldProps {
  name: string;
  label: string;
  optional?: boolean;
  initial?: string;
  initialDistrict?: string;
}

export function LocationField({ name, label, optional, initial, initialDistrict }: FieldProps) {
  const [city, setCity] = useState(initial ?? '');
  const [district, setDistrict] = useState(initialDistrict ?? '');
  const [point, setPoint] = useState<Point | null>(null);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const center = pointFor(city, district);

  useEffect(() => {
    const form = root.current?.closest('form');
    const clear = () => {
      setCity('');
      setDistrict('');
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
            setDistrict('');
            setPoint(null);
            if (!e.target.value) setOpen(false);
          }}
        >
          <option value="" disabled={!optional}>
            {optional ? 'Yok' : 'Seçin'}
          </option>
          {PROVINCES.map((c) => (
            <option key={c.label}>{c.label}</option>
          ))}
        </select>
      </label>
      {city && (
        <select
          name={`${name}.district`}
          aria-label={`${label}: ilçe`}
          value={district}
          onChange={(e) => {
            setDistrict(e.target.value);
            setPoint(null);
          }}
        >
          <option value="">İlçe seçin (il merkezi)</option>
          {districtsOf(city).map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      )}
      <input type="hidden" name={`${name}.point`} value={point ? JSON.stringify(point) : ''} />
      {center && (
        <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Haritayı kapat' : point ? 'Haritada seçildi · değiştir' : 'Haritada netleştir'}
        </button>
      )}
      {open && center && (
        <>
          <MapPicker
            key={`${city}/${district}`}
            center={center}
            value={point}
            onPick={(lat, lon) => setPoint({ lat, lon, label: `${center.label} (haritadan)` })}
          />
          <p className="muted">
            {point ? `Seçilen: ${point.lat.toFixed(4)}, ${point.lon.toFixed(4)}` : 'Seçmezseniz ilçe veya il merkezi kullanılır.'}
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
      limitToTurkey(L, map);
      const marker = L.circleMarker([start.lat, start.lon], { radius: 9 }).addTo(map);
      map.on('click', (e) => {
        if (!inTurkey(e.latlng.lat, e.latlng.lng)) return;
        marker.setLatLng(e.latlng);
        pick.current(e.latlng.lat, e.latlng.lng);
      });
      dispose = () => map.remove();
    });
    return () => {
      cancelled = true;
      dispose();
    };
    // Bileşen il veya ilçe değişince `key` ile yeniden kurulur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={el} className="map" aria-label="Konum seçme haritası" />;
}
