'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, readSession, writeSession, type Session } from '../lib/api';
import Footer from '../Footer';
import Header from '../Header';
import PageHero from '../PageHero';
import { ErrorText } from '../lib/ui';
import type { AdminData, SectionProps } from './common';
import Deletions from './Deletions';
import Finance from './Finance';
import { Offers, Shipments, Trips } from './Orders';
import Overview, { type Tab } from './Overview';
import { Audit, Complaints, Ratings } from './sections';
import UserDetail from './UserDetail';
import Users from './Users';
import Verifications from './Verifications';

/** Menü grupları: dokuz bölüm tek sıra yerine konuya göre ayrılır. */
const GROUPS: { title: string; tabs: Tab[] }[] = [
  { title: 'Genel', tabs: ['overview'] },
  { title: 'Kişiler', tabs: ['users', 'identity', 'deletions', 'complaints', 'ratings'] },
  { title: 'İlanlar', tabs: ['orders', 'trips', 'offers'] },
  { title: 'Para ve kayıt', tabs: ['finance', 'audit'] },
];

const ICONS: Record<Tab, string> = {
  overview: 'M4 13h6V4H4v9Zm0 7h6v-5H4v5Zm10 0h6v-9h-6v9Zm0-16v5h6V4h-6Z',
  deletions: 'M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 11v5m4-5v5',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0M17 3.5a4 4 0 0 1 0 7M22 20a7 7 0 0 0-4-6.3',
  orders: 'm3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10',
  trips: 'M5 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0Zm10 0a2 2 0 1 0 4 0 2 2 0 0 0-4 0ZM3 17V7h11v10M14 10h4l3 4v3h-2M9 17h6',
  offers: 'M7 7h10M7 12h10M7 17h6M4 3h16v18H4z',
  finance: 'M3 7h18v12H3zM3 11h18M7 15h3',
  identity: 'M4 5h16v14H4zM9 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm-3 5a3 3 0 0 1 6 0M14 9h4M14 13h4',
  complaints: 'M4 4h16v12H8l-4 4V4Zm8 3v4m0 3h.01',
  ratings: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.2-5.4-2.9L6.6 20l1-6.2-4.4-4.3 6.1-.9L12 3Z',
  audit: 'M12 8v4l3 2M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
};

const TABS: Record<Tab, string> = {
  overview: 'Özet',
  users: 'Kullanıcılar',
  orders: 'Siparişler',
  trips: 'Yolculuklar',
  offers: 'Teklifler',
  finance: 'Bakiye',
  identity: 'Kimlik onayı',
  deletions: 'Silme talepleri',
  complaints: 'Şikayetler',
  ratings: 'Puan ve yorum',
  audit: 'İşlem günlüğü',
};

/** Adres çubuğundaki #sekme veya #kullanici=<id>: geri tuşu ve yenileme aynı ekranı açar. */
function readView(): { tab: Tab; userId: string | null } {
  const hash = window.location.hash.slice(1);
  const user = /^kullanici=([\w-]{1,64})$/.exec(hash)?.[1];
  if (user) return { tab: 'users', userId: user };
  return { tab: Object.hasOwn(TABS, hash) ? (hash as Tab) : 'overview', userId: null };
}

export default function Admin() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<AdminData | null>(null);
  const [view, setView] = useState<ReturnType<typeof readView>>({ tab: 'overview', userId: null });
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    const s = readSession();
    // Yalnızca ekran içindir; yetkiyi API denetler.
    if (!s?.user.roles.includes('admin')) return setDenied(true);
    setSession(s);
    const sync = () => setView(readView());
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  const reload = useCallback(async () => {
    if (!session) return;
    const get = <T,>(path: string) => api<T>(`/admin/${path}`, undefined, session.token);
    try {
      const [overview, users, listings, offers, complaints, ratings, audit, ledger, payments, withdrawals, finance, deletions] = await Promise.all([
        get<AdminData['overview']>('overview'),
        get<AdminData['users']>('users'),
        get<AdminData['listings']>('listings'),
        get<AdminData['offers']>('offers'),
        get<AdminData['complaints']>('complaints'),
        get<AdminData['ratings']>('ratings'),
        get<AdminData['audit']>('audit'),
        get<AdminData['ledger']>('ledger'),
        get<AdminData['payments']>('payments'),
        get<AdminData['withdrawals']>('withdrawals'),
        get<AdminData['finance']>('finance'),
        get<AdminData['deletions']>('deletions'),
      ]);
      setData({ overview, users, listings, offers, complaints, ratings, audit, ledger, payments, withdrawals, finance, deletions });
      setError('');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        writeSession(null);
        return router.replace('/giris');
      }
      setError(e instanceof Error ? e.message : 'Beklenmeyen hata.');
    }
  }, [session, router]);

  useEffect(() => {
    reload();
  }, [reload]);

  if (denied) {
    return (
      <>
        <Header />
        <PageHero eyebrow={['Yönetim', 'yalnızca yöneticiler']} title="Yönetici paneli" description="Bu sayfa yalnızca yönetici hesabıyla açılır." />
        <main id="icerik" className="after-hero">
          <p className="muted">
            Yönetici hesabı, sunucudaki ADMIN_EMAIL ayarında yazan e-posta ile kayıt olup doğrulama kodunu girince oluşur.
          </p>
          <p>
            <Link className="button" href="/giris">
              Yönetici hesabıyla giriş yap
            </Link>
          </p>
        </main>
        <Footer compact />
      </>
    );
  }
  if (!session) return null;

  const open = (hash: string) => {
    window.location.hash = hash;
    window.scrollTo(0, 0);
  };
  const goto = (tab: Tab) => open(tab);
  const openUser = (id: string) => open(`kullanici=${id}`);
  const props: SectionProps | null = data && { data, token: session.token, me: session.user.id, reload, openUser };
  const waiting: Partial<Record<Tab, number>> = data
    ? {
        identity: data.overview.users.pendingIdentity,
        finance: data.overview.finance.withdrawalsPending + data.overview.finance.withdrawalsApproved,
        complaints: data.overview.complaintsOpen,
        deletions: data.overview.deletionsPending,
      }
    : {};

  return (
    <>
      <Header>
        <button className="secondary" onClick={reload}>
          Yenile
        </button>
      </Header>
      <PageHero
        eyebrow={['Yönetim', 'yalnızca yöneticiler']}
        title="Yönetim paneli"
        description="Kimlik onayları, ilanlar, teklifler, bakiye ve şikayetler tek yerde."
        aside={
          data && (
            <div className="hero-figure">
              <span>Bekleyen iş</span>
              <strong>{Object.values(waiting).reduce((a, b) => a + (b ?? 0), 0)}</strong>
              <small>kimlik, çekim, şikayet ve silme talebi</small>
            </div>
          )
        }
      />
      <main id="icerik" className="admin-page after-hero">
        <div className="admin-layout">
          <nav className="admin-nav" aria-label="Bölüm">
            <p className="admin-title">Yönetim</p>
            {GROUPS.map((g) => (
              <div key={g.title} className="admin-group">
                <p className="group-title">{g.title}</p>
                {g.tabs.map((k) => (
                  <button key={k} type="button" className={view.tab === k ? 'on' : ''} aria-pressed={view.tab === k} onClick={() => goto(k)}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d={ICONS[k]} />
                    </svg>
                    <span>{TABS[k]}</span>
                    {(waiting[k] ?? 0) > 0 && <span className="badge">{waiting[k]}</span>}
                  </button>
                ))}
              </div>
            ))}
          </nav>

          <div className="admin-content">
            <ErrorText message={error} />
            {!props ? (
              !error && <div className="skeleton" role="status" aria-label="Yükleniyor" />
            ) : view.userId ? (
              <UserDetail key={view.userId} {...props} id={view.userId} back={() => goto('users')} />
            ) : view.tab === 'overview' ? (
              <Overview {...props} goto={goto} />
            ) : view.tab === 'users' ? (
              <Users {...props} />
            ) : view.tab === 'orders' ? (
              <Shipments {...props} />
            ) : view.tab === 'trips' ? (
              <Trips {...props} />
            ) : view.tab === 'offers' ? (
              <Offers {...props} />
            ) : view.tab === 'finance' ? (
              <Finance {...props} />
            ) : view.tab === 'identity' ? (
              <Verifications token={session.token} />
            ) : view.tab === 'deletions' ? (
              <Deletions {...props} />
            ) : view.tab === 'complaints' ? (
              <Complaints {...props} />
            ) : view.tab === 'ratings' ? (
              <Ratings {...props} />
            ) : (
              <Audit {...props} />
            )}
          </div>
        </div>
      </main>
      <Footer compact />
    </>
  );
}
