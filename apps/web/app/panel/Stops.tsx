'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, place, type Point, type Trip } from '../lib/api';
import { LocationField, locationFrom } from '../lib/location';
import { ErrorText, formValues, useAction } from '../lib/ui';

export const MAX_STOPS = 5;

/** Yeni yolculuk formunda ara durak alanları. */
export function StopFields() {
  const [rows, setRows] = useState<number[]>([]);
  const next = useRef(0);
  const root = useRef<HTMLFieldSetElement>(null);

  useEffect(() => {
    const form = root.current?.closest('form');
    const clear = () => setRows([]);
    form?.addEventListener('reset', clear);
    return () => form?.removeEventListener('reset', clear);
  }, []);

  return (
    <fieldset ref={root} className="stops">
      <legend>Ara duraklar (geçiş sırasına göre)</legend>
      {rows.length > 0 && (
        <div className="grid">
          {rows.map((id, i) => (
            <div key={id} className="location">
              <LocationField name={`stop.${id}`} label={`${i + 1}. durak`} />
              <button type="button" className="link" onClick={() => setRows(rows.filter((r) => r !== id))}>
                {i + 1}. durağı kaldır
              </button>
            </div>
          ))}
        </div>
      )}
      {rows.length < MAX_STOPS && (
        <button type="button" className="secondary" onClick={() => setRows([...rows, next.current++])}>
          Ara durak ekle
        </button>
      )}
    </fieldset>
  );
}

/** Formdaki durakları ekrandaki sırayla okur. */
export const stopsFrom = (f: FormData) =>
  [...f.keys()].filter((k) => /^stop\.\d+$/.test(k)).map((k) => locationFrom(f, k)!).filter(Boolean);

/** Kayıtlı, çıkışı gelmemiş yolculuğun durakları. */
export function StopEditor({ trip, token, reload }: { trip: Trip; token: string; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [stops, setStops] = useState<Point[]>(trip.stops);
  const [done, setDone] = useState(false);
  const changed = JSON.stringify(stops) !== JSON.stringify(trip.stops);

  const edit = (next: Point[]) => {
    setDone(false);
    setStops(next);
  };

  function add(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    const form = e.currentTarget;
    const point = locationFrom(f, 'newStop');
    if (!point) return;
    const at = Number(f.get('position'));
    edit([...stops.slice(0, at), point, ...stops.slice(at)]);
    form.reset();
  }

  const save = () =>
    run(async () => {
      await api(`/trips/${trip.id}/stops`, { stops }, token);
      await reload();
      setDone(true);
    });

  return (
    <details>
      <summary>Ara durakları düzenle</summary>
      {stops.length === 0 && <p className="muted">Ara durak yok.</p>}
      <ol>
        {stops.map((s, i) => (
          <li key={`${i}${s.lat}${s.lon}`}>
            {place(s)}{' '}
            <button type="button" className="link" onClick={() => edit(stops.filter((_, j) => j !== i))}>
              Kaldır
            </button>
          </li>
        ))}
      </ol>
      {stops.length < MAX_STOPS && (
        <form onSubmit={add}>
          <div className="grid">
            <LocationField name="newStop" label="Yeni durak" />
            <label>
              Sırası
              <select name="position" key={stops.length} defaultValue={stops.length}>
                {Array.from({ length: stops.length + 1 }, (_, i) => (
                  <option key={i} value={i}>
                    {i + 1}. sıra
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button className="secondary">Listeye ekle</button>
        </form>
      )}
      <p className="muted">Kabul ettiğiniz gönderiler yeni güzergâha da uymalıdır. Teslim alınmış paket varken değiştirilemez.</p>
      <button type="button" disabled={busy || !changed} onClick={save}>
        Durakları kaydet
      </button>
      {done && !changed && (
        <p className="success" role="status">
          Güzergâh güncellendi.
        </p>
      )}
      <ErrorText message={error} />
    </details>
  );
}
