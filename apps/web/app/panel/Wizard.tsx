'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ErrorText } from '../lib/ui';

export interface WizardStep {
  title: string;
  hint?: string;
  /** Gizli alanlar (tarih/saat gibi) tarayıcı denetiminden geçmez; boş kalırsa bu ad ve etiketle uyarılır. */
  need?: { name: string; label: string }[];
  content: ReactNode;
}

export type Values = Record<string, string>;

interface Props {
  steps: WizardStep[];
  submitLabel: string;
  busy: boolean;
  locked: boolean;
  error: string;
  intro?: ReactNode;
  /** Sağdaki alan (harita ve özet); formdaki güncel değerlerle çizilir. */
  aside: (values: Values, step: number) => ReactNode;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onCancel?: () => void;
}

const read = (form: HTMLFormElement | null): Values => {
  const out: Values = {};
  if (!form) return out;
  for (const [k, v] of new FormData(form)) if (typeof v === 'string') out[k] = v;
  return out;
};

/** Formu adım adım doldurtur. Tüm adımlar aynı formdadır; yalnızca görünen adım değişir. */
export default function Wizard({ steps, submitLabel, busy, locked, error, intro, aside, onSubmit, onCancel }: Props) {
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<Values>({});
  const [stepError, setStepError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const panes = useRef<(HTMLFieldSetElement | null)[]>([]);
  const focus = useRef<HTMLElement | null>(null);
  const moved = useRef(false);
  const last = step === steps.length - 1;
  const go = (i: number) => {
    moved.current = true;
    setStep(i);
  };

  // Takvim ve konum alanları gizli girdileri React durumuyla günceller; okuma bir sonraki turda yapılır.
  const sync = () => setTimeout(() => setValues(read(form.current)), 0);

  useEffect(() => {
    sync();
    // Yalnızca kullanıcı adım değiştirince odak taşınır; ilk açılışta sayfa kaydırılmaz.
    if (!moved.current) return;
    moved.current = false;
    const el = focus.current;
    focus.current = null;
    if (el && 'reportValidity' in el) (el as HTMLInputElement).reportValidity();
    else panes.current[step]?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea, button')?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  /** Adımdaki alanları denetler; sorun varsa o adıma döner ve alanı gösterir. */
  function valid(i: number) {
    const pane = panes.current[i];
    if (!pane) return true;
    for (const el of pane.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea')) {
      if (!el.checkValidity()) {
        el.closest('details')?.setAttribute('open', '');
        if (i === step) el.reportValidity();
        else {
          focus.current = el;
          go(i);
        }
        return false;
      }
    }
    for (const n of steps[i]?.need ?? []) {
      const el = form.current?.elements.namedItem(n.name);
      if (el instanceof HTMLInputElement && !el.value) {
        go(i);
        setStepError(`${n.label} seçin.`);
        return false;
      }
    }
    return true;
  }

  function next() {
    setStepError('');
    if (valid(step)) go(step + 1);
  }

  function back() {
    setStepError('');
    go(step - 1);
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    setStepError('');
    // Ara adımda Enter tuşu bir sonraki adıma geçirir.
    if (!last) {
      e.preventDefault();
      return next();
    }
    for (let i = 0; i < steps.length; i++) {
      if (!valid(i)) return e.preventDefault();
    }
    onSubmit(e);
  }

  return (
    <form ref={form} className="wizard" noValidate onSubmit={submit} onChange={sync} onClick={sync} onReset={sync}>
      <div className="wizard-main">
        {intro}
        <div className="wizard-progress" aria-hidden="true">
          {steps.map((s, i) => (
            <i key={s.title} className={i <= step ? 'on' : undefined} />
          ))}
        </div>

        {steps.map((s, i) => (
          <fieldset
            key={s.title}
            ref={(el) => {
              panes.current[i] = el;
            }}
            className="wizard-step"
            hidden={i !== step}
          >
            <legend>
              <span className="muted">
                Adım {i + 1} / {steps.length}
              </span>
              {s.title}
            </legend>
            {s.hint && <p className="muted hint">{s.hint}</p>}
            {s.content}
          </fieldset>
        ))}

        <div className="wizard-nav">
          {step > 0 ? (
            <button type="button" className="secondary" onClick={back}>
              ← Geri
            </button>
          ) : (
            onCancel && (
              <button type="button" className="link" onClick={onCancel}>
                Vazgeç
              </button>
            )
          )}
          {last ? (
            <button disabled={busy || locked}>{busy ? 'Kaydediliyor…' : submitLabel}</button>
          ) : (
            <button type="button" onClick={next}>
              Devam →
            </button>
          )}
        </div>
        {last && locked && <p className="muted">Yönetici kimliğinizi onaylayınca kaydedebilirsiniz.</p>}
        <ErrorText message={stepError || error} />
      </div>
      <aside className="wizard-aside" aria-label="Önizleme">
        {aside(values, step)}
      </aside>
    </form>
  );
}
