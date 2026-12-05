'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { api, readSession, writeSession, type Notice, type Session } from './lib/api';
import { Avatar } from './lib/avatar';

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

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toLocaleUpperCase('tr-TR') ?? '')
    .join('') || '?';

const ICON: Record<string, string> = {
  '/panel': 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
  '/panel/bakiye': 'M3 7h18v12H3zM3 11h18M7 15h3',
  '/bildirimler': 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0',
  '/hesap': 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 9a8 8 0 0 1 16 0',
  '/yonetim': 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z',
};

/**
 * Tüm sayfalarda aynı üst çubuk: solda logo, sağda yalnızca profil düğmesi.
 * Düğme sayfalar arası geçiş menüsünü açar; sayfaya özel işlemler (children) menünün başında yer alır.
 */
export default function Header({ children }: { children?: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const sync = () => setSession(readSession());
    sync();
    window.addEventListener('yolla:session', sync);
    return () => window.removeEventListener('yolla:session', sync);
  }, [path]);
  useEffect(() => setOpen(false), [path]);
  const unread = useUnread(session, path);

  // Dışarı tıklayınca veya Esc ile kapanır; açılınca ilk öğeye odaklanır.
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', outside);
    // Sayfaya özel düğmeler de ok tuşlarıyla gezilebilsin.
    menu.current?.querySelectorAll('.menu-page button').forEach((b) => b.setAttribute('role', 'menuitem'));
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  function keys(e: KeyboardEvent<HTMLDivElement>) {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      setOpen(false);
      root.current?.querySelector<HTMLElement>('.avatar-btn')?.focus();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  }

  async function logout() {
    await api('/auth/logout', {}, session?.token).catch(() => {});
    writeSession(null);
    setSession(null);
    setOpen(false);
    router.replace('/');
  }

  const item = (href: string, text: string, extra?: ReactNode) => (
    <Link role="menuitem" className="menu-item" href={href} aria-current={path === href ? 'page' : undefined}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={ICON[href]} />
      </svg>
      <span>{text}</span>
      {extra}
    </Link>
  );

  return (
    <header className="topbar">
      <a className="skip" href="#icerik">
        İçeriğe geç
      </a>
      <Logo />
      <nav className="top-links" aria-label="Sayfalar">
        {(session
          ? [
              ['/panel/gonderici', 'Gönderici paneli'],
              ['/panel/surucu', 'Sürücü paneli'],
              ['/panel/bakiye', 'Bakiye'],
            ]
          : [
              ['/#nasil', 'Nasıl çalışır?'],
              ['/#planla', 'Ücret hesapla'],
              ['/#sorular', 'Sorular'],
            ]
        ).map(([href, text]) => (
          <Link key={href} className="navlink" href={href} aria-current={path === href ? 'page' : undefined}>
            {text}
          </Link>
        ))}
      </nav>
      {session && (
        <Link className="bell" href="/bildirimler" aria-label={unread ? `Bildirimler: ${unread} okunmamış` : 'Bildirimler'}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={ICON['/bildirimler']} />
          </svg>
          {unread > 0 && <span aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
        </Link>
      )}
      {session ? (
        <div className="profile" ref={root} onKeyDown={keys}>
          <button
            type="button"
            className="avatar-btn"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-controls={id}
            aria-label={`Hesap menüsü: ${session.user.name}${unread ? `, ${unread} okunmamış bildirim` : ''}`}
            onClick={() => setOpen(!open)}
          >
            <Avatar userId={session.user.id} version={session.user.avatar} token={session.token} fallback={initials(session.user.name)} className="avatar" />
          </button>
          {open && (
            <div className="menu" id={id} role="menu" ref={menu} aria-label="Hesap menüsü">
              <div className="menu-head">
                <Avatar userId={session.user.id} version={session.user.avatar} token={session.token} fallback={initials(session.user.name)} className="avatar" />
                <div>
                  <strong>{session.user.name}</strong>
                  <span>{session.user.email}</span>
                </div>
              </div>
              {children && <div className="menu-page">{children}</div>}
              <div className="menu-group">
                {item('/panel', 'Panelim')}
                {item('/bildirimler', 'Bildirimler', unread > 0 && <span className="badge">{unread}</span>)}
                {item('/panel/bakiye', 'Bakiye')}
                {item('/hesap', 'Hesabım')}
                {session.user.roles.includes('admin') && item('/yonetim', 'Yönetim')}
              </div>
              <div className="menu-group">
                <button type="button" role="menuitem" className="menu-item" onClick={logout}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
                  </svg>
                  <span>Çıkış yap</span>
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        path !== '/giris' && (
          <nav aria-label="Ana menü" className="guest-nav">
            <Link className="button secondary" href="/giris">
              Giriş yap
            </Link>
            <Link className="button" href="/giris?kayit=1">
              Kayıt ol
            </Link>
          </nav>
        )
      )}
    </header>
  );
}
