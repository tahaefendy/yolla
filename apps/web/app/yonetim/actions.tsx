'use client';

/** Yönetici işlemleri ve kayıt kartları: hem liste sekmelerinde hem kullanıcı ayrıntısında kullanılır. */
import { useState, type FormEvent } from 'react';
import { api, place, when, type Shipment, type Trip } from '../lib/api';
import { feeText, RiskWarning } from '../lib/listing';
import { formatTL, parseTL, WITHDRAWAL_STATUS, type Limits, type Withdrawal } from '../lib/money';
import { PathMap } from '../lib/pathmap';
import { BlobPhoto, PhotoView } from '../lib/photo';
import { ErrorText, formValues, useAction, statusClass } from '../lib/ui';
import {
  adminPost,
  OFFER_STATUS,
  ReasonAction,
  SHIPMENT_STATUS,
  TRIP_STATUS,
  UserLink,
  type ActionProps,
  type OfferView,
  type WithdrawalRow,
} from './common';

const isOpenOffer = (o: OfferView) => o.status === 'pending' || o.status === 'accepted';

const ESCROW_STATUS = { held: 'bloke', paid: 'sürücüye geçti', refunded: 'göndericiye iade edildi' };

/** Teklifin ücret, kanıt fotoğrafı ve konum paylaşımı kayıtları ile ihtilaf işlemleri. */
export function OfferEvidence({ offer: o, token, me, reload }: Omit<ActionProps, 'openUser'> & { offer: OfferView }) {
  const [showMap, setShowMap] = useState(false);
  const party = o.driverId === me || o.senderId === me;
  const position = o.tracking?.position;
  const resolve = (action: 'refund' | 'payout') => (note: string) => adminPost(token, `offers/${o.id}/escrow`, { action, note }, reload);
  return (
    <>
      <dl className="facts">
        <dt>Taşıma ücreti</dt>
        <dd>
          {o.escrow
            ? `${formatTL(o.escrow.amount)} · ${ESCROW_STATUS[o.escrow.status]}`
            : o.shipment.fee
              ? `${formatTL(o.shipment.fee.amount)} · bloke yok`
              : 'ücretsiz eski kayıt'}
          {o.escrow?.closedAt && ` · ${when(o.escrow.closedAt)}`}
          {o.escrow?.closedByName && ` · ${o.escrow.closedByName}`}
          {o.escrow?.note && ` · ${o.escrow.note}`}
        </dd>
        <dt>Alım / teslim</dt>
        <dd>
          {o.pickedUpAt ? `alındı ${when(o.pickedUpAt)}` : 'teslim alınmadı'}
          {o.deliveredAt && ` · teslim ${when(o.deliveredAt)}`}
        </dd>
        {o.lateCancelAt && (
          <>
            <dt>Son dakika iptali</dt>
            <dd>{when(o.lateCancelAt)}</dd>
          </>
        )}
        <dt>Konum paylaşımı</dt>
        <dd>
          {o.tracking ? `açık (${when(o.tracking.startedAt)})${position ? ` · son konum ${when(position.at)}` : ''}` : 'kapalı'}
          {o.shareLink && ` · takip bağlantısı ${when(o.shareLink.expiresAt)} tarihine kadar`}
        </dd>
      </dl>
      {(o.proofs.pickup || o.proofs.delivery) && (
        <div className="proofs">
          {o.proofs.pickup && <BlobPhoto path={`/offers/${o.id}/proofs/pickup`} token={token} show="Alım fotoğrafı (günlüğe yazılır)" alt="Alım kanıt fotoğrafı" />}
          {o.proofs.delivery && (
            <BlobPhoto path={`/offers/${o.id}/proofs/delivery`} token={token} show="Teslim fotoğrafı (günlüğe yazılır)" alt="Teslim kanıt fotoğrafı" />
          )}
        </div>
      )}
      {position && (
        <>
          <button type="button" className="link" aria-expanded={showMap} onClick={() => setShowMap(!showMap)}>
            {showMap ? 'Haritayı kapat' : 'Son konumu haritada göster'}
          </button>
          {showMap && <PathMap path={[o.shipment.pickup, o.shipment.dropoff]} live={position} />}
        </>
      )}
      <div className="actions">
        {o.escrow?.status === 'held' && o.status === 'accepted' && !party && (
          <ReasonAction
            danger
            label="Bloke ücreti iade et"
            effect="Teklif iptal edilir; tutarın tamamı göndericiye döner. İki taraf bilgilendirilir."
            onSubmit={resolve('refund')}
          />
        )}
        {o.escrow?.status === 'held' && o.status === 'accepted' && o.pickedUpAt && !party && (
          <ReasonAction label="Ücreti sürücüye aktar" effect="Teslim edildi sayılır; bloke tutar sürücüye geçer. Geri alınamaz." onSubmit={resolve('payout')} />
        )}
        {(o.tracking || o.shareLink) && (
          <ReasonAction
            label="Konum paylaşımını kapat"
            effect="Sürücünün paylaşımı ve açık takip bağlantısı kapatılır."
            onSubmit={(note) => adminPost(token, `offers/${o.id}/tracking/revoke`, { note }, reload)}
          />
        )}
      </div>
    </>
  );
}

export function ShipmentCard({
  shipment: s,
  offers,
  senderName,
  realShipments,
  token,
  reload,
  openUser,
}: ActionProps & { shipment: Shipment; offers: OfferView[]; senderName?: string; realShipments: boolean }) {
  const related = offers.filter((o) => o.shipmentId === s.id);
  const accepted = related.find((o) => o.status === 'accepted' || o.status === 'delivered');
  const set = (status: Shipment['status']) => (note: string) => adminPost(token, `shipments/${s.id}/status`, { status, note }, reload);
  const canReopen = s.status === 'cancelled' && Date.parse(s.pickupTo) > Date.now();
  return (
    <li className="card">
      <p className={statusClass(s.status)}>{SHIPMENT_STATUS[s.status]}</p>
      <h3>
        {place(s.pickup)} → {place(s.dropoff)}
      </h3>
      <p>{s.description}</p>
      <RiskWarning text={s.description} audience="admin" />
      <dl className="facts">
        <dt>Gönderici</dt>
        <dd>
          <UserLink id={s.senderId} name={senderName} openUser={openUser} />
        </dd>
        {accepted && (
          <>
            <dt>Sürücü</dt>
            <dd>
              <UserLink id={accepted.driverId} name={accepted.driverName} openUser={openUser} />
            </dd>
          </>
        )}
        <dt>Yük</dt>
        <dd>
          {s.weightKg} kg · {s.volumeLiters} L
        </dd>
        <dt>Alım</dt>
        <dd>
          {when(s.pickupFrom)} – {when(s.pickupTo)}
        </dd>
        <dt>Son teslim</dt>
        <dd>{when(s.deliverBy)}</dd>
        <dt>Taşıma ücreti</dt>
        <dd>{s.fee ? feeText(s.fee) : 'ücretsiz eski kayıt'}</dd>
        {accepted?.deliveredAt && (
          <>
            <dt>Teslim</dt>
            <dd>{when(accepted.deliveredAt)}</dd>
          </>
        )}
      </dl>
      {s.photoId && <PhotoView shipmentId={s.id} token={token} />}
      {related.length > 0 && (
        <details>
          <summary>Teklifler ({related.length})</summary>
          <ul className="feed">
            {related.map((o) => (
              <li key={o.id}>
                {OFFER_STATUS[o.status]} · <UserLink id={o.driverId} name={o.driverName} openUser={openUser} />{' '}
                <span className="muted">· {when(o.createdAt)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="actions">
        {s.status === 'matched' && (
          <ReasonAction label="Eşleşmeyi çöz" effect="Kabul edilen teklif iptal edilir, gönderi yeniden eşleşmeye açılır." onSubmit={set('open')} />
        )}
        {s.status === 'matched' && realShipments && (
          <ReasonAction label="Teslim edildi işaretle" effect="Gönderi ve kabul edilen teklif teslim edildi olur. Geri alınamaz." onSubmit={set('delivered')} />
        )}
        {canReopen && (
          <ReasonAction label="Yeniden aç" effect="İptal edilen gönderi eşleşmeye açılır; kapanan teklifler geri gelmez." onSubmit={set('open')} />
        )}
        {(s.status === 'open' || s.status === 'matched') && (
          <ReasonAction danger label="Siparişi iptal et" effect="Bağlı teklifler iptal edilir ve gönderici bilgilendirilir." onSubmit={set('cancelled')} />
        )}
      </div>
    </li>
  );
}

export function TripCard({
  trip: t,
  offers,
  driverName,
  token,
  reload,
  openUser,
}: ActionProps & { trip: Trip; offers: OfferView[]; driverName?: string }) {
  const related = offers.filter((o) => o.tripId === t.id);
  const set = (status: Trip['status']) => (note: string) => adminPost(token, `trips/${t.id}/status`, { status, note }, reload);
  const departed = Date.parse(t.departAt) <= Date.now();
  return (
    <li className="card">
      <p className={statusClass(t.status)}>{TRIP_STATUS[t.status]}</p>
      <h3>{[t.origin, ...t.stops, t.destination].map(place).join(' → ')}</h3>
      <dl className="facts">
        <dt>Sürücü</dt>
        <dd>
          <UserLink id={t.driverId} name={driverName} openUser={openUser} />
        </dd>
        <dt>Çıkış</dt>
        <dd>{when(t.departAt)}</dd>
        <dt>Kapasite</dt>
        <dd>
          {t.capacityKg} kg · {t.capacityLiters} L · en fazla {t.maxDetourKm} km sapma
        </dd>
        <dt>Teklif</dt>
        <dd>
          {related.length} toplam · {related.filter((o) => o.status === 'accepted').length} kabul
        </dd>
      </dl>
      <div className="actions">
        {t.status === 'active' && departed && (
          <ReasonAction label="Tamamlandı yap" effect="Bekleyen teklifler kapanır. Teslim bekleyen kabul varsa önce onu sonuçlandırın." onSubmit={set('completed')} />
        )}
        {t.status === 'cancelled' && !departed && (
          <ReasonAction label="Yeniden aç" effect="Yolculuk tekrar eşleşmeye girer; kapanan teklifler geri gelmez." onSubmit={set('active')} />
        )}
        {t.status === 'active' && (
          <ReasonAction danger label="Yolculuğu iptal et" effect="Bağlı teklifler iptal edilir, kabul edilmiş gönderiler yeniden açılır." onSubmit={set('cancelled')} />
        )}
      </div>
    </li>
  );
}

export function OfferCard({ offer: o, token, me, reload, openUser }: ActionProps & { offer: OfferView }) {
  return (
    <li className="card">
      <p className={statusClass(o.status)}>
        {o.status === 'pending' ? (o.driverAcceptedAt ? 'Gönderici ödemesi bekleniyor' : o.initiator === 'driver' ? 'Gönderici yanıtı bekleniyor' : 'Sürücü yanıtı bekleniyor') : OFFER_STATUS[o.status]}
      </p>
      <h3>
        {place(o.shipment.pickup)} → {place(o.shipment.dropoff)}
      </h3>
      <dl className="facts">
        <dt>Teklif yönü</dt>
        <dd>{o.initiator === 'driver' ? 'Sürücüden göndericiye' : 'Göndericiden sürücüye'}</dd>
        <dt>Gönderici</dt>
        <dd>
          <UserLink id={o.senderId} name={o.senderName} openUser={openUser} />
        </dd>
        <dt>Sürücü</dt>
        <dd>
          <UserLink id={o.driverId} name={o.driverName} openUser={openUser} />
        </dd>
        <dt>Yük</dt>
        <dd>
          {o.shipment.description} · {o.shipment.weightKg} kg
        </dd>
        <dt>Yolculuk</dt>
        <dd>
          {[o.trip.origin, ...o.trip.stops, o.trip.destination].map(place).join(' → ')} · {when(o.trip.departAt)} · {TRIP_STATUS[o.trip.status]}
        </dd>
        <dt>Eşleşme</dt>
        <dd>
          puan {o.match.score} · {o.match.detourKm} km sapma{o.match.onRoute && ' · yol üzerinde'}
        </dd>
        <dt>Oluşturma</dt>
        <dd>{when(o.createdAt)}</dd>
      </dl>
      <OfferEvidence offer={o} token={token} me={me} reload={reload} />
      {isOpenOffer(o) && (
        <div className="actions">
          <ReasonAction
            danger
            label="Teklifi iptal et"
            effect="İki taraf bilgilendirilir; kabul edilmişse gönderi yeniden açılır (paket teslim alındıysa gönderi kapanır) ve bloke ücret iade edilir. Aynı yolculuğa yeniden teklif gönderilemez."
            onSubmit={(note) => adminPost(token, `offers/${o.id}/cancel`, { note }, reload)}
          />
        </div>
      )}
    </li>
  );
}

export function WithdrawalCard({
  withdrawal: w,
  token,
  me,
  reload,
  openUser,
}: ActionProps & { withdrawal: Withdrawal & Partial<WithdrawalRow> }) {
  const [iban, setIban] = useState('');
  const reveal = useAction();
  const own = w.userId === me;
  const decide = (approve: boolean) => (note: string) => adminPost(token, `withdrawals/${w.id}/decision`, { approve, note }, reload);
  return (
    <li className="card">
      <p className={statusClass(w.status)}>{WITHDRAWAL_STATUS[w.status]}</p>
      <h3>{formatTL(w.amount)}</h3>
      <dl className="facts">
        {w.userName && (
          <>
            <dt>Sürücü</dt>
            <dd>
              <UserLink id={w.userId} name={w.userName} openUser={openUser} />
              {w.balance !== undefined && <span className="muted"> · kalan bakiye {formatTL(w.balance)}</span>}
            </dd>
          </>
        )}
        <dt>Talep</dt>
        <dd>{when(w.createdAt)}</dd>
        <dt>IBAN</dt>
        <dd className="iban">{iban || w.iban}</dd>
        {w.review && (
          <>
            <dt>Karar</dt>
            <dd>
              {when(w.review.at)} · {w.reviewerName ? `${w.reviewerName} · ` : ''}
              {w.review.note}
            </dd>
          </>
        )}
        {w.paid && (
          <>
            <dt>Ödeme</dt>
            <dd>
              {when(w.paid.at)} · açıklama {w.paid.reference}
            </dd>
          </>
        )}
      </dl>
      {own && (w.status === 'pending' || w.status === 'approved') && (
        <p className="muted">Bu sizin talebiniz; başka bir yönetici karar vermeli.</p>
      )}
      <div className="actions">
        {!iban && (
          <button
            type="button"
            className="secondary"
            disabled={reveal.busy}
            onClick={() =>
              reveal.run(async () => setIban((await api<{ iban: string }>(`/admin/withdrawals/${w.id}/iban`, {}, token)).iban))
            }
          >
            Tam IBAN (günlüğe yazılır)
          </button>
        )}
        {!own && w.status === 'pending' && (
          <ReasonAction label="Onayla" effect="Talep ödeme sırasına alınır; tutar bloke kalır. IBAN sahibinin adını kontrol edin." onSubmit={decide(true)} />
        )}
        {!own && w.status === 'approved' && <PaidForm id={w.id} token={token} reload={reload} />}
        {!own && (w.status === 'pending' || w.status === 'approved') && (
          <ReasonAction danger label="Reddet ve iade et" effect="Tutar kullanıcının bakiyesine geri döner. Gerekçeyi kullanıcı görür." onSubmit={decide(false)} />
        )}
      </div>
      <ErrorText message={reveal.error} />
    </li>
  );
}

/** Havale banka üzerinden elle yapılır; burada yalnızca yapıldığı kaydedilir. */
function PaidForm({ id, token, reload }: { id: string; token: string; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAction();
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}>
        Ödendi işaretle
      </button>
    );
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    const reference = formValues(e).get('reference');
    run(() => adminPost(token, `withdrawals/${id}/paid`, { reference }, reload));
  }
  return (
    <form className="reason" onSubmit={submit}>
      <p className="muted">Bu işlem para göndermez; yalnızca yaptığınız havaleyi kaydeder. Geri alınamaz.</p>
      <label>
        Dekont no / havale açıklaması (kullanıcı görür)
        <input name="reference" required minLength={3} maxLength={100} autoFocus />
      </label>
      <div className="actions">
        <button disabled={busy}>Ödendi olarak kaydet</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => setOpen(false)}>
          Vazgeç
        </button>
      </div>
      <ErrorText message={error} />
    </form>
  );
}

/** Gerekçeli bakiye düzeltmesi: defterde yeni satır açar, eski satırlar değişmez. */
export function BalanceForm({ userId, limits, token, reload }: { userId: string; limits: Limits; token: string; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [done, setDone] = useState('');
  function submit(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    const form = e.currentTarget;
    run(async () => {
      setDone('');
      const value = parseTL(f.get('amount'));
      const amount = f.get('direction') === 'minus' ? -value : value;
      await adminPost(token, `users/${userId}/balance`, { amount, note: f.get('note') }, reload);
      form.reset();
      setDone(`${amount > 0 ? '+' : ''}${formatTL(amount)} işlendi.`);
    });
  }
  return (
    <form className="card" onSubmit={submit}>
      <h3>Bakiye düzelt</h3>
      <div className="grid">
        <label>
          İşlem
          <select name="direction" defaultValue="plus">
            <option value="plus">Bakiyeye ekle (yükle)</option>
            <option value="minus">Bakiyeden düş</option>
          </select>
        </label>
        <label>
          Tutar (TL)
          <input name="amount" required inputMode="decimal" placeholder="ör. 250" />
        </label>
      </div>
      <label>
        Gerekçe (kullanıcı hareket geçmişinde görür)
        <textarea name="note" required minLength={3} maxLength={500} rows={2} />
      </label>
      <p className="muted">Tek işlemde en çok {formatTL(limits.maxAdjustment)}. Bakiye eksiye düşemez.</p>
      <button disabled={busy}>Düzeltmeyi kaydet</button>
      {done && (
        <p className="success" role="status">
          {done}
        </p>
      )}
      <ErrorText message={error} />
    </form>
  );
}
