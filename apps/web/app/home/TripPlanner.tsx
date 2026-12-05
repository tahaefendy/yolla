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
import SampleOffers from './SampleOffers';
import Suggestions from './Suggestions';

/** Sayfadaki çağrı düğmeleri bu olayla planlayıcıda rol seçer. */
export const ROLE_EVENT = 'yolla:role';

type Key = 'role' | 'from' | 'to' | 'date' | 'size' | 'slot' | 'deliver' | 'what' | 'time' | 'space' | 'detour' | 'summary';

const ROLES = [
  { role: 'sender', label: 'Gönderi göndereceğim', icon: 'm3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10' },
  { role: 'driver', label: 'Yola çıkacağım', icon: 'M5 16v3m14-3v3M3 16v-4l2.5-6h13L21 12v4H3Zm0-4h18M7 14h.01M17 14h.01' },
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

  useEffect(() => {
    const pick = (e: Event) => {
      const role = (e as CustomEvent<Draft['role']>).detail;
      setDraft((d) => d && { ...d, role, ready: false });
      setStep(0);
      setError('');
    };
    window.addEventListener(ROLE_EVENT, pick);
    return () => window.removeEventListener(ROLE_EVENT, pick);
  }, []);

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

  // Her soru ayrı bir adım; sıra role göre değişir.
  const keys: Key[] = !draft.role
    ? ['role']
    : sender
      ? ['from', 'to', 'date', 'size', 'slot', 'deliver', 'what', 'summary']
      : ['from', 'to', 'date', 'time', 'space', 'detour', 'summary'];
  const at = Math.min(step, keys.length - 1);
  const key = keys[at]!;

  /** Adımın eksiği; tamamsa boş metin. `d` verilirse o taslağa bakılır. */
  function check(k: Key, d: Draft = draft!): string {
    switch (k) {
      case 'role':
        return d.role ? '' : 'Önce ne yapacağınızı seçin.';
      case 'from':
        return d.from ? '' : 'Bir şehir seçin.';
      case 'to':
        return !d.to ? 'Bir şehir seçin.' : d.to === d.from ? 'Nereden ve nereye aynı şehir olamaz.' : '';
      case 'date':
        return !d.date ? 'Bir gün seçin.' : d.date < today ? 'Geçmiş bir tarih seçilemez.' : '';
      case 'size':
        return d.size ? '' : 'Gönderinin boyutunu seçin.';
      case 'slot':
        return !d.slot ? 'Saat aralığını seçin.' : d.date === today && SLOTS[d.slot].end <= now ? 'Bu saat aralığı bugün için geçti. Başka bir aralık seçin.' : '';
      case 'deliver':
        return d.deliverDays < 0 ? 'En geç teslim süresini seçin.' : '';
      case 'what':
        return d.description.trim() ? '' : 'Ne gönderdiğinizi kısaca yazın.';
      case 'time':
        return !d.time ? 'Yola çıkış saatini seçin.' : d.date === today && d.time <= now ? 'Çıkış saati geçmişte kalıyor.' : '';
      case 'space':
        return d.space ? '' : 'Aracınızdaki boş yeri seçin.';
      case 'detour':
        return d.detourKm ? '' : 'En fazla sapma mesafesini seçin.';
      default:
        return '';
    }
  }

  /** Bir sonraki adıma geçer; özete gelince taslak panel için hazır işaretlenir. */
  function go(i: number, d: Draft = draft!) {
    setError('');
    if (keys[i] === 'summary') setDraft({ ...d, ready: true });
    else if (d !== draft) setDraft(d);
    setStep(i);
  }

  /** Tek seçimli sorularda seçim yapılınca kendiliğinden ilerlenir. */
  function choose(patch: Partial<Draft>) {
    const d = { ...draft!, ...patch, ready: false };
    const lack = check(key, d);
    if (lack) {
      setDraft(d);
      return setError(lack);
    }
    go(at + 1, d);
  }

  function pickFromMap(label: string) {
    if (key === 'from') return choose({ from: label, fromDistrict: '' });
    if (key === 'to') return choose({ to: label, toDistrict: '' });
    set(next === 'from' ? { from: label, fromDistrict: '' } : { to: label, toDistrict: '' });
    setTurn(next === 'from' ? 'to' : 'from');
  }

  function advance(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const lack = check(key);
    if (lack) return setError(lack);
    if (key !== 'summary') go(at + 1);
  }

  const chips = <T extends string | number>(
    name: string,
    legend: string,
    value: T,
    options: { value: T; label: string; hint?: string; note?: string; disabled?: boolean }[],
    change: (v: T) => void,
    title?: ReactNode,
    /** İkili ızgara; tek kalan son seçenek tam genişlik. */
    pairs?: boolean,
  ) => (
    <fieldset>
      <legend className="hidden-label">{legend}</legend>
      {title}
      <div className={pairs ? 'chips pairs' : 'chips'}>
        {options.map((o) => (
          <label key={o.value} className="chip">
            <input type="radio" name={name} checked={value === o.value} disabled={o.disabled} onChange={() => change(o.value)} />
            <span>
              {o.label}
              {o.hint && <small>{o.hint}</small>}
              {o.note && <small className="chip-note">{o.note}</small>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );

  const city = (k: 'from' | 'to') => (
    <div className="place">
      <label>
        <span className="hidden-label">Şehir</span>
        <select autoFocus value={draft[k]} onChange={(e) => set({ [k]: e.target.value, [`${k}District`]: '' })}>
          <option value="" disabled>
            Şehir seçin
          </option>
          {PROVINCES.map((c) => (
            <option key={c.label}>{c.label}</option>
          ))}
        </select>
      </label>
      <select aria-label="İlçe" disabled={!draft[k]} value={draft[`${k}District`]} onChange={(e) => set({ [`${k}District`]: e.target.value })}>
        <option value="">{draft[k] ? 'İlçe seçin (isteğe bağlı)' : 'Önce şehir seçin'}</option>
        {districtsOf(draft[k]).map((d) => (
          <option key={d}>{d}</option>
        ))}
      </select>
      <p className="muted plan-tip">İpucu: haritada şehre dokunarak da seçebilirsiniz.</p>
    </div>
  );

  const TITLES: Record<Key, string> = {
    role: 'Ne yapmak istiyorsunuz?',
    from: sender ? 'Paket nereden alınacak?' : 'Nereden yola çıkıyorsunuz?',
    to: sender ? 'Nereye gidecek?' : 'Nereye gidiyorsunuz?',
    date: sender ? 'Paketi ne zaman teslim edebilirsiniz?' : 'Hangi gün yola çıkıyorsunuz?',
    size: 'Paketiniz ne büyüklükte?',
    slot: 'Hangi saatlerde teslim edebilirsiniz?',
    deliver: 'En geç ne zaman ulaşmalı?',
    what: 'Ne gönderiyorsunuz?',
    time: 'Saat kaçta çıkıyorsunuz?',
    space: 'Aracınızda ne kadar boş yer var?',
    detour: 'Yolunuzdan en fazla ne kadar sapabilirsiniz?',
    summary: 'Her şey hazır',
  };

  let body: ReactNode;
  switch (key) {
    case 'role':
      body = (
        <div className="role-pick">
          {ROLES.map(({ role, label, icon }) => (
            <button key={role} type="button" className="role-big" onClick={() => go(0, { ...draft, role, ready: false })}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={icon} />
              </svg>
              {label}
            </button>
          ))}
        </div>
      );
      break;
    case 'from':
      body = city('from');
      break;
    case 'to':
      body = (
        <>
          {city('to')}
          {draft.from && (
            <p className="muted plan-from">
              Nereden: <strong>{pointFor(draft.from, draft.fromDistrict)?.label}</strong>
            </p>
          )}
        </>
      );
      break;
    case 'date':
      body = (
        <>
          {sender && <p className="muted plan-tip">Paketi sürücüye vereceğiniz günü seçin.</p>}
          {chips(
            'quick',
            'Hızlı seçim',
            draft.date,
            [
              { value: today, label: 'Bugün' },
              { value: localDate(1), label: 'Yarın' },
            ],
            (date) => choose({ date }),
          )}
          <DatePicker label="Başka bir gün" value={draft.date} max={localDate(90)} onChange={(date) => choose({ date })} />
        </>
      );
      break;
    case 'size':
      body = chips(
        'size',
        'Gönderinin boyutu',
        draft.size,
        Object.entries(SIZES).map(([k, v]) => ({ value: k as Draft['size'], label: v.label, hint: v.example, note: v.hint })),
        (size) => choose({ size }),
        undefined,
        true,
      );
      break;
    case 'slot':
      body = chips(
        'slot',
        'Teslim saati',
        draft.slot,
        Object.entries(SLOTS).map(([k, v]) => ({
          value: k as Draft['slot'],
          label: v.label,
          hint: `${v.start}–${v.end}`,
          disabled: slotOver(k as Draft['slot']),
        })),
        (slot) => choose({ slot }),
        draft.date ? <p className="muted plan-tip">{dateText(draft.date)} günü için saat aralığı seçin.</p> : undefined,
        true,
      );
      break;
    case 'deliver':
      body = chips(
        'deliver',
        'En geç teslim',
        draft.deliverDays,
        DELIVERY.map((label, value) => ({ value, label })),
        (deliverDays) => choose({ deliverDays }),
        <p className="muted plan-tip">Paketin alıcıya en geç ulaşması gereken süre.</p>,
        true,
      );
      break;
    case 'what':
      body = (
        <label>
          <span className="hidden-label">İçerik</span>
          <input autoFocus maxLength={500} placeholder="Örn. kitap kolisi" value={draft.description} onChange={(e) => set({ description: e.target.value })} />
        </label>
      );
      break;
    case 'time':
      body = <TimeSelect label="Çıkış saati" value={draft.time} onChange={(time) => set({ time })} />;
      break;
    case 'space':
      body = chips(
        'space',
        'Aracınızdaki boş yer',
        draft.space,
        Object.entries(SPACES).map(([k, v]) => ({ value: k as Draft['space'], label: v.label, hint: v.hint })),
        (space) => choose({ space }),
      );
      break;
    case 'detour':
      body = chips(
        'detour',
        'En fazla sapma',
        draft.detourKm,
        [5, 10, 20, 40].map((value) => ({ value, label: `${value} km` })),
        (detourKm) => choose({ detourKm }),
        <DetourHelp title="Sapma ne demek?" />,
      );
      break;
    default:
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
                <dt>Saat</dt>
                <dd>
                  {draft.slot && `${SLOTS[draft.slot].label} (${SLOTS[draft.slot].start}–${SLOTS[draft.slot].end})`} · varış{' '}
                  {DELIVERY[draft.deliverDays]?.toLocaleLowerCase('tr-TR')}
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
          <SampleOffers draft={draft} href={signedIn ? '/panel' : `/giris?kayit=1&rol=${draft.role}`} />
          {!signedIn && (
            <Link className="button secondary" href="/giris">
              Hesabım var, giriş yap
            </Link>
          )}
        </>
      );
  }

  const choice = ['role', 'size', 'slot', 'deliver', 'space', 'detour', 'summary'].includes(key);

  return (
    <>
      <div className="stage">
        <form className="planner" onSubmit={advance}>
          {draft.role && (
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
          )}
          {key !== 'role' && (
            <div className="plan-progress" aria-hidden="true">
              {keys.map((k, i) => (
                <i key={k} className={i <= at ? 'on' : undefined} />
              ))}
            </div>
          )}
          <div className="plan-step" key={key}>
            {key !== 'role' && (
              <p className="muted plan-count">
                Adım {at + 1} / {keys.length}
              </p>
            )}
            <h3 className="plan-title">{TITLES[key]}</h3>
            {body}
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {key !== 'role' && (
            <div className="plan-nav">
              {at > 0 ? (
                <button type="button" className="secondary" onClick={() => go(at - 1)}>
                  ← Geri
                </button>
              ) : (
                <span />
              )}
              {key !== 'summary' && <button className={choice ? 'secondary' : undefined}>Devam →</button>}
            </div>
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
      <Suggestions draft={draft} signedIn={signedIn} />
    </>
  );
}
