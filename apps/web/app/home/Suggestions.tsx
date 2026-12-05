'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { quoteFee } from '../../../../packages/core/src/pricing.ts';
import { TRUST_LEVEL } from '../../../../packages/core/src/trust.ts';
import { api, place, readSession, type ShipmentSuggestion, type Suggestions as Result, type TripSuggestion } from '../lib/api';
import { SIZES, SPACES, dateText, type Draft } from '../lib/draft';
import { formatTL } from '../lib/money';
import { PathMap } from '../lib/pathmap';
import { pointFor } from '../lib/places';
import { useRoad } from '../lib/road';

/** Yazarken her seçim için istek atılmaz. */
const DEBOUNCE_MS = 600;
/** Bazı yollar henüz hazır değilse bir kez daha sorulur. */
const RETRY_MS = 6_000;

const shortDay = (date: string) => new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long' }).format(new Date(`${date}T12:00`));

/** Ana sayfada güzergâh yazılır yazılmaz, girişsiz öneriler. */
export default function Suggestions({ draft, signedIn }: { draft: Draft; signedIn: boolean }) {
  const sender = draft.role === 'sender';
  const from = pointFor(draft.from, draft.fromDistrict);
  const to = pointFor(draft.to, draft.toDistrict);
  const ready = Boolean(draft.role && from && to && draft.from !== draft.to);
  const key = ready
    ? JSON.stringify({
        kind: sender ? 'trips' : 'shipments',
        from,
        to,
        date: draft.date,
        ...(sender && draft.size ? { weightKg: SIZES[draft.size].kg, volumeLiters: SIZES[draft.size].liters } : {}),
        ...(!sender && draft.space ? { weightKg: SPACES[draft.space].kg, volumeLiters: SPACES[draft.space].liters } : {}),
        ...(!sender && draft.detourKm ? { maxDetourKm: draft.detourKm } : {}),
      })
    : '';
  const [state, setState] = useState<{ key: string; data?: Result; error?: string }>();
  const [chosen, setChosen] = useState(0);
  // Gönderi ücreti, gönderinin kendi yol mesafesinden tahmin edilir.
  const road = useRoad(ready && sender ? from : undefined, ready && sender ? to : undefined);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async (retry: boolean) => {
      try {
        const data = await api<Result>('/public/suggestions', JSON.parse(key), readSession()?.token);
        if (cancelled) return;
        setState({ key, data });
        setChosen(0);
        if (retry && data.roads === 'partial') timer = setTimeout(() => ask(false), RETRY_MS);
      } catch (e) {
        if (!cancelled) setState({ key, error: e instanceof Error ? e.message : 'Öneriler alınamadı.' });
      }
    };
    timer = setTimeout(() => ask(true), DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key]);

  if (!ready) {
    return (
      <p className="muted suggest-hint">
        {draft.role
          ? 'Nereden ve nereye seçince güzergâhınıza uyan öneriler burada görünür.'
          : 'Gönderi göndereceğinizi veya yola çıkacağınızı seçip güzergâhı yazın; uyan öneriler burada görünür.'}
      </p>
    );
  }

  const current = state?.key === key ? state : undefined;
  const results = current?.data?.results ?? [];
  const index = Math.min(chosen, Math.max(0, results.length - 1));
  const fee = sender && draft.size && road && road.status !== 'loading' ? quoteFee(road.km, SIZES[draft.size].kg, SIZES[draft.size].liters) : undefined;

  const trip = sender ? (results[index] as TripSuggestion | undefined) : undefined;
  const shipment = !sender ? (results[index] as ShipmentSuggestion | undefined) : undefined;
  const mapPath = trip ? trip.route : shipment ? [from!, to!] : null;
  const marks = trip
    ? [
        { point: from!, label: `Alım: ${place(from!)}` },
        { point: to!, label: `Teslim: ${place(to!)}` },
      ]
    : shipment
      ? [
          { point: shipment.pickup, label: `Alım: ${place(shipment.pickup)}` },
          { point: shipment.dropoff, label: `Teslim: ${place(shipment.dropoff)}` },
        ]
      : [];

  const cta = signedIn ? (
    <Link className="button" href="/panel">
      Panelde teklif gönder →
    </Link>
  ) : (
    <>
      <Link className="button" href={`/giris?kayit=1&rol=${draft.role}`}>
        Teklif göndermek için kayıt ol →
      </Link>
      <Link className="button secondary" href="/giris">
        Hesabım var
      </Link>
    </>
  );

  const badge = (onRoute: boolean, detourKm: number) =>
    onRoute ? <li className="level">Yol üzerinde</li> : <li>yaklaşık {detourKm} km sapma</li>;

  return (
    <section className="card suggestions" aria-labelledby="oneriler">
      <h2 id="oneriler">{sender ? 'Önerilen sürücüler ve güzergâhlar' : 'Güzergâhınıza uyan önerilen gönderiler'}</h2>
      {fee && (
        <p>
          Bu paket için tahmini taşıma ücreti: <strong>{formatTL(fee.amount)}</strong> <span className="muted">(yaklaşık {fee.distanceKm} km)</span>
        </p>
      )}
      <div aria-live="polite">
        {!current ? (
          <p className="muted" role="status">
            Öneriler aranıyor…
          </p>
        ) : current.error ? (
          <p className="error">{current.error}</p>
        ) : results.length === 0 ? (
          <p className="empty">
            {sender ? 'Şu an bu güzergâhtan geçen açık yolculuk yok.' : 'Şu an güzergâhınıza uyan açık gönderi yok.'} İlanınızı ekleyip güzergâh
            alarmı kurabilirsiniz.
          </p>
        ) : null}
        {current?.data && current.data.roads !== 'ok' && (
          <p className="muted">Yol bilgisi tam alınamadı: bazı sonuçlar düz çizgi tahminidir ve yol üstündeki ilanlar eksik olabilir.</p>
        )}
      </div>
      {results.length > 0 && (
        <div className="suggest-grid">
          <ul className="list">
            {results.map((r, i) => {
              const t = r as TripSuggestion;
              const s = r as ShipmentSuggestion;
              return (
                <li key={i} className={i === index ? 'suggestion on' : 'suggestion'}>
                  <h3>{sender ? t.route.map(place).join(' → ') : `${place(s.pickup)} → ${place(s.dropoff)}`}</h3>
                  <ul className="badges">
                    {badge(r.onRoute, r.detourKm)}
                    {draft.date && r.onDate && <li>Seçtiğiniz gün</li>}
                    <li>
                      {sender ? `${TRUST_LEVEL[r.trust]} sürücü` : `Gönderici güveni: ${TRUST_LEVEL[r.trust]}`}
                    </li>
                  </ul>
                  <p className="muted">
                    {sender
                      ? `Yola çıkış: ${dateText(t.date)} · ${SIZES[t.size].label} boyutuna kadar yer`
                      : `Alım: ${shortDay(s.pickupFrom)}${s.pickupTo !== s.pickupFrom ? ` – ${shortDay(s.pickupTo)}` : ''} · son teslim ${shortDay(s.deliverBy)} · ${SIZES[s.size].label}`}
                  </p>
                  {!sender && s.fee !== undefined && (
                    <p>
                      Taşıma ücreti: <strong>{formatTL(s.fee)}</strong>
                    </p>
                  )}
                  <button type="button" className="link" aria-pressed={i === index} onClick={() => setChosen(i)}>
                    {i === index ? 'Haritada gösteriliyor' : 'Haritada göster'}
                  </button>
                </li>
              );
            })}
          </ul>
          {mapPath && (
            <div className="suggest-map">
              <PathMap key={JSON.stringify([mapPath, marks])} path={mapPath} marks={marks} />
              <p className="muted">Konumlar yalnızca il / ilçe düzeyindedir. Turuncu: alım ve teslim.</p>
            </div>
          )}
        </div>
      )}
      <div className="actions">{cta}</div>
      <p className="muted">
        Teklif göndermek için yönetici onaylı hesap gerekir{sender ? '' : ' (sürücü)'}. Girdiğiniz bilgiler kaybolmaz.
      </p>
    </section>
  );
}
