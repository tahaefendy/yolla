'use client';

import { useState, type FormEvent } from 'react';
import { api, place, when, type Offer } from '../lib/api';
import { PhotoView } from '../lib/photo';
import { ErrorText, Field, formValues, useAction } from '../lib/ui';

const STATUS: Record<Offer['status'], string> = {
  pending: 'Sürücü yanıtı bekleniyor',
  accepted: 'Kabul edildi',
  rejected: 'Reddedildi',
  refused_on_sight: 'Sürücü kabulden vazgeçti',
  delivered: 'Teslim edildi',
  cancelled: 'İptal edildi',
};

interface Props {
  offer: Offer;
  token: string;
  realShipments?: boolean;
  reload: () => Promise<void>;
}

export default function OfferCard({ offer, token, realShipments, reload }: Props) {
  const { busy, error, run } = useAction();
  const [note, setNote] = useState('');
  const base = `/offers/${offer.id}`;
  const driver = offer.side === 'driver';

  const act = (path: string, body: unknown, done = '') =>
    run(async () => {
      setNote('');
      try {
        await api(`${base}/${path}`, body, token);
        setNote(done);
      } finally {
        await reload();
      }
    });

  function deliver(e: FormEvent<HTMLFormElement>) {
    act('deliver', { code: formValues(e).get('code') });
  }

  function complain(e: FormEvent<HTMLFormElement>) {
    const text = formValues(e).get('text');
    const form = e.currentTarget;
    run(async () => {
      await api(`${base}/complaints`, { text }, token);
      form.reset();
      setNote('Şikayetiniz kaydedildi.');
    });
  }

  return (
    <li className="card">
      <p className="status">{STATUS[offer.status]}</p>
      <h3>
        {place(offer.shipment.pickup)} → {place(offer.shipment.dropoff)}
      </h3>
      <p>
        {offer.shipment.description} · {offer.shipment.weightKg} kg · {offer.shipment.volumeLiters} L
      </p>
      <p className="muted">
        Puan {offer.match.score}/100 · sapma {offer.match.detourKm} km · tahmini alım {when(offer.match.pickupAt)}
      </p>
      {driver && offer.shipment.hasPhoto && ['pending', 'accepted', 'delivered'].includes(offer.status) && (
        <PhotoView shipmentId={offer.shipmentId} token={token} />
      )}
      <p>
        {driver ? 'Gönderici' : 'Sürücü'}: {offer.counterpart.name}
        {offer.counterpart.phone && ` · ${offer.counterpart.phone} · ${offer.counterpart.email}`}
      </p>
      {offer.deliveryCode && offer.status === 'accepted' && (
        <p className="notice">
          Teslim kodu: <strong>{offer.deliveryCode}</strong>. Bu kodu yalnızca alıcıya verin.
        </p>
      )}

      <div className="actions">
        {driver && offer.status === 'pending' && (
          <>
            <button disabled={busy} onClick={() => act('decision', { accept: true })}>
              Kabul et
            </button>
            <button className="secondary" disabled={busy} onClick={() => act('decision', { accept: false })}>
              Reddet
            </button>
          </>
        )}
        {driver && offer.status === 'accepted' && (
          <button className="secondary" disabled={busy} onClick={() => act('refuse', {})}>
            Paketi görüp reddet
          </button>
        )}
      </div>

      {driver && realShipments && offer.status === 'accepted' && (
        <form onSubmit={deliver}>
          <Field label="Alıcının verdiği teslim kodu" name="code" inputMode="numeric" pattern="\d{6}" maxLength={6} />
          <button disabled={busy}>Teslimi onayla</button>
        </form>
      )}

      <details>
        <summary>Sorun bildir veya engelle</summary>
        <form onSubmit={complain}>
          <label>
            Şikayet
            <textarea name="text" required maxLength={2000} rows={3} />
          </label>
          <button className="secondary" disabled={busy}>
            Şikayeti gönder
          </button>
        </form>
        <p className="muted">Engellerseniz bu kişiyle yeni eşleşme ve kabul olmaz. Engeli Hesabım sayfasından kaldırabilirsiniz.</p>
        <button
          className="secondary"
          disabled={busy}
          onClick={() => act('block', {}, `${offer.counterpart.name} engellendi.`)}
        >
          Bu kişiyi engelle
        </button>
      </details>

      {note && <p role="status">{note}</p>}
      <ErrorText message={error} />
    </li>
  );
}
