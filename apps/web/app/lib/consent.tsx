'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface Consent {
  title: string;
  text: string;
}

/**
 * Onaylar tek tek açılan pencerelerde alınır; birden çoksa peş peşe gelir.
 * `ask` hepsi kabul edilirse true, biri geri çevrilirse false döner.
 * `dialog` form dışına veya içine konabilir (düğmeler formu göndermez).
 */
export function useConsents() {
  const [queue, setQueue] = useState<{ items: Consent[]; at: number; done: (ok: boolean) => void } | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const current = queue?.items[queue.at];

  useEffect(() => {
    if (current && !ref.current?.open) ref.current?.showModal();
  }, [current]);

  const ask = useCallback((items: Consent[]) => new Promise<boolean>((done) => setQueue({ items, at: 0, done })), []);

  const close = (ok: boolean) => {
    if (!queue) return;
    if (ok && queue.at + 1 < queue.items.length) return setQueue({ ...queue, at: queue.at + 1 });
    setQueue(null);
    queue.done(ok);
  };

  const dialog = current ? (
    <dialog ref={ref} className="consent" aria-labelledby="onay-baslik" onCancel={(e) => { e.preventDefault(); close(false); }}>
      {queue!.items.length > 1 && (
        <p className="muted">
          Onay {queue!.at + 1} / {queue!.items.length}
        </p>
      )}
      <h2 id="onay-baslik">{current.title}</h2>
      <p>{current.text}</p>
      <div className="consent-nav">
        <button type="button" className="secondary" onClick={() => close(false)}>
          Vazgeç
        </button>
        <button type="button" key={queue!.at} onClick={() => close(true)}>
          Okudum, kabul ediyorum
        </button>
      </div>
    </dialog>
  ) : null;

  return { ask, dialog };
}
