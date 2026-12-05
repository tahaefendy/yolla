'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { api, readSession, type Notice, type Session } from './lib/api';

export function Logo() {
  return (
    <Link href="/" className="logo">
      <svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
        <circle cx="7" cy="25" r="4" />
        <circle cx="25" cy="7" r="4" />
        <path d="M11 25h9a5 5 0 0 0 0-10h-8a5 5 0 0 1 0-10h9" />
      </svg>
      Yolla
    </Link>
  );
}

const UNREAD_EVERY_MS = 60_000;

/** Okunmamış uygulama içi bildirim sayısı; sayfa değişince ve dakikada bir yenilenir. */
function useUnread(session: Session | null, path: string) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!session) return setUnread(0);
    let cancelled = false;
    const load = () =>
      api<{ unread: number; items: Notice[] }>('/notifications', undefined, session.token)
        .then((r) => !cancelled && setUnread(r.unread))
        .catch(() => {});
    load();
    const timer = setInterval(load, UNREAD_EVERY_MS);
    const changed = (e: Event) => setUnread((e as CustomEvent<number>).detail);
    window.addEventListener('yolla:unread', changed);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('yolla:unread', changed);
    };
  }, [session, path]);
  return unread;
}

/** Tüm sayfalarda aynı üst çubuk; sayfaya özel düğmeler children ile eklenir. */
export default function Header({ children }: { children?: ReactNode }) {
  const path = usePathname();
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => setSession(readSession()), [path]);
  const unread = useUnread(session, path);

  const link = (href: string, text: string) => (
    <Link className="navlink" href={href} aria-current={path === href ? 'page' : undefined}>
      {text}
    </Link>
  );

  return (
    <header className="topbar">
      <a className="skip" href="#icerik">
        İçeriğe geç
      </a>
      <Logo />
      <nav aria-label="Ana menü">
        {path === '/' && (
          <>
            <a className="navlink anchor" href="#nasil">
              Nasıl çalışır?
            </a>
            <a className="navlink anchor" href="#sorular">
              Sorular
            </a>
          </>
        )}
        {session ? (
          <>
            {link('/panel', 'Panelim')}
            {link('/panel/bakiye', 'Bakiye')}
            <Link className="navlink" href="/bildirimler" aria-current={path === '/bildirimler' ? 'page' : undefined}>
              Bildirimler
              {unread > 0 && (
                <span className="badge" aria-label={`${unread} okunmamış`}>
                  {unread}
                </span>
              )}
            </Link>
            {link('/hesap', session.user.name)}
            {session.user.roles.includes('admin') && link('/yonetim', 'Yönetim')}
          </>
        ) : (
          path !== '/giris' && (
            <>
              <Link className="button secondary" href="/giris">
                Giriş yap
              </Link>
              <Link className="button" href="/giris?kayit=1">
                Kayıt ol
              </Link>
            </>
          )
        )}
        {children}
      </nav>
    </header>
  );
}
