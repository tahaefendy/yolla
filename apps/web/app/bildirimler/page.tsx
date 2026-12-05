'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, readSession, when, writeSession, type Notice, type Session } from '../lib/api';
import { useOnNotice } from '../lib/live';
import Footer from '../Footer';
import Header from '../Header';
import PageHero from '../PageHero';
import { ErrorText, useAction } from '../lib/ui';

const rtf = new Intl.RelativeTimeFormat('tr-TR', { numeric: 'auto' });
const short = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });

/** "3 dk önce", "dün"; bir haftadan eskiyse "5 Ara". */
function ago(iso: string) {
  const s = (Date.parse(iso) - Date.now()) / 1000;
  if (s > -60) return 'az önce';
  if (s > -3600) return rtf.format(Math.round(s / 60), 'minute');
  if (s > -86400) return rtf.format(Math.round(s / 3600), 'hour');
  if (s > -604800) return rtf.format(Math.round(s / 86400), 'day');
  return short.format(new Date(iso));
}

function BellIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

export default function Notifications() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [items, setItems] = useState<Notice[] | null>(null);
  const { busy, error, run } = useAction();

  useEffect(() => {
    const s = readSession();
    if (!s) return router.replace('/giris');
    setSession(s);
  }, [router]);

  const apply = useCallback((r: { unread: number; items: Notice[] }) => {
    setItems(r.items);
    window.dispatchEvent(new CustomEvent('yolla:unread', { detail: r.unread }));
  }, []);

  const load = useCallback(async () => {
    if (!session) return;
    try {
      apply(await api<{ unread: number; items: Notice[] }>('/notifications', undefined, session.token));
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) throw e;
      writeSession(null);
      router.replace('/giris');
    }
  }, [session, router, apply]);
  useOnNotice(load);

  useEffect(() => {
    if (session) run(load);
    // run her çizimde yenilenir; yalnızca oturum değişince çalışmalı.
  }, [session, load]);

  if (!session) return null;
  const unread = items?.filter((n) => !n.read).length ?? 0;
  const read = (id?: string) => run(async () => apply(await api('/notifications/read', id ? { id } : {}, session.token)));

  return (
    <>
      <Header>
        <button className="secondary" onClick={() => run(load)}>
          Yenile
        </button>
      </Header>
      <PageHero
        narrow
        eyebrow={['Bildirimler', unread ? 'yeni haberler var' : 'güncel']}
        title="Bildirimler"
        description={unread ? `${unread} okunmamış bildiriminiz var. Teklif, onay ve teslimat haberleri burada.` : 'Hepsini okudunuz. Teklif, onay ve teslimat haberleri burada görünür.'}
        aside={
          unread > 0 && (
            <button className="secondary" disabled={busy} onClick={() => read()}>
              Tümünü okundu say
            </button>
          )
        }
      />
      <main id="icerik" className="narrow after-hero">
        <ErrorText message={error} />
        {!items ? (
          !error && <div className="skeleton" role="status" aria-label="Yükleniyor" />
        ) : items.length === 0 ? (
          <div className="empty inbox-empty">
            <BellIcon />
            <p>Henüz bildirim yok. Teklif, onay ve teslimat haberleri burada görünür.</p>
          </div>
        ) : (
          <ul className="inbox">
            {items.map((n) => (
              <li key={n.id} className={n.read ? 'inbox-item' : 'inbox-item unread'}>
                <span className="inbox-icon" aria-hidden="true">
                  <BellIcon />
                </span>
                <div className="inbox-body">
                  <p className="inbox-title">
                    {!n.read && <span className="inbox-dot" aria-label="Yeni" />}
                    {n.title}
                  </p>
                  <p className="inbox-text">{n.text}</p>
                </div>
                <div className="inbox-side">
                  <time dateTime={n.at} title={when(n.at)}>
                    {ago(n.at)}
                  </time>
                  {!n.read && (
                    <button className="link" disabled={busy} onClick={() => read(n.id)}>
                      Okundu say
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
      <Footer compact />
    </>
  );
}
