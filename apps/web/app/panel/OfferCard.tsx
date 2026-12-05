'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { TRUST } from '../../../../packages/core/src/trust.ts';
import { api, place, type Offer } from '../lib/api';
import { RiskWarning, vehicleLabel } from '../lib/listing';
import { formatTL } from '../lib/money';
import { PathMap } from '../lib/pathmap';
import { PhotoView } from '../lib/photo';
import { Confirm, ErrorText, formValues, useAction } from '../lib/ui';
import Delivery from './Delivery';
import { ratingText, shortWhen } from './MatchRow';

const STATUS: Record<Offer['status'], string> = {
  pending: 'Sürücü yanıtı bekleniyor',
  accepted: 'Kabul edildi',
  rejected: 'Reddedildi',
  refused_on_sight: 'Sürücü kabulden vazgeçti',
  delivered: 'Teslim edildi',
  cancelled: 'İptal edildi',
};

const ESCROW = {
  held: 'bloke edildi; teslim onayında sürücüye geçer',
  paid: 'sürücüye aktarıldı',
  refunded: 'tamamı göndericiye iade edildi',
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
  const sentByMe = offer.initiator === offer.side;
  const [showMap, setShowMap] = useState(false);
  const route = [offer.trip.origin, ...offer.trip.stops, offer.trip.destination];
  const lastMinute = Date.parse(offer.match.pickupAt) - Date.now() < TRUST.lateCancelHours * 3_600_000;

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

  function complain(e: FormEvent<HTMLFormElement>) {
    const text = formValues(e).get('text');
    const form = e.currentTarget;
    run(async () => {
      await api(`${base}/complaints`, { text }, token);
      form.reset();
      setNote('Şikayetiniz kaydedildi.');
    });
  }

  const status = offer.status === 'pending' && offer.initiator === 'driver' ? 'Gönderici yanıtı bekleniyor' : STATUS[offer.status];
  const tone = offer.status === 'pending' ? 'wait' : offer.status === 'accepted' || offer.status === 'delivered' ? '' : 'off';
  const amount = offer.escrow?.amount ?? offer.shipment.fee?.amount;
  const person = offer.counterpart;
  const verified = person.trust.badges.includes('Kimliği onaylı');

  return (
    <li className="card offer">
      <div className="offer-top">
        <span className={`status ${tone}`}>{status}</span>
        {amount !== undefined && <span className="offer-price">{formatTL(amount)}</span>}
      </div>
      <h3>
        {place(offer.shipment.pickup)} → {place(offer.shipment.dropoff)}
      </h3>
      <p className="m-meta">
        {offer.shipment.description} · {offer.shipment.weightKg} kg · alım {shortWhen(offer.match.pickupAt)}
        {offer.match.onRoute && ' · Yol üzerinde'}
      </p>

      <div className="offer-person">
        <span className="m-avatar" aria-hidden="true">
          {person.name.trim()[0]?.toLocaleUpperCase('tr-TR') ?? '?'}
        </span>
        <div className="m-body">
          <p className="m-title">
            <strong>{person.name}</strong>
            {verified && (
              <span className="m-verified" title="Kimliği onaylı">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m5 12 5 5L20 7" />
                </svg>
                <span className="hidden-label">Kimliği onaylı</span>
              </span>
            )}
          </p>
          <p className="m-meta">
            {[driver ? 'Gönderici' : 'Sürücü', person.vehicle && vehicleLabel(person.vehicle), ratingText(person.trust), person.phone, person.email].filter(Boolean).join(' · ')}
          </p>
        </div>
        <span className="offer-who">{sentByMe ? 'Siz gönderdiniz' : 'Size gelen teklif'}</span>
      </div>

      {offer.escrow ? (
        <p className="offer-note">
          Ücret {ESCROW[offer.escrow.status]}.{offer.escrow.note && ` Yönetici notu: ${offer.escrow.note}`}
        </p>
      ) : (
        !driver &&
        offer.status === 'pending' &&
        offer.shipment.fee && (
          <p className="offer-note">
            Kabul edilince ücret bakiyenizden bloke edilir. <Link href="/panel/bakiye">Bakiyem</Link>
          </p>
        )
      )}
      {driver && sentByMe && offer.status === 'pending' && <p className="offer-note">Tam adres ve fotoğraf, gönderici kabul edince görünür.</p>}
      {driver && (offer.status === 'pending' || offer.status === 'accepted') && (
        <RiskWarning text={offer.shipment.description} audience="driver" />
      )}
      {driver && offer.shipment.hasPhoto && ['pending', 'accepted', 'delivered'].includes(offer.status) && (
        <PhotoView shipmentId={offer.shipmentId} token={token} />
      )}
      {offer.lateCancel && <p className="offer-note">Bu iptal alıma {TRUST.lateCancelHours} saatten az kala yapıldı; güven puanınıza yansıdı.</p>}
      {offer.deliveryCode && offer.status === 'accepted' && (
        <p className="notice">
          Teslim kodu: <strong>{offer.deliveryCode}</strong>. Bu kodu yalnızca alıcıya verin.
        </p>
      )}
      {showMap && <PathMap key={JSON.stringify(route)} path={route} />}

      <div className="actions">
        {!sentByMe && offer.status === 'pending' && (
          <>
            <button disabled={busy} onClick={() => act('decision', { accept: true })}>
              Kabul et
            </button>
            <button className="secondary" disabled={busy} onClick={() => act('decision', { accept: false })}>
              Reddet
            </button>
          </>
        )}
      </div>
      {driver && offer.status === 'accepted' && !offer.pickedUpAt && (
        <Confirm
          label="Paketi görüp reddet"
          effect={
            (offer.escrow?.status === 'held' ? 'Bloke ücretin tamamı göndericiye iade edilir. ' : '') +
            (lastMinute ? `Alıma ${TRUST.lateCancelHours} saatten az kaldı: güven puanınız ve rozetleriniz etkilenir. Para kesilmez.` : 'Gönderi yeniden açılır.')
          }
          onConfirm={async () => {
            try {
              await api(`${base}/refuse`, {}, token);
            } finally {
              await reload();
            }
          }}
        />
      )}

      <Delivery offer={offer} token={token} realShipments={realShipments} reload={reload} />

      <div className="offer-foot">
        <button type="button" className="link" aria-expanded={showMap} onClick={() => setShowMap(!showMap)}>
          {showMap ? 'Haritayı kapat' : `Güzergâh: ${route.map(place).join(' → ')}`}
        </button>
        <details className="offer-report">
          <summary>Sorun bildir</summary>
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
          <button className="secondary" disabled={busy} onClick={() => act('block', {}, `${offer.counterpart.name} engellendi.`)}>
            Bu kişiyi engelle
          </button>
        </details>
      </div>

      {note && <p role="status">{note}</p>}
      <ErrorText message={error} />
    </li>
  );
}
