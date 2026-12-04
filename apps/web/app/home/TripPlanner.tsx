'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { readSession } from '../lib/api';
import {
  DELIVERY,
  SIZES,
  SLOTS,
  SPACES,
  dateText,
  emptyDraft,
  localDate,
  readDraft,
  writeDraft,
  type Draft,
} from '../lib/draft';
import { DatePicker, TimeSelect } from '../lib/datepicker';
import { DetourHelp } from '../lib/help';
import { PROVINCES, districtsOf, pointFor } from '../lib/places';
import MapStage from './MapStage';

const STEPS = ['Güzergâh', 'Ayrıntılar', 'Özet'];

const ROLES = [
  { role: 'sender', label: 'Gönderi yolla', icon: 'm3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10' },
  { role: 'driver', label: 'Yola çıkıyorum', icon: 'M5 16v3m14-3v3M3 16v-4l2.5-6h13L21 12v4H3Zm0-4h18M7 14h.01M17 14h.01' },
] as const;

export default function TripPlanner() {
  // Tarayıcı değerleri (tarih, taslak) yalnızca yüklendikten sonra okunur.
  const [draft, setDraft] = useState<Draft | null>(null);
  const [step, setStep] = useState(0);
  const [turn, setTurn] = useState<'from' | 'to'>('from');
  const [error, setError] = useState('');
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    setDraft(readDraft() ?? emptyDraft());
    setSignedIn(Boolean(readSession()));
  }, []);

  useEffect(() => {
    if (draft) writeDraft(draft);
  }, [draft]);

  if (!draft) {
    return (
      <div className="stage" aria-busy="true">
        <div className="planner">
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
        <div className="mapbox" />
      </div>
    );
  }

  const set = (patch: Partial<Draft>) => {
    setError('');
    setDraft({ ...draft, ...patch, ready: false });
  };
  const sender = draft.role === 'sender';
  const next = !draft.from ? 'from' : !draft.to ? 'to' : turn;
  const today = localDate();
  const now = new Date().toTimeString().slice(0, 5);
  const slotOver = (k: Draft['slot']) => k !== '' && draft.date === today && SLOTS[k].end <= now;

  function pickFromMap(label: string) {
    set(next === 'from' ? { from: label, fromDistrict: '' } : { to: label, toDistrict: '' });
    setTurn(next === 'from' ? 'to' : 'from');
    setStep(0);
  }

  /** İlk eksik seçimi söyler. */
  function missing(d: Draft) {
    if (!d.role) return 'Önce ne yapmak istediğinizi seçin: gönderi yollamak mı, yola çıkmak mı?';
    if (!d.from) return 'Nereden yola çıkılacağını seçin.';
    if (!d.to) return 'Nereye gidileceğini seçin.';
    if (!d.date) return 'Tarih seçin.';
    if (step === 0) return '';
    if (d.role === 'sender') {
      if (!d.size) return 'Gönderinin boyutunu seçin.';
      if (!d.slot) return 'Alım saatini seçin.';
      if (d.deliverDays < 0) return 'En geç teslim süresini seçin.';
      if (!d.description.trim()) return 'Ne gönderdiğinizi yazın.';
    } else {
      if (!d.time) return 'Yola çıkış saatini seçin.';
      if (!d.space) return 'Aracınızdaki boş yeri seçin.';
      if (!d.detourKm) return 'En fazla sapma mesafesini seçin.';
    }
    return '';
  }

  function advance(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const lack = missing(draft!);
    if (lack) return setError(lack);
    if (draft!.from === draft!.to) return setError('Nereden ve nereye aynı şehir olamaz.');
    if (draft!.date < today) return setError('Geçmiş bir tarih seçilemez.');
    if (step === 1) {
      if (sender && slotOver(draft!.slot)) return setError('Bu saat aralığı bugün için geçti. Başka bir aralık veya gün seçin.');
      if (!sender && draft!.date === today && draft!.time <= now) return setError('Çıkış saati geçmişte kalıyor.');
      setDraft({ ...draft!, ready: true });
    }
    setError('');
    setStep(step + 1);
  }

  const chips = <T extends string | number>(
    name: string,
    legend: string,
    value: T,
    options: { value: T; label: string; hint?: string; disabled?: boolean }[],
    change: (v: T) => void,
    title?: ReactNode,
  ) => (
    <fieldset>
      <legend className={title ? 'hidden-label' : undefined}>{legend}</legend>
      {title}
      <div className="chips">
        {options.map((o) => (
          <label key={o.value} className="chip">
            <input type="radio" name={name} checked={value === o.value} disabled={o.disabled} onChange={() => change(o.value)} />
            <span>
              {o.label}
              {o.hint && <small>{o.hint}</small>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );

  const cities = (key: 'from' | 'to', label: string) => (
    <div className="place">
      <label>
        {label}
        <select value={draft[key]} onChange={(e) => set({ [key]: e.target.value, [`${key}District`]: '' })}>
          <option value="" disabled>
            Şehir seçin
          </option>
          {PROVINCES.map((c) => (
            <option key={c.label}>{c.label}</option>
          ))}
        </select>
      </label>
      <select
        aria-label={`${label}: ilçe`}
        disabled={!draft[key]}
        value={draft[`${key}District`]}
        onChange={(e) => set({ [`${key}District`]: e.target.value })}
      >
        <option value="">{draft[key] ? 'İlçe seçin (il merkezi)' : 'Önce şehir seçin'}</option>
        {districtsOf(draft[key]).map((d) => (
          <option key={d}>{d}</option>
        ))}
      </select>
    </div>
  );

  let body: ReactNode;
  if (step === 0) {
    body = (
      <>
        <div className="od">
          {cities('from', 'Nereden')}
          <button type="button" className="swap" aria-label="Nereden ve nereye yerini değiştir" onClick={() => set({ from: draft.to, fromDistrict: draft.toDistrict, to: draft.from, toDistrict: draft.fromDistrict })}>
            ⇅
          </button>
          {cities('to', 'Nereye')}
        </div>
        <DatePicker
          label={draft.role === 'sender' ? 'Gönderi alım günü' : draft.role === 'driver' ? 'Yola çıkış günü' : 'Tarih'}
          value={draft.date}
          max={localDate(90)}
          onChange={(date) => set({ date })}
        />
        {chips(
          'quick',
          'Hızlı seçim',
          draft.date,
          [
            { value: today, label: 'Bugün' },
            { value: localDate(1), label: 'Yarın' },
          ],
          (date) => set({ date }),
        )}
        <button className="wide-button">Devam et →</button>
      </>
    );
  } else if (step === 1) {
    body = (
      <>
        {sender ? (
          <>
            {chips(
              'size',
              'Gönderinin boyutu',
              draft.size,
              Object.entries(SIZES).map(([k, v]) => ({ value: k as Draft['size'], label: v.label, hint: v.hint })),
              (size) => set({ size }),
            )}
            {chips(
              'slot',
              'Alım saati',
              draft.slot,
              Object.entries(SLOTS).map(([k, v]) => ({
                value: k as Draft['slot'],
                label: v.label,
                hint: `${v.start}–${v.end}`,
                disabled: slotOver(k as Draft['slot']),
              })),
              (slot) => set({ slot }),
            )}
            {chips(
              'deliver',
              'En geç teslim',
              draft.deliverDays,
              DELIVERY.map((label, value) => ({ value, label })),
              (deliverDays) => set({ deliverDays }),
            )}
            <label>
              Ne gönderiyorsunuz?
              <input maxLength={500} placeholder="Örn. kitap kolisi" value={draft.description} onChange={(e) => set({ description: e.target.value })} />
            </label>
          </>
        ) : (
          <>
            <TimeSelect label="Yola çıkış saati" value={draft.time} onChange={(time) => set({ time })} />
            {chips(
              'space',
              'Aracınızdaki boş yer',
              draft.space,
              Object.entries(SPACES).map(([k, v]) => ({ value: k as Draft['space'], label: v.label, hint: v.hint })),
              (space) => set({ space }),
            )}
            {chips(
              'detour',
              'En fazla ne kadar sapabilirsiniz?',
              draft.detourKm,
              [5, 10, 20, 40].map((value) => ({ value, label: `${value} km` })),
              (detourKm) => set({ detourKm }),
              <DetourHelp title="En fazla ne kadar sapabilirsiniz?" />,
            )}
          </>
        )}
        <button className="wide-button">Özeti gör →</button>
        <button type="button" className="link" onClick={() => setStep(0)}>
          ← Güzergâha dön
        </button>
      </>
    );
  } else {
    body = (
      <>
        <dl className="summary">
          <dt>Güzergâh</dt>
          <dd>
            {pointFor(draft.from, draft.fromDistrict)?.label} → {pointFor(draft.to, draft.toDistrict)?.label}
          </dd>
          <dt>Gün</dt>
          <dd>{dateText(draft.date)}</dd>
          {sender ? (
            <>
              <dt>Alım</dt>
              <dd>
                {draft.slot && SLOTS[draft.slot].label} · teslim {DELIVERY[draft.deliverDays]?.toLocaleLowerCase('tr-TR')}
              </dd>
              <dt>Gönderi</dt>
              <dd>
                {draft.size && SIZES[draft.size].label} · {draft.description}
              </dd>
            </>
          ) : (
            <>
              <dt>Çıkış</dt>
              <dd>{draft.time}</dd>
              <dt>Boş yer</dt>
              <dd>
                {draft.space && SPACES[draft.space].hint} · en fazla {draft.detourKm} km sapma
              </dd>
            </>
          )}
        </dl>
        {signedIn ? (
          <Link className="button wide-button" href="/panel">
            Panelde devam et →
          </Link>
        ) : (
          <>
            <p className="muted">
              {sender ? 'Uygun sürücüleri görmek' : 'Yolculuğunuzu yayınlamak'} için hesabınız olmalı. Girdiğiniz bilgiler
              kaybolmaz.
            </p>
            <Link className="button wide-button" href={`/giris?kayit=1&rol=${draft.role}`}>
              Kayıt ol ve devam et →
            </Link>
            <Link className="button secondary" href="/giris">
              Hesabım var, giriş yap
            </Link>
          </>
        )}
        <button type="button" className="link" onClick={() => setStep(1)}>
          ← Bilgileri düzenle
        </button>
      </>
    );
  }

  return (
    <div className="stage">
      <form className="planner" onSubmit={advance}>
        <div className="tabs" role="group" aria-label="Ne yapmak istiyorsunuz?">
          {ROLES.map(({ role, label, icon }) => (
            <button
              key={role}
              type="button"
              className={draft.role === role ? '' : 'secondary'}
              aria-pressed={draft.role === role}
              onClick={() => {
                set({ role });
                setStep(0);
              }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={icon} />
              </svg>
              {label}
            </button>
          ))}
        </div>
        <ol className="steps" aria-label="İlerleme">
          {STEPS.map((name, i) => (
            <li key={name} className={i <= step ? 'on' : ''} aria-current={i === step ? 'step' : undefined}>
              {i + 1}. {name}
            </li>
          ))}
        </ol>
        {body}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </form>

      <MapStage
        from={draft.from}
        fromDistrict={draft.fromDistrict}
        to={draft.to}
        toDistrict={draft.toDistrict}
        next={next}
        onCity={pickFromMap}
        onClear={() => {
          set({ from: '', fromDistrict: '', to: '', toDistrict: '' });
          setTurn('from');
          setStep(0);
        }}
      />
    </div>
  );
}
