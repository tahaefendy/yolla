'use client';

import { useState, type FormEvent } from 'react';
import { api, place, when, type DriverMatch, type Offer, type Trip, type User } from '../lib/api';
import { feeText, RiskWarning, TrustBadges } from '../lib/listing';
import { PathMap } from '../lib/pathmap';
import { LocationField, locationFrom } from '../lib/location';
import { Confirm, ErrorText, Field, formValues, isoFromLocal, useAction, statusClass } from '../lib/ui';
import { Choice } from '../lib/choice';
import { DatePicker, TimeSelect } from '../lib/datepicker';
import { SPACES, clearDraft, localDate, startedDraft } from '../lib/draft';
import { DetourHelp } from '../lib/help';
import { formatTL } from '../lib/money';
import MatchRow, { ratingText, shortWhen } from './MatchRow';
import OfferCard from './OfferCard';
import { Alarms, MyTrust, VehicleCard } from './Profile';
import { StopEditor, StopFields, stopsFrom } from './Stops';
import Presets from './Presets';
import RouteAside, { moment } from './RouteAside';
import Wizard, { type Values, type WizardStep } from './Wizard';

interface Props {
  token: string;
  trips: Trip[];
  offers: Offer[];
  realShipments: boolean;
  /** Kesinleşme göndericinin ödemesine bağlı mı. */
  escrow: boolean;
  reload: () => Promise<void>;
}

export default function DriverSection({ me, token, trips, offers, realShipments, escrow, reload, locked }: Props & { me: User; locked: boolean }) {
  const { busy, error, run } = useAction();
  const mine = offers.filter((o) => o.side === 'driver');
  const [draft, setDraft] = useState(() => startedDraft('driver'));
  const [saved, setSaved] = useState(0);
  const vehicle = me.vehicle;
  // Ana sayfadaki seçim araç kapasitesini aşamaz.
  const space = draft?.space ? SPACES[draft.space] : undefined;
  const initialKg = space ? Math.min(space.kg, vehicle?.capacityKg ?? Infinity) : (vehicle?.capacityKg ?? '');
  const initialLiters = space ? Math.min(space.liters, vehicle?.capacityLiters ?? Infinity) : (vehicle?.capacityLiters ?? '');
  const [adding, setAdding] = useState(() => trips.length === 0 || Boolean(draft));
  const [done, setDone] = useState(false);

  const [date, setDate] = useState(draft?.date ?? '');
  const [time, setTime] = useState(draft?.time ?? '');

  function create(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    const form = e.currentTarget;
    run(async () => {
      await api(
        '/trips',
        {
          origin: locationFrom(f, 'origin'),
          destination: locationFrom(f, 'destination'),
          stops: stopsFrom(f),
          departAt: isoFromLocal(f.get('departAt'), 'Çıkış zamanı'),
          capacityKg: Number(f.get('capacityKg')),
          capacityLiters: Number(f.get('capacityLiters')),
          maxDetourKm: Number(f.get('maxDetourKm')),
        },
        token,
      );
      form.reset();
      setDate('');
      setTime('');
      if (draft) clearDraft();
      setDraft(null);
      setSaved((n) => n + 1);
      setAdding(false);
      setDone(true);
      await reload();
    });
  }

  const steps: WizardStep[] = [
    {
      title: 'Nereden yola çıkıyorsunuz?',
      content: <LocationField name="origin" label="Nereden (çıkış)" initial={draft?.from} initialDistrict={draft?.fromDistrict} />,
    },
    {
      title: 'Nereye gidiyorsunuz?',
      content: <LocationField name="destination" label="Nereye (varış)" initial={draft?.to} initialDistrict={draft?.toDistrict} />,
    },
    {
      title: 'Yol üstünde uğrayacağınız yer var mı?',
      hint: 'Yoksa bu adımı boş geçin.',
      content: <StopFields />,
    },
    {
      title: 'Hangi gün yola çıkıyorsunuz?',
      need: [{ name: 'departDate', label: 'Bir gün' }],
      content: (
        <>
          <Choice
            name="quick"
            label="Hızlı seçim"
            value={date}
            options={[
              { value: localDate(), label: 'Bugün' },
              { value: localDate(1), label: 'Yarın' },
            ]}
            onChange={setDate}
          />
          <DatePicker label="Başka bir gün" value={date} max={localDate(90)} onChange={setDate} />
          <input type="hidden" name="departDate" value={date} />
        </>
      ),
    },
    {
      title: 'Saat kaçta çıkıyorsunuz?',
      need: [{ name: 'departAt', label: 'Çıkış saati' }],
      content: (
        <>
          <TimeSelect label="Çıkış saati" value={time} onChange={setTime} />
          <input type="hidden" name="departAt" value={date && time ? `${date}T${time}` : ''} />
        </>
      ),
    },
    {
      title: 'Aracınızda ne kadar boş yer var?',
      hint: 'Bir seçenek seçin, gerekirse sayıları değiştirin.',
      content: (
        <>
          <Presets options={SPACES} kg="capacityKg" liters="capacityLiters" />
          <div className="grid">
            <Field label="Boş ağırlık (kg)" name="capacityKg" type="number" min={0.1} max={vehicle?.capacityKg ?? 100} step="any" defaultValue={initialKg} />
            <Field label="Boş hacim (litre)" name="capacityLiters" type="number" min={1} max={vehicle?.capacityLiters ?? 1000} step="any" defaultValue={initialLiters} />
          </div>
          {vehicle && (
            <p className="muted">
              Araç profilinizdeki en yüksek kapasite: {vehicle.capacityKg} kg · {vehicle.capacityLiters} L.
            </p>
          )}
        </>
      ),
    },
    {
      title: 'Yolunuzdan en fazla ne kadar sapabilirsiniz?',
      content: (
        <>
          <Field label="En fazla sapma (km)" name="maxDetourKm" type="number" min={0} max={100} step="any" defaultValue={draft?.detourKm || 20} />
          <DetourHelp title="Sapma nedir?" />
        </>
      ),
    },
  ];

  const stopNames = (v: Values) =>
    stopKeys(v)
      .map((n) => v[n] && (v[`${n}.district`] ? `${v[`${n}.district`]}, ${v[n]}` : v[n]))
      .filter(Boolean)
      .join(' → ');

  return (
    <div className="role-view">
      {done && !adding && (
        <p className="success" role="status">
          Yolculuğunuz kaydedildi. Aşağıdaki kartta “Uygun gönderileri bul” ile teklif gönderebilirsiniz; gelen teklifler de “Teklifler”de görünür.
        </p>
      )}
      {adding ? (
        <section className="card wizard-card" aria-labelledby="yeni-yolculuk">
          <h2 id="yeni-yolculuk">Yeni yolculuk</h2>
          <Wizard
            key={`${saved}.${vehicle?.capacityKg}.${vehicle?.capacityLiters}`}
            steps={steps}
            submitLabel="Yolculuğu kaydet"
            busy={busy}
            locked={locked}
            error={error}
            intro={draft && <p className="success" role="status">Ana sayfada girdiğiniz bilgiler dolduruldu. Kontrol edip ilerleyin.</p>}
            onSubmit={create}
            onCancel={trips.length > 0 ? () => setAdding(false) : undefined}
            aside={(v) => (
              <RouteAside
                values={v}
                from="origin"
                to="destination"
                via={stopKeys(v)}
                fromLabel="Nereden"
                toLabel="Nereye"
                facts={[
                  ['Ara duraklar', stopNames(v)],
                  ['Çıkış', v.departAt ? moment(v.departAt) : ''],
                  ['Boş yer', v.capacityKg || v.capacityLiters ? `${v.capacityKg || '?'} kg · ${v.capacityLiters || '?'} L` : ''],
                  ['En fazla sapma', v.maxDetourKm ? `${v.maxDetourKm} km` : ''],
                ]}
                tip="Kaydettikten sonra yolunuza uyan gönderilere teklif gönderebilir, size gelen teklifleri kabul veya reddedebilirsiniz."
              />
            )}
          />
        </section>
      ) : (
        <div className="add-bar">
          <button type="button" onClick={() => setAdding(true)}>
            + Yeni yolculuk ekle
          </button>
        </div>
      )}

      <div className="panel-lists">
      <section>
        <h2>
          Teklifler <span className="count">{mine.length}</span>
        </h2>
        {mine.length === 0 && <p className="empty">Henüz teklif yok. Yolculuk ekleyip uyan gönderilere teklif gönderebilirsiniz.</p>}
        <ul className="list">
          {mine.map((o) => (
            <OfferCard key={o.id} offer={o} token={token} realShipments={realShipments} escrow={escrow} reload={reload} />
          ))}
        </ul>
      </section>

      <section>
        <h2>
          Yolculuklarım <span className="count">{trips.length}</span>
        </h2>
        {trips.length === 0 && <p className="empty">Henüz yolculuk yok. Yukarıdaki adımları tamamlayınca burada görünür.</p>}
        <ul className="list">
          {trips.map((t) => (
            <TripCard key={t.id} trip={t} token={token} offers={mine} locked={locked} reload={reload} />
          ))}
        </ul>
      </section>
      </div>

      <div className="extras">
        <VehicleCard me={me} token={token} reload={reload} />
        <Alarms token={token} kind="shipments" locked={locked} />
        <MyTrust token={token} role="driver" />
      </div>
    </div>
  );
}

const stopKeys = (v: Values) => Object.keys(v).filter((k) => /^stop\.\d+$/.test(k));

function TripCard({ trip: t, token, offers, locked, reload }: { trip: Trip; token: string; offers: Offer[]; locked: boolean; reload: () => Promise<void> }) {
  const [showMap, setShowMap] = useState(false);
  const route = [t.origin, ...t.stops, t.destination];
  const upcoming = t.status === 'active' && Date.parse(t.departAt) > Date.now();
  return (
    <li className="card">
      <h3>{route.map(place).join(' → ')}</h3>
      <p className="muted">
        {when(t.departAt)} · {t.capacityKg} kg · {t.capacityLiters} L · en fazla {t.maxDetourKm} km sapma
      </p>
      <button type="button" className="link" aria-expanded={showMap} onClick={() => setShowMap(!showMap)}>
        {showMap ? 'Haritayı kapat' : 'Güzergâhı haritada göster'}
      </button>
      {showMap && <PathMap key={JSON.stringify(route)} path={route} />}
      {upcoming && <StopEditor key={JSON.stringify(t.stops)} trip={t} token={token} reload={reload} />}
      {upcoming && !locked && <ShipmentMatches key={`m${JSON.stringify(t.stops)}`} trip={t} token={token} offers={offers} reload={reload} />}
      {t.status === 'active' ? (
        <Confirm
          label="Yolculuğu iptal et"
          effect="Bağlı teklifler kapanır, bloke ücretler göndericilere iade edilir. Alıma 24 saatten az kalan kabuller güven puanınızı etkiler. Geri alınamaz."
          onConfirm={async () => {
            await api(`/trips/${t.id}/cancel`, {}, token);
            await reload();
          }}
        />
      ) : (
        <p className={statusClass(t.status)}>{t.status === 'cancelled' ? 'İptal edildi' : 'Tamamlandı'}</p>
      )}
    </li>
  );
}

/** Yolculuğa uyan açık gönderiler ve sürücünün "ben taşırım" teklifi. */
function ShipmentMatches({ trip, token, offers, reload }: { trip: Trip; token: string; offers: Offer[]; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [matches, setMatches] = useState<DriverMatch[] | null>(null);
  const offered = new Set(offers.filter((o) => o.tripId === trip.id).map((o) => o.shipmentId));

  const search = () => run(async () => setMatches(await api<DriverMatch[]>(`/trips/${trip.id}/matches`, undefined, token)));

  const offer = (shipmentId: string) =>
    run(async () => {
      await api(`/trips/${trip.id}/offers`, { shipmentId }, token);
      await reload();
    });

  return (
    <>
      <div className="card-actions">
        <button type="button" disabled={busy} onClick={search}>
          Uygun gönderileri bul
        </button>
      </div>
      {matches && (
        <div className="m-list" aria-live="polite">
          <p className="m-count">{matches.length ? `${matches.length} uygun gönderi` : 'Şu an bu yolculuğa uyan gönderi yok.'}</p>
          <ul>
            {matches.map((m, i) => (
              <MatchRow
                key={m.shipmentId}
                name={`${place(m.shipment.pickup)} → ${place(m.shipment.dropoff)}`}
                trust={m.senderTrust}
                best={i === 0}
                meta={[
                  `${m.shipment.description} · ${m.shipment.weightKg} kg`,
                  `alım ${shortWhen(m.shipment.pickupFrom)}`,
                  m.onRoute ? 'Yol üzerinde' : `${m.detourKm} km sapma`,
                  `${m.senderName} · ${ratingText(m.senderTrust)}`,
                ]}
                side={m.shipment.fee ? <span className="m-fee">{formatTL(m.shipment.fee.amount)}</span> : <span className="m-score"><b>{m.score}</b> uyum</span>}
                action="Ben taşırım"
                done={offered.has(m.shipmentId)}
                busy={busy}
                onAction={() => offer(m.shipmentId)}
              >
                <RiskWarning text={m.shipment.description} audience="driver" />
              </MatchRow>
            ))}
          </ul>
        </div>
      )}
      <ErrorText message={error} />
    </>
  );
}
