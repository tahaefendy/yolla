'use client';

import { pointFor } from '../lib/places';
import { roadText, useRoad } from '../lib/road';
import DemoPanel from './DemoPanel';
import RouteMap from './RouteMap';
import { useDemo } from './demo';

interface Props {
  from: string;
  fromDistrict: string;
  to: string;
  toDistrict: string;
  next: 'from' | 'to';
  onCity: (label: string) => void;
  onClear: () => void;
}

/** Sağ taraf: şehir seçilmediyse örnek animasyon, seçildiyse gerçek güzergâh. */
export default function MapStage({ from, fromDistrict, to, toDistrict, next, onCity, onClear }: Props) {
  const demo = useDemo(!from && !to);
  const a = pointFor(from, fromDistrict);
  const b = pointFor(to, toDistrict);
  // Örnekte yol, ilçeler seçildikten sonra çizilir.
  const chosen = demo ? demo.phase >= 2 : from !== to;
  const road = useRoad(chosen ? (demo ? demo.scenario.from.point : a) : undefined, chosen ? (demo ? demo.scenario.to.point : b) : undefined);

  return (
    <div className="mapbox">
      <div className="mapview">
        <RouteMap
          from={demo ? demo.from : a && { province: from, point: a }}
          to={demo ? demo.to : b && { province: to, point: b }}
          road={road}
          demo={Boolean(demo)}
          vehicle={demo?.vehicle}
          onCity={onCity}
        />
      </div>
      {!demo && (
        <div className="mapinfo" aria-live="polite">
          {a && b && from !== to ? (
            <>
              <strong>
                {a.label} → {b.label}
              </strong>
              <span>{roadText(road)}</span>
            </>
          ) : (
            <strong>{from && from === to ? 'İki farklı şehir seçin' : 'Güzergâh henüz tamamlanmadı'}</strong>
          )}
          <span className="muted">Haritada şehre dokunun: şimdi “{next === 'from' ? 'Nereden' : 'Nereye'}” seçiliyor.</span>
          <button type="button" className="link" onClick={onClear}>
            Seçimi temizle
          </button>
        </div>
      )}
      {demo && <DemoPanel demo={demo} road={road} />}
    </div>
  );
}
