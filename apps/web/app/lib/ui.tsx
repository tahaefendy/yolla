'use client';

import { useState, type FormEvent } from 'react';
import { typePhone } from '../../../../packages/core/src/contact.ts';
import { CORRIDOR } from '../../../../packages/core/src/corridor.ts';

/** Bir işlemi yürütür; çift tıklamayı engeller ve hatayı gösterir. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Beklenmeyen hata.');
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

/** Olumsuz biten durumların rozeti kırmızı görünür. */
export const statusClass = (status: string) =>
  ['cancelled', 'rejected', 'refused_on_sight', 'failed'].includes(status) ? 'status bad' : 'status';

export function ErrorText({ message }: { message: string }) {
  return message ? (
    <p className="error" role="alert">
      {message}
    </p>
  ) : null;
}

export const formValues = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return new FormData(e.currentTarget);
};

export function CitySelect({ name, label, optional }: { name: string; label: string; optional?: boolean }) {
  return (
    <label>
      {label}
      <select name={name} required={!optional} defaultValue="">
        <option value="" disabled={!optional}>
          {optional ? 'Yok' : 'Seçin'}
        </option>
        {CORRIDOR.map((c) => (
          <option key={c.label}>{c.label}</option>
        ))}
      </select>
    </label>
  );
}

/** datetime-local değeri tarayıcının yerel saatidir. */
export function isoFromLocal(v: FormDataEntryValue | null, label: string) {
  const date = new Date(String(v || ''));
  if (Number.isNaN(date.getTime())) throw new Error(`${label} için tarih ve saat seçin.`);
  return date.toISOString();
}

export function Field(props: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const { label, ...input } = props;
  return (
    <label>
      {label}
      <input required {...input} />
    </label>
  );
}

/** Cep telefonu: yalnızca rakam kabul eder, yazarken "05XXXXXXXXX" veya "5XXXXXXXXX" biçiminde tutar. */
export function PhoneField({ label, name, initial = '', required = true }: { label: string; name: string; initial?: string; required?: boolean }) {
  const [value, setValue] = useState(initial);
  return (
    <label>
      {label}
      <input
        name={name}
        type="tel"
        inputMode="numeric"
        autoComplete="tel"
        required={required}
        // Yapıştırılan "+90 (5xx) xxx xx xx" kesilmeden düzenlenebilsin.
        maxLength={25}
        pattern="0?5[0-9]{9}"
        value={value}
        onChange={(e) => setValue(typePhone(e.target.value, value))}
      />
    </label>
  );
}

/** Geri etkisi olan işlemler iki adımda onaylanır. */
export function Confirm({ label, effect, onConfirm }: { label: string; effect: string; onConfirm: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <div className="actions">
      {asking ? (
        <>
          <span>{effect}</span>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await onConfirm();
                setAsking(false);
              })
            }
          >
            Evet
          </button>
          <button type="button" className="secondary" disabled={busy} onClick={() => setAsking(false)}>
            Vazgeç
          </button>
        </>
      ) : (
        <button type="button" className="secondary" onClick={() => setAsking(true)}>
          {label}
        </button>
      )}
      <ErrorText message={error} />
    </div>
  );
}
