'use client';

import type { ReactNode } from 'react';
import type { Trust } from '../lib/api';

const short = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
/** "6 Ara 22:29": eşleşme satırlarında yıl ve saniye gereksiz. */
export const shortWhen = (iso: string) => short.format(new Date(iso));

const time = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });
/** Aynı gün içindeki aralık tek tarihle yazılır: "6 Ara 21:00–23:59". */
export const spanWhen = (a: string, b: string) =>
  new Date(a).toDateString() === new Date(b).toDateString() ? `${shortWhen(a)}–${time.format(new Date(b))}` : `${shortWhen(a)} – ${shortWhen(b)}`;

/** Güven özetinin tek kısa ifadesi: puan varsa yıldız, yoksa "Yeni". */
export const ratingText = (t: Trust) => (t.rating === null ? 'Yeni üye' : `★ ${t.rating.toLocaleString('tr-TR')} (${t.ratingCount})`);

interface Props {
  name: string;
  trust: Trust;
  meta: (string | false | undefined)[];
  best?: boolean;
  /** Sağdaki büyük değer: sürücü için ücret, gönderici için uyum puanı. */
  side: ReactNode;
  action: string;
  done: boolean;
  busy: boolean;
  /** İşlem yapılamıyor (sebebi listenin üstünde yazar). */
  blocked?: boolean;
  onAction: () => void;
  children?: ReactNode;
}

/** Eşleşme listesinin sade satırı: kim, ne zaman, ne kadar uygun; tek düğme. */
export default function MatchRow({ name, trust, meta, best, side, action, done, busy, blocked, onAction, children }: Props) {
  const verified = trust.badges.includes('Kimliği onaylı');
  return (
    <li className={best ? 'm-row best' : 'm-row'}>
      <span className="m-avatar" aria-hidden="true">
        {name.trim()[0]?.toLocaleUpperCase('tr-TR') ?? '?'}
      </span>
      <div className="m-body">
        <p className="m-title">
          <strong>{name}</strong>
          {verified && (
            <span className="m-verified" title="Kimliği onaylı">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m5 12 5 5L20 7" />
              </svg>
              <span className="hidden-label">Kimliği onaylı</span>
            </span>
          )}
          {best && <span className="m-best">En uygun</span>}
        </p>
        <p className="m-meta">{meta.filter(Boolean).join(' · ')}</p>
        {trust.lateCancels > 0 && <p className="m-warn">{trust.lateCancels} son dakika iptali</p>}
        {children}
      </div>
      <div className="m-side">
        {side}
        <button type="button" className={done ? 'secondary' : undefined} disabled={busy || done || blocked} onClick={onAction}>
          {done ? 'Teklif gönderildi' : action}
        </button>
      </div>
    </li>
  );
}
