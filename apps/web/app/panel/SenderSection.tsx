'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { api, place, when, type Fee, type Offer, type Point, type RankedMatch, type Shipment } from '../lib/api';
import { feeText, RiskWarning, SizePicker, sizeOf, TrustBadges, vehicleLabel } from '../lib/listing';
import { formatTL } from '../lib/money';
import { LocationField, locationFrom } from '../lib/location';
import { PhotoInput, PhotoView } from '../lib/photo';
import { Choice } from '../lib/choice';
import { useConsents } from '../lib/consent';
import { DatePicker } from '../lib/datepicker';
import { DELIVERY, SIZES, SLOTS, clearDraft, localDate, startedDraft, type Draft } from '../lib/draft';
import { Confirm, ErrorText, Field, formValues, isoFromLocal, useAction, statusClass } from '../lib/ui';
import MatchRow, { ratingText, shortWhen, spanWhen } from './MatchRow';
import OfferCard from './OfferCard';
import { Alarms, MyTrust } from './Profile';
import RouteAside, { moment, pointOf, span } from './RouteAside';
import Wizard, { type Values, type WizardStep } from './Wizard';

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
  realShipments: boolean;
  /** Kabulde ücret bloke ediliyor mu (ödeme sağlayıcısı bağlı veya gerçek gönderi açık). */
  escrow: boolean;
  /** Kullanılabilir bakiye, kuruş. */
  balance?: number;
  reload: () => Promise<void>;
}

export default function SenderSection({ token, shipments, offers, realShipments, escrow, balance, reload, locked }: Props & { locked: boolean }) {
  const { busy, error, run } = useAction();
  const mine = offers.filter((o) => o.side === 'sender');
  // Ana sayfada girilen bilgiler formu bir kez doldurur; kullanıcı kontrol edip kaydeder.
  const [draft, setDraft] = useState(() => startedDraft('sender'));
  const [saved, setSaved] = useState(0);

  const [adding, setAdding] = useState(() => shipments.length === 0 || Boolean(draft));
  const [done, setDone] = useState(false);
  const [kg, setKg] = useState(() => String(draft?.size ? SIZES[draft.size].kg : ''));
  const [liters, setLiters] = useState(() => String(draft?.size ? SIZES[draft.size].liters : ''));
  const [description, setDescription] = useState(draft?.description ?? '');

  const [date, setDate] = useState(draft?.date ?? '');
  const [slot, setSlot] = useState<Draft['slot']>(draft?.slot ?? '');
  const [deliver, setDeliver] = useState(draft?.deliverDays ?? -1);
  const { ask, dialog } = useConsents();
  const today = localDate();
  const now = new Date().toTimeString().slice(0, 5);

  async function create(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    const form = e.currentTarget;
    const accepted = await ask([
      {
        title: 'Yasaklı madde beyanı',
        text: 'Gönderide yasaklı veya tehlikeli madde olmadığını beyan ederim.',
      },
    ]);
    if (!accepted) return;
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
          prohibitedDeclaration: true,
        },
        token,
      );
      form.reset();
      setKg('');
      setLiters('');
      setDescription('');
      setDate('');
      setSlot('');
      setDeliver(-1);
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
      title: 'Paket nereden alınacak?',
      hint: 'İlçe seçmezseniz il merkezi kullanılır.',
      content: <LocationField name="pickup" label="Nereden (alım)" initial={draft?.from} initialDistrict={draft?.fromDistrict} />,
    },
    {
      title: 'Nereye gidecek?',
      content: <LocationField name="dropoff" label="Nereye (teslim)" initial={draft?.to} initialDistrict={draft?.toDistrict} />,
    },
    {
      title: 'Paketi ne zaman teslim edebilirsiniz?',
      hint: 'Paketi sürücüye vereceğiniz günü seçin.',
      need: [{ name: 'pickupDate', label: 'Bir gün' }],
      content: (
        <>
          <Choice
            name="quick"
            label="Hızlı seçim"
            value={date}
            options={[
              { value: today, label: 'Bugün' },
              { value: localDate(1), label: 'Yarın' },
            ]}
            onChange={setDate}
          />
          <DatePicker label="Başka bir gün" value={date} max={localDate(90)} onChange={setDate} />
          <input type="hidden" name="pickupDate" value={date} />
        </>
      ),
    },
    {
      title: 'Hangi saatlerde teslim edebilirsiniz?',
      need: [{ name: 'pickupFrom', label: 'Saat aralığı' }],
      content: (
        <>
          <Choice<Draft['slot']>
            name="slot"
            label="Teslim saati"
            value={slot}
            options={Object.entries(SLOTS).map(([k, v]) => ({
              value: k as Draft['slot'],
              label: v.label,
              hint: `${v.start}–${v.end}`,
              disabled: date === today && v.end <= now,
            }))}
            onChange={setSlot}
          />
          <input type="hidden" name="pickupFrom" value={date && slot ? `${date}T${SLOTS[slot].start}` : ''} />
          <input type="hidden" name="pickupTo" value={date && slot ? `${date}T${SLOTS[slot].end}` : ''} />
        </>
      ),
    },
    {
      title: 'En geç ne zaman ulaşmalı?',
      hint: 'Paketin alıcıya en geç ulaşması gereken süre.',
      need: [{ name: 'deliverBy', label: 'Teslim süresi' }],
      content: (
        <>
          <Choice
            name="deliver"
            label="En geç teslim"
            value={deliver}
            options={DELIVERY.map((label, value) => ({ value, label }))}
            onChange={setDeliver}
          />
          <input type="hidden" name="deliverBy" value={date && deliver >= 0 ? `${localDate(deliver, new Date(`${date}T12:00`))}T23:59` : ''} />
        </>
      ),
    },
    {
      title: 'Paketiniz ne büyüklükte?',
      need: [
        { name: 'weightKg', label: 'Paket boyutu' },
        { name: 'volumeLiters', label: 'Paket boyutu' },
      ],
      content: (
        <>
          <SizePicker
            value={sizeOf(kg, liters)}
            onPick={(id) => {
              setKg(String(SIZES[id].kg));
              setLiters(String(SIZES[id].liters));
            }}
          />
          <details className="more">
            <summary>Ağırlık ve hacmi elle yaz</summary>
            <div className="grid">
              <Field label="Ağırlık (kg)" name="weightKg" type="number" min={0.1} max={100} step="any" required={false} value={kg} onChange={(e) => setKg(e.target.value)} />
              <Field label="Hacim (litre)" name="volumeLiters" type="number" min={0.1} max={1000} step="any" required={false} value={liters} onChange={(e) => setLiters(e.target.value)} />
            </div>
          </details>
        </>
      ),
    },
    {
      title: 'Ne gönderiyorsunuz?',
      content: (
        <>
          <Field label="İçerik (ör. kitap, kıyafet)" name="description" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
          <RiskWarning text={description} />
        </>
      ),
    },
  ];

  return (
    <div className="role-view">
      {dialog}
      {done && !adding && (
        <p className="success" role="status">
          Gönderiniz kaydedildi. Aşağıdaki kartta “Uygun sürücüleri bul” ile teklif gönderebilirsiniz.
        </p>
      )}
      {adding ? (
        <section className="card wizard-card" aria-labelledby="yeni-gonderi">
          <h2 id="yeni-gonderi">Yeni gönderi</h2>
          <Wizard
            key={saved}
            steps={steps}
            submitLabel="Gönderiyi kaydet"
            busy={busy}
            locked={locked}
            error={error}
            intro={draft && <p className="success" role="status">Ana sayfada girdiğiniz bilgiler dolduruldu. Kontrol edip ilerleyin.</p>}
            onSubmit={create}
            onCancel={shipments.length > 0 ? () => setAdding(false) : undefined}
            aside={(v) => (
              <>
              <QuoteBox token={token} values={v} escrow={escrow} balance={balance} />
              <RouteAside
                values={v}
                from="pickup"
                to="dropoff"
                fromLabel="Nereden"
                toLabel="Nereye"
                facts={[
                  ['Alım aralığı', span(v.pickupFrom, v.pickupTo)],
                  ['Son teslim', v.deliverBy ? moment(v.deliverBy) : ''],
                  ['Paket', v.weightKg || v.volumeLiters ? `${v.weightKg || '?'} kg · ${v.volumeLiters || '?'} L` : ''],
                  ['İçerik', v.description ?? ''],
                ]}
                tip="Kaydettikten sonra sistem bu güzergâhtan geçen sürücüleri 100 üzerinden puanlayarak listeler."
              />
              </>
            )}
          />
        </section>
      ) : (
        <div className="add-bar">
          <button type="button" onClick={() => setAdding(true)}>
            + Yeni gönderi ekle
          </button>
        </div>
      )}

      <div className="panel-lists">
        <section>
          <h2>
            Gönderilerim <span className="count">{shipments.length}</span>
          </h2>
          {shipments.length === 0 && <p className="empty">Henüz gönderi yok. Yukarıdaki adımları tamamlayınca burada görünür.</p>}
          <ul className="list">
            {shipments.map((s) => (
              <ShipmentCard key={s.id} shipment={s} token={token} offers={mine} escrow={escrow} balance={balance} reload={reload} />
            ))}
          </ul>
        </section>

        <section>
          <h2>
            Teklifler <span className="count">{mine.length}</span>
          </h2>
          {mine.length === 0 && <p className="empty">Sürücüye teklif gönderdiğinizde veya bir sürücü gönderinizi taşımayı teklif ettiğinde burada görünür.</p>}
          <ul className="list">
            {mine.map((o) => (
              <OfferCard key={o.id} offer={o} token={token} realShipments={realShipments} escrow={escrow} balance={balance} reload={reload} />
            ))}
          </ul>
        </section>
      </div>

      <div className="extras">
        <Alarms token={token} kind="trips" locked={locked} />
        <MyTrust token={token} role="sender" />
      </div>
    </div>
  );
}

/** Kaydetmeden önce ücret: sunucunun hesapladığı tutar. */
function QuoteBox({ token, values, escrow, balance }: { token: string; values: Values; escrow: boolean; balance?: number }) {
  const [result, setResult] = useState<{ key: string; fee?: Fee; error?: string }>();
  const pickup: Point | undefined = pointOf(values, 'pickup');
  const dropoff: Point | undefined = pointOf(values, 'dropoff');
  const kg = Number(values.weightKg);
  const liters = Number(values.volumeLiters);
  const ready = pickup && dropoff && kg >= 0.1 && kg <= 100 && liters >= 0.1 && liters <= 1000;
  const key = ready ? JSON.stringify({ pickup, dropoff, weightKg: kg, volumeLiters: liters }) : '';

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    // Yazarken her tuşta istek atılmaz.
    const timer = setTimeout(async () => {
      try {
        const fee = await api<Fee>('/quote', JSON.parse(key), token);
        if (!cancelled) setResult({ key, fee });
      } catch (e) {
        if (!cancelled) setResult({ key, error: e instanceof Error ? e.message : 'Ücret hesaplanamadı.' });
      }
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, token]);

  const current = result?.key === key ? result : undefined;
  return (
    <div className="fee" role="status">
      {!key ? (
        <p>Taşıma ücreti: güzergâh ve paket boyutunu seçince hesaplanır.</p>
      ) : !current ? (
        <p>Taşıma ücreti hesaplanıyor…</p>
      ) : current.error ? (
        <p>{current.error}</p>
      ) : (
        <>
          <p>
            Taşıma ücreti: <strong>{feeText(current.fee!)}</strong>
          </p>
          <p className="muted">
            {escrow
              ? 'Teklif göndermek için bakiyeniz bu tutarı karşılamalı. Eşleşmeyi ödeyip onaylayınca bloke edilir, teslim onayında sürücüye geçer. İptalde kesinti yoktur. Platform komisyonu yok.'
              : 'Bu kurulumda ödeme sağlayıcısı bağlı olmadığı için ücret yalnızca bilgi amaçlıdır.'}
          </p>
          {escrow && balance !== undefined && balance < current.fee!.amount && (
            <p className="notice">
              Bakiyeniz ({formatTL(balance)}) yetersiz: gönderiyi kaydedebilirsiniz ama teklif gönderemezsiniz. <Link href="/panel/bakiye">Bakiye yükle</Link>
            </p>
          )}
        </>
      )}
    </div>
  );
}

function ShipmentCard({
  shipment: s,
  token,
  offers,
  escrow,
  balance,
  reload,
}: Pick<Props, 'token' | 'offers' | 'escrow' | 'balance' | 'reload'> & { shipment: Shipment }) {
  // Sunucu da aynı kuralla reddeder; burada sebebi ve çözümü gösterilir.
  const short = Boolean(escrow && s.fee && balance !== undefined && balance < s.fee.amount);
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
      <p className={statusClass(s.status)}>{STATUS[s.status]}</p>
      <h3>
        {place(s.pickup)} → {place(s.dropoff)}
      </h3>
      <p>
        {s.description} · {s.weightKg} kg · {s.volumeLiters} L
      </p>
      <p className="muted">
        Alım {spanWhen(s.pickupFrom, s.pickupTo)} · en geç {shortWhen(s.deliverBy)} teslim
      </p>
      {s.fee && (
        <p className="ship-fee">
          <strong>{formatTL(s.fee.amount)}</strong> <span className="muted">taşıma ücreti · {s.fee.distanceKm} km</span>
        </p>
      )}
      {s.status === 'open' && <RiskWarning text={s.description} />}
      {s.photoId && <PhotoView key={s.photoId} shipmentId={s.id} token={token} />}
      {(s.status === 'open' || s.status === 'matched') && (
        <div className="card-actions">
          {s.status === 'open' && (
            <button disabled={busy} onClick={search}>
              Uygun sürücüleri bul
            </button>
          )}
          <Confirm
            label="Gönderiyi iptal et"
            effect="Bağlı teklifler kapanır. Geri alınamaz."
            onConfirm={async () => {
              await api(`/shipments/${s.id}/cancel`, {}, token);
              await reload();
            }}
          />
        </div>
      )}
      {s.status === 'open' && (
        <details className="more">
          <summary>{s.photoId ? 'Fotoğrafı değiştir' : 'Fotoğraf ekle (isteğe bağlı)'}</summary>
          <PhotoInput shipmentId={s.id} token={token} replace={Boolean(s.photoId)} reload={reload} />
        </details>
      )}
      {s.status === 'open' && matches && (
        <div className="m-list" aria-live="polite">
          <p className="m-count">{matches.length ? `${matches.length} uygun sürücü` : 'Şu an bu güzergâhta uygun sürücü yok.'}</p>
          {short && matches.length > 0 && (
            <p className="notice">
              Teklif gönderemezsiniz: taşıma ücreti {formatTL(s.fee!.amount)}, kullanılabilir bakiyeniz {formatTL(balance!)}.{' '}
              <Link href="/panel/bakiye">Bakiye yükle</Link>
            </p>
          )}
          <ul>
            {matches.map((m, i) => (
              <MatchRow
                key={m.tripId}
                name={m.driverName}
                trust={m.driverTrust}
                best={i === 0}
                meta={[`${shortWhen(m.trip.departAt)} çıkış`, m.onRoute ? 'Yol üzerinde' : `${m.detourKm} km sapma`, ratingText(m.driverTrust), m.vehicle && vehicleLabel(m.vehicle)]}
                side={
                  <span className="m-score" title="Uyum puanı: sapma, zaman, yol örtüşmesi ve kapasiteye göre">
                    <b>{m.score}</b> uyum
                  </span>
                }
                action="Teklif gönder"
                done={offered.has(m.tripId)}
                busy={busy}
                blocked={short}
                onAction={() => offer(m.tripId)}
              />
            ))}
          </ul>
        </div>
      )}
      <ErrorText message={error} />
    </li>
  );
}
