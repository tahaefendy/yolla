'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, readSession, writeSession, type Offer, type Session, type Shipment, type Trip, type User } from '../lib/api';
import Header from '../Header';
import { readDraft } from '../lib/draft';
import { formatTL, type WalletSummary } from '../lib/money';
import { ErrorText } from '../lib/ui';
import VerificationPanel from '../identity/VerificationPanel';
import DriverSection from './DriverSection';
import SenderSection from './SenderSection';

interface Data {
  trips: Trip[];
  shipments: Shipment[];
  offers: Offer[];
  realShipments: boolean;
  escrow: boolean;
  me: User;
  wallet: WalletSummary | null;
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
      const [health, trips, shipments, offers, me, wallet] = await Promise.all([
        api<{ realShipments: boolean; escrow: boolean }>('/health'),
        user.roles.includes('driver') ? api<Trip[]>('/trips/mine', undefined, token) : [],
        user.roles.includes('sender') ? api<Shipment[]>('/shipments/mine', undefined, token) : [],
        api<Offer[]>('/offers', undefined, token),
        api<User>('/me', undefined, token),
        api<WalletSummary>('/wallet', undefined, token).catch(() => null),
      ]);
      setData({ trips, shipments, offers, realShipments: health.realShipments, escrow: health.escrow, me, wallet });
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
      <main id="icerik" className="panel-page">
      <div className="panel-head">
        <div>
          <h1>Merhaba, {session.user.name}</h1>
          <p className="muted">
            {tab === 'sender'
              ? 'Gönderinizi ekleyin; yolu uyan sürücülere teklif gönderin veya gelen sürücü tekliflerini yanıtlayın.'
              : 'Yolculuğunuzu ekleyin; yolunuza uyan gönderilere teklif gönderin veya gelen teklifleri yanıtlayın.'}
          </p>
        </div>
        <div className="panel-tools">
          {roles.length > 1 && (
            <nav className="tabs role-tabs" aria-label="Rol">
              {roles.map((r) => (
                <button key={r} className={tab === r ? '' : 'secondary'} aria-pressed={tab === r} onClick={() => setTab(r)}>
                  {r === 'sender' ? 'Gönderici' : 'Sürücü'}
                </button>
              ))}
            </nav>
          )}
          {data?.wallet && (
            <Link className="wallet-pill" href="/panel/bakiye">
              <span className="muted">Bakiye</span>
              <strong>{formatTL(data.wallet.available)}</strong>
              {data.wallet.held + data.wallet.escrow > 0 && <span className="muted">{formatTL(data.wallet.held + data.wallet.escrow)} bloke</span>}
              <span className="go" aria-hidden="true">
                →
              </span>
            </Link>
          )}
        </div>
      </div>

      {data && <Journey me={data.me} tab={tab} listings={tab === 'sender' ? data.shipments.length : data.trips.length} offers={data.offers.filter((o) => o.side === tab).length} />}

      {data && !data.realShipments && (
        <p className="notice slim">
          Eşleşme denemesi: gerçek gönderi taşınmaz. Kabulden sonra iletişim bilgisi paylaşılmaz ve teslim adımı açılmaz.
        </p>
      )}

      {data && <VerificationPanel me={data.me} token={session.token} reload={reload} />}

      <ErrorText message={error} />
      {!data ? (
        !error && <div className="skeleton" role="status" aria-label="Yükleniyor" />
      ) : tab === 'sender' ? (
        <SenderSection
          locked={data.me.verification !== 'approved'}
          token={session.token}
          shipments={data.shipments}
          offers={data.offers}
          realShipments={data.realShipments}
          escrow={data.escrow}
          balance={data.wallet?.available}
          reload={reload}
        />
      ) : (
        <DriverSection
          me={data.me}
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

/** İlk kez gelen kullanıcıya nerede olduğunu gösteren üç adımlık yol. */
function Journey({ me, tab, listings, offers }: { me: User; tab: 'sender' | 'driver'; listings: number; offers: number }) {
  const approved = me.verification === 'approved';
  const items = [
    { title: 'Kimlik onayı', text: approved ? 'Onaylandı' : me.verification === 'pending' ? 'Yönetici inceliyor' : 'Bilgilerinizi gönderin', done: approved },
    { title: tab === 'sender' ? 'Gönderi ekle' : 'Yolculuk ekle', text: listings ? `${listings} kayıt` : 'Adım adım doldurun', done: listings > 0 },
    { title: 'Eşleş', text: offers ? `${offers} teklif` : tab === 'sender' ? 'Sürücü bulun veya teklif bekleyin' : 'Gönderi bulun veya teklif bekleyin', done: offers > 0 },
  ];
  if (items.every((i) => i.done)) return null;
  const current = items.findIndex((i) => !i.done);
  return (
    <ol className="journey" aria-label="İlerleme">
      {items.map((i, n) => (
        <li key={i.title} className={i.done ? 'done' : n === current ? 'on' : ''} aria-current={n === current ? 'step' : undefined}>
          <span className="dot" aria-hidden="true">
            {i.done ? '✓' : n + 1}
          </span>
          <span>
            <strong>{i.title}</strong>
            <small>{i.text}</small>
          </span>
        </li>
      ))}
    </ol>
  );
}
