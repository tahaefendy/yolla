'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { TRUST } from '../../../../packages/core/src/trust.ts';
import { api, place, type Offer } from '../lib/api';
import { Avatar } from '../lib/avatar';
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
  /** Kesinleşirken ücret göndericinin bakiyesinden ayrılıyor mu. */
  escrow: boolean;
  /** Göndericinin kullanılabilir bakiyesi, kuruş. */
  balance?: number;
  reload: () => Promise<void>;
}

export default function OfferCard({ offer, token, realShipments, escrow, balance, reload }: Props) {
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

  const pending = offer.status === 'pending';
  // Sürücü kabul etti, gönderici henüz ödemedi.
  const waiting = pending && Boolean(offer.driverAcceptedAt);
  const departed = Date.parse(offer.trip.departAt) <= Date.now();
  const myTurn = pending && (waiting ? true : !sentByMe);
  const status = waiting
    ? driver
      ? 'Gönderici ödemesi bekleniyor'
      : 'Sürücü kabul etti: ödemeniz bekleniyor'
    : pending && offer.initiator === 'driver'
      ? 'Gönderici yanıtı bekleniyor'
      : STATUS[offer.status];
  const tone = offer.status === 'pending' ? 'wait' : offer.status === 'accepted' || offer.status === 'delivered' ? '' : 'bad';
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
        <Avatar userId={person.id} version={person.avatar} token={token} fallback={person.name.trim()[0]?.toLocaleUpperCase('tr-TR') ?? '?'} className="m-avatar" />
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

      {offer.escrow && (
        <p className="offer-note">
          Ücret {ESCROW[offer.escrow.status]}.{offer.escrow.note && ` Yönetici notu: ${offer.escrow.note}`}
        </p>
      )}
      {escrow && pending && offer.shipment.fee && (
        <p className="offer-note">
          {driver
            ? waiting
              ? 'Kabulünüz alındı. Gönderici ödeyip onaylayınca taşıma kesinleşir; o zamana kadar başka bilgi paylaşılmaz.'
              : sentByMe
                ? 'Gönderici ödeyip kabul edince taşıma kesinleşir.'
                : 'Kabulünüzden sonra gönderici ödeyip onaylayınca taşıma kesinleşir.'
            : waiting
              ? 'Taşıma henüz kesinleşmedi: ödeyip onaylayın veya vazgeçin.'
              : sentByMe
                ? 'Sürücü kabul ederse ödeyip onaylamanız istenir.'
                : 'Kabul etmek için ücret bakiyenizden bloke edilir.'}
        </p>
      )}
      {pending && departed && <p className="offer-note">Yolculuğun çıkış zamanı geçti; teklif artık kesinleşemez.</p>}
      {driver && pending && (
        <p className="offer-note">
          Şimdilik alım ve teslim yeri il / ilçe olarak görünür. Tam adres ve paket fotoğrafı, {escrow && offer.shipment.fee ? 'gönderici ödeyip teklif kesinleşince' : 'teklif kabul edilip kesinleşince'} açılır.
        </p>
      )}
      {driver && (offer.status === 'pending' || offer.status === 'accepted') && (
        <RiskWarning text={offer.shipment.description} audience="driver" />
      )}
      {driver && offer.shipment.hasPhoto && (
        <PhotoView shipmentId={offer.shipmentId} token={token} />
      )}
      {offer.lateCancel && <p className="offer-note">Bu iptal alıma {TRUST.lateCancelHours} saatten az kala yapıldı; güven puanınıza yansıdı.</p>}
      {offer.deliveryCode && offer.status === 'accepted' && (
        <p className="notice">
          Teslim kodu: <strong>{offer.deliveryCode}</strong>. Bu kodu yalnızca alıcıya verin.
        </p>
      )}
      {showMap && <PathMap key={JSON.stringify(route)} path={route} />}

      {myTurn &&
        (driver ? (
          <div className="actions">
            {waiting ? (
              <button className="secondary" disabled={busy} onClick={() => act('decision', { accept: false })}>
                Kabulü geri çek
              </button>
            ) : (
              <>
                {!departed && (
                  <button disabled={busy} onClick={() => act('decision', { accept: true })}>
                    Kabul et
                  </button>
                )}
                <button className="secondary" disabled={busy} onClick={() => act('decision', { accept: false })}>
                  Reddet
                </button>
              </>
            )}
          </div>
        ) : (
          <SenderDecision
            fee={escrow ? offer.shipment.fee?.amount : undefined}
            balance={balance}
            waiting={waiting}
            departed={departed}
            busy={busy}
            decide={(accept) => act('decision', { accept }, accept && escrow ? 'Ödeme alındı: ücret bloke edildi.' : '')}
          />
        ))}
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

/** Göndericinin kararı. Ücretli kabul, tutarı gösteren ikinci bir onay ister. */
function SenderDecision({
  fee,
  balance,
  waiting,
  departed,
  busy,
  decide,
}: {
  fee?: number;
  balance?: number;
  waiting: boolean;
  departed: boolean;
  busy: boolean;
  decide: (accept: boolean) => void;
}) {
  const [asking, setAsking] = useState(false);
  const short = fee !== undefined && balance !== undefined && balance < fee;
  const label = fee === undefined ? 'Kabul et' : waiting ? 'Öde ve onayla' : 'Öde ve kabul et';
  return (
    <>
      {short && !departed && (
        <p className="notice" role="status">
          Bakiyeniz yetersiz: ücret {formatTL(fee!)}, kullanılabilir bakiyeniz {formatTL(balance!)}. Ödeme yapılmadan teklif
          kesinleşmez. <Link href="/panel/bakiye">Bakiye yükle</Link>
        </p>
      )}
      <div className="actions">
        {asking && !short && !departed ? (
          <>
            <span role="status">
              <strong>{formatTL(fee!)}</strong> bakiyenizden bloke edilecek ve teklif kesinleşecek. Onaylıyor musunuz?
            </span>
            <button
              disabled={busy}
              onClick={() => {
                setAsking(false);
                decide(true);
              }}
            >
              Evet, {formatTL(fee!)} öde
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={() => setAsking(false)}>
              Geri dön
            </button>
          </>
        ) : (
          <>
            {!departed && (
              <button disabled={busy || short} onClick={() => (fee === undefined ? decide(true) : setAsking(true))}>
                {label}
                {fee !== undefined && ` (${formatTL(fee)})`}
              </button>
            )}
            <button className="secondary" disabled={busy} onClick={() => decide(false)}>
              {waiting ? 'Vazgeç' : 'Reddet'}
            </button>
          </>
        )}
      </div>
    </>
  );
}
