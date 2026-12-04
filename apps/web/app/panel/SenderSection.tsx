'use client';

import { useState, type FormEvent } from 'react';
import { api, place, when, type Offer, type RankedMatch, type Shipment } from '../lib/api';
import { LocationField, locationFrom } from '../lib/location';
import { PhotoInput, PhotoView } from '../lib/photo';
import { DateTimeField } from '../lib/datepicker';
import { SIZES, SLOTS, clearDraft, localDate, readyDraft } from '../lib/draft';
import { Confirm, ErrorText, Field, formValues, isoFromLocal, useAction } from '../lib/ui';
import OfferCard from './OfferCard';

const STATUS: Record<Shipment['status'], string> = {
  open: 'Sürücü aranıyor',
  matched: 'Eşleşti',
  delivered: 'Teslim edildi',
  cancelled: 'İptal',
};

interface Props {
  token: string;
  shipments: Shipment[];
  offers: Offer[];
  reload: () => Promise<void>;
}

export default function SenderSection({ token, shipments, offers, reload, locked }: Props & { locked: boolean }) {
  const { busy, error, run } = useAction();
  const mine = offers.filter((o) => o.side === 'sender');
  // Ana sayfada girilen bilgiler formu bir kez doldurur; kullanıcı kontrol edip kaydeder.
  const [draft, setDraft] = useState(() => readyDraft('sender'));
  const [saved, setSaved] = useState(0);

  function create(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    const form = e.currentTarget;
    run(async () => {
      await api(
        '/shipments',
        {
          pickup: locationFrom(f, 'pickup'),
          dropoff: locationFrom(f, 'dropoff'),
          pickupFrom: isoFromLocal(f.get('pickupFrom'), 'En erken alım'),
          pickupTo: isoFromLocal(f.get('pickupTo'), 'En geç alım'),
          deliverBy: isoFromLocal(f.get('deliverBy'), 'Son teslim'),
          weightKg: Number(f.get('weightKg')),
          volumeLiters: Number(f.get('volumeLiters')),
          description: f.get('description'),
          prohibitedDeclaration: f.get('declaration') === 'on',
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
        <h2>Gönderi ekle</h2>
        {draft && <p className="success" role="status">Ana sayfada girdiğiniz bilgiler dolduruldu. Kontrol edip kaydedin.</p>}
        <div className="grid">
          <LocationField name="pickup" label="Alım" initial={draft?.from} initialDistrict={draft?.fromDistrict} />
          <LocationField name="dropoff" label="Teslim" initial={draft?.to} initialDistrict={draft?.toDistrict} />
          <DateTimeField label="En erken alım" name="pickupFrom" initial={draft ? `${draft.date}T${SLOTS[draft.slot].start}` : ''} />
          <DateTimeField label="En geç alım" name="pickupTo" initial={draft ? `${draft.date}T${SLOTS[draft.slot].end}` : ''} />
          <DateTimeField label="Son teslim" name="deliverBy" initial={draft ? `${localDate(draft.deliverDays, new Date(`${draft.date}T12:00`))}T23:59` : ''} />
          <Field label="Ağırlık (kg)" name="weightKg" type="number" min={0.1} max={100} step="any" defaultValue={draft ? SIZES[draft.size].kg : ''} />
          <Field label="Hacim (litre)" name="volumeLiters" type="number" min={0.1} max={1000} step="any" defaultValue={draft ? SIZES[draft.size].liters : ''} />
        </div>
        <Field label="İçerik" name="description" maxLength={500} defaultValue={draft?.description ?? ''} />
        <label className="inline">
          <input type="checkbox" name="declaration" required /> Gönderide yasaklı veya tehlikeli madde olmadığını beyan
          ederim.
        </label>
        <button disabled={busy || locked}>Gönderiyi kaydet</button>
        {locked && <p className="muted">Kimlik doğrulaması onaylanınca kaydedebilirsiniz.</p>}
        <ErrorText message={error} />
      </form>

      <div>
      <section>
        <h2>Gönderilerim</h2>
        {shipments.length === 0 && <p className="empty">Henüz gönderi eklemediniz. İlk gönderinizi formdan ekleyin.</p>}
        <ul className="list">
          {shipments.map((s) => (
            <ShipmentCard key={s.id} shipment={s} token={token} offers={mine} reload={reload} />
          ))}
        </ul>
      </section>

      {mine.length > 0 && (
        <section>
          <h2>Tekliflerim</h2>
          <ul className="list">
            {mine.map((o) => (
              <OfferCard key={o.id} offer={o} token={token} reload={reload} />
            ))}
          </ul>
        </section>
      )}
      </div>
    </div>
  );
}

function ShipmentCard({ shipment: s, token, offers, reload }: Omit<Props, 'shipments'> & { shipment: Shipment }) {
  const { busy, error, run } = useAction();
  const [matches, setMatches] = useState<RankedMatch[] | null>(null);
  const offered = new Set(offers.filter((o) => o.shipmentId === s.id).map((o) => o.tripId));

  const search = () => run(async () => setMatches(await api<RankedMatch[]>(`/shipments/${s.id}/matches`, undefined, token)));

  const offer = (tripId: string) =>
    run(async () => {
      await api(`/shipments/${s.id}/offers`, { tripId }, token);
      await reload();
    });

  return (
    <li className="card">
      <p className="status">{STATUS[s.status]}</p>
      <h3>
        {place(s.pickup)} → {place(s.dropoff)}
      </h3>
      <p>
        {s.description} · {s.weightKg} kg · {s.volumeLiters} L
      </p>
      <p className="muted">
        Alım {when(s.pickupFrom)} – {when(s.pickupTo)} · son teslim {when(s.deliverBy)}
      </p>
      {s.photoId && <PhotoView key={s.photoId} shipmentId={s.id} token={token} />}
      {s.status === 'open' && <PhotoInput shipmentId={s.id} token={token} replace={Boolean(s.photoId)} reload={reload} />}
      {(s.status === 'open' || s.status === 'matched') && (
        <Confirm
          label="Gönderiyi iptal et"
          effect="Bağlı teklifler kapanır. Geri alınamaz."
          onConfirm={async () => {
            await api(`/shipments/${s.id}/cancel`, {}, token);
            await reload();
          }}
        />
      )}
      {s.status === 'open' && (
        <button disabled={busy} onClick={search}>
          Uygun sürücüleri bul
        </button>
      )}
      {s.status === 'open' && matches && (
        <ul className="list" aria-live="polite">
          {matches.length === 0 && <li className="muted">Şu an uygun yolculuk yok.</li>}
          {matches.map((m) => (
            <li key={m.tripId} className="match">
              <strong className="score">{m.score}</strong>
              <div>
                <p>
                  {m.driverName} · {place(m.trip.origin)} → {place(m.trip.destination)}
                </p>
                <p className="muted">
                  Çıkış {when(m.trip.departAt)} · sapma {m.detourKm} km
                </p>
                <p className="muted">
                  Sapma {m.parts.detour}/40 · zaman {m.parts.time}/25 · yol örtüşmesi {m.parts.overlap}/20 · kapasite{' '}
                  {m.parts.capacity}/15
                </p>
              </div>
              <button disabled={busy || offered.has(m.tripId)} onClick={() => offer(m.tripId)}>
                {offered.has(m.tripId) ? 'Gönderildi' : 'Teklif gönder'}
              </button>
            </li>
          ))}
        </ul>
      )}
      <ErrorText message={error} />
    </li>
  );
}
