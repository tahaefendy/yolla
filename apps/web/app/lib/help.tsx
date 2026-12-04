'use client';

import { useId, useState, type ReactNode } from 'react';

/** Soru işareti düğmesi: dokununca veya tıklayınca açıklamayı açar. */
export function Help({ title, label, children }: { title: ReactNode; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="help" onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <div className="help-title">
        <span className="fieldlabel">{title}</span>
        <button type="button" className="help-button" aria-label={label} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          ?
        </button>
      </div>
      <div id={id} className="help-text" hidden={!open}>
        {children}
      </div>
    </div>
  );
}

export function DetourHelp({ title }: { title: string }) {
  return (
    <Help title={title} label="Sapma ne demek?">
      <p>
        <strong>Sapma</strong>, paketi almak ve bırakmak için normal yolunuzun ne kadar uzadığıdır.
      </p>
      <p>Örnek: Yolunuz normalde 450 km. Alım ve teslim noktalarına uğrayınca 462 km oluyorsa sapma 12 km’dir.</p>
      <p>Seçtiğiniz sınırı aşan gönderiler size önerilmez. Küçük sınır daha az teklif, büyük sınır daha çok teklif demektir.</p>
    </Help>
  );
}
