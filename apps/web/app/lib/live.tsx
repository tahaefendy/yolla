'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, type Notice, type Session } from './api';

/** Yeni bildirim bu aralıkla yoklanır; sekme gizliyken yoklanmaz, geri dönülünce hemen bakılır. */
const EVERY_MS = 5_000;
const TOAST_MS = 10_000;
const NEW_NOTICE = 'yolla:notice';

/** Daha önce görülen bildirimler; sayfa değişince aynı bildirim yeniden açılmasın diye modülde tutulur. */
let seen: { token: string; ids: Set<string> } | null = null;

/** Okunmamış sayısı ve ekrana yeni düşen bildirimler. */
export function useNotices(session: Session | null, path: string) {
  const [unread, setUnread] = useState(0);
  const [toasts, setToasts] = useState<Notice[]>([]);

  useEffect(() => {
    if (!session) {
      setUnread(0);
      setToasts([]);
      return;
    }
    const { token } = session;
    let cancelled = false;
    let running = false;
    const load = async () => {
      if (document.hidden || running) return;
      running = true;
      try {
        const r = await api<{ unread: number; items: Notice[] }>('/notifications', undefined, token);
        if (cancelled) return;
        setUnread(r.unread);
        // İlk yanıtta duranlar eski sayılır; yalnızca sonradan gelenler gösterilir.
        const known = seen?.token === token ? seen.ids : null;
        seen = { token, ids: new Set(r.items.map((n) => n.id)) };
        const fresh = known ? r.items.filter((n) => !n.read && !known.has(n.id)) : [];
        if (fresh.length) {
          setToasts((t) => [...fresh, ...t].slice(0, 3));
          window.dispatchEvent(new Event(NEW_NOTICE));
        }
      } catch {
        // Bağlantı kopmuşsa sonraki yoklamada yeniden denenir.
      } finally {
        running = false;
      }
    };
    load();
    const timer = setInterval(load, EVERY_MS);
    const changed = (e: Event) => setUnread((e as CustomEvent<number>).detail);
    window.addEventListener('yolla:unread', changed);
    document.addEventListener('visibilitychange', load);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('yolla:unread', changed);
      document.removeEventListener('visibilitychange', load);
    };
  }, [session, path]);

  const dismiss = (id: string) => setToasts((t) => t.filter((n) => n.id !== id));
  return { unread, toasts, dismiss };
}

/** Yeni bildirim gelince sayfadaki kayıtları F5'e gerek kalmadan yeniler. */
export function useOnNotice(refresh: () => unknown) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    const run = () => void Promise.resolve(latest.current()).catch(() => {});
    window.addEventListener(NEW_NOTICE, run);
    return () => window.removeEventListener(NEW_NOTICE, run);
  }, []);
}

export function Toasts({ items, dismiss }: { items: Notice[]; dismiss: (id: string) => void }) {
  return (
    <div className="toasts" role="status">
      {items.map((n) => (
        <Toast key={n.id} notice={n} close={() => dismiss(n.id)} />
      ))}
    </div>
  );
}

function Toast({ notice, close }: { notice: Notice; close: () => void }) {
  const [paused, setPaused] = useState(false);
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => latest.current(), TOAST_MS);
    return () => clearTimeout(timer);
  }, [paused]);
  return (
    <div className="toast" onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div>
        <strong>{notice.title}</strong>
        <p>{notice.text}</p>
        <Link href="/bildirimler">Bildirimleri aç</Link>
      </div>
      <button type="button" className="toast-close" aria-label="Bildirimi kapat" onClick={close}>
        ×
      </button>
    </div>
  );
}
