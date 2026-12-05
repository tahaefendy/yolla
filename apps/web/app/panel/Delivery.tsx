'use client';

/** Kabul edilmiş teklifin teslimat aşamaları: kanıt fotoğrafları, canlı konum, takip bağlantısı, puanlama. */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, when, type Offer } from '../lib/api';
import { useConsents } from '../lib/consent';
import { PathMap } from '../lib/pathmap';
import { BlobPhoto, shrink } from '../lib/photo';
import { Confirm, ErrorText, Field, formValues, useAction } from '../lib/ui';

/** Konum bu aralıkla gönderilir ve gönderici ekranı bu aralıkla yenilenir. */
const SHARE_EVERY_MS = 20_000;

interface Props {
  offer: Offer;
  token: string;
  realShipments?: boolean;
  reload: () => Promise<void>;
}

export default function Delivery({ offer, token, realShipments, reload }: Props) {
  const driver = offer.side === 'driver';
  const active = offer.status === 'accepted';
  return (
    <>
      {(offer.proofs.pickup || offer.proofs.delivery) && (
        <div className="proofs">
          {offer.proofs.pickup && <BlobPhoto path={`/offers/${offer.id}/proofs/pickup`} token={token} show="Alım fotoğrafını göster" alt="Alım kanıt fotoğrafı" />}
          {offer.proofs.delivery && (
            <BlobPhoto path={`/offers/${offer.id}/proofs/delivery`} token={token} show="Teslim fotoğrafını göster" alt="Teslim kanıt fotoğrafı" />
          )}
        </div>
      )}
      {active && !realShipments && (
        <p className="muted">
          Gerçek gönderi kapalı olduğu için alım ve teslim fotoğrafı, canlı konum, takip bağlantısı ve puanlama bu kurulumda açılmaz.
        </p>
      )}
      {active && realShipments && driver && !offer.pickedUpAt && <ProofForm offer={offer} token={token} reload={reload} />}
      {active && realShipments && driver && offer.pickedUpAt && (
        <>
          <LiveShare offer={offer} token={token} reload={reload} />
          <ProofForm offer={offer} token={token} reload={reload} delivery />
        </>
      )}
      {active && !driver && offer.pickedUpAt && <p className="muted">Paket {when(offer.pickedUpAt)} tarihinde teslim alındı.</p>}
      {active && !driver && offer.tracking && <LiveView offer={offer} reload={reload} />}
      {active && realShipments && !driver && <ShareLink offer={offer} token={token} reload={reload} />}
      {offer.status === 'delivered' && <Ratings offer={offer} token={token} reload={reload} />}
    </>
  );
}

function ProofForm({ offer, token, reload, delivery }: Omit<Props, 'realShipments'> & { delivery?: boolean }) {
  const { busy, error, run } = useAction();
  function submit(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    run(async () => {
      const file = f.get('photo');
      if (!(file instanceof File) || !file.size) throw new Error('Fotoğraf seçin.');
      const data = await shrink(file);
      try {
        await api(`/offers/${offer.id}/${delivery ? 'deliver' : 'pickup'}`, delivery ? { code: f.get('code'), data } : { data }, token);
      } finally {
        await reload();
      }
    });
  }
  return (
    <form className="stage-form" onSubmit={submit}>
      <h4>{delivery ? 'Teslim et' : 'Paketi teslim al'}</h4>
      {delivery && <Field label="Alıcının verdiği teslim kodu" name="code" inputMode="numeric" pattern="\d{6}" maxLength={6} />}
      <label>
        {delivery ? 'Teslim fotoğrafı' : 'Alım fotoğrafı (paket açık halde görüldükten sonra)'}
        <input type="file" name="photo" accept="image/*" capture="environment" required />
      </label>
      <p className="muted">
        Fotoğrafı yalnızca gönderici, siz ve yönetici görür. Yüz ve plaka gibi gereksiz kişisel bilgi çekmemeye dikkat edin.
        {!delivery && ' Teslim aldıktan sonra iptali yalnızca yönetici yapabilir.'}
      </p>
      <button disabled={busy}>{delivery ? 'Teslimi onayla' : 'Teslim aldım'}</button>
      <ErrorText message={error} />
    </form>
  );
}

const currentPosition = () =>
  new Promise<GeolocationPosition>((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Bu tarayıcı konum paylaşamıyor.'));
    navigator.geolocation.getCurrentPosition(
      resolve,
      (e) => reject(new Error(e.code === e.PERMISSION_DENIED ? 'Tarayıcıda konum izni verilmedi.' : 'Konum alınamadı.')),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 10_000 },
    );
  });

/** Sürücü: konum yalnızca açık izinle ve bu sayfa açıkken gönderilir. */
function LiveShare({ offer, token, reload }: Omit<Props, 'realShipments'>) {
  const { busy, error, run } = useAction();
  const key = `yolla.share.${offer.id}`;
  // Gönderim yalnızca paylaşımı bu sekmede başlatan veya sürdüren cihazdan yapılır.
  const [here, setHere] = useState(false);
  const { ask, dialog } = useConsents();
  const [problem, setProblem] = useState('');
  const [sentAt, setSentAt] = useState('');
  const refresh = useRef(reload);
  refresh.current = reload;
  const sharing = Boolean(offer.tracking);

  useEffect(() => setHere(sessionStorage.getItem(key) === '1'), [key]);

  useEffect(() => {
    if (!sharing || !here) return;
    let stopped = false;
    const send = async () => {
      try {
        const { coords } = await currentPosition();
        if (stopped) return;
        await api(`/offers/${offer.id}/location`, { lat: coords.latitude, lon: coords.longitude }, token);
        setSentAt(new Date().toISOString());
        setProblem('');
      } catch (e) {
        if (stopped) return;
        setProblem(e instanceof Error ? e.message : 'Konum gönderilemedi.');
        if (e instanceof ApiError && (e.status === 403 || e.status === 409)) await refresh.current();
      }
    };
    send();
    const timer = setInterval(send, SHARE_EVERY_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [sharing, here, offer.id, token]);

  const remember = (on: boolean) => {
    if (on) sessionStorage.setItem(key, '1');
    else sessionStorage.removeItem(key);
    setHere(on);
  };

  const start = () =>
    run(async () => {
      const accepted = await ask([
        { title: 'Canlı konum paylaşımı', text: 'Taşıma bitene kadar konumumun göndericiyle ve onun oluşturduğu takip bağlantısıyla paylaşılmasına izin veriyorum.' },
      ]);
      if (!accepted) return;
      // Önce tarayıcı izni: izin yoksa sunucuda paylaşım açılmaz.
      await currentPosition();
      await api(`/offers/${offer.id}/tracking`, { share: true, consent: true }, token);
      remember(true);
      await reload();
    });

  const stop = () =>
    run(async () => {
      remember(false);
      await api(`/offers/${offer.id}/tracking`, { share: false }, token);
      await reload();
    });

  return (
    <div className="stage-form">
      <h4>Canlı konum</h4>
      {dialog}
      {!sharing ? (
        <>
          <button type="button" className="secondary" disabled={busy} onClick={start}>
            Konum paylaşımını başlat
          </button>
        </>
      ) : (
        <>
          <p role="status">
            {here
              ? `Konum paylaşılıyor${sentAt ? ` · son gönderim ${when(sentAt)}` : ''}. Bu sayfa açık kalmalı.`
              : 'Paylaşım açık ama bu cihazdan konum gönderilmiyor.'}
          </p>
          <div className="actions">
            {!here && (
              <button type="button" className="secondary" disabled={busy} onClick={() => remember(true)}>
                Bu cihazdan gönder
              </button>
            )}
            <button type="button" className="secondary" disabled={busy} onClick={stop}>
              Paylaşımı durdur
            </button>
          </div>
        </>
      )}
      <ErrorText message={error || problem} />
    </div>
  );
}

/** Gönderici: sürücünün son konumu. */
function LiveView({ offer, reload }: { offer: Offer; reload: () => Promise<void> }) {
  const refresh = useRef(reload);
  refresh.current = reload;
  useEffect(() => {
    const timer = setInterval(() => refresh.current(), SHARE_EVERY_MS);
    return () => clearInterval(timer);
  }, []);
  const position = offer.tracking?.position;
  return (
    <div>
      <p role="status">{position ? `Sürücünün son konumu: ${when(position.at)}` : 'Sürücü paylaşımı başlattı; konum bekleniyor.'}</p>
      <PathMap path={[offer.shipment.pickup, offer.shipment.dropoff]} live={position} />
    </div>
  );
}

function ShareLink({ offer, token, reload }: Omit<Props, 'realShipments'>) {
  const { busy, error, run } = useAction();
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const create = () =>
    run(async () => {
      const { path } = await api<{ path: string }>(`/offers/${offer.id}/share-link`, {}, token);
      setUrl(`${window.location.origin}${path}`);
      setCopied(false);
      await reload();
    });

  return (
    <div className="stage-form">
      <h4>Alıcı için takip bağlantısı</h4>
      <p className="muted">
        Bağlantıyı bilen herkes teslimatın aşamasını ve sürücü paylaşıyorsa yaklaşık konumu görür; ad, adres, telefon ve içerik görünmez.
      </p>
      {offer.shareLink && <p>Açık bağlantı {when(offer.shareLink.expiresAt)} tarihine kadar geçerli.</p>}
      {url && offer.shareLink && (
        <>
          <label>
            Bağlantı (yalnızca şimdi gösterilir)
            <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <button
            type="button"
            onClick={() => run(async () => {
              await navigator.clipboard.writeText(url);
              setCopied(true);
            })}
          >
            {copied ? 'Kopyalandı' : 'Kopyala'}
          </button>
        </>
      )}
      <button type="button" className="secondary" disabled={busy} onClick={create}>
        {offer.shareLink ? 'Yeni bağlantı oluştur (eskisi kapanır)' : 'Takip bağlantısı oluştur'}
      </button>
      {offer.shareLink && (
        <Confirm
          label="Bağlantıyı iptal et"
          effect="Bağlantı hemen çalışmaz olur."
          onConfirm={async () => {
            await api(`/offers/${offer.id}/share-link/revoke`, {}, token);
            setUrl('');
            await reload();
          }}
        />
      )}
      <ErrorText message={error} />
    </div>
  );
}

const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);

function Ratings({ offer, token, reload }: Omit<Props, 'realShipments'>) {
  const { busy, error, run } = useAction();
  const [score, setScore] = useState(0);
  const other = offer.side === 'driver' ? 'Göndericiyi' : 'Sürücüyü';

  function submit(e: FormEvent<HTMLFormElement>) {
    const comment = String(formValues(e).get('comment') ?? '').trim();
    run(async () => {
      if (!score) throw new Error('1–5 arası bir puan seçin.');
      await api(`/offers/${offer.id}/rating`, { score, ...(comment ? { comment } : {}) }, token);
      await reload();
    });
  }

  return (
    <div className="stage-form">
      {offer.theirRating && (
        <p>
          Size verilen puan: <span aria-label={`${offer.theirRating.score} / 5`}>{stars(offer.theirRating.score)}</span>
          {offer.theirRating.comment && ` · ${offer.theirRating.comment}`}
        </p>
      )}
      {offer.myRating ? (
        <p>
          Verdiğiniz puan: <span aria-label={`${offer.myRating.score} / 5`}>{stars(offer.myRating.score)}</span>
          {offer.myRating.comment && ` · ${offer.myRating.comment}`}
          {offer.myRating.hidden && <span className="muted"> (yorum yönetici tarafından gizlendi)</span>}
        </p>
      ) : (
        <form onSubmit={submit}>
          <h4>{other} puanlayın</h4>
          <div className="chips" role="radiogroup" aria-label="Puan">
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className="chip">
                <input type="radio" name="score" checked={score === n} onChange={() => setScore(n)} />
                <span>{n} ★</span>
              </label>
            ))}
          </div>
          <label>
            Yorum (isteğe bağlı; adınız gösterilmeden güven profilinde görünebilir)
            <textarea name="comment" maxLength={500} rows={2} />
          </label>
          <p className="muted">Bir kez gönderilir, sonradan değiştirilemez.</p>
          <button disabled={busy}>Puanı gönder</button>
          <ErrorText message={error} />
        </form>
      )}
    </div>
  );
}
