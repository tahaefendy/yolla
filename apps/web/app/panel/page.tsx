'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, readSession, writeSession, type Offer, type Session, type Shipment, type Trip, type User } from '../lib/api';
import Header from '../Header';
import { readDraft } from '../lib/draft';
import { ErrorText } from '../lib/ui';
import VerificationPanel from '../identity/VerificationPanel';
import DriverSection from './DriverSection';
import SenderSection from './SenderSection';

interface Data {
  trips: Trip[];
  shipments: Shipment[];
  offers: Offer[];
  realShipments: boolean;
  me: User;
}

export default function Panel() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<'sender' | 'driver'>('sender');
  const [error, setError] = useState('');

  useEffect(() => {
    const s = readSession();
    if (!s) return router.replace('/giris');
    setSession(s);
    const wanted = readDraft()?.role;
    if (wanted && s.user.roles.includes(wanted)) setTab(wanted);
    else if (!s.user.roles.includes('sender')) setTab('driver');
  }, [router]);

  const reload = useCallback(async () => {
    if (!session) return;
    const { token, user } = session;
    try {
      const [health, trips, shipments, offers, me] = await Promise.all([
        api<{ realShipments: boolean }>('/health'),
        user.roles.includes('driver') ? api<Trip[]>('/trips/mine', undefined, token) : [],
        user.roles.includes('sender') ? api<Shipment[]>('/shipments/mine', undefined, token) : [],
        api<Offer[]>('/offers', undefined, token),
        api<User>('/me', undefined, token),
      ]);
      setData({ trips, shipments, offers, realShipments: health.realShipments, me });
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

  async function logout() {
    await api('/auth/logout', {}, session?.token).catch(() => {});
    writeSession(null);
    router.replace('/');
  }

  if (!session) return null;
  const roles = (['sender', 'driver'] as const).filter((r) => session.user.roles.includes(r));

  return (
    <>
      <Header>
        <button className="secondary" onClick={reload}>
          Yenile
        </button>
        <button className="secondary" onClick={logout}>
          Çıkış
        </button>
      </Header>
      <main id="icerik">
      <h1>Merhaba, {session.user.name}</h1>

      {data && !data.realShipments && (
        <p className="notice">
          Eşleşme denemesi: gerçek gönderi taşınmaz. Kabulden sonra iletişim bilgisi paylaşılmaz ve teslim adımı
          açılmaz.
        </p>
      )}

      {roles.length > 1 && (
        <nav className="tabs" aria-label="Rol">
          {roles.map((r) => (
            <button key={r} className={tab === r ? '' : 'secondary'} aria-pressed={tab === r} onClick={() => setTab(r)}>
              {r === 'sender' ? 'Gönderici' : 'Sürücü'}
            </button>
          ))}
        </nav>
      )}

      {data && <VerificationPanel me={data.me} token={session.token} reload={reload} />}

      <ErrorText message={error} />
      {!data ? (
        !error && <div className="skeleton" role="status" aria-label="Yükleniyor" />
      ) : tab === 'sender' ? (
        <SenderSection locked={data.me.verification !== 'approved'} token={session.token} shipments={data.shipments} offers={data.offers} reload={reload} />
      ) : (
        <DriverSection
          locked={data.me.verification !== 'approved' || data.me.licenseExpired}
          token={session.token}
          trips={data.trips}
          offers={data.offers}
          realShipments={data.realShipments}
          reload={reload}
        />
      )}
      </main>
    </>
  );
}
