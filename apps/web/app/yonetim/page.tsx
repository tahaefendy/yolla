'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, readSession, writeSession, type Session } from '../lib/api';
import Header from '../Header';
import { ErrorText } from '../lib/ui';
import Verifications from './Verifications';
import { Audit, Complaints, Listings, Users, type AdminData } from './sections';

const TABS = {
  identity: 'Kimlik onayı',
  users: 'Kullanıcılar',
  listings: 'İlanlar',
  complaints: 'Şikayetler',
  audit: 'İşlem günlüğü',
} as const;

export default function Admin() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<AdminData | null>(null);
  const [tab, setTab] = useState<keyof typeof TABS>('identity');
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    const s = readSession();
    // Yalnızca ekran içindir; yetkiyi API denetler.
    if (!s?.user.roles.includes('admin')) return setDenied(true);
    setSession(s);
  }, []);

  const reload = useCallback(async () => {
    if (!session) return;
    const get = <T,>(path: string) => api<T>(`/admin/${path}`, undefined, session.token);
    try {
      const [users, listings, complaints, audit] = await Promise.all([
        get<AdminData['users']>('users'),
        get<AdminData['listings']>('listings'),
        get<AdminData['complaints']>('complaints'),
        get<AdminData['audit']>('audit'),
      ]);
      setData({ users, listings, complaints, audit });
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
        <main id="icerik">
          <h1>Yönetici paneli</h1>
          <p>Bu sayfa yalnızca yönetici hesabıyla açılır.</p>
          <p className="muted">
            Yönetici hesabı, sunucudaki ADMIN_EMAIL ayarında yazan e-posta ile kayıt olup doğrulama kodunu girince oluşur.
          </p>
          <p>
            <Link className="button" href="/giris">
              Yönetici hesabıyla giriş yap
            </Link>
          </p>
        </main>
      </>
    );
  }
  if (!session) return null;
  const openComplaints = data?.complaints.filter((c) => !c.resolution).length ?? 0;
  const props = data && { data, token: session.token, reload };

  return (
    <>
      <Header>
        <button className="secondary" onClick={reload}>
          Yenile
        </button>
      </Header>
      <main id="icerik">
      <h1>Yönetim</h1>

      <nav className="tabs" aria-label="Bölüm">
        {(Object.keys(TABS) as (keyof typeof TABS)[]).map((k) => (
          <button key={k} className={tab === k ? '' : 'secondary'} aria-pressed={tab === k} onClick={() => setTab(k)}>
            {TABS[k]}
            {k === 'complaints' && openComplaints > 0 && ` (${openComplaints})`}
          </button>
        ))}
      </nav>

      <ErrorText message={error} />
      {!props ? (
        !error && <div className="skeleton" role="status" aria-label="Yükleniyor" />
      ) : tab === 'identity' ? (
        <Verifications token={session.token} />
      ) : tab === 'users' ? (
        <Users {...props} />
      ) : tab === 'listings' ? (
        <Listings {...props} />
      ) : tab === 'complaints' ? (
        <Complaints {...props} />
      ) : (
        <Audit {...props} />
      )}
      </main>
    </>
  );
}
