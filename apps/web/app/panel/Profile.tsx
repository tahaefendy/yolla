'use client';

/** Güven profili, araç profili ve güzergâh alarmları. */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { VEHICLE_TYPES } from '../../../../packages/core/src/vehicles.ts';
import { api, place, type Alarm, type Trust, type User, type VehicleType } from '../lib/api';
import { TrustBadges, vehicleLabel } from '../lib/listing';
import { LocationField, locationFrom } from '../lib/location';
import { Confirm, ErrorText, Field, formValues, useAction } from '../lib/ui';

export function MyTrust({ token, role }: { token: string; role: 'driver' | 'sender' }) {
  const [trust, setTrust] = useState<Trust>();
  useEffect(() => {
    api<{ driver?: Trust; sender?: Trust }>('/me/trust', undefined, token)
      .then((t) => setTrust(t[role]))
      .catch(() => {});
  }, [token, role]);
  if (!trust) return null;
  return (
    <div className="card">
      <h3>{role === 'driver' ? `Sürücü güven puanım: ${trust.score}/100` : 'Gönderici olarak güven bilgilerim'}</h3>
      <TrustBadges trust={trust} driver={role === 'driver'} />
    </div>
  );
}

export function VehicleCard({ me, token, reload }: { me: User; token: string; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [type, setType] = useState<VehicleType | ''>(me.vehicle?.type ?? '');
  const [kg, setKg] = useState(String(me.vehicle?.capacityKg ?? ''));
  const [liters, setLiters] = useState(String(me.vehicle?.capacityLiters ?? ''));
  const limits = type ? VEHICLE_TYPES[type] : undefined;
  const [done, setDone] = useState(false);

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    run(async () => {
      setDone(false);
      await api('/vehicle', { type, capacityKg: Number(kg), capacityLiters: Number(liters) }, token);
      await reload();
      setDone(true);
    });
  }

  return (
    <details className="card">
      <summary>
        Aracım: {me.vehicle ? `${vehicleLabel(me.vehicle.type)} · ${me.vehicle.capacityKg} kg · ${me.vehicle.capacityLiters} L` : 'henüz belirtilmedi'}
      </summary>
      <form onSubmit={save}>
        <label>
          Araç tipi
          <select
            required
            value={type}
            onChange={(e) => {
              const next = e.target.value as VehicleType;
              setType(next);
              setKg(String(VEHICLE_TYPES[next].kg));
              setLiters(String(VEHICLE_TYPES[next].liters));
              setDone(false);
            }}
          >
            <option value="" disabled>
              Seçin
            </option>
            {Object.entries(VEHICLE_TYPES).map(([id, v]) => (
              <option key={id} value={id}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        <div className="grid">
          <Field label="En fazla bagaj ağırlığı (kg)" type="number" min={0.1} max={limits?.maxKg} step="any" value={kg} onChange={(e) => setKg(e.target.value)} />
          <Field label="En fazla bagaj hacmi (litre)" type="number" min={1} max={limits?.maxLiters} step="any" value={liters} onChange={(e) => setLiters(e.target.value)} />
        </div>
        <p className="muted">Eşleştirmede yolculuğunuzun boş yeri bu kapasiteyi aşamaz. Araç tipi göndericilere gösterilir.</p>
        <button disabled={busy}>Aracı kaydet</button>
        {done && (
          <p className="success" role="status">
            Araç profili kaydedildi.
          </p>
        )}
        <ErrorText message={error} />
      </form>
    </details>
  );
}

/** Uygun yeni ilan açılınca yalnızca uygulama içi bildirim. */
export function Alarms({ token, kind, locked }: { token: string; kind: Alarm['kind']; locked: boolean }) {
  const { busy, error, run } = useAction();
  const [alarms, setAlarms] = useState<Alarm[]>([]);
  const load = useCallback(async () => setAlarms(await api<Alarm[]>('/alarms', undefined, token)), [token]);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);
  const mine = alarms.filter((a) => a.kind === kind);
  const trips = kind === 'trips';

  function add(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    const form = e.currentTarget;
    run(async () => {
      await api(
        '/alarms',
        { kind, from: locationFrom(f, 'from'), to: locationFrom(f, 'to'), ...(trips ? {} : { maxDetourKm: Number(f.get('maxDetourKm')) }) },
        token,
      );
      form.reset();
      await load();
    });
  }

  return (
    <details className="card">
      <summary>Güzergâh alarmlarım ({mine.length})</summary>
      <p className="muted">
        {trips
          ? 'Bu güzergâhı sapma sınırı içinde geçen yeni bir yolculuk açılınca bildirim alırsınız.'
          : 'Güzergâhınıza belirttiğiniz sapma içinde uyan yeni bir gönderi ilanı açılınca bildirim alırsınız.'}{' '}
        Bildirim yalnızca uygulama içindedir; zaman ve kapasite uygunluğu ayrıca denetlenir.
      </p>
      <ul className="list">
        {mine.map((a) => (
          <li key={a.id}>
            <strong>
              {place(a.from)} → {place(a.to)}
            </strong>
            {!trips && <span className="muted"> · en fazla {a.maxDetourKm} km sapma</span>}
            <Confirm
              label="Alarmı sil"
              effect="Bu güzergâh için bildirim gelmez."
              onConfirm={async () => {
                await api(`/alarms/${a.id}/remove`, {}, token);
                await load();
              }}
            />
          </li>
        ))}
      </ul>
      <form onSubmit={add}>
        <div className="grid">
          <LocationField name="from" label="Nereden" />
          <LocationField name="to" label="Nereye" />
          {!trips && <Field label="En fazla sapma (km)" name="maxDetourKm" type="number" min={1} max={100} defaultValue={20} />}
        </div>
        <button className="secondary" disabled={busy || locked}>
          Alarm kur
        </button>
        <ErrorText message={error} />
      </form>
    </details>
  );
}
