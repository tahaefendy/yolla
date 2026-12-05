'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, readSession, when, writeSession, type Notice, type Session } from '../lib/api';
import Header from '../Header';
import { ErrorText, useAction } from '../lib/ui';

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

  useEffect(() => {
    if (session) run(load);
    // run her çizimde yenilenir; yalnızca oturum değişince çalışmalı.
  }, [session, load]);

  if (!session) return null;
  const read = (id?: string) => run(async () => apply(await api('/notifications/read', id ? { id } : {}, session.token)));

  return (
    <>
      <Header>
        <button className="secondary" onClick={() => run(load)}>
          Yenile
        </button>
      </Header>
      <main id="icerik" className="narrow">
        <h1>Bildirimlerim</h1>
        <ErrorText message={error} />
        {!items ? (
          !error && <div className="skeleton" role="status" aria-label="Yükleniyor" />
        ) : items.length === 0 ? (
          <p className="empty">Henüz bildirim yok.</p>
        ) : (
          <>
            {items.some((n) => !n.read) && (
              <button className="secondary" disabled={busy} onClick={() => read()}>
                Tümünü okundu say
              </button>
            )}
            <ul className="list">
              {items.map((n) => (
                <li key={n.id} className={n.read ? 'card' : 'card unread'}>
                  {!n.read && <p className="status">Yeni</p>}
                  <h3>{n.title}</h3>
                  <p>{n.text}</p>
                  <p className="muted">{when(n.at)}</p>
                  {!n.read && (
                    <button className="link" disabled={busy} onClick={() => read(n.id)}>
                      Okundu say
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </>
  );
}
