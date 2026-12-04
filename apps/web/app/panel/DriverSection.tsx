'use client';

import { useState, type FormEvent } from 'react';
import { api, place, when, type Offer, type Trip } from '../lib/api';
import { LocationField, locationFrom } from '../lib/location';
import { Confirm, ErrorText, Field, formValues, isoFromLocal, useAction } from '../lib/ui';
import { DateTimeField } from '../lib/datepicker';
import { SPACES, clearDraft, readyDraft } from '../lib/draft';
import { DetourHelp } from '../lib/help';
import OfferCard from './OfferCard';

interface Props {
  token: string;
  trips: Trip[];
  offers: Offer[];
  realShipments: boolean;
  reload: () => Promise<void>;
}

export default function DriverSection({ token, trips, offers, realShipments, reload, locked }: Props & { locked: boolean }) {
  const { busy, error, run } = useAction();
  const mine = offers.filter((o) => o.side === 'driver');
  const [draft, setDraft] = useState(() => readyDraft('driver'));
  const [saved, setSaved] = useState(0);

  function create(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    const form = e.currentTarget;
    run(async () => {
      await api(
        '/trips',
        {
          origin: locationFrom(f, 'origin'),
          destination: locationFrom(f, 'destination'),
          stops: ['stop1', 'stop2', 'stop3'].map((n) => locationFrom(f, n)).filter(Boolean),
          departAt: isoFromLocal(f.get('departAt'), 'Çıkış zamanı'),
          capacityKg: Number(f.get('capacityKg')),
          capacityLiters: Number(f.get('capacityLiters')),
          maxDetourKm: Number(f.get('maxDetourKm')),
        },
        token,
      );
      form.reset();
      if (draft) clearDraft();
      setDraft(null);
      setSaved((n) => n + 1);
      await reload();
    });
  }

  return (
    <div className="workspace">
      <form key={saved} className="card" onSubmit={create}>
        <h2>Yolculuk ekle</h2>
        {draft && <p className="success" role="status">Ana sayfada girdiğiniz bilgiler dolduruldu. Kontrol edip kaydedin.</p>}
        <div className="grid">
          <LocationField name="origin" label="Çıkış" initial={draft?.from} initialDistrict={draft?.fromDistrict} />
          <LocationField name="destination" label="Varış" initial={draft?.to} initialDistrict={draft?.toDistrict} />
          <LocationField name="stop1" label="1. durak" optional />
          <LocationField name="stop2" label="2. durak" optional />
          <LocationField name="stop3" label="3. durak" optional />
          <DateTimeField label="Çıkış zamanı" name="departAt" initial={draft ? `${draft.date}T${draft.time}` : ''} />
          <Field label="Boş ağırlık (kg)" name="capacityKg" type="number" min={0.1} max={100} step="any" defaultValue={draft ? SPACES[draft.space].kg : ''} />
          <Field label="Boş hacim (litre)" name="capacityLiters" type="number" min={1} max={1000} step="any" defaultValue={draft ? SPACES[draft.space].liters : ''} />
          <Field label="En fazla sapma (km)" name="maxDetourKm" type="number" min={0} max={100} step="any" defaultValue={draft?.detourKm ?? 20} />
        </div>
        <DetourHelp title="Sapma nedir?" />
        <p className="muted">Durakları geçiş sırasına göre seçin.</p>
        <button disabled={busy || locked}>Yolculuğu kaydet</button>
        {locked && <p className="muted">Kimlik doğrulaması onaylanınca kaydedebilirsiniz.</p>}
        <ErrorText message={error} />
      </form>

      <div>
      <section>
        <h2>Gelen teklifler</h2>
        {mine.length === 0 && <p className="empty">Henüz teklif yok. Yolculuk ekleyince teklifler burada görünür.</p>}
        <ul className="list">
          {mine.map((o) => (
            <OfferCard key={o.id} offer={o} token={token} realShipments={realShipments} reload={reload} />
          ))}
        </ul>
      </section>

      <section>
        <h2>Yolculuklarım</h2>
        {trips.length === 0 && <p className="empty">Henüz yolculuk eklemediniz.</p>}
        <ul className="list">
          {trips.map((t) => (
            <li key={t.id} className="card">
              <h3>{[t.origin, ...t.stops, t.destination].map(place).join(' → ')}</h3>
              <p className="muted">
                {when(t.departAt)} · {t.capacityKg} kg · {t.capacityLiters} L · en fazla {t.maxDetourKm} km sapma
              </p>
              {t.status === 'active' ? (
                <Confirm
                  label="Yolculuğu iptal et"
                  effect="Bağlı teklifler kapanır. Geri alınamaz."
                  onConfirm={async () => {
                    await api(`/trips/${t.id}/cancel`, {}, token);
                    await reload();
                  }}
                />
              ) : (
                <p className="status">{t.status === 'cancelled' ? 'İptal edildi' : 'Tamamlandı'}</p>
              )}
            </li>
          ))}
        </ul>
      </section>
      </div>
    </div>
  );
}
