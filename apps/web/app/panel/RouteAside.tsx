'use client';

import type { ReactNode } from 'react';
import type { Point } from '../lib/api';
import { dateText } from '../lib/draft';
import { pointFor } from '../lib/places';
import { PathMap } from '../lib/pathmap';
import { roadText, useRoad } from '../lib/road';
import RouteMap from '../home/RouteMap';
import type { Values } from './Wizard';

/** Formdaki konum alanının noktası: haritada netleştirildiyse o nokta, yoksa ilçe veya il merkezi. */
export function pointOf(v: Values, name: string): Required<Point> | undefined {
  const city = v[name] ?? '';
  const base = pointFor(city, v[`${name}.district`] ?? '');
  if (!base) return undefined;
  try {
    const exact = v[`${name}.point`] ? (JSON.parse(v[`${name}.point`]!) as Point) : null;
    if (exact) return { ...base, lat: exact.lat, lon: exact.lon };
  } catch {
    // Bozuk değer yok sayılır; merkez kullanılır.
  }
  return base;
}

/** "YYYY-AA-GGTSS:DD" → "5 Aralık Cuma, 09:00"; boşsa tire. */
export const moment = (v?: string) => (v ? `${dateText(v.slice(0, 10))}, ${v.slice(11, 16)}` : '—');

/** İki an arası; aynı günse tarih bir kez yazılır. */
export function span(a?: string, b?: string) {
  if (!a && !b) return '';
  if (a && b && a.slice(0, 10) === b.slice(0, 10)) return `${moment(a)}–${b.slice(11, 16)}`;
  return `${moment(a)} – ${moment(b)}`;
}

interface Props {
  values: Values;
  from: string;
  to: string;
  fromLabel: string;
  toLabel: string;
  facts: [string, ReactNode][];
  tip: string;
  /** Ara durak alanlarının adları, geçiş sırasıyla. */
  via?: string[];
}

/** Sihirbazın sağ tarafı: seçilen güzergâhın haritası ve girilenlerin özeti. */
export default function RouteAside({ values, from, to, fromLabel, toLabel, facts, tip, via = [] }: Props) {
  const a = pointOf(values, from);
  const b = pointOf(values, to);
  const both = a && b && values[from] !== values[to];
  const stops = via.map((name) => pointOf(values, name)).filter((p) => p !== undefined);
  // Ara durak seçiliyse harita tüm güzergâhı duraklarıyla çizer.
  const path = both && stops.length > 0 ? [a, ...stops, b] : null;
  const road = useRoad(both && !path ? a : undefined, both && !path ? b : undefined);

  return (
    <div className="route-aside">
      <div className="mapbox mini">
        <div className="mapview">
          {path ? (
            <PathMap key={JSON.stringify(path)} path={path} />
          ) : (
            <RouteMap
              from={a && { province: values[from]!, point: a }}
              to={b && { province: values[to]!, point: b }}
              road={road}
              onCity={() => {}}
            />
          )}
        </div>
        <div className="mapinfo" aria-live="polite">
          {both ? (
            <>
              <strong>
                {a.label} → {b.label}
              </strong>
              <span>{path ? `${stops.length} ara durakla` : roadText(road)}</span>
            </>
          ) : (
            <span className="placeholder">
              {a || b ? `${a ? toLabel : fromLabel} seçince güzergâh çizilir.` : `${fromLabel} ve ${toLabel} seçince güzergâh burada görünür.`}
            </span>
          )}
        </div>
      </div>
      <dl className="recap">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v || '—'}</dd>
          </div>
        ))}
      </dl>
      <p className="tip">{tip}</p>
    </div>
  );
}
